import { sql } from "@payloadcms/db-postgres";
import { rows } from "../../order-invoices/server/staff.ts";
import type { Executor } from "../../support-chat/server/db.ts";

// A single maximum per group is the publication head, including revoked and
// unassigned versions. Keeping those rows in the ordering prevents fallback.
export const documentHead = sql`i.publication_sequence = (
	SELECT max(head.publication_sequence) FROM order_invoices head
	WHERE head.order_id = i.order_id AND head.kind = i.kind
		AND head.document_group IS NOT DISTINCT FROM i.document_group
)`;

export const newerInvoicePublished = sql`EXISTS (
	SELECT 1 FROM order_invoices newer WHERE newer.order_id = i.order_id AND newer.kind = 'invoice'
		AND newer.publication_sequence > i.confirmation_sequence
)`;

const sameOwner = sql`i.publication_owner_id = o.user_id
	AND i.publication_owner_version = o.document_owner_version`;

export async function publishAcceptedInvoice(db: Executor, attemptId: string) {
	const [file] = await rows<{ current: boolean }>(
		db,
		sql`
		WITH publication AS (
			UPDATE order_invoices i SET
				publication_sequence = COALESCE(i.publication_sequence, i.confirmation_sequence),
				publication_owner_id = CASE WHEN i.publication_sequence IS NULL
					THEN a.document_owner_id ELSE i.publication_owner_id END,
				publication_owner_version = CASE WHEN i.publication_sequence IS NULL
					THEN a.document_owner_version ELSE i.publication_owner_version END,
				publication_snapshot = a.order_snapshot,
				published_by = COALESCE(i.published_by, a.sender_id),
				published_at = CASE WHEN i.publication_sequence IS NULL THEN a.sent_at ELSE i.published_at END,
				notify_pending = i.notify_pending OR COALESCE((
					i.publication_sequence IS NULL AND a.document_owner_id = o.user_id
					AND a.document_owner_version = o.document_owner_version
					AND NOT EXISTS (
						SELECT 1 FROM order_invoices newer WHERE newer.order_id = o.id
							AND newer.kind = 'invoice' AND newer.publication_sequence > i.confirmation_sequence
					)
				), false)
			FROM order_invoice_attempts a, orders o
			WHERE a.id = ${attemptId} AND a.smtp_status = 'accepted' AND a.invoice_id = i.id
				AND i.kind = 'invoice' AND i.order_id = o.id
				AND i.revoked_at IS NULL AND i.deleted_at IS NULL
				AND (i.publication_sequence IS NULL OR (
					i.publication_owner_id IS NOT DISTINCT FROM a.document_owner_id
					AND i.publication_owner_version IS NOT DISTINCT FROM a.document_owner_version
				))
			RETURNING i.order_id, i.publication_sequence
		)
		SELECT NOT EXISTS (
			SELECT 1 FROM order_invoices newer WHERE newer.order_id = p.order_id
				AND newer.kind = 'invoice' AND newer.publication_sequence > p.publication_sequence
		) AS current FROM publication p
	`,
	);
	return file?.current === true;
}

export async function notifyDocumentPublications(db: Executor) {
	// Claim, insert and clear in one statement. Failure rolls back the claim.
	// An expired ownership binding or revoked publication is dropped.
	await db.execute(sql`
		WITH queue AS MATERIALIZED (
			SELECT i.id FROM order_invoices i WHERE i.notify_pending
			ORDER BY i.publication_sequence LIMIT 32 FOR UPDATE SKIP LOCKED
		), claimed AS (
			UPDATE order_invoices i SET notify_pending = false FROM queue
			WHERE i.id = queue.id RETURNING i.id, i.order_id, i.kind, i.revoked_at, i.deleted_at,
				i.publication_sequence, i.document_group, i.publication_owner_id, i.publication_owner_version
		)
		INSERT INTO notifications (user_id, type, title, body, link, push_status)
		SELECT o.user_id, 'order',
			CASE WHEN i.kind = 'invoice' THEN 'Счёт в личном кабинете' ELSE 'Новый документ по заказу' END,
			'Документ доступен в заказе и в разделе «Мои документы».',
			'/orders/' || o.order_number || '?document=' || i.id || '#document-' || i.id, 'sent'
		FROM claimed i JOIN orders o ON o.id = i.order_id
		JOIN users u ON u.id = o.user_id
		WHERE ${sameOwner} AND i.revoked_at IS NULL AND i.deleted_at IS NULL
	`);
}

export async function flushDocumentNotifications(db: Executor) {
	await notifyDocumentPublications(db).catch(() => {
		console.error("[order-documents] notification queue write failed");
	});
}
