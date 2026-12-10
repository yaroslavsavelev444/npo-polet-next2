import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";
import { z } from "zod";
import { renderOrderInvoice } from "../../../services/email/templates/orders/order-invoice.template.ts";
import {
	drizzleOf,
	type Executor,
	iso,
	withTransaction,
} from "../../support-chat/server/db.ts";
import { INVOICE_COMMENT_LIMIT, invoiceId } from "../constants.ts";
import { InvoiceError } from "./errors.ts";
import { digestFile, validateInvoice } from "./files.ts";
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
	buildMessage,
	classifySmtp,
	findOrSaveSent,
	sendMessage,
} from "./transport.ts";

export const SENT_SETTLE_MS = 15_000;
const staleSending = sql`interval '10 minutes'`;
const snapshot = sql`md5(jsonb_build_array(
	(SELECT jsonb_object_agg(key, value) FROM jsonb_each(to_jsonb(o))
	 WHERE key LIKE 'pricing_%' OR key LIKE 'company_info_%' OR key LIKE 'recipient_%'
		OR key LIKE 'delivery_address_%'
		OR key IN ('order_number', 'payment_method', 'delivery_method',
			'delivery_include_shipping_in_invoice', 'delivery_transport_company_id', 'delivery_pickup_point_id')),
	(SELECT jsonb_agg(to_jsonb(item) ORDER BY item._order) FROM orders_items item WHERE item._parent_id = o.id)
)::text)`;

type OrderMailData = {
	order_number: string;
	recipient_email: string | null;
	version: string;
	snapshot: string;
	status: string;
	payment_status: string | null;
	payment_method: string | null;
	payment_paid_at: Date | null;
};

async function orderMailData(
	db: Executor,
	orderId: number,
	lock = false,
): Promise<OrderMailData> {
	const [order] = await rows<OrderMailData>(
		db,
		sql`
		SELECT o.order_number, o.recipient_email, o.status, o.payment_status,
			o.payment_method, o.payment_paid_at, o.updated_at::text AS version, ${snapshot} AS snapshot
		FROM orders o WHERE o.id = ${orderId} ${lock ? sql`FOR UPDATE OF o` : sql``}
	`,
	);
	if (!order) throw new InvoiceError("Заказ не найден.");
	return order;
}

async function assertOrderEditable(
	payload: Payload,
	db: Executor,
	orderId: number,
	actorId: number,
) {
	const locking = payload.collections.orders.config.lockDocuments;
	if (locking === false || !payload.collections["payload-locked-documents"])
		return;

	const duration = typeof locking === "object" ? locking.duration : 300;
	const [lock] = await rows<{ admin_id: number | null }>(
		db,
		sql`
		SELECT editor.admins_id AS admin_id
		FROM payload_locked_documents locked
		JOIN payload_locked_documents_rels document ON document.parent_id = locked.id
			AND document.path = 'document' AND document.orders_id = ${orderId}
		LEFT JOIN payload_locked_documents_rels editor ON editor.parent_id = locked.id
			AND editor.path = 'user'
		WHERE locked.updated_at >= statement_timestamp() - (${duration} * interval '1 second')
		ORDER BY locked.updated_at DESC, locked.id DESC
		LIMIT 1
		FOR SHARE OF locked
	`,
	);
	if (lock && lock.admin_id !== actorId) {
		throw new InvoiceError(
			"Заказ редактирует другой сотрудник. Счета доступны только для просмотра.",
		);
	}
}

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
			SELECT id, name, mime, size, uploaded_by, uploader_name, uploaded_at, deleted_at, order_snapshot
			FROM order_invoices WHERE order_id = ${orderId} ORDER BY uploaded_at DESC, id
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
		canSend: Boolean(recipient && mailboxCanSend(mailbox)),
		files: files.map(
			({ order_snapshot, uploaded_at, deleted_at, ...file }) => ({
				...file,
				stale: order_snapshot !== order.snapshot,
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
				(id, order_id, name, mime, size, content, digest, order_snapshot, uploaded_by, uploader_name)
			VALUES (${id}, ${orderId}, ${validated.name}, ${validated.mime},
				${validated.size}, ${validated.content}, ${validated.digest}, ${order.snapshot}, ${actor.id}, ${actor.name})
			ON CONFLICT (id) DO NOTHING RETURNING id
		`,
		);
		if (created) return;
		const [previous] = await rows(
			db,
			sql`
			SELECT id FROM order_invoices WHERE id = ${id} AND order_id = ${orderId}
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
			SELECT id FROM order_invoices WHERE id = ${id} AND order_id = ${orderId} FOR UPDATE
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
			SELECT * FROM order_invoices WHERE id = ${data.fileId} AND order_id = ${orderId}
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
			const recipient = orderMailAddress(order.recipient_email);
			if (!recipient)
				throw new InvoiceError("В заказе нет корректного email покупателя.");
			if (recipient !== data.recipient || order.snapshot !== data.snapshot) {
				throw new InvoiceError(
					"Данные заказа изменились. Проверьте адрес и счёт перед повторным подтверждением.",
				);
			}
			if (file.order_snapshot !== order.snapshot && !data.staleConfirmed) {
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
			const content = renderOrderInvoice({
				orderNumber: order.order_number,
				senderName: actor.name,
				senderEmail: mailbox.email,
				comment,
			});
			const raw = await buildMessage({
				...content,
				from: { name: actor.name, address: mailbox.email },
				to: recipient,
				messageId,
				attachments: [
					{
						filename: file.name,
						content: file.content,
						contentType: file.mime,
					},
				],
			});
			await tx.execute(sql`
			INSERT INTO order_invoice_attempts (
				id, invoice_id, sender_id, sender_name, sender_email, recipient_email,
				order_version, order_snapshot, subject, comment, message_id, created_at, smtp_status, raw_message
			) VALUES (
				${id}, ${file.id}, ${actor.id}, ${actor.name}, ${mailbox.email}, ${recipient},
				${order.version}::timestamptz, ${order.snapshot}, ${content.subject}, ${comment || null}, ${messageId},
				clock_timestamp(), 'sending', ${raw}
			)
		`);
			return {
				id,
				sender: mailbox.email,
				revision: mailbox.revision,
				recipient,
				snapshot: order.snapshot,
				raw,
			};
		},
	);
	if ("status" in prepared) return prepared;

	let outcome: { status: SmtpStatus; message: string | null };
	let login;
	try {
		const current = await orderMailData(db, orderId);
		if (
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
			RETURNING a.order_version::text AS order_version, a.order_snapshot
		`,
		);
		if (
			outcome.status !== "accepted" ||
			!record ||
			!canMoveToPaymentPending(order) ||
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
			lease: string;
		}>(
			tx,
			sql`
		UPDATE order_invoice_attempts a SET imap_status = 'saving', imap_started_at = clock_timestamp(),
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
			AND (NOT ${automatic} OR a.imap_attempts < 3)
			AND (a.imap_started_at IS NULL OR a.imap_started_at < now() - interval '1 minute')
		RETURNING a.sender_email, a.message_id, a.raw_message, a.imap_started_at::text AS lease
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
			`,
				);
				if (!available) throw new InvoiceError("Копия письма уже недоступна.");
			},
		);
		if (recover && found) {
			const paymentUpdate = await persistSmtp(
				payload,
				orderId,
				id,
				{ status: "accepted", message: null },
				actorId,
			);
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
		message =
			error instanceof InvoiceError
				? error.message
				: "Яндекс не подтвердил сохранение копии в «Отправленных».";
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
