import { randomUUID } from "node:crypto";
import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";
import { isStaffRole } from "../../../payload/access/isAdminOrSuperAdmin.ts";
import {
	drizzleOf,
	type Executor,
	iso,
	type Row,
	withTransaction,
} from "../../support-chat/server/db.ts";
import { openPassword, sealPassword } from "./credentials.ts";
import { InvoiceError } from "./errors.ts";
import { orderMailAddress } from "./policy.ts";
import {
	buildMessage,
	classifySmtp,
	sendMessage,
	verifyImap,
	verifySmtp,
} from "./transport.ts";

export type Staff = {
	id: number;
	name: string;
	role: "admin" | "superadmin";
};

export async function rows<T>(
	db: Executor,
	query: ReturnType<typeof sql>,
): Promise<T[]> {
	return ((await db.execute(query)) as { rows: T[] }).rows;
}

export async function liveStaff(
	db: Executor,
	id: number,
	lock = false,
): Promise<Staff> {
	const [employee] = await rows<Staff>(
		db,
		sql`
		SELECT id, name, role FROM admins
		WHERE id = ${id} AND (lock_until IS NULL OR lock_until <= now())
		${lock ? sql`FOR SHARE` : sql``}
	`,
	);
	if (!employee || !isStaffRole(employee.role))
		throw new InvoiceError("Сессия сотрудника недоступна.");
	return employee;
}

export function onlySuperadmin(actor: Staff) {
	if (actor.role !== "superadmin")
		throw new InvoiceError(
			"Настройка корпоративной почты доступна суперадминистратору.",
		);
}

export type MailboxStatus = {
	email: string;
	revision: string;
	enabled: boolean;
	smtp_ok: boolean | null;
	imap_ok: boolean | null;
	checked_at: Date | string | null;
};
type SavedMailbox = MailboxStatus & { encrypted_password: string };
const statusColumns = sql`email, revision, enabled, smtp_ok, imap_ok, checked_at`;

export async function mailboxStatus(db: Executor, adminId: number) {
	const [mailbox] = await rows<MailboxStatus>(
		db,
		sql`
		SELECT ${statusColumns} FROM staff_mailboxes WHERE admin_id = ${adminId}
	`,
	);
	return mailbox ? { ...mailbox, checked_at: iso(mailbox.checked_at) } : null;
}

export function mailboxCanSend(
	mailbox: Pick<MailboxStatus, "enabled" | "smtp_ok" | "imap_ok"> | null,
) {
	return Boolean(mailbox?.enabled && mailbox.smtp_ok && mailbox.imap_ok);
}

export async function mailboxLogin(
	db: Executor,
	adminId: number,
	expected: { email: string; revision?: string },
	verified = true,
) {
	const [mailbox] = await rows<SavedMailbox>(
		db,
		sql`
		SELECT ${statusColumns}, encrypted_password FROM staff_mailboxes WHERE admin_id = ${adminId}
	`,
	);
	if (!mailbox?.enabled || (verified && !mailboxCanSend(mailbox))) {
		throw new InvoiceError(
			"Корпоративная почта недоступна. Попросите администратора проверить подключение.",
		);
	}
	if (
		mailbox.email !== expected.email ||
		(expected.revision && mailbox.revision !== expected.revision)
	) {
		throw new InvoiceError(
			"Настройки почты изменились. Обновите данные и подтвердите операцию заново.",
		);
	}
	return {
		email: mailbox.email,
		password: openPassword(adminId, mailbox.email, mailbox.encrypted_password),
		revision: mailbox.revision,
	};
}

async function audit(
	db: Executor,
	adminId: number,
	actorId: number,
	action: string,
) {
	await db.execute(sql`
		INSERT INTO staff_mail_activity (admin_id, actor_id, action)
		VALUES (${adminId}, ${actorId}, ${action})
	`);
}

async function mailboxAdminTransaction<T>(
	payload: Payload,
	actorId: number,
	targetId: number,
	run: (db: Executor) => Promise<T>,
) {
	return withTransaction(payload, async (db) => {
		await db.execute(
			sql`SELECT pg_advisory_xact_lock(2083411721, ${targetId})`,
		);
		onlySuperadmin(await liveStaff(db, actorId, true));
		return run(db);
	});
}

export async function saveMailbox(
	payload: Payload,
	actorId: number,
	targetId: number,
	address: unknown,
	password: unknown,
) {
	const email = orderMailAddress(address)?.toLowerCase();
	const domains = (process.env.ORDER_INVOICE_MAIL_DOMAINS ?? "")
		.toLowerCase()
		.split(",")
		.map((domain) => domain.trim())
		.filter(Boolean);
	if (!domains.length)
		throw new InvoiceError(
			"На сервере не настроен список доменов корпоративной почты.",
		);
	if (!email || !domains.includes(email.split("@")[1]))
		throw new InvoiceError(
			"Укажите адрес на разрешённом корпоративном домене.",
		);
	if (
		typeof password !== "string" ||
		!password.trim() ||
		password.length > 200 ||
		/[\r\n\0]/.test(password)
	) {
		throw new InvoiceError("Укажите пароль приложения Яндекс ID.");
	}
	await mailboxAdminTransaction(payload, actorId, targetId, async (db) => {
		await liveStaff(db, targetId, true);
		const result = await rows<Row>(
			db,
			sql`
			INSERT INTO staff_mailboxes (admin_id, email, encrypted_password, revision)
			VALUES (${targetId}, ${email}, ${sealPassword(targetId, email, password.trim())}, ${randomUUID()})
			ON CONFLICT (admin_id) DO UPDATE SET
				email = EXCLUDED.email, encrypted_password = EXCLUDED.encrypted_password,
				revision = EXCLUDED.revision, enabled = true, smtp_ok = NULL, imap_ok = NULL,
				checked_at = NULL, updated_at = now()
			RETURNING admin_id
		`,
		).catch((error: unknown) => {
			if ((error as { cause?: { code?: string } })?.cause?.code === "23505") {
				throw new InvoiceError(
					"Этот корпоративный адрес уже подключён к другому сотруднику.",
				);
			}
			throw error;
		});
		if (result.length) await audit(db, targetId, actorId, "configured");
	});
}

export async function changeMailboxState(
	payload: Payload,
	actorId: number,
	targetId: number,
	action: "disable" | "delete",
) {
	await mailboxAdminTransaction(payload, actorId, targetId, async (db) => {
		const changed = await rows<Row>(
			db,
			action === "delete"
				? sql`DELETE FROM staff_mailboxes WHERE admin_id = ${targetId} RETURNING admin_id`
				: sql`UPDATE staff_mailboxes SET enabled = false, revision = ${randomUUID()}, updated_at = now()
				WHERE admin_id = ${targetId} AND enabled RETURNING admin_id`,
		);
		if (changed.length) await audit(db, targetId, actorId, action);
	});
}

export async function checkMailbox(
	payload: Payload,
	actorId: number,
	targetId: number,
	test: boolean,
) {
	const action = test ? "test" : "check";
	const current = await mailboxAdminTransaction(
		payload,
		actorId,
		targetId,
		async (tx) => {
			await liveStaff(tx, targetId, true);
			const status = await mailboxStatus(tx, targetId);
			if (!status?.enabled)
				throw new InvoiceError("Сначала подключите корпоративную почту.");
			const [recent] = await rows<Row>(
				tx,
				sql`
			SELECT id FROM staff_mail_activity
			WHERE admin_id = ${targetId} AND action = ${action}
				AND created_at > now() - interval '1 minute'
			LIMIT 1
		`,
			);
			if (recent) throw new InvoiceError("Повторите операцию через минуту.");
			await audit(tx, targetId, actorId, action);
			return status;
		},
	);
	const db = drizzleOf(payload);
	await liveStaff(db, targetId);
	const login = await mailboxLogin(db, targetId, current, test);
	if (test) {
		const raw = await buildMessage({
			from: login.email,
			to: login.email,
			subject: "Проверка корпоративной почты · НПО «Полёт»",
			text: "Это тестовое письмо из административной панели НПО «Полёт».",
		});
		try {
			await sendMessage(login, login.email, raw);
		} catch (error) {
			throw new InvoiceError(classifySmtp(error).message);
		}
		return "SMTP принял тестовое письмо. Проверьте входящие в корпоративной почте.";
	}
	const [smtp, imap] = await Promise.allSettled([
		verifySmtp(login),
		verifyImap(login),
	]);
	const [updated] = await rows<Row>(
		db,
		sql`
		UPDATE staff_mailboxes SET smtp_ok = ${smtp.status === "fulfilled"},
			imap_ok = ${imap.status === "fulfilled"}, checked_at = now()
		WHERE admin_id = ${targetId} AND revision = ${login.revision}
		RETURNING admin_id
	`,
	);
	if (!updated)
		throw new InvoiceError("Настройки почты изменились во время проверки.");
	return smtp.status === "fulfilled" && imap.status === "fulfilled"
		? "Авторизация и доступ к «Отправленным» проверены."
		: "Проверка обнаружила ошибку. Посмотрите результат в карточке подключения.";
}
