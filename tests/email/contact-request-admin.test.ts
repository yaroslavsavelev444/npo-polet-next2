import assert from "node:assert/strict";
import { test } from "node:test";
import { contactRequestAdminEmailTemplate } from "../../src/services/email/templates/contact/contact-request-admin.template.ts";
import { adminUrl } from "../../src/services/notifications/admin-url.ts";

process.env.NEXT_PUBLIC_APP_URL = "https://shop.example";
process.env.ADMIN_HOSTNAME = "admin.example";
const baseData = {
	name: "Иван",
	consentAcceptedAt: "2026-12-07T08:30:00Z",
	consentUrl: "https://shop.example/consents/personal-data",
	adminUrl: "https://admin.example/admin/collections/contact-requests/123",
};

test("письмо о 3D-печати передаёт поля и ссылку на карточку в двух версиях", () => {
	const { html, text } = contactRequestAdminEmailTemplate.render({
		...baseData,
		topic: "print3d",
		print: {
			quantity: 24,
			deadline: "До 20 декабря <утро>",
			hasAttachment: true,
		},
	});
	assert.match(text, /Тираж: 24 шт\./);
	assert.match(text, /Желаемый срок: До 20 декабря <утро>/);
	assert.match(text, /Вложение: Доступно в карточке заявки/);
	assert.match(html, /До 20 декабря &lt;утро&gt;/);
	assert.ok(html.includes(`href="${baseData.adminUrl}"`));
	assert.ok(!text.includes("/print-attachment"));
});

test("общие обращения обходятся без строк о 3D-печати, консультация обозначает отсутствие файла", () => {
	const general = contactRequestAdminEmailTemplate.render({
		...baseData,
		topic: "general",
	});
	assert.doesNotMatch(general.text, /Тираж|Желаемый срок|Вложение/);
	const print = contactRequestAdminEmailTemplate.render({
		...baseData,
		topic: "print3d",
		print: { hasAttachment: false },
	});
	assert.match(print.text, /Вложение: Без файла/);
	assert.doesNotMatch(print.text, /Тираж|Желаемый срок/);
});

test("ссылки в CMS используют настроенный хост админки или адрес витрины", (t) => {
	const path = "/admin/collections/contact-requests/123";
	const previous = process.env.ADMIN_HOSTNAME;
	t.after(() => {
		if (previous === undefined) delete process.env.ADMIN_HOSTNAME;
		else process.env.ADMIN_HOSTNAME = previous;
	});
	delete process.env.ADMIN_HOSTNAME;
	assert.equal(
		adminUrl(path, "https://shop.example/"),
		`https://shop.example${path}`,
	);
	process.env.ADMIN_HOSTNAME = "admin.example";
	assert.equal(
		adminUrl(path, "https://shop.example"),
		`https://admin.example${path}`,
	);
});
