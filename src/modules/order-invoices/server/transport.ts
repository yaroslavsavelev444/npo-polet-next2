import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import type { Options } from "nodemailer/lib/mailer/index.js";
import { InvoiceError } from "./errors.ts";

export type MailboxLogin = { email: string; password: string };
const tls = { rejectUnauthorized: true, minVersion: "TLSv1.2" as const };
const timeouts = {
	connectionTimeout: 7000,
	greetingTimeout: 7000,
	socketTimeout: 15000,
};
const mime = nodemailer.createTransport({
	streamTransport: true,
	buffer: true,
	newline: "windows",
});

function smtp(login: MailboxLogin) {
	return nodemailer.createTransport({
		host: "smtp.yandex.ru",
		port: 465,
		secure: true,
		tls,
		auth: { user: login.email, pass: login.password },
		disableFileAccess: true,
		disableUrlAccess: true,
		...timeouts,
	});
}

async function usingSent<T>(
	login: MailboxLogin,
	run: (client: ImapFlow, path: string) => Promise<T>,
): Promise<T> {
	const client = new ImapFlow({
		host: "imap.yandex.ru",
		port: 993,
		secure: true,
		tls,
		auth: { user: login.email, pass: login.password },
		logger: false,
		disableAutoIdle: true,
		...timeouts,
	});
	client.on("error", () => {});
	const deadline = setTimeout(() => client.close(), 30_000);
	try {
		await client.connect();
		const sent = (await client.list()).find(
			(box) =>
				box.specialUse === "\\Sent" &&
				(box.specialUseSource === "extension" || box.flags.has("\\Sent")) &&
				!box.flags.has("\\Noselect"),
		);
		if (!sent)
			throw new InvoiceError(
				"В корпоративной почте недоступна системная папка «Отправленные».",
			);
		return await run(client, sent.path);
	} finally {
		clearTimeout(deadline);
		client.close();
	}
}

export async function verifySmtp(login: MailboxLogin): Promise<boolean> {
	await smtp(login).verify();
	return true;
}

export async function verifyImap(login: MailboxLogin): Promise<boolean> {
	return usingSent(login, async (client, path) => {
		await client.status(path, { messages: true });
		return true;
	});
}

export async function buildMessage(options: Options): Promise<Buffer> {
	const result = await mime.sendMail({
		...options,
		disableFileAccess: true,
		disableUrlAccess: true,
	});
	if (!Buffer.isBuffer(result.message)) throw new Error("Missing MIME message");
	return result.message;
}

export async function sendMessage(
	login: MailboxLogin,
	recipient: string,
	raw: Buffer,
) {
	const connection = smtp(login);
	const result = await connection.sendMail({
		envelope: { from: login.email, to: [recipient] },
		raw,
	});
	if (!result.accepted.length)
		throw new InvoiceError("Почта отклонила адрес получателя.");
}

export function classifySmtp(error: unknown): {
	status: "failed" | "unknown";
	message: string;
} {
	const { code, command, responseCode } = (error ?? {}) as {
		code?: string;
		command?: string;
		responseCode?: number;
	};
	if (code === "EAUTH")
		return {
			status: "failed",
			message:
				"Яндекс не принял пароль приложения. Проверьте подключение почты.",
		};
	if (
		responseCode === 421 ||
		responseCode === 450 ||
		responseCode === 451 ||
		responseCode === 452
	) {
		return {
			status: "failed",
			message:
				"Яндекс временно отклонил отправку. Проверьте ограничения ящика и повторите позже.",
		};
	}
	if (
		(responseCode && responseCode >= 400 && responseCode < 600) ||
		code === "EENVELOPE" ||
		error instanceof InvoiceError
	) {
		return {
			status: "failed",
			message:
				"Почтовый сервер отклонил письмо. Проверьте получателя, вложение и состояние ящика.",
		};
	}
	// Nodemailer also reports socket failures while waiting for the DATA reply as CONN.
	if (
		command &&
		["EHLO", "HELO", "AUTH", "MAIL FROM", "RCPT TO"].some((part) =>
			command.startsWith(part),
		)
	) {
		return {
			status: "failed",
			message:
				"Не удалось подключиться к корпоративной почте или передать получателя.",
		};
	}
	return {
		status: "unknown",
		message:
			"Сервер не подтвердил результат. Сначала проверьте папку «Отправленные».",
	};
}

type SentClient = Pick<
	ImapFlow,
	"getMailboxLock" | "search" | "fetch" | "append"
> & {
	mailbox: { exists: number } | false;
};

const sentScanLimit = 200;
const dayMs = 86_400_000;

async function hasSentCopy(
	client: SentClient,
	messageId: string,
	sentAt?: Date,
): Promise<boolean> {
	if (!client.mailbox) throw new Error("Sent mailbox is not selected");
	if (client.mailbox.exists === 0) return false;

	const id = messageId.trim().replace(/^<|>$/g, "");
	const matches = async (messages: ReturnType<SentClient["fetch"]>) => {
		for await (const { envelope } of messages) {
			if (envelope?.messageId?.trim().replace(/^<|>$/g, "") === id) return true;
		}
		return false;
	};

	const matching = await client.search(
		{ header: { "message-id": messageId } },
		{ uid: true },
	);
	if (
		Array.isArray(matching) &&
		matching.length > 0 &&
		(await matches(client.fetch(matching, { envelope: true }, { uid: true })))
	)
		return true;

	// Yandex can reject HEADER search or return no results for a present ID.
	// FETCH ENVELOPE works without relying on the server's header search index.
	const count = client.mailbox.exists;
	if (count === 0) return false;
	const from = Math.max(1, count - sentScanLimit + 1);
	if (await matches(client.fetch(`${from}:${count}`, { envelope: true })))
		return true;

	if (from === 1 || !sentAt) return false;

	// Older retries may refer to a message outside the recent scan. IMAP date
	// search uses calendar days, so span the adjacent days as well.
	const date = sentAt.getTime();
	const byDate = await client.search(
		{ since: new Date(date - dayMs), before: new Date(date + 2 * dayMs) },
		{ uid: true },
	);
	if (!Array.isArray(byDate))
		throw new InvoiceError(
			"Не удалось проверить старые письма в «Отправленных». Повторите сохранение копии позже.",
		);
	for (let offset = 0; offset < byDate.length; offset += sentScanLimit) {
		const batch = byDate.slice(offset, offset + sentScanLimit);
		if (await matches(client.fetch(batch, { envelope: true }, { uid: true })))
			return true;
	}
	return false;
}

export async function ensureSentCopy(
	client: SentClient,
	path: string,
	messageId: string,
	raw: Buffer | null,
	beforeAppend: () => Promise<void>,
	sentAt?: Date,
): Promise<boolean> {
	const lock = await client.getMailboxLock(path);
	try {
		if (await hasSentCopy(client, messageId, sentAt)) return true;
		if (!raw) return false;
		await beforeAppend();
		const appended = await client.append(path, raw, ["\\Seen"], sentAt);
		if (!appended) throw new Error("Could not append to Sent");
		return true;
	} finally {
		lock.release();
	}
}

export function classifyImap(error: unknown): string {
	if (error instanceof InvoiceError) return error.message;

	const { authenticationFailed, code, serverResponseCode } = (error ?? {}) as {
		authenticationFailed?: boolean;
		code?: string;
		serverResponseCode?: string;
	};
	const reason = serverResponseCode?.toUpperCase();
	if (authenticationFailed || reason === "AUTHENTICATIONFAILED")
		return "Яндекс не принял пароль приложения для IMAP. Проверьте подключение корпоративной почты.";
	if (reason === "OVERQUOTA" || reason === "APPENDLIMIT")
		return "Яндекс не смог сохранить копию. Проверьте свободное место в ящике и размер письма.";
	if (reason === "NOPERM")
		return "Яндекс запретил запись в папку «Отправленные». Проверьте доступ к ней через IMAP.";
	if (code === "ETIMEDOUT" || code === "ETIMEOUT" || code === "NoConnection")
		return "Соединение с Яндекс Почтой прервалось. Повторите сохранение копии позже.";
	return "Не удалось сохранить копию по IMAP. Повторите операцию или проверьте подключение корпоративной почты.";
}

export async function findOrSaveSent(
	login: MailboxLogin,
	messageId: string,
	raw: Buffer | null,
	beforeAppend: () => Promise<void>,
	sentAt?: Date,
): Promise<boolean> {
	return usingSent(login, (client, path) =>
		ensureSentCopy(client, path, messageId, raw, beforeAppend, sentAt),
	);
}
