import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";
import { z } from "zod";
import {
	assertOrderEditable,
	orderMailData,
} from "../../order-documents/server/order.ts";
import {
	documentHead,
	flushDocumentNotifications,
	newerInvoicePublished,
	publishAcceptedInvoice,
} from "../../order-documents/server/publication.ts";
import {
	drizzleOf,
	type Executor,
	iso,
	withTransaction,
} from "../../support-chat/server/db.ts";
import { INVOICE_COMMENT_LIMIT, invoiceId } from "../constants.ts";
import { InvoiceError } from "./errors.ts";
import { digestFile, validateInvoice } from "./files.ts";
import { buildInvoiceMessage } from "./messages.ts";
import { canMoveToPaymentPending, orderMailAddress } from "./policy.ts";
import {
	liveStaff,
	mailboxCanSend,
	mailboxLogin,
	mailboxStatus,
	rows,
	type Staff,
} from "./staff.ts";
import {
	classifyImap,
	classifySmtp,
	findOrSaveSent,
	sendMessage,
} from "./transport.ts";

export function requireShipping(order: { shipping_pending: boolean }) {
	if (order.shipping_pending)
		throw new InvoiceError(
			"Перед отправкой счёта подтвердите стоимость доставки СДЭК и согласование с покупателем.",
		);
}

export const SENT_SETTLE_MS = 15_000;
const legacyImapError =
	"Яндекс не подтвердил сохранение копии в «Отправленных».";
// Give exhausted pre-fix attempts one more IMAP-only pass with the new lookup.
export const canRetryArchiveAutomatically = sql`(
	a.imap_attempts < 3 OR (a.imap_attempts = 3 AND a.imap_status = 'failed'
		AND a.imap_error = ${legacyImapError})
)`;
const staleSending = sql`interval '10 minutes'`;
type SmtpStatus = "sending" | "accepted" | "failed" | "unknown";
type ImapStatus = "pending" | "saving" | "saved" | "failed";
type Invoice = {
	id: string;
	name: string;
	mime: string;
	size: number;
	uploaded_by: number;
	uploader_name: string;
	uploaded_at: Date | string;
	deleted_at: Date | string | null;
	order_snapshot: string;
	confirmation_sequence: string | null;
	publication_sequence: string | null;
	upload_owner_version: number;
	publication_owner_id: number | null;
	publication_owner_version: number | null;
	publication_snapshot: string | null;
	revoked_at: Date | string | null;
	revoked_by: number | null;
	document_head: boolean | null;
	superseded: boolean;
};
type Attempt = {
	id: string;
	invoice_id: string;
	sender_id: number;
	sender_name: string;
	sender_email: string;
	recipient_email: string | null;
	subject: string;
	comment: string | null;
	message_id: string;
	smtp_status: SmtpStatus;
	smtp_error: string | null;
	imap_status: ImapStatus | null;
	imap_error: string | null;
	created_at: Date | string;
	sent_at: Date | string | null;
};
const attemptColumns = sql`a.id, a.invoice_id, a.sender_id, a.sender_name, a.sender_email,
	a.recipient_email, a.subject, a.comment, a.message_id, a.smtp_error, a.imap_status, a.imap_error,
	a.smtp_status, a.created_at, a.sent_at`;

export async function listInvoices(
	db: Executor,
	orderId: number,
	actor: Staff,
) {
	const order = await orderMailData(db, orderId);
	await db.execute(sql`
		UPDATE order_invoice_attempts a SET smtp_status = 'unknown',
			smtp_error = 'Сервер не подтвердил результат. Проверьте папку «Отправленные».'
		FROM order_invoices i WHERE a.invoice_id = i.id AND i.order_id = ${orderId}
			AND a.smtp_status = 'sending' AND a.created_at < now() - ${staleSending}
	`);
	await db.execute(sql`
		UPDATE order_invoice_attempts a SET imap_status = 'failed', imap_error = CASE
			WHEN a.imap_status = 'pending' THEN 'Почта отправителя недоступна для сохранения копии.'
			ELSE 'Сохранение копии прервалось. Проверьте «Отправленные» или повторите сохранение.'
		END
		FROM order_invoices i WHERE a.invoice_id = i.id AND i.order_id = ${orderId} AND (
			(a.imap_status = 'saving' AND a.imap_started_at < now() - interval '1 minute')
			OR (a.imap_status = 'pending' AND NOT EXISTS (
				SELECT 1 FROM staff_mailboxes m
				WHERE m.admin_id = a.sender_id AND m.email = a.sender_email AND m.enabled
			))
		)
	`);
	const [files, attempts, mailbox] = await Promise.all([
		rows<Invoice>(
			db,
			sql`
			SELECT id, name, mime, size, uploaded_by, uploader_name, uploaded_at, deleted_at, order_snapshot,
				publication_sequence, publication_owner_id, publication_owner_version, publication_snapshot,
				revoked_at, revoked_by, upload_owner_version, ${documentHead} AS document_head,
				${newerInvoicePublished} AS superseded
			FROM order_invoices i WHERE order_id = ${orderId} AND kind = 'invoice' ORDER BY uploaded_at DESC, id
		`,
		),
		rows<Attempt>(
			db,
			sql`
			SELECT ${attemptColumns} FROM order_invoice_attempts a
			JOIN order_invoices i ON i.id = a.invoice_id
			WHERE i.order_id = ${orderId} ORDER BY a.created_at DESC, a.id
		`,
		),
		mailboxStatus(db, actor.id),
	]);
	const byInvoice = new Map<string, Attempt[]>();
	for (const attempt of attempts) {
		const history = byInvoice.get(attempt.invoice_id) ?? [];
		history.push(attempt);
		byInvoice.set(attempt.invoice_id, history);
	}
	const recipient = orderMailAddress(order.recipient_email);
	return {
		recipient,
		orderSnapshot: order.snapshot,
		actorId: actor.id,
		canConfigure: actor.role === "superadmin",
		sender: mailbox
			? { email: mailbox.email, revision: mailbox.revision }
			: null,
		shippingPending: order.shipping_pending,
		canSend: Boolean(
			!order.shipping_pending && recipient && mailboxCanSend(mailbox),
		),
		files: files.map(
			({
				order_snapshot,
				uploaded_at,
				deleted_at,
				revoked_at,
				publication_sequence,
				publication_owner_id,
				publication_owner_version,
				publication_snapshot,
				document_head,
				upload_owner_version,
				...file
			}) => ({
				...file,
				stale: (publication_snapshot ?? order_snapshot) !== order.snapshot,
				publication: (revoked_at
					? "revoked"
					: upload_owner_version !== order.document_owner_version
						? "review"
						: !publication_sequence
							? "draft"
							: !publication_owner_id ||
									publication_owner_id !== order.user_id ||
									publication_owner_version !== order.document_owner_version
								? "review"
								: document_head
									? publication_snapshot === order.snapshot
										? "current"
										: "needs-review"
									: "history") as
					| "revoked"
					| "draft"
					| "review"
					| "current"
					| "needs-review"
					| "history",
				revokedAt: iso(revoked_at),
				uploaded_at: iso(uploaded_at),
				deleted: deleted_at !== null,
				attempts: (byInvoice.get(file.id) ?? []).map((attempt) => ({
					...attempt,
					created_at: iso(attempt.created_at),
					sent_at: iso(attempt.sent_at),
				})),
			}),
		),
	};
}

export async function uploadInvoice(
	payload: Payload,
	actorId: number,
	orderId: number,
	file: unknown,
	id: string,
) {
	const validated = await validateInvoice(file);
	await withTransaction(payload, async (db) => {
		const actor = await liveStaff(db, actorId, true);
		await assertOrderEditable(payload, db, orderId, actorId);
		const order = await orderMailData(db, orderId, true);
		const [created] = await rows(
			db,
			sql`
			INSERT INTO order_invoices
				(id, order_id, name, mime, size, content, digest, order_snapshot, uploaded_by, uploader_name, upload_owner_version)
			VALUES (${id}, ${orderId}, ${validated.name}, ${validated.mime},
				${validated.size}, ${validated.content}, ${validated.digest}, ${order.snapshot}, ${actor.id}, ${actor.name}, ${order.document_owner_version})
			ON CONFLICT (id) DO NOTHING RETURNING id
		`,
		);
		if (created) return;
		const [previous] = await rows(
			db,
			sql`
			SELECT id FROM order_invoices WHERE id = ${id} AND order_id = ${orderId} AND kind = 'invoice'
				AND uploaded_by = ${actorId} AND deleted_at IS NULL
				AND digest = ${validated.digest} AND name = ${validated.name}
		`,
		);
		if (!previous)
			throw new InvoiceError(
				"Этот запрос загрузки уже использован. Выберите файл заново.",
			);
	});
}

export async function deleteInvoice(
	payload: Payload,
	actorId: number,
	orderId: number,
	id: string,
) {
	await withTransaction(payload, async (db) => {
		await liveStaff(db, actorId, true);
		await assertOrderEditable(payload, db, orderId, actorId);
		const [file] = await rows<{ id: string }>(
			db,
			sql`
			SELECT id FROM order_invoices WHERE id = ${id} AND order_id = ${orderId} AND kind = 'invoice' FOR UPDATE
		`,
		);
		if (!file) throw new InvoiceError("Счёт не найден в этом заказе.");
		const attempts = await rows<{ smtp_status: SmtpStatus }>(
			db,
			sql`
			SELECT smtp_status FROM order_invoice_attempts WHERE invoice_id = ${id}
		`,
		);
		if (attempts.some((attempt) => attempt.smtp_status !== "failed")) {
			throw new InvoiceError(
				"Счёт участвовал в отправке и сохраняется для истории.",
			);
		}
		if (attempts.length) {
			await db.execute(sql`
				UPDATE order_invoices SET content = NULL, deleted_at = clock_timestamp()
				WHERE id = ${id} AND deleted_at IS NULL
			`);
		} else {
			await db.execute(sql`DELETE FROM order_invoices WHERE id = ${id}`);
		}
	});
}

const confirmationSchema = z
	.object({
		id: z.string().uuid(),
		fileId: z.string().uuid(),
		recipient: z.string().max(254),
		sender: z.string().max(254),
		revision: z.string().uuid(),
		snapshot: z.string().regex(/^[a-f0-9]{32}$/),
		latestAttempt: z.string().uuid().nullable(),
		staleConfirmed: z.boolean(),
		comment: z.string().max(INVOICE_COMMENT_LIMIT),
	})
	.strict();

export type InvoicePaymentUpdate = {
	previousUpdatedAt: string;
	updatedAt: string;
	status: "pending";
};

type SendResult = {
	id: string;
	status: SmtpStatus;
	paymentUpdate?: InvoicePaymentUpdate;
};
type PreparedMessage = {
	id: string;
	sender: string;
	revision: string;
	recipient: string;
	snapshot: string;
	ownerVersion: number;
	raw: Buffer;
};

export async function sendInvoice(
	payload: Payload,
	actorId: number,
	orderId: number,
	input: unknown,
	transmit: typeof sendMessage = sendMessage,
): Promise<SendResult> {
	const parsed = confirmationSchema.safeParse(input);
	if (!parsed.success)
		throw new InvoiceError(
			"Проверьте получателя, вложение и комментарий к письму.",
		);
	const data = parsed.data;
	const db = drizzleOf(payload);
	const prepared = await withTransaction(
		payload,
		async (tx): Promise<PreparedMessage | SendResult> => {
			const actor = await liveStaff(tx, actorId, true);
			await assertOrderEditable(payload, tx, orderId, actorId);
			const order = await orderMailData(tx, orderId, true);
			const [file] = await rows<Invoice & { content: Buffer; digest: string }>(
				tx,
				sql`
			SELECT i.*, ${documentHead} AS document_head, ${newerInvoicePublished} AS superseded FROM order_invoices i
			WHERE id = ${data.fileId} AND order_id = ${orderId} AND kind = 'invoice'
				AND deleted_at IS NULL FOR UPDATE
		`,
			);
			if (!file) throw new InvoiceError("Счёт не найден в этом заказе.");
			const [known] = await rows<Attempt>(
				tx,
				sql`
			SELECT ${attemptColumns} FROM order_invoice_attempts a
			WHERE a.id = ${data.id} AND a.invoice_id = ${file.id} AND a.sender_id = ${actor.id}
		`,
			);
			if (known) return { id: known.id, status: known.smtp_status };
			if (
				file.revoked_at ||
				file.superseded ||
				file.upload_owner_version !== order.document_owner_version ||
				(file.publication_sequence &&
					(!file.document_head ||
						file.publication_owner_id !== order.user_id ||
						file.publication_owner_version !== order.document_owner_version))
			) {
				throw new InvoiceError(
					"Эта версия недоступна для отправки. Загрузите новый счёт.",
				);
			}
			const [latest] = await rows<Attempt>(
				tx,
				sql`
			SELECT ${attemptColumns} FROM order_invoice_attempts a
			WHERE a.invoice_id = ${file.id} ORDER BY a.created_at DESC, a.id LIMIT 1
		`,
			);
			if (
				(latest?.id ?? null) !== data.latestAttempt ||
				latest?.smtp_status === "sending" ||
				latest?.smtp_status === "unknown"
			) {
				throw new InvoiceError(
					"История отправки уже изменилась. Обновите заказ и проверьте результат.",
				);
			}
			if (
				latest?.smtp_status === "failed" &&
				Date.now() - Date.parse(iso(latest.created_at) ?? "") < 60_000
			) {
				throw new InvoiceError(
					"Повторную отправку можно выполнить через минуту.",
				);
			}
			requireShipping(order);
			const recipient = orderMailAddress(order.recipient_email);
			if (!recipient)
				throw new InvoiceError("В заказе нет корректного email покупателя.");
			if (recipient !== data.recipient || order.snapshot !== data.snapshot) {
				throw new InvoiceError(
					"Данные заказа изменились. Проверьте адрес и счёт перед повторным подтверждением.",
				);
			}
			if (
				(file.publication_snapshot ?? file.order_snapshot) !== order.snapshot &&
				!data.staleConfirmed
			) {
				throw new InvoiceError(
					"После загрузки счёта заказ изменился. Проверьте документ.",
				);
			}
			const mailbox = await mailboxStatus(tx, actor.id);
			if (
				!mailboxCanSend(mailbox) ||
				mailbox?.email !== data.sender ||
				mailbox.revision !== data.revision
			) {
				throw new InvoiceError(
					"Проверьте актуальные настройки корпоративной почты.",
				);
			}
			if (digestFile(file.content) !== file.digest)
				throw new InvoiceError(
					"Файл счёта повреждён. Загрузите исправленный документ.",
				);
			const id = invoiceId(data.id);
			const messageId = `<invoice.${id}@${mailbox.email.split("@")[1]}>`;
			const comment = data.comment.replace(/\r\n?/g, "\n").trim();
			const { raw, subject } = await buildInvoiceMessage({
				orderNumber: order.order_number,
				senderName: actor.name,
				senderEmail: mailbox.email,
				comment,
				recipient,
				messageId,
				file,
			});
			const [attempt] = await rows<{ confirmation_sequence: string }>(
				tx,
				sql`
			INSERT INTO order_invoice_attempts (
				id, invoice_id, sender_id, sender_name, sender_email, recipient_email,
				order_version, order_snapshot, subject, comment, message_id, created_at, smtp_status, raw_message,
				document_owner_id, document_owner_version
			) VALUES (
				${id}, ${file.id}, ${actor.id}, ${actor.name}, ${mailbox.email}, ${recipient},
				${order.version}::timestamptz, ${order.snapshot}, ${subject}, ${comment || null}, ${messageId},
				clock_timestamp(), 'sending', ${raw}, ${order.user_id}, ${order.document_owner_version}
			) RETURNING confirmation_sequence
		`,
			);
			if (!file.confirmation_sequence) {
				await tx.execute(sql`
					UPDATE order_invoices SET confirmation_sequence = ${attempt.confirmation_sequence},
						version_number = (
							SELECT COALESCE(max(version_number), 0) + 1 FROM order_invoices
							WHERE order_id = ${orderId} AND kind = 'invoice'
						)
					WHERE id = ${file.id}
				`);
			}
			return {
				id,
				sender: mailbox.email,
				revision: mailbox.revision,
				recipient,
				snapshot: order.snapshot,
				ownerVersion: order.document_owner_version,
				raw,
			};
		},
	);
	if ("status" in prepared) return prepared;

	let outcome: { status: SmtpStatus; message: string | null };
	let login;
	try {
		const current = await orderMailData(db, orderId);
		requireShipping(current);
		if (
			current.document_owner_version !== prepared.ownerVersion ||
			current.snapshot !== prepared.snapshot ||
			orderMailAddress(current.recipient_email) !== prepared.recipient
		) {
			throw new InvoiceError(
				"Данные заказа изменились. Проверьте адрес и счёт перед повторным подтверждением.",
			);
		}
		await liveStaff(db, actorId);
		await assertOrderEditable(payload, db, orderId, actorId);
		login = await mailboxLogin(db, actorId, {
			email: prepared.sender,
			revision: prepared.revision,
		});
	} catch (error) {
		outcome = {
			status: "failed",
			message:
				error instanceof InvoiceError
					? error.message
					: "Не удалось проверить актуальные данные перед отправкой.",
		};
		await persistSmtp(payload, orderId, prepared.id, outcome);
		return { id: prepared.id, status: outcome.status };
	}

	try {
		await transmit(login, prepared.recipient, prepared.raw);
		outcome = { status: "accepted", message: null };
	} catch (error) {
		outcome = classifySmtp(error);
		if ((error as { code?: string })?.code === "EAUTH") {
			await db
				.execute(sql`
				UPDATE staff_mailboxes SET smtp_ok = false
				WHERE admin_id = ${actorId} AND revision = ${prepared.revision}
			`)
				.catch(() =>
					console.error("[order-invoices] mailbox status write failed"),
				);
		}
	}
	const paymentUpdate = await persistSmtp(
		payload,
		orderId,
		prepared.id,
		outcome,
	).catch(() =>
		// Повторяется только локальная транзакция.
		persistSmtp(payload, orderId, prepared.id, outcome),
	);
	if (outcome.status === "accepted") await flushDocumentNotifications(db);
	return { id: prepared.id, status: outcome.status, paymentUpdate };
}

async function persistSmtp(
	payload: Payload,
	orderId: number,
	id: string,
	outcome: { status: SmtpStatus; message: string | null },
	recoveredBy?: number,
): Promise<InvoicePaymentUpdate | undefined> {
	const recovered = recoveredBy !== undefined;
	return withTransaction(payload, async (db) => {
		if (recoveredBy !== undefined) {
			await liveStaff(db, recoveredBy, true);
			await assertOrderEditable(payload, db, orderId, recoveredBy);
		}
		const order = await orderMailData(db, orderId, true);
		const [record] = await rows<{
			order_version: string;
			order_snapshot: string;
			document_owner_version: number | null;
		}>(
			db,
			sql`
			UPDATE order_invoice_attempts a SET smtp_status = ${outcome.status},
				smtp_error = ${outcome.message},
				sent_at = CASE WHEN ${outcome.status} = 'accepted' AND NOT ${recovered}
					THEN clock_timestamp() ELSE a.sent_at END,
				imap_error = CASE WHEN ${recovered} THEN NULL ELSE a.imap_error END,
				imap_status = CASE
					WHEN ${recovered} THEN 'saved'
					WHEN ${outcome.status} = 'accepted' AND a.raw_message IS NOT NULL THEN 'pending'
					ELSE NULL
				END,
				raw_message = CASE WHEN ${recovered} OR ${outcome.status} = 'failed' THEN NULL ELSE a.raw_message END
			WHERE a.id = ${id} AND a.smtp_status IN ('sending', 'unknown')
			  AND EXISTS (SELECT 1 FROM order_invoices i WHERE i.id = a.invoice_id AND i.order_id = ${orderId})
			RETURNING a.order_version::text AS order_version, a.order_snapshot, a.document_owner_version
		`,
		);
		if (outcome.status !== "accepted" || !record) return;
		const isCurrent = await publishAcceptedInvoice(db, id);
		if (
			!isCurrent ||
			!canMoveToPaymentPending(order) ||
			order.document_owner_version !== record.document_owner_version ||
			order.version !== record.order_version ||
			order.snapshot !== record.order_snapshot
		)
			return;
		const [updated] = await rows<{ updated_at: string }>(
			db,
			sql`
			UPDATE orders SET payment_status = 'pending', updated_at = clock_timestamp()
			WHERE id = ${orderId} AND updated_at = ${record.order_version}::timestamptz
			RETURNING updated_at::text AS updated_at
		`,
		);
		const previousUpdatedAt = iso(record.order_version);
		const updatedAt = iso(updated?.updated_at);
		if (previousUpdatedAt && updatedAt)
			return { previousUpdatedAt, updatedAt, status: "pending" };
	});
}

export async function archiveInvoice(
	payload: Payload,
	actorId: number,
	orderId: number,
	id: string,
	recover: boolean,
	lookup: typeof findOrSaveSent = findOrSaveSent,
	automatic = false,
) {
	const db = drizzleOf(payload);
	const [attempt] = await withTransaction(payload, async (tx) => {
		await liveStaff(tx, actorId, true);
		if (!automatic) await assertOrderEditable(payload, tx, orderId, actorId);
		return rows<{
			sender_email: string;
			message_id: string;
			raw_message: Buffer | null;
			mail_date: Date | string;
			lease: string;
		}>(
			tx,
			sql`
		UPDATE order_invoice_attempts a SET imap_status = 'saving', imap_error = NULL,
			imap_started_at = clock_timestamp(),
			imap_attempts = a.imap_attempts + CASE WHEN ${automatic} THEN 1 ELSE 0 END
		FROM order_invoices i
		WHERE a.id = ${id} AND a.invoice_id = i.id AND i.order_id = ${orderId}
			AND a.sender_id = ${actorId} AND a.recipient_email IS NOT NULL
			AND (
				(${recover} AND (a.smtp_status = 'unknown'
					OR (a.smtp_status = 'sending' AND a.created_at < now() - ${staleSending})))
				OR (NOT ${recover} AND a.smtp_status = 'accepted'
					AND a.sent_at <= now() - (${SENT_SETTLE_MS} * interval '1 millisecond'))
			)
			AND a.imap_status IS DISTINCT FROM 'saved'
			AND (NOT ${automatic} OR ${canRetryArchiveAutomatically})
			AND (a.imap_started_at IS NULL OR a.imap_started_at < now() - interval '1 minute')
		RETURNING a.sender_email, a.message_id, a.raw_message,
			COALESCE(a.sent_at, a.created_at) AS mail_date, a.imap_started_at::text AS lease
	`,
		);
	});
	if (!attempt)
		throw new InvoiceError(
			"Копия уже сохранена, обрабатывается или пока недоступна.",
		);
	let status: ImapStatus = "failed";
	let message: string | null = null;
	try {
		await liveStaff(db, actorId);
		const login = await mailboxLogin(
			db,
			actorId,
			{ email: attempt.sender_email },
			false,
		);
		const found = await lookup(
			login,
			attempt.message_id,
			recover ? null : attempt.raw_message,
			async () => {
				await liveStaff(db, actorId);
				if (!automatic)
					await assertOrderEditable(payload, db, orderId, actorId);
				await mailboxLogin(db, actorId, login, false);
				const [available] = await rows(
					db,
					sql`
				SELECT id FROM order_invoice_attempts WHERE id = ${id} AND raw_message IS NOT NULL
					AND imap_status = 'saving' AND imap_started_at = ${attempt.lease}::timestamptz
			`,
				);
				if (!available) throw new InvoiceError("Копия письма уже недоступна.");
			},
			new Date(attempt.mail_date),
		);
		if (recover && found) {
			const paymentUpdate = await persistSmtp(
				payload,
				orderId,
				id,
				{ status: "accepted", message: null },
				actorId,
			);
			await flushDocumentNotifications(db);
			return {
				message:
					"Письмо найдено в «Отправленных». Результат подтверждён без повторной отправки.",
				paymentUpdate,
			};
		}
		status = found ? "saved" : "failed";
		if (!found)
			message = recover
				? "Письмо не найдено в «Отправленных». Результат отправки остаётся неизвестным."
				: "Копия письма недоступна.";
	} catch (error) {
		message = classifyImap(error);
	}
	await db.execute(sql`
		UPDATE order_invoice_attempts SET imap_status = ${status}, imap_error = ${message},
			raw_message = CASE WHEN ${status} = 'saved' THEN NULL ELSE raw_message END
		WHERE id = ${id} AND imap_status = 'saving' AND imap_started_at = ${attempt.lease}::timestamptz
	`);
	return {
		message: status === "saved" ? "Копия сохранена в «Отправленных»." : message,
	};
}
