import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { basename, join } from "node:path";
import { sql } from "@payloadcms/db-postgres";
import { digestFile } from "../../order-invoices/server/files.ts";
import { rows } from "../../order-invoices/server/staff.ts";
import type { Executor } from "../../support-chat/server/db.ts";

const MAX_LEGACY_BYTES = 50 * 1024 * 1024;

export async function importLegacyDocuments(
	db: Executor,
	mediaDirectory: string,
) {
	const entries = await rows<{
		order_id: number;
		media_id: number;
		filename: string | null;
		mime_type: string | null;
		filesize: string | null;
	}>(
		db,
		sql`
		SELECT s.order_id, s.media_id, m.filename, m.mime_type, m.filesize
		FROM order_legacy_document_sources s
		JOIN order_private_media p ON p.media_id = s.media_id AND NOT p.shared
		JOIN orders o ON o.id = s.order_id AND o.user_id = s.owner_id
			AND o.document_owner_version = s.owner_version AND o.payment_invoice_file_id = s.media_id
		JOIN media m ON m.id = s.media_id
		WHERE NOT EXISTS (SELECT 1 FROM order_invoices i WHERE i.order_id = s.order_id
			AND i.legacy_media_id = s.media_id)
		ORDER BY s.order_id
	`,
	);
	let imported = 0;
	let pending = 0;
	for (const entry of entries) {
		const name = entry.filename;
		if (!name || name !== basename(name) || /[\\\x00-\x1f\x7f]/u.test(name)) {
			pending++;
			continue;
		}
		let content: Buffer;
		try {
			const file = await open(
				join(mediaDirectory, name),
				constants.O_RDONLY | constants.O_NOFOLLOW,
			);
			try {
				const stat = await file.stat();
				if (
					!stat.isFile() ||
					stat.size < 1 ||
					stat.size > MAX_LEGACY_BYTES ||
					stat.size !== Number(entry.filesize)
				) {
					pending++;
					continue;
				}
				content = await file.readFile();
				if (content.length !== stat.size) {
					pending++;
					continue;
				}
			} finally {
				await file.close();
			}
		} catch {
			pending++;
			continue;
		}
		// PDF preview has a narrower contract than the original Media attachment.
		const pdf =
			entry.mime_type === "application/pdf" &&
			content.subarray(0, 5).toString() === "%PDF-";
		const mime = pdf ? "application/pdf" : "application/octet-stream";
		const inserted = await rows(
			db,
			sql`
			INSERT INTO order_invoices (id, order_id, name, mime, size, content, digest, order_snapshot,
				uploaded_by, uploader_name, kind, legacy_media_id, publication_sequence, publication_owner_id, publication_owner_version)
			SELECT gen_random_uuid(), o.id, ${name}, ${mime}, ${content.length}, ${content}, ${digestFile(content)},
				'', 0, 'Media', 'legacy', m.id, nextval('order_document_confirmation_seq'), o.user_id, o.document_owner_version
			FROM order_legacy_document_sources s
			JOIN order_private_media p ON p.media_id = s.media_id AND NOT p.shared
			JOIN orders o ON o.id = s.order_id AND o.user_id = s.owner_id AND o.document_owner_version = s.owner_version
				AND o.payment_invoice_file_id = s.media_id
			JOIN media m ON m.id = s.media_id AND m.filename = ${name} AND m.filesize = ${content.length}
			WHERE s.order_id = ${entry.order_id} AND s.media_id = ${entry.media_id}
			ON CONFLICT (order_id, legacy_media_id) WHERE legacy_media_id IS NOT NULL DO NOTHING RETURNING id
		`,
		);
		imported += inserted.length;
	}
	return { imported, pending };
}
