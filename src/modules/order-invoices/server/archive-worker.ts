import { sql } from "@payloadcms/db-postgres";
import { getPayloadInstance } from "../../../payload/services/getPayload.ts";
import { flushDocumentNotifications } from "../../order-documents/server/publication.ts";
import { drizzleOf } from "../../support-chat/server/db.ts";
import {
	archiveInvoice,
	canRetryArchiveAutomatically,
	SENT_SETTLE_MS,
} from "./invoices.ts";
import { rows } from "./staff.ts";

let started = false;

export function startOrderDocumentWorker() {
	if (started) return;
	started = true;

	async function drain() {
		try {
			const payload = await getPayloadInstance();
			const db = drizzleOf(payload);
			await flushDocumentNotifications(db);
			if (!process.env.ORDER_INVOICE_MAIL_KEYS) return;
			const pending = await rows<{
				id: string;
				order_id: number;
				sender_id: number;
			}>(
				db,
				sql`
					SELECT a.id, i.order_id, a.sender_id FROM order_invoice_attempts a
					JOIN order_invoices i ON i.id = a.invoice_id
					JOIN staff_mailboxes m ON m.admin_id = a.sender_id AND m.email = a.sender_email AND m.enabled
					JOIN admins s ON s.id = a.sender_id AND (s.lock_until IS NULL OR s.lock_until <= now())
					WHERE a.smtp_status = 'accepted' AND a.imap_status IS DISTINCT FROM 'saved'
						AND a.raw_message IS NOT NULL AND a.recipient_email IS NOT NULL
						AND ${canRetryArchiveAutomatically}
						AND a.sent_at < now() - (${SENT_SETTLE_MS} * interval '1 millisecond')
						AND (a.imap_started_at IS NULL
							OR a.imap_started_at < now() - (interval '1 minute' * greatest(1, a.imap_attempts * 2)))
					ORDER BY a.imap_attempts >= 3, a.sent_at LIMIT 8
				`,
			);
			for (const attempt of pending) {
				try {
					await archiveInvoice(
						payload,
						attempt.sender_id,
						attempt.order_id,
						attempt.id,
						false,
						undefined,
						true,
					);
				} catch {
					// Другая копия приложения могла забрать задачу. Из истории видно состояние.
				}
			}
		} catch {
			console.error("[order-invoices] archive queue check failed");
		} finally {
			setTimeout(() => void drain(), SENT_SETTLE_MS).unref();
		}
	}

	setTimeout(() => void drain(), SENT_SETTLE_MS).unref();
}
