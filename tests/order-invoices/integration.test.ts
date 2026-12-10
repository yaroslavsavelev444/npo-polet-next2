import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import { sql } from "@payloadcms/db-postgres";
import nodemailer from "nodemailer";
import { getPayload } from "payload";
import {
	archiveInvoice,
	deleteInvoice,
	listInvoices,
	sendInvoice,
	uploadInvoice,
} from "../../src/modules/order-invoices/server/invoices.ts";
import {
	liveStaff,
	mailboxStatus,
	rows,
	saveMailbox,
} from "../../src/modules/order-invoices/server/staff.ts";
import { drizzleOf } from "../../src/modules/support-chat/server/db.ts";
import { invoicePdf } from "./fixtures.ts";

const testDatabase = process.env.INVOICE_TEST_DATABASE;
const receiver = "invoice-recipient@example.com";
const sender = "invoice-sender@example.com";
const pdf = () =>
	new File([new Uint8Array(invoicePdf())], "Счёт.pdf", {
		type: "application/pdf",
	});

test("реальная БД: отправки, конкуренция, статус оплаты, копии и удаление сотрудника", {
	skip: !testDatabase,
}, async (t) => {
	process.env.DATABASE_URI = testDatabase;
	process.env.EMAIL_ENABLED = "false";
	process.env.PAYLOAD_SECRET = randomBytes(32).toString("hex");
	process.env.ORDER_INVOICE_MAIL_DOMAINS = "example.com";
	process.env.ORDER_INVOICE_MAIL_KEYS = `test:${randomBytes(32).toString("base64")}`;
	const { default: config } = await import("../../payload.config.ts");
	const payload = await getPayload({ config });
	const db = drizzleOf(payload);
	const fixture = randomUUID();
	const orderIds: number[] = [];
	const supervisor = await payload.create({
		collection: "admins",
		data: {
			name: "Руководитель",
			role: "superadmin",
			email: `${fixture}-supervisor@example.com`,
			password: fixture,
		},
	});
	const staff = await payload.create({
		collection: "admins",
		data: {
			name: "Сотрудник",
			role: "admin",
			email: `${fixture}-staff@example.com`,
			password: fixture,
		},
	});
	t.after(async () => {
		for (const orderId of orderIds)
			await db.execute(sql`DELETE FROM orders WHERE id = ${orderId}`);
		await db.execute(
			sql`DELETE FROM admins WHERE id IN (${staff.id}, ${supervisor.id})`,
		);
		await db.execute(
			sql`DELETE FROM staff_mail_activity WHERE admin_id IN (${staff.id}, ${supervisor.id})`,
		);
		await payload.destroy();
	});
	await assert.rejects(
		() => saveMailbox(payload, staff.id, staff.id, sender, "password123"),
		/суперадминистратору/,
	);
	await saveMailbox(payload, supervisor.id, staff.id, sender, "password123");
	assert.doesNotMatch(
		JSON.stringify(await mailboxStatus(db, staff.id)),
		/encrypted|password/i,
	);
	const [stored] = await rows<{ encrypted_password: string }>(
		db,
		sql`SELECT encrypted_password FROM staff_mailboxes WHERE admin_id = ${staff.id}`,
	);
	assert.doesNotMatch(stored.encrypted_password, /password123/);
	await db.execute(
		sql`UPDATE staff_mailboxes SET smtp_ok=true, imap_ok=true WHERE admin_id = ${staff.id}`,
	);
	const actor = await liveStaff(db, staff.id);
	const privilege = await payload.update({
		collection: "admins",
		id: staff.id,
		overrideAccess: false,
		user: staff,
		data: { role: "superadmin", name: "Сотрудник" },
	});
	assert.equal(privilege.role, "admin");

	async function createInvoice(status: "failed" | "paid" = "failed") {
		const order = await payload.create({
			collection: "orders",
			context: { isMigration: true },
			data: {
				orderNumber: `INVOICE-${randomUUID()}`,
				status: "confirmed",
				recipient: { fullName: "Покупатель", email: receiver },
				delivery: { method: "self_pickup" },
				payment: { method: "invoice", status },
				pricing: { subtotal: 0, total: 0 },
			},
		});
		orderIds.push(order.id);
		const fileId = randomUUID();
		await uploadInvoice(payload, staff.id, order.id, pdf(), fileId);
		await uploadInvoice(payload, staff.id, order.id, pdf(), fileId);
		const list = await listInvoices(db, order.id, actor);
		assert.equal(list.files.length, 1);
		assert.equal(list.recipient, receiver);
		assert.equal(list.sender?.email, sender);
		assert.equal(list.canSend, true);
		return {
			order,
			confirmation: {
				id: randomUUID(),
				fileId: list.files[0].id,
				recipient: receiver,
				sender,
				revision: list.sender!.revision,
				snapshot: list.orderSnapshot,
				latestAttempt: null,
				staleConfirmed: false,
				comment: "Проверьте счёт",
			},
		};
	}

	await t.test(
		"отправку фиксирует один менеджер, исходный MIME переходит в IMAP без SMTP-повтора",
		async () => {
			const { order, confirmation } = await createInvoice();
			let sent = 0;
			let raw = Buffer.alloc(0);
			const send: Parameters<typeof sendInvoice>[4] = async (
				login,
				to,
				message,
			) => {
				sent += 1;
				assert.equal(login.email, sender);
				assert.equal(to, receiver);
				assert.match(message.toString(), /Message-ID: <invoice\./i);
				raw = Buffer.from(message);
			};
			const results = await Promise.allSettled([
				sendInvoice(payload, staff.id, order.id, confirmation, send),
				sendInvoice(
					payload,
					staff.id,
					order.id,
					{ ...confirmation, id: randomUUID() },
					send,
				),
			]);
			assert.equal(
				results.filter((result) => result.status === "fulfilled").length,
				1,
			);
			const list = await listInvoices(db, order.id, actor);
			const entry = list.files[0].attempts[0];
			assert.equal(entry.smtp_status, "accepted");
			assert.equal(entry.imap_status, "pending");
			const [paid] = await rows<{ status: string; payment_status: string }>(
				db,
				sql`SELECT status, payment_status FROM orders WHERE id = ${order.id}`,
			);
			assert.deepEqual(paid, {
				status: "confirmed",
				payment_status: "pending",
			});
			await sendInvoice(
				payload,
				staff.id,
				order.id,
				{ ...confirmation, id: entry.id },
				send,
			);
			assert.equal(sent, 1);
			await assert.rejects(
				() => deleteInvoice(payload, staff.id, order.id, confirmation.fileId),
				/сохраняется для истории/,
			);

			await db.execute(
				sql`UPDATE order_invoice_attempts SET sent_at = now() - interval '20 seconds' WHERE id = ${entry.id}`,
			);
			await archiveInvoice(
				payload,
				staff.id,
				order.id,
				entry.id,
				false,
				async () => {
					throw new Error("IMAP timeout");
				},
			);
			assert.equal(
				(await listInvoices(db, order.id, actor)).files[0].attempts[0]
					.imap_status,
				"failed",
			);
			await db.execute(
				sql`UPDATE order_invoice_attempts SET imap_started_at = now() - interval '2 minutes' WHERE id = ${entry.id}`,
			);
			await assert.rejects(
				() =>
					archiveInvoice(
						payload,
						supervisor.id,
						order.id,
						entry.id,
						false,
						async () => true,
					),
				/недоступна/,
			);
			await archiveInvoice(
				payload,
				staff.id,
				order.id,
				entry.id,
				false,
				async (login, messageId, copied, authorize) => {
					assert.equal(login.email, sender);
					assert.equal(messageId, entry.message_id);
					assert.deepEqual(copied, raw);
					await authorize();
					return true;
				},
			);
			assert.equal(sent, 1);
			assert.equal(
				(await listInvoices(db, order.id, actor)).files[0].attempts[0]
					.imap_status,
				"saved",
			);
		},
	);

	await t.test(
		"смена email и более свежий статус оплаты сохраняются",
		async () => {
			const changed = await createInvoice();
			await db.execute(
				sql`UPDATE orders SET recipient_email='new-recipient@example.com' WHERE id=${changed.order.id}`,
			);
			await assert.rejects(
				() =>
					sendInvoice(
						payload,
						staff.id,
						changed.order.id,
						changed.confirmation,
						async () => {
							assert.fail("отправка на старый адрес");
						},
					),
				/Данные заказа изменились/,
			);

			const parallel = await createInvoice();
			await sendInvoice(
				payload,
				staff.id,
				parallel.order.id,
				parallel.confirmation,
				async () => {
					await db.execute(
						sql`UPDATE orders SET payment_status='paid', updated_at=clock_timestamp() WHERE id=${parallel.order.id}`,
					);
				},
			);
			const [payment] = await rows<{ payment_status: string }>(
				db,
				sql`SELECT payment_status FROM orders WHERE id=${parallel.order.id}`,
			);
			assert.equal(payment.payment_status, "paid");
		},
	);

	await t.test(
		"обрыв SMTP после DATA оставляет неизвестный результат и не повторяет отправку",
		async (smtpTest) => {
			const { order, confirmation } = await createInvoice("paid");
			let messagesReceived = 0;
			const server = createServer((socket) => {
				let buffer = "";
				let readingData = false;
				socket.setEncoding("utf8");
				socket.write("220 localhost ESMTP\r\n");
				socket.on("data", (chunk: string) => {
					buffer += chunk;
					let end = buffer.indexOf("\r\n");
					while (end !== -1) {
						const line = buffer.slice(0, end);
						buffer = buffer.slice(end + 2);
						if (readingData && line === ".") {
							messagesReceived += 1;
							// The message body arrived, but the client never receives 250.
							socket.end();
							return;
						}
						if (!readingData) {
							if (line === "DATA") {
								readingData = true;
								socket.write("354 Send data\r\n");
							} else {
								socket.write("250 OK\r\n");
							}
						}
						end = buffer.indexOf("\r\n");
					}
				});
			});
			server.listen(0, "127.0.0.1");
			await once(server, "listening");
			smtpTest.after(
				() => new Promise<void>((resolve) => server.close(() => resolve())),
			);
			const address = server.address();
			assert.ok(address && typeof address !== "string");
			const transport = nodemailer.createTransport({
				host: "127.0.0.1",
				port: address.port,
				secure: false,
				ignoreTLS: true,
				connectionTimeout: 2000,
				socketTimeout: 2000,
			});
			let transmissions = 0;
			let errorCommand: unknown;
			const result = await sendInvoice(
				payload,
				staff.id,
				order.id,
				confirmation,
				async (login, to, raw) => {
					transmissions += 1;
					try {
						await transport.sendMail({
							envelope: { from: login.email, to },
							raw,
						});
					} catch (error) {
						errorCommand = (error as { command?: string }).command;
						throw error;
					}
				},
			);
			assert.equal(errorCommand, "CONN");
			assert.equal(messagesReceived, 1);
			assert.equal(result.status, "unknown");
			const sameRequest = await sendInvoice(
				payload,
				staff.id,
				order.id,
				confirmation,
				async () => {
					transmissions += 1;
				},
			);
			assert.equal(sameRequest.status, "unknown");
			await assert.rejects(
				() => deleteInvoice(payload, staff.id, order.id, confirmation.fileId),
				/сохраняется для истории/,
			);
			await assert.rejects(
				() =>
					sendInvoice(
						payload,
						staff.id,
						order.id,
						{
							...confirmation,
							id: randomUUID(),
							latestAttempt: result.id,
						},
						async () => {
							transmissions += 1;
						},
					),
				/История отправки/,
			);
			await archiveInvoice(
				payload,
				staff.id,
				order.id,
				result.id,
				true,
				async (_login, _messageId, raw) => {
					assert.equal(raw, null);
					return true;
				},
			);
			assert.equal(
				(await listInvoices(db, order.id, actor)).files[0].attempts[0]
					.smtp_status,
				"accepted",
			);
			assert.equal(transmissions, 1);
			assert.equal(messagesReceived, 1);
			const [payment] = await rows<{ payment_status: string }>(
				db,
				sql`SELECT payment_status FROM orders WHERE id=${order.id}`,
			);
			assert.equal(payment.payment_status, "paid");
		},
	);

	await t.test(
		"блокировка заказа доступна владельцу и запрещает все операции со счётом другому сотруднику",
		async () => {
			const { order, confirmation } = await createInvoice();
			const lock = await payload.create({
				collection: "payload-locked-documents",
				data: {
					document: { relationTo: "orders", value: order.id },
					user: { relationTo: "admins", value: supervisor.id },
				},
			});
			const blocked = /Заказ редактирует другой сотрудник/;
			const uploadId = randomUUID();
			try {
				await assert.rejects(
					() => uploadInvoice(payload, staff.id, order.id, pdf(), uploadId),
					blocked,
				);
				await assert.rejects(
					() => deleteInvoice(payload, staff.id, order.id, confirmation.fileId),
					blocked,
				);
				await assert.rejects(
					() =>
						sendInvoice(payload, staff.id, order.id, confirmation, async () =>
							assert.fail("SMTP заблокирован"),
						),
					blocked,
				);
				await assert.rejects(
					() =>
						archiveInvoice(
							payload,
							staff.id,
							order.id,
							randomUUID(),
							true,
							async () => assert.fail("IMAP заблокирован"),
						),
					blocked,
				);
				await uploadInvoice(payload, supervisor.id, order.id, pdf(), uploadId);
				await deleteInvoice(payload, supervisor.id, order.id, uploadId);
				const list = await listInvoices(db, order.id, actor);
				assert.equal(list.files.length, 1);
				assert.equal(list.files[0].attempts.length, 0);
			} finally {
				await payload.delete({
					collection: "payload-locked-documents",
					id: lock.id,
				});
			}
			const sent = await sendInvoice(
				payload,
				staff.id,
				order.id,
				confirmation,
				async () => {},
			);
			const updated = await payload.findByID({
				collection: "orders",
				id: order.id,
				depth: 0,
			});
			assert.deepEqual(sent.paymentUpdate, {
				previousUpdatedAt: order.updatedAt,
				updatedAt: updated.updatedAt,
				status: "pending",
			});
		},
	);

	await t.test(
		"блокировка закрывает отправку, удаление убирает пароль и сохраняет историю",
		async () => {
			const { order, confirmation } = await createInvoice();
			await db.execute(
				sql`UPDATE admins SET lock_until=now() + interval '1 minute' WHERE id=${staff.id}`,
			);
			await assert.rejects(
				() =>
					sendInvoice(payload, staff.id, order.id, confirmation, async () =>
						assert.fail("отправка заблокирована"),
					),
				/Сессия сотрудника недоступна/,
			);
			await db.execute(
				sql`UPDATE admins SET lock_until=NULL WHERE id=${staff.id}`,
			);
			await sendInvoice(
				payload,
				staff.id,
				order.id,
				confirmation,
				async () => {},
			);
			await payload.delete({ collection: "admins", id: staff.id });
			assert.equal(await mailboxStatus(db, staff.id), null);
			const history = await listInvoices(
				db,
				order.id,
				await liveStaff(db, supervisor.id),
			);
			assert.equal(history.files[0].attempts[0].sender_email, sender);
			assert.equal(history.files[0].attempts[0].sender_name, "Сотрудник");
		},
	);
});
