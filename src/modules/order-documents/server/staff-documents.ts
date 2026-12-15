import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";
import { z } from "zod";
import { InvoiceError } from "../../order-invoices/server/errors.ts";
import { validateInvoice } from "../../order-invoices/server/files.ts";
import { liveStaff, rows } from "../../order-invoices/server/staff.ts";
import {
	drizzleOf,
	type Executor,
	iso,
	withTransaction,
} from "../../support-chat/server/db.ts";
import type { ClosingDocumentType } from "../types.ts";
import { assertOrderEditable, orderMailData } from "./order.ts";
import { documentHead, flushDocumentNotifications } from "./publication.ts";

export async function listStaffDocuments(db: Executor, orderId: number) {
	const list = await rows<{
		id: string;
		kind: ClosingDocumentType | "legacy";
		name: string;
		title: string | null;
		uploaded_at: Date;
		published_at: Date | null;
		published_by: number | null;
		revoked_at: Date | null;
		revoked_by: number | null;
		document_head: boolean | null;
		publication_sequence: string | null;
		visible: boolean;
	}>(
		db,
		sql`
		SELECT i.id, i.kind, i.name, i.title, i.uploaded_at, i.published_at, i.published_by,
			i.revoked_at, i.revoked_by, i.publication_sequence, ${documentHead} AS document_head,
			(i.publication_owner_id = o.user_id AND i.publication_owner_version = o.document_owner_version
				AND (i.kind <> 'legacy' OR i.legacy_media_id = o.payment_invoice_file_id)) IS TRUE AS visible
		FROM order_invoices i JOIN orders o ON o.id = i.order_id
		WHERE i.order_id = ${orderId} AND i.kind <> 'invoice' AND i.deleted_at IS NULL
		ORDER BY i.uploaded_at DESC, i.id
	`,
	);
	return list.map(({ publication_sequence, ...file }) => ({
		...file,
		uploaded_at: iso(file.uploaded_at),
		published_at: iso(file.published_at),
		revoked_at: iso(file.revoked_at),
		published: publication_sequence !== null,
	}));
}

const closingInput = z.object({
	id: z.string().uuid(),
	replaces: z.string().uuid().nullable(),
	kind: z.enum(["act", "upd", "waybill", "other"]),
	title: z
		.string()
		.trim()
		.min(1)
		.max(160)
		.regex(/^[^\x00-\x1f\x7f]+$/u),
});

export async function uploadClosingDocument(
	payload: Payload,
	actorId: number,
	orderId: number,
	form: FormData,
) {
	const input = closingInput.safeParse({
		id: form.get("uploadId"),
		replaces: form.get("replaces") || null,
		kind: form.get("kind"),
		title: form.get("title"),
	});
	if (!input.success)
		throw new InvoiceError(
			"Укажите тип и название документа (до 160 символов).",
		);
	const { id, kind, title, replaces } = input.data;
	const file = await validateInvoice(form.get("file"));
	await withTransaction(payload, async (db) => {
		const actor = await liveStaff(db, actorId, true);
		await assertOrderEditable(payload, db, orderId, actorId);
		const order = await orderMailData(db, orderId, true);
		const [existing] = await rows(
			db,
			sql`
			SELECT id FROM order_invoices WHERE id = ${id} AND order_id = ${orderId}
				AND uploaded_by = ${actorId} AND digest = ${file.digest} AND name = ${file.name}
				AND kind = ${kind} AND title = ${title} AND replaces_id IS NOT DISTINCT FROM ${replaces}::uuid
				AND deleted_at IS NULL
		`,
		);
		if (existing) return;
		const [previous] = replaces
			? await rows<{ document_group: string }>(
					db,
					sql`
			SELECT document_group FROM order_invoices i
			WHERE i.id = ${replaces} AND i.order_id = ${orderId} AND i.kind = ${kind}
				AND i.deleted_at IS NULL AND ${documentHead}
		`,
				)
			: [];
		if (replaces && !previous)
			throw new InvoiceError("Предыдущая версия изменилась. Обновите список.");
		const [result] = await rows(
			db,
			sql`
			INSERT INTO order_invoices (id, order_id, name, mime, size, content, digest, order_snapshot,
				uploaded_by, uploader_name, upload_owner_version, kind, title, document_group, replaces_id)
			VALUES (${id}, ${orderId}, ${file.name}, ${file.mime}, ${file.size}, ${file.content}, ${file.digest},
				${order.snapshot}, ${actor.id}, ${actor.name}, ${order.document_owner_version}, ${kind},
				${title}, ${previous?.document_group ?? id}, ${replaces})
			ON CONFLICT (id) DO NOTHING RETURNING id
		`,
		);
		if (result) return;
		throw new InvoiceError(
			"Запрос загрузки уже использован. Выберите файл заново.",
		);
	});
}

export async function changeDocumentPublication(
	payload: Payload,
	actorId: number,
	orderId: number,
	id: string,
	action: "publish" | "revoke" | "delete",
) {
	await withTransaction(payload, async (db) => {
		await liveStaff(db, actorId, true);
		await assertOrderEditable(payload, db, orderId, actorId);
		const order = await orderMailData(db, orderId, true);
		const [file] = await rows<{
			kind: string;
			document_group: string | null;
			replaces_id: string | null;
			publication_sequence: string | null;
			revoked_at: Date | null;
			deleted_at: Date | null;
			upload_owner_version: number;
			order_snapshot: string;
		}>(
			db,
			sql`
			SELECT kind, document_group, replaces_id, publication_sequence, revoked_at, deleted_at,
				upload_owner_version, order_snapshot
			FROM order_invoices WHERE id = ${id} AND order_id = ${orderId} FOR UPDATE
		`,
		);
		if (!file) throw new InvoiceError("Документ не найден в заказе.");
		if (action === "revoke") {
			if (!file.publication_sequence || file.deleted_at)
				throw new InvoiceError("Документ ещё не опубликован.");
			await db.execute(sql`
				UPDATE order_invoices SET revoked_at = clock_timestamp(), revoked_by = ${actorId}, notify_pending = false
				WHERE id = ${id} AND revoked_at IS NULL
			`);
			return;
		}
		if (file.kind === "invoice" || file.kind === "legacy")
			throw new InvoiceError(
				"Операция доступна только для закрывающих документов.",
			);
		if (action === "delete") {
			if (file.publication_sequence)
				throw new InvoiceError("Опубликованный документ можно отозвать.");
			await db.execute(sql`UPDATE order_invoices SET content = NULL, deleted_at = clock_timestamp()
				WHERE id = ${id} AND deleted_at IS NULL`);
			return;
		}
		if (file.deleted_at || file.revoked_at)
			throw new InvoiceError("Документ недоступен.");
		if (file.publication_sequence) return;
		if (!order.user_id)
			throw new InvoiceError("У заказа нет владельца личного кабинета.");
		if (
			file.upload_owner_version !== order.document_owner_version ||
			file.order_snapshot !== order.snapshot
		)
			throw new InvoiceError(
				"Данные заказа изменились. Проверьте документ и загрузите заново.",
			);
		const [head] = await rows<{ id: string; version_number: number }>(
			db,
			sql`
			SELECT id, version_number FROM order_invoices WHERE order_id = ${orderId} AND document_group = ${file.document_group}
				AND publication_sequence IS NOT NULL ORDER BY publication_sequence DESC LIMIT 1
		`,
		);
		if ((head?.id ?? null) !== file.replaces_id)
			throw new InvoiceError(
				"У документа уже есть более новая версия. Обновите список.",
			);
		await db.execute(sql`
			UPDATE order_invoices SET publication_sequence = nextval('order_document_confirmation_seq'),
				version_number = ${(head?.version_number ?? 0) + 1},
				publication_owner_id = ${order.user_id}, publication_owner_version = ${order.document_owner_version},
				publication_snapshot = ${order.snapshot}, published_at = clock_timestamp(),
				published_by = ${actorId}, notify_pending = true
			WHERE id = ${id}
		`);
	});
	if (action === "publish")
		await flushDocumentNotifications(drizzleOf(payload));
}
