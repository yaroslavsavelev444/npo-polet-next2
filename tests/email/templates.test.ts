import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import type { BasePayload } from "payload";
import type { Order } from "../../payload-types.ts";
import {
	buildInvoiceMessage,
	buildMailboxTest,
} from "../../src/modules/order-invoices/server/messages.ts";
import { buildMessage } from "../../src/modules/order-invoices/server/transport.ts";
import { emailService } from "../../src/services/email/EmailService.ts";
import {
	payloadResetText,
	renderAdminReset,
	renderCustomerReset,
} from "../../src/services/email/templates/auth/payload-reset.template.ts";
import { renderOrderInvoice } from "../../src/services/email/templates/orders/order-invoice.template.ts";
import { emailTemplates as t } from "../../src/services/email/templates/registry.ts";
import type {
	EmailTemplate,
	RenderedEmail,
} from "../../src/services/email/types.ts";
import { notifyNewOrder } from "../../src/services/notifications/notifyNewOrder.ts";
import { notifyOrderCancelled } from "../../src/services/notifications/notifyOrderStatusChanged.ts";
import {
	admin,
	alert,
	at,
	chat,
	contact,
	digest,
	examples,
	invoice,
	order,
	site,
	variants,
} from "./examples.ts";

process.env.NEXT_PUBLIC_APP_URL = site;
process.env.ADMIN_HOSTNAME = "admin.example";
const messages = examples();
Object.assign(process.env, {
	SMTP_HOST: "localhost",
	SMTP_USER: "test",
	SMTP_PASSWORD: "test",
	EMAIL_FROM_ADDRESS: "test@example.com",
	EMAIL_ENABLED: "false",
});

test("01–37 и дополнительные варианты используют живой текст и локальную графику", async () => {
	assert.equal(messages.length, 37);
	const withoutAction = [1, 2, 3, 4, 9, 17, 37];
	for (const [i, item] of [...messages, ...variants()].entries()) {
		const { html, subject, text } = item;
		assert.ok(subject && text && Buffer.byteLength(html) < 90000);
		assert.match(html, /<div style="display:none;[^>]+>[^<]+<\/div>/);
		assert.match(html, /<h1 /);
		assert.match(html, /\[if mso\]/);
		assert.doesNotMatch(
			html,
			/<(?:script|svg|iframe)|display:\s*(?:flex|grid)|data:image|file:\/\//i,
		);
		const images = Array.from(html.matchAll(/src="([^"]+)"/g));
		assert.equal(images.length, 2);
		for (const [, url] of images) {
			assert.match(
				url,
				/^https:\/\/shop\.example\/email\/v1\/[a-z-]+\.(png|jpg)$/,
			);
			assert.ok(existsSync("public" + new URL(url).pathname));
		}
		if (i >= 37) continue;
		assert.equal(
			html.includes('class="action"'),
			!withoutAction.includes(i + 1),
			subject,
		);
		for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
			if (href.startsWith("tel:") || href.startsWith("mailto:")) continue;
			assert.ok(text.includes(href.replaceAll("&amp;", "&")), href);
		}
		if (i !== 16) {
			const raw = await buildMessage({
				...item,
				from: "noreply@example.com",
				to: contact.email,
			});
			assert.doesNotMatch(
				raw.toString(),
				/Content-Disposition: attachment|Content-ID:/i,
			);
		}
	}
});

test("коды, доверие и токены не теряются, адреса ограничены назначением", () => {
	const code = t.otp.render({
		purpose: "login_2fa",
		code: "012345",
		expiresInMinutes: 7,
	});
	assert.match(code.html, />012345<\/div>/);
	assert.match(code.text, /012345\nКод действует 7 минут/);
	assert.match(messages[7].text, /отзовите доверие/i);
	assert.doesNotMatch(messages[6].text, /отзовите доверие/i);
	const resetUrl = site + "/auth/password-reset?token=abc%2B1&return=%2F";
	const result = t.passwordReset.render({ resetUrl, expiresInMinutes: 27 });
	assert.ok(result.html.includes(resetUrl.replace("&", "&amp;")));
	assert.ok(result.text.includes(resetUrl));
	assert.match(result.html, /27 минут/);
	for (const url of [
		"javascript:alert(1)",
		admin + "/reset/a",
		"https://untrusted.example/auth/password-reset",
		site + "/admin/reset/a",
	]) {
		const bad = t.passwordReset.render({ resetUrl: url, expiresInMinutes: 1 });
		assert.ok(!bad.html.includes("href=") && !bad.text.includes(url));
	}
	for (const render of [renderAdminReset, renderCustomerReset]) {
		const token = "b".repeat(40);
		const mail = render(token);
		assert.equal(payloadResetText(mail.html), mail.text);
		assert.equal(payloadResetText("<div>" + mail.html + "</div>"), undefined);
		assert.ok(mail.text.includes(token));
		assert.ok(!mail.html.match(/<img[^>]*b{40}/));
	}
});

test("ввод экранируется один раз, переводы строк сохраняются", () => {
	const value = '<Иван & "Олег">' + "\r\nВторая строка";
	const msg = t.contactRequestAdmin.render({
		...contact,
		topic: "general",
		name: value,
		message: value,
	});
	assert.match(
		msg.html,
		/&lt;Иван &amp; &quot;Олег&quot;&gt;<br>Вторая строка/,
	);
	assert.doesNotMatch(msg.html, /&amp;lt;|<Иван/);
	assert.ok(msg.text.includes(value));
	assert.doesNotMatch(msg.subject, /[\n\r]/);
	assert.ok(msg.html.includes("mailto:alexey@example.com"));
	assert.ok(msg.html.includes("tel:+79000000000"));
});

test("сумма, способ получения, разные телефоны и трек-номер", () => {
	const adminOrder = t.orderCreatedAdmin.render({
		...order,
		adminUrl: admin + "/collections/orders/1",
		contactPhone: "+71111111111",
		contactOwnerLabel: "Заказчик",
		recipientPhone: "+72222222222",
		paymentMethodLabel: "По счёту",
	});
	for (const part of [adminOrder.html, adminOrder.text]) {
		assert.match(part, /заказчик/);
		assert.match(part, /71111111111/);
		assert.match(part, /72222222222/);
		assert.match(part, /Пункт выдачи СДЭК/);
		assert.match(part, /Товары после скидок/);
		assert.match(part, /24\s800 ₽/);
		assert.match(part, /590 ₽/);
	}
	const pickup = t.orderCreatedUser.render({
		...order,
		shipping: undefined,
		deliveryMethodLabel: "Самовывоз",
	});
	assert.match(pickup.text, /Сумма заказа/);
	assert.doesNotMatch(pickup.html, /Доставка|СДЭК/);
	const processing = t.orderStatusChanged.render({
		...order,
		status: "processing",
		selfPickup: true,
	});
	assert.doesNotMatch(processing.text, /доставк|перевозчик|Трек/i);
	assert.match(messages[12].text, /Трек-номер: 1248 3760 1592/);
	assert.doesNotMatch(
		t.orderStatusChanged.render({ ...order, status: "shipped" }).html,
		/Трек-номер/,
	);
});

test("обе отмены не раскрывают внутреннюю заметку ни в одной части письма", async (ctx) => {
	const captured: RenderedEmail[] = [];
	ctx.mock.method(
		emailService,
		"send",
		async <T>(template: EmailTemplate<T>, data: T) => {
			captured.push(template.render(data));
		},
	);
	for (const actor of ["customer", "admin"] as const) {
		await notifyOrderCancelled(
			{
				orderNumber: order.orderNumber,
				recipient: { fullName: "Анна", email: contact.email },
				internalNotes: "PRIVATE_NOTE",
			} as Order,
			actor,
		);
	}
	assert.equal(captured.length, 2);
	assert.doesNotMatch(
		JSON.stringify(captured),
		/PRIVATE_NOTE|Причина отмены|class="step"/,
	);
	assert.match(captured[0].text, /по вашей просьбе/);
	assert.match(captured[1].text, /менеджер отменил/);
});

test("конфиденциальность чата и сведения мониторинга", () => {
	const record = { ...chat, message: "PRIVATE_CHAT", waitingMinutes: 23 };
	for (const kind of ["new", "overdue"] as const) {
		const mail = t.supportStaffAlert.render({ ...record, kind });
		assert.doesNotMatch(JSON.stringify(mail), /PRIVATE_CHAT/);
		if (kind === "overdue") assert.match(mail.text, /23 минуты/);
	}
	const msg = t.errorAlert.render({
		...alert,
		severity: "warning",
		frames: ["frame1"],
		causes: ["cause1"],
		adminUrl: undefined,
		stats: {
			...alert.stats,
			degraded: true,
			budgetExhausted: true,
			budgetSuppressed: 23,
		},
	});
	for (const part of [msg.html, msg.text]) {
		assert.match(part, /Предупреждение/);
		assert.match(part, /резкий рост/);
		assert.match(part, /frame1/);
		assert.match(part, /cause1/);
		assert.match(part, /Redis был недоступен/);
		assert.match(part, /лимит подавил ещё 23/);
		assert.match(part, /лимит писем исчерпан/);
		assert.doesNotMatch(part, /Открыть запись/);
	}
	assert.match(
		t.errorDigest.render({ ...digest, failedJobs: null }).text,
		/Redis недоступен/,
	);
	assert.match(messages[35].text, /Сутки без ошибок/);
	assert.match(messages[34].text, /Удалено старых записей: 12/);
});

test("итоговый MIME персонального ящика и счёта, без сети", async () => {
	const email = invoice.senderEmail;
	const probe = (await buildMailboxTest(email)).toString();
	assert.ok(probe.includes("From: " + email) && probe.includes("To: " + email));
	assert.doesNotMatch(probe, /Content-Disposition: attachment/);
	const file = {
		name: "Счёт.xlsx",
		content: Buffer.from([1, 0, 254, 5, 4, 3, 2, 1]),
		mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	};
	const content = await buildInvoiceMessage({
		...invoice,
		recipient: contact.email,
		messageId: "<test@example.com>",
		file,
	});
	const raw = content.raw.toString();
	for (const mail of [raw, probe]) {
		assert.match(mail, /Content-Type: multipart\/alternative/);
		assert.match(mail, /Content-Type: text\/plain/);
		assert.match(mail, /Content-Type: text\/html/);
		assert.doesNotMatch(mail, /^Reply-To:/im);
	}
	assert.equal(raw.match(/Content-Disposition: attachment/g)?.length, 1);
	assert.ok(raw.includes(encodeURIComponent(file.name)));
	assert.ok(raw.includes(file.mime));
	assert.ok(raw.includes(file.content.toString("base64")));
	assert.ok(raw.includes("<" + email + ">"));
	assert.match(raw, /Message-ID: <test@example.com>/i);
	const body = renderOrderInvoice({
		...invoice,
		fileName: file.name,
		comment: "",
	});
	assert.ok(body.html.includes(file.name) && body.text.includes(file.name));
	assert.doesNotMatch(body.html, /border-left:3px|download|https:[^"]+xlsx/);
});

test("Новый заказ содержит данные для покупателя и менеджера без внутренних заметок", async (ctx) => {
	const captured = new Map<string, RenderedEmail>();
	ctx.mock.method(
		emailService,
		"send",
		async <T>(template: EmailTemplate<T>, data: T) => {
			captured.set(template.id, template.render(data));
		},
	);
	const payload = {
		find: async () => ({ docs: [{ email: "manager@example.com" }] }),
	} as unknown as BasePayload;
	await notifyNewOrder(
		{
			id: 42,
			orderNumber: order.orderNumber,
			items: [],
			recipient: {
				email: contact.email,
				fullName: contact.name,
				phone: "79000000000",
			},
			contact: { customerPhone: "79000000001", preferred: "customer" },
			delivery: { method: "pickup_point" },
			payment: { method: "invoice" },
			pricing: { subtotal: 24800, total: 24800 },
			internalNotes: "PRIVATE_NOTE",
			status: "pending",
			createdAt: at,
			updatedAt: at,
		},
		payload,
	);
	assert.equal(captured.size, 2);
	for (const mail of captured.values()) {
		for (const part of [mail.html, mail.text]) {
			assert.match(part, /Доставка в ПВЗ/);
			assert.match(part, /24\s800 ₽/);
			assert.doesNotMatch(part, /PRIVATE_NOTE/);
		}
	}
	const buyer = captured.get("order-created-user");
	const manager = captured.get("order-created-admin");
	assert.ok(buyer && manager);
	assert.ok(manager.text.includes(admin + "/collections/orders/42"));
	assert.match(manager.text, /79000000001/);
	assert.match(manager.text, /79000000000/);
	assert.doesNotMatch(buyer.html, /79000000001|admin.example/);
});

test("СДЭК в обеих ветках нового заказа без повторного сложения и передачи закрытых полей", async (ctx) => {
	const captured = new Map<string, RenderedEmail>();
	ctx.mock.method(
		emailService,
		"send",
		async <T>(template: EmailTemplate<T>, data: T) => {
			captured.set(template.id, template.render(data));
		},
	);
	const payload = {
		find: async () => ({ docs: [{ email: "manager@example.com" }] }),
	} as unknown as BasePayload;
	await notifyNewOrder(
		{
			id: 42,
			orderNumber: order.orderNumber,
			items: [],
			recipient: {
				email: contact.email,
				fullName: contact.name,
				phone: "79000000000",
			},
			contact: { customerPhone: "79000000001", preferred: "customer" },
			delivery: { method: "pickup_point" },
			payment: { method: "invoice" },
			pricing: { total: 24800 },
			cdek: {
				goods: 24800,
				confirmed: null,
				invoice: true,
				price: { amount: 590, name: "Тариф", term: "3 дня" },
			},
			cdekPrivate: "PRIVATE_CDEK",
		} as unknown as Order,
		payload,
	);
	assert.equal(captured.size, 2);
	for (const mail of captured.values()) {
		for (const part of [mail.html, mail.text]) {
			assert.match(part, /СДЭК.*предварительно.*590 ₽.*в счёте.*3 дня/);
			assert.match(part, /24\s800 ₽/);
			assert.doesNotMatch(part, /25\s390|PRIVATE_CDEK/);
		}
	}
	const buyer = captured.get("order-created-user");
	const manager = captured.get("order-created-admin");
	assert.ok(buyer && manager);
	assert.ok(manager.text.includes(admin + "/collections/orders/42"));
	assert.match(manager.text, /79000000001/);
	assert.match(manager.text, /79000000000/);
	assert.doesNotMatch(buyer.html, /79000000001|admin.example/);
});
