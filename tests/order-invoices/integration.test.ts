import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sql } from "@payloadcms/db-postgres";
import nodemailer from "nodemailer";
import { createLocalReq, getPayload } from "payload";
import {
	customerDocumentResponse,
	listCustomerDocuments,
	listOrderDocuments,
} from "../../src/modules/order-documents/server/customer.ts";
import { importLegacyDocuments } from "../../src/modules/order-documents/server/legacy.ts";
import { notifyDocumentPublications } from "../../src/modules/order-documents/server/publication.ts";
import {
	changeDocumentPublication,
	uploadClosingDocument,
} from "../../src/modules/order-documents/server/staff-documents.ts";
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
		"кабинет: порядок подтверждений, восстановление, исправление, снимок и права владельца",
		async () => {
			const [buyer, other] = await rows<{ id: number }>(
				db,
				sql`
			INSERT INTO users (name, email) VALUES ('Тест', ${`${fixture}-buyer@example.com`}),
				('Другой тест', ${`${fixture}-other@example.com`}) RETURNING id
		`,
			);
			const { order, confirmation } = await createInvoice();
			await db.execute(
				sql`UPDATE orders SET user_id = ${buyer.id} WHERE id = ${order.id}`,
			);
			// This fixture's first file intentionally predates assignment of the order.
			await assert.rejects(
				() =>
					sendInvoice(
						payload,
						staff.id,
						order.id,
						confirmation,
						async () => {},
					),
				/новый счёт/,
			);

			async function attach(name: string) {
				const id = randomUUID();
				await uploadInvoice(
					payload,
					staff.id,
					order.id,
					new File([new Uint8Array(invoicePdf())], name, {
						type: "application/pdf",
					}),
					id,
				);
				const state = await listInvoices(db, order.id, actor);
				return {
					...confirmation,
					id: randomUUID(),
					fileId: id,
					snapshot: state.orderSnapshot,
				};
			}
			const read = async () =>
				(await listOrderDocuments(db, buyer.id, order.id)).flatMap(
					(group) => group.documents,
				);
			const notices = async () =>
				rows(db, sql`SELECT id FROM notifications WHERE user_id = ${buyer.id}`);
			assert.deepEqual(await read(), []);

			const failed = await attach("Отклонённый.pdf");
			assert.equal(
				(
					await sendInvoice(payload, staff.id, order.id, failed, async () => {
						throw { responseCode: 550 };
					})
				).status,
				"failed",
			);
			const old = await attach("Первый.pdf");
			const waiting = Promise.withResolvers<void>();
			const smtpStarted = Promise.withResolvers<void>();
			const delayed = sendInvoice(
				payload,
				staff.id,
				order.id,
				old,
				async () => {
					smtpStarted.resolve();
					await waiting.promise;
					throw new Error("SMTP response lost");
				},
			);
			try {
				await smtpStarted.promise;
				assert.deepEqual(await read(), []);
				const correction = await attach("Исправление.pdf");
				const correctionSend = () =>
					sendInvoice(payload, staff.id, order.id, correction, async () => {});
				assert.equal((await correctionSend()).status, "accepted");
				assert.equal((await correctionSend()).status, "accepted");
				assert.equal((await notices()).length, 1);
				assert.deepEqual(
					(await read()).map((file) => file.id),
					[correction.fileId],
				);

				waiting.resolve();
				assert.equal((await delayed).status, "unknown");
				await archiveInvoice(
					payload,
					staff.id,
					order.id,
					old.id,
					true,
					async () => true,
				);
				await notifyDocumentPublications(db);
				assert.deepEqual(
					(await read()).map((file) => [file.id, file.status]),
					[
						[correction.fileId, "current"],
						[old.fileId, "history"],
					],
				);
				assert.equal((await read())[1].publishedAt, null);
				assert.equal((await notices()).length, 1);
				await assert.rejects(
					() =>
						sendInvoice(
							payload,
							staff.id,
							order.id,
							{ ...old, id: randomUUID(), latestAttempt: old.id },
							async () => {},
						),
					/новый счёт/,
				);
				await db.execute(sql`UPDATE order_invoice_attempts
				SET sent_at = now() - interval '20 seconds' WHERE id = ${correction.id}`);
				await archiveInvoice(
					payload,
					staff.id,
					order.id,
					correction.id,
					false,
					async () => {
						throw new Error("IMAP timeout");
					},
				);
				assert.equal((await read())[0].id, correction.fileId);

				const href = (owner = buyer.id, orderId = order.id, preview = false) =>
					customerDocumentResponse(
						db,
						owner,
						orderId,
						correction.fileId,
						preview,
					);
				assert.equal((await href(other.id)).status, 404);
				assert.equal((await href(buyer.id, order.id + 1)).status, 404);
				assert.equal(
					(await href(buyer.id, order.id, true)).headers.get("Content-Type"),
					"application/pdf",
				);
				const downloaded = await href();
				assert.match(
					downloaded.headers.get("Content-Disposition") ?? "",
					/^attachment; filename\*=UTF-8''%D0/,
				);
				assert.deepEqual(
					Buffer.from(await downloaded.arrayBuffer()),
					invoicePdf(),
				);
				await db.execute(
					sql`UPDATE order_invoices SET content = set_byte(content, 0, 0) WHERE id = ${correction.fileId}`,
				);
				assert.equal((await href()).status, 409);

				await db.execute(
					sql`UPDATE orders SET updated_at = clock_timestamp(), status = 'cancelled' WHERE id = ${order.id}`,
				);
				assert.equal((await read())[0].status, "current");
				assert.equal((await read())[0].payable, false);
				await db.execute(
					sql`UPDATE orders SET status = 'confirmed', payment_status = 'paid' WHERE id = ${order.id}`,
				);
				assert.equal((await read())[0].payable, false);
				await db.execute(
					sql`UPDATE orders SET recipient_full_name = 'Изменено' WHERE id = ${order.id}`,
				);
				assert.equal((await read())[0].status, "review");
				await changeDocumentPublication(
					payload,
					staff.id,
					order.id,
					correction.fileId,
					"revoke",
				);
				assert.equal((await href()).status, 404);
				assert.deepEqual(
					(await read()).map((file) => file.status),
					["history"],
				);
				await db.execute(
					sql`UPDATE orders SET user_id = ${other.id} WHERE id = ${order.id}`,
				);
				assert.deepEqual(await listOrderDocuments(db, other.id, order.id), []);
				await db.execute(
					sql`UPDATE orders SET user_id = ${buyer.id} WHERE id = ${order.id}`,
				);
				assert.deepEqual(await read(), []);
			} finally {
				waiting.resolve();
				await delayed.catch(() => {});
				await db.execute(
					sql`DELETE FROM notifications WHERE user_id IN (${buyer.id}, ${other.id})`,
				);
				await db.execute(
					sql`DELETE FROM users WHERE id IN (${buyer.id}, ${other.id})`,
				);
			}
		},
	);

	await t.test(
		"закрывающие документы, сбой уведомления, пагинация и перенос старого счёта",
		async () => {
			const [buyer] = await rows<{ id: number }>(
				db,
				sql`
			INSERT INTO users (name, email) VALUES ('Тест', ${`${fixture}-closing@example.com`}) RETURNING id
		`,
			);
			const { order } = await createInvoice();
			const mediaDir = await mkdtemp(join(tmpdir(), "polet-legacy-test-"));
			const filename = `Старый счёт ${fixture}.pdf`;
			const [media] = await rows<{ id: number }>(
				db,
				sql`
			INSERT INTO media (filename, mime_type, filesize, sizes_thumbnail_filename)
			VALUES (${filename}, 'application/pdf', ${invoicePdf().length}, ${`copy-${filename}`}) RETURNING id
		`,
			);
			try {
				await db.execute(sql`UPDATE orders SET user_id = ${buyer.id}, payment_invoice_file_id = ${media.id}
				WHERE id = ${order.id}`);
				await writeFile(join(mediaDir, filename), invoicePdf());
				assert.deepEqual(await importLegacyDocuments(db, mediaDir), {
					imported: 1,
					pending: 0,
				});
				assert.deepEqual(await importLegacyDocuments(db, mediaDir), {
					imported: 0,
					pending: 0,
				});
				const [legacy] = (await listOrderDocuments(db, buyer.id, order.id))[0]
					.documents;
				assert.equal(legacy.status, "legacy");
				assert.equal(legacy.version, null);
				assert.equal(legacy.publishedAt, null);
				assert.equal(
					(
						await customerDocumentResponse(
							db,
							buyer.id,
							order.id,
							legacy.id,
							false,
						)
					).status,
					200,
				);
				const { docs } = await payload.find({
					collection: "media",
					overrideAccess: false,
					where: { id: { equals: media.id } },
				});
				assert.deepEqual(docs, []);
				const req = await createLocalReq({}, payload);
				const access = payload.collections.media.config.access.read;
				assert.equal(
					await access?.({
						req,
						data: { filename },
						isReadingStaticFile: true,
					}),
					false,
				);
				assert.equal(
					await access?.({
						req,
						data: { filename: `copy-${filename}` },
						isReadingStaticFile: true,
					}),
					false,
				);
				assert.equal(
					await access?.({
						req,
						data: { filename: "catalog-photo.webp" },
						isReadingStaticFile: true,
					}),
					true,
				);
				const form = (title: string, replaces?: string) => {
					const id = randomUUID();
					const fields = new FormData();
					fields.set("uploadId", id);
					fields.set("kind", "act");
					fields.set("title", title);
					fields.set("file", pdf());
					if (replaces) fields.set("replaces", replaces);
					return { id, fields };
				};
				const attachAct = async (title: string, replaces?: string) => {
					const { id, fields } = form(title, replaces);
					await uploadClosingDocument(payload, staff.id, order.id, fields);
					return id;
				};
				const a = await attachAct("Акт приёма");
				assert.equal(
					(await customerDocumentResponse(db, buyer.id, order.id, a, false))
						.status,
					404,
				);
				for (let n = 0; n < 13; n++) {
					const id = n === 0 ? a : await attachAct(`Акт ${n}`);
					await changeDocumentPublication(
						payload,
						staff.id,
						order.id,
						id,
						"publish",
					);
				}
				const a2 = await attachAct("Уточнённый акт", a);
				const readPending = async (id: string) => {
					const [record] = await rows<{ notify_pending: boolean }>(
						db,
						sql`SELECT notify_pending FROM order_invoices WHERE id = ${id}`,
					);
					return record.notify_pending;
				};
				const count = () =>
					rows(
						db,
						sql`SELECT id FROM notifications WHERE user_id = ${buyer.id}`,
					);
				await db.execute(sql`
				CREATE FUNCTION test_documents_pause_notifications() RETURNS trigger LANGUAGE plpgsql AS $$
				BEGIN RAISE EXCEPTION 'test notification queue unavailable'; END $$;
				CREATE TRIGGER test_documents_pause_notifications BEFORE INSERT ON notifications
					FOR EACH ROW WHEN (NEW.title = 'Новый документ по заказу')
					EXECUTE FUNCTION test_documents_pause_notifications();
			`);
				try {
					await changeDocumentPublication(
						payload,
						staff.id,
						order.id,
						a2,
						"publish",
					);
					assert.equal((await count()).length, 13);
					assert.equal(await readPending(a2), true);
					assert.equal(
						(await customerDocumentResponse(db, buyer.id, order.id, a2, false))
							.status,
						200,
					);
				} finally {
					await db.execute(sql`DROP TRIGGER test_documents_pause_notifications ON notifications;
					DROP FUNCTION test_documents_pause_notifications();`);
				}
				await Promise.all([
					notifyDocumentPublications(db),
					notifyDocumentPublications(db),
				]);
				await changeDocumentPublication(
					payload,
					staff.id,
					order.id,
					a2,
					"publish",
				);
				assert.equal(await readPending(a2), false);
				assert.equal((await count()).length, 14);
				const listing = await listCustomerDocuments(db, buyer.id, {
					type: "act",
					orderNumber: "invoice-",
					page: 1,
				});
				assert.equal(listing.pages, 2);
				assert.equal(listing.groups.length, 12);
				assert.deepEqual(
					listing.groups[0].documents.map((file) => file.id),
					[a2, a],
				);
				assert.equal(
					(
						await listCustomerDocuments(db, buyer.id, {
							type: "act",
							orderNumber: "",
							page: 2,
						})
					).groups.length,
					1,
				);
				assert.equal(
					(
						await listCustomerDocuments(db, buyer.id, {
							type: "act",
							orderNumber: "missing",
							page: 1,
						})
					).groups.length,
					0,
				);
				await changeDocumentPublication(
					payload,
					staff.id,
					order.id,
					a2,
					"revoke",
				);
				assert.equal(
					(await customerDocumentResponse(db, buyer.id, order.id, a2, false))
						.status,
					404,
				);
				assert.equal(
					(await listOrderDocuments(db, buyer.id, order.id))
						.flatMap((group) => group.documents)
						.find((file) => file.id === a)?.status,
					"history",
				);
				assert.equal(
					(
						await rows<{ payment_status: string }>(
							db,
							sql`SELECT payment_status FROM orders WHERE id = ${order.id}`,
						)
					)[0].payment_status,
					"failed",
				);
				await changeDocumentPublication(
					payload,
					staff.id,
					order.id,
					legacy.id,
					"revoke",
				);
				assert.equal(
					(
						await customerDocumentResponse(
							db,
							buyer.id,
							order.id,
							legacy.id,
							false,
						)
					).status,
					404,
				);
			} finally {
				await db.execute(
					sql`DELETE FROM notifications WHERE user_id = ${buyer.id}`,
				);
				await db.execute(sql`DELETE FROM orders WHERE id = ${order.id}`);
				await db.execute(sql`DELETE FROM users WHERE id = ${buyer.id}`);
				await db.execute(sql`DELETE FROM media WHERE id = ${media.id}`);
				await db.execute(
					sql`DELETE FROM order_private_media WHERE media_id = ${media.id}`,
				);
				await rm(mediaDir, { recursive: true, force: true });
			}
		},
	);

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
			await db.execute(sql`
				UPDATE order_invoice_attempts
				SET imap_attempts = 3, imap_error = 'Яндекс не подтвердил сохранение копии в «Отправленных».',
					sent_at = '2026-10-25T09:00:00Z'
				WHERE id = ${entry.id}
			`);
			await archiveInvoice(
				payload,
				staff.id,
				order.id,
				entry.id,
				false,
				async (login, messageId, copied, authorize, sentAt) => {
					assert.equal(login.email, sender);
					assert.equal(messageId, entry.message_id);
					assert.deepEqual(copied, raw);
					assert.equal(sentAt?.toISOString(), "2026-10-25T09:00:00.000Z");
					await authorize();
					return true;
				},
				true,
			);
			assert.equal(sent, 1);
			assert.equal(
				(await listInvoices(db, order.id, actor)).files[0].attempts[0]
					.imap_status,
				"saved",
			);
			const [saved] = await rows<{
				imap_attempts: number;
				raw_message: Buffer | null;
			}>(
				db,
				sql`SELECT imap_attempts, raw_message FROM order_invoice_attempts WHERE id = ${entry.id}`,
			);
			assert.deepEqual(saved, { imap_attempts: 4, raw_message: null });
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
