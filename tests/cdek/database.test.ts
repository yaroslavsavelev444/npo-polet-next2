import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "@payloadcms/db-postgres";
import { getPayload } from "payload";
import { anonymizeOrdersOfUser } from "../../src/modules/account-deletion/lib/order-anonymization.ts";
import { configSchema } from "../../src/modules/cdek/domain.ts";
import {
	confirmShipment,
	readShipment,
} from "../../src/modules/cdek/orders.ts";
import {
	listInvoices,
	sendInvoice,
	uploadInvoice,
} from "../../src/modules/order-invoices/server/invoices.ts";
import { liveStaff } from "../../src/modules/order-invoices/server/staff.ts";
import {
	queryOne,
	withTransaction,
} from "../../src/modules/support-chat/server/db.ts";
import { invoicePdf } from "../order-invoices/fixtures.ts";

test("после браузерной покупки — защита суммы, гонка менеджеров, устаревший счёт, оплата и удаление аккаунта", {
	skip: process.env.CDEK_DB_TEST !== "1",
}, async (t) => {
	const uri = new URL(process.env.DATABASE_URI!);
	assert.equal(uri.hostname, "127.0.0.1");
	assert.equal(uri.pathname, "/cdek");
	assert.equal(process.env.EMAIL_ENABLED, "false");
	const { default: config } = await import("../../payload.config.ts");
	const payload = await getPayload({ config });
	t.after(() => payload.destroy());
	const db = payload.db.drizzle;
	const order = await queryOne(
		db,
		sql`SELECT id,user_id FROM orders WHERE cdek->>'confirmed'='400' ORDER BY id DESC LIMIT 1`,
	);
	assert(order);
	const id = Number(order.id);
	const admin = (
		await payload.find({
			collection: "admins",
			where: { email: { equals: "e2e.admin@example.test" } },
		})
	).docs[0];
	const actor = await liveStaff(db, admin.id);
	const other = (
		await payload.find({
			collection: "admins",
			where: { role: { equals: "admin" } },
		})
	).docs[0];
	await assert.rejects(() =>
		payload.updateGlobal({
			slug: "cdek",
			user: other,
			overrideAccess: false,
			data: { manual: false },
		}),
	);
	const settings = await payload.findGlobal({ slug: "cdek", depth: 0 });
	const c = configSchema.parse(settings);
	const current = await readShipment(db, id);
	assert.equal(current.cdek.confirmed, 400);
	const fileId = randomUUID();
	await uploadInvoice(
		payload,
		actor.id,
		id,
		new File([new Uint8Array(invoicePdf())], "mock.pdf", {
			type: "application/pdf",
		}),
		fileId,
	);
	const update = async (data: Record<string, unknown>) =>
		payload.update({
			collection: "orders",
			id,
			depth: 0,
			data,
			context: { isMigration: true },
		});
	const preserved = await update({
		pricing: { total: 1, shippingCost: 1 },
		cdek: null,
	});
	assert.equal(preserved.pricing.total, 6400);
	const changed = await update({
		delivery: { address: { street: "Уточнение" } },
	});
	assert.equal(changed.pricing.total, 6000);
	const row = await readShipment(db, id);
	assert.equal(row.cdek.confirmed, null);
	assert.equal(row.cdek_private.initial.price?.amount, 350);
	const list = await listInvoices(db, id, actor);
	assert(list.files.find((f) => f.id === fileId)?.stale);
	let sent = false;
	await assert.rejects(
		() =>
			sendInvoice(
				payload,
				actor.id,
				id,
				{
					id: randomUUID(),
					fileId,
					recipient: list.recipient,
					sender: "employee@example.com",
					revision: randomUUID(),
					snapshot: list.orderSnapshot,
					latestAttempt: null,
					staleConfirmed: true,
					comment: "",
				},
				async () => {
					sent = true;
					throw Error();
				},
			),
		/подтвердите стоимость/,
	);
	assert.equal(sent, false);
	const confirm = () =>
		confirmShipment(
			payload,
			actor.id,
			{
				id,
				version: row.version,
				amount: 400,
				reason: "Тест",
				agreed: true,
				places: row.cdek_private.initial.places,
			},
			c,
			settings.updatedAt!,
		);
	const results = await Promise.allSettled([confirm(), confirm()]);
	assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
	const paid = await update({ payment: { status: "paid" } });
	assert.equal(paid.pricing.total, 6400);
	await assert.rejects(() =>
		update({ delivery: { includeShippingInInvoice: false } }),
	);
	const cancel = new Error("test rollback");
	await assert.rejects(
		() =>
			withTransaction(payload, async (tx) => {
				await anonymizeOrdersOfUser(tx, Number(order.user_id));
				assert.deepEqual(
					await queryOne(
						tx,
						sql`SELECT cdek,cdek_private FROM orders WHERE id=${id}`,
					),
					{ cdek: null, cdek_private: null },
				);
				throw cancel;
			}),
		cancel,
	);
});
