import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "@payloadcms/db-postgres";
import { getPayload } from "payload";
import config from "../../payload.config.ts";
import {
	getUnreadIds,
	getWorkOverview,
	markWorkRead,
} from "../../src/modules/manager-work/server/unread.ts";
import {
	queryOne,
	withTransaction,
} from "../../src/modules/support-chat/server/db.ts";

test("рабочее меню хранит личное прочтение и учитывает только новые доступные события", async () => {
	const payload = await getPayload({ config });
	const rollback = new Error("Откат тестовых записей");

	try {
		await withTransaction(payload, async (db) => {
			const admins = await queryOne(
				db,
				sql`
				WITH inserted AS (
					INSERT INTO admins (name, email, role)
					VALUES ('Менеджер', ${`${randomUUID()}@example.test`}, 'admin'),
					       ('Коллега', ${`${randomUUID()}@example.test`}, 'admin')
					RETURNING id
				)
				SELECT min(id) AS manager, max(id) AS colleague FROM inserted
			`,
			);
			const manager = Number(admins?.manager);
			const colleague = Number(admins?.colleague);
			const initial = await getWorkOverview(db, manager, null);

			const order = await queryOne(
				db,
				sql`
				INSERT INTO orders (
					order_number, recipient_full_name, recipient_email,
					pricing_subtotal, pricing_total, payment_method
				)
				VALUES (${`TEST-${randomUUID()}`}, 'Покупатель', 'local@example.test', 100, 100, 'invoice')
				RETURNING id
			`,
			);
			const request = await queryOne(
				db,
				sql`
				INSERT INTO contact_requests (name, email, message, consent_accepted_at)
				VALUES ('Покупатель', 'local@example.test', 'Обращение', now())
				RETURNING id
			`,
			);
			const feedback = await queryOne(
				db,
				sql`
				INSERT INTO feedbacks (type, title, description, user_email, created_at)
				VALUES ('bug', 'Старая обратная связь', 'Появилась до релиза', 'local@example.test',
					(SELECT started_at - interval '1 day' FROM manager_work_rollout WHERE singleton))
				RETURNING id
			`,
			);

			assert.deepEqual(
				await getUnreadIds(db, manager, "feedbacks", [Number(feedback?.id)]),
				[],
			);
			const snapshot = await getWorkOverview(db, manager, {
				section: "orders",
				ids: [Number(order?.id)],
			});
			assert.equal(snapshot.counts.orders, initial.counts.orders + 1);
			assert.equal(
				snapshot.counts["contact-requests"],
				initial.counts["contact-requests"] + 1,
			);
			assert.deepEqual(snapshot.unread, [Number(order?.id)]);
			for (const [section, record] of [
				["orders", order],
				["contact-requests", request],
			] as const) {
				const id = Number(record?.id);
				assert.deepEqual(await getUnreadIds(db, manager, section, [id]), [id]);
				await markWorkRead(db, manager, section, id, 1);
				await markWorkRead(db, manager, section, id, 1);
				assert.deepEqual(await getUnreadIds(db, manager, section, [id]), []);
				assert.deepEqual(await getUnreadIds(db, colleague, section, [id]), [
					id,
				]);
			}

			const chat = await queryOne(
				db,
				sql`
				INSERT INTO support_conversations (encryption_key)
				VALUES ('тестовая запись без расшифровки') RETURNING id
			`,
			);
			const conversationId = Number(chat?.id);
			await db.execute(sql`
				INSERT INTO support_messages (conversation_id, seq, author_type, kind)
				VALUES (${conversationId}, 1, 'customer', 'text'),
					(${conversationId}, 2, 'customer', 'text'),
					(${conversationId}, 3, 'staff', 'note')
			`);

			const unread = (adminId: number) =>
				getUnreadIds(db, adminId, "chats", [conversationId]);
			assert.deepEqual(await unread(manager), [conversationId]);
			await markWorkRead(db, manager, "chats", conversationId, 1);
			assert.deepEqual(await unread(manager), [conversationId]);
			await markWorkRead(db, manager, "chats", conversationId, 2);
			await markWorkRead(db, manager, "chats", conversationId, 1);
			assert.deepEqual(await unread(manager), []);
			assert.deepEqual(await unread(colleague), [conversationId]);

			await db.execute(sql`
				UPDATE support_conversations SET assignee_id = ${colleague}
				WHERE id = ${conversationId}
			`);
			await db.execute(sql`
				INSERT INTO support_messages (conversation_id, seq, author_type, kind)
				VALUES (${conversationId}, 4, 'customer', 'text')
			`);
			assert.deepEqual(await unread(manager), []);
			await db.execute(sql`
				UPDATE support_conversations SET assignee_id = ${manager}
				WHERE id = ${conversationId}
			`);
			assert.deepEqual(await unread(manager), [conversationId]);
			assert.deepEqual(await unread(colleague), []);
			await db.execute(sql`
				UPDATE support_messages SET deleted_at = now()
				WHERE conversation_id = ${conversationId} AND seq = 4
			`);
			assert.deepEqual(await unread(manager), []);
			throw rollback;
		});
	} catch (error) {
		if (error !== rollback) throw error;
	} finally {
		await payload.destroy();
	}
});
