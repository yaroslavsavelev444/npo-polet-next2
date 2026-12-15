import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
	type MigrateDownArgs,
	type MigrateUpArgs,
	sql,
} from "@payloadcms/db-postgres";
import { getPayload } from "payload";
import {
	down,
	up,
} from "../../src/migrations/20261214_120000_order_documents.ts";
import { listOrderDocuments } from "../../src/modules/order-documents/server/customer.ts";
import { orderSnapshot } from "../../src/modules/order-documents/server/order.ts";
import { digestFile } from "../../src/modules/order-invoices/server/files.ts";
import { rows } from "../../src/modules/order-invoices/server/staff.ts";
import { withTransaction } from "../../src/modules/support-chat/server/db.ts";
import { invoicePdf } from "./fixtures.ts";

const testDatabase = process.env.ORDER_DOCUMENTS_MIGRATION_TEST_DATABASE;

test("миграция переносит подтверждённую историю без рассылки и оставляет спорные файлы сотруднику", {
	skip: !testDatabase,
}, async () => {
	process.env.DATABASE_URI = testDatabase;
	process.env.EMAIL_ENABLED = "false";
	process.env.PAYLOAD_SECRET = randomUUID();
	const { default: config } = await import("../../payload.config.ts");
	const payload = await getPayload({ config });
	const rollback = new Error("Откат тестовой транзакции");
	const lookup = randomUUID();
	const recipient = `${lookup}@example.com`;
	const pdf = invoicePdf();
	try {
		await assert.rejects(
			withTransaction(payload, async (db) => {
				await down({ db } as MigrateDownArgs);
				const [user] = await rows<{ id: number }>(
					db,
					sql`
				INSERT INTO users (name, email) VALUES ('Тест переноса', ${recipient}) RETURNING id
			`,
				);
				const [order] = await rows<{ id: number }>(
					db,
					sql`
				INSERT INTO orders (order_number, user_id, recipient_full_name, recipient_phone, recipient_email,
					pricing_subtotal, pricing_total, payment_method)
				VALUES (${`TEST-${lookup}`}, ${user.id}, 'Тест переноса', '+79990000000', ${recipient}, 1, 1, 'invoice')
				RETURNING id
			`,
				);
				const [basis] = await rows<{ snapshot: string }>(
					db,
					sql`
				SELECT ${orderSnapshot} AS snapshot FROM orders o WHERE o.id = ${order.id}
			`,
				);
				const confirmed = randomUUID();
				const recovered = randomUUID();
				const ambiguous = randomUUID();
				const affected = [
					{
						id: confirmed,
						offset: 1,
						snapshot: basis.snapshot,
						hasDate: true,
						exactRevision: true,
					},
					{
						id: recovered,
						offset: 2,
						snapshot: basis.snapshot,
						hasDate: false,
						exactRevision: true,
					},
					{
						id: ambiguous,
						offset: 3,
						snapshot: "old snapshot",
						hasDate: true,
						exactRevision: false,
					},
				];
				for (const fixture of affected) {
					await db.execute(sql`
					INSERT INTO order_invoices (id, order_id, name, mime, size, content, digest, order_snapshot, uploaded_by, uploader_name)
					VALUES (${fixture.id}, ${order.id}, 'Документ.pdf', 'application/pdf', ${pdf.length},
						${pdf}, ${digestFile(pdf)}, ${fixture.snapshot}, 0, 'Тест')
				`);
					await db.execute(sql`
					INSERT INTO order_invoice_attempts (id, invoice_id, sender_id, sender_name, sender_email, recipient_email,
						order_version, order_snapshot, subject, message_id, created_at, smtp_status, sent_at)
					SELECT ${randomUUID()}, ${fixture.id}, 0, 'Тест', 'sender@example.com', o.recipient_email,
						o.updated_at - CASE WHEN ${fixture.exactRevision} THEN interval '0' ELSE interval '1 minute' END,
						${fixture.snapshot}, 'Счёт', ${`<${fixture.id}@example.com>`}, now() + ${fixture.offset} * interval '1 second',
						'accepted', CASE WHEN ${fixture.hasDate} THEN now() END FROM orders o WHERE o.id = ${order.id}
				`);
				}
				await up({ db } as MigrateUpArgs);
				const [group] = await listOrderDocuments(db, user.id, order.id);
				assert.deepEqual(
					group.documents.map((file) => [file.id, file.status, file.version]),
					[
						[recovered, "history", 2],
						[confirmed, "history", 1],
					],
				);
				assert.equal(group.documents[0].publishedAt, null);
				assert.ok(group.documents[1].publishedAt);
				assert.equal(
					(
						await rows(
							db,
							sql`SELECT id FROM notifications WHERE user_id = ${user.id}`,
						)
					).length,
					0,
				);
				assert.equal(
					(
						await rows(
							db,
							sql`SELECT id FROM order_invoices WHERE notify_pending`,
						)
					).length,
					0,
				);

				await db.execute(sql`DELETE FROM users WHERE id = ${user.id}`);
				assert.deepEqual(await listOrderDocuments(db, user.id, order.id), []);
				assert.equal(
					(
						await rows(
							db,
							sql`
				SELECT id FROM order_invoices WHERE order_id = ${order.id} AND publication_owner_id IS NOT NULL
			`,
						)
					).length,
					0,
				);

				await down({ db } as MigrateDownArgs);
				const [history] = await rows<{ count: number }>(
					db,
					sql`
				SELECT count(*)::integer AS count FROM order_invoice_attempts a
				JOIN order_invoices i ON i.id = a.invoice_id WHERE i.order_id = ${order.id}
			`,
				);
				assert.equal(history.count, 3);
				throw rollback;
			}),
			(error: unknown) => error === rollback,
		);
	} finally {
		await payload.destroy();
	}
});
