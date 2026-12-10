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

export async function ensureSentCopy(
	client: Pick<ImapFlow, "getMailboxLock" | "search" | "fetchOne" | "append">,
	path: string,
	messageId: string,
	raw: Buffer | null,
	beforeAppend: () => Promise<void>,
): Promise<boolean> {
	const lock = await client.getMailboxLock(path);
	try {
		const matching = await client.search(
			{ header: { "message-id": messageId } },
			{ uid: true },
		);
		if (!Array.isArray(matching)) throw new Error("Could not search Sent");
		for (const item of matching) {
			const message = await client.fetchOne(
				String(item),
				{ envelope: true },
				{ uid: true },
			);
			if (message && message.envelope?.messageId === messageId) return true;
		}
		if (!raw) return false;
		await beforeAppend();
		const appended = await client.append(path, raw, ["\\Seen"]);
		if (!appended) throw new Error("Could not append to Sent");
		return true;
	} finally {
		lock.release();
	}
}

export async function findOrSaveSent(
	login: MailboxLogin,
	messageId: string,
	raw: Buffer | null,
	beforeAppend: () => Promise<void>,
): Promise<boolean> {
	return usingSent(login, (client, path) =>
		ensureSentCopy(client, path, messageId, raw, beforeAppend),
	);
}
