import { renderAdminReset } from "../../src/services/email/templates/auth/payload-reset.template.ts";
import { renderMailboxTest } from "../../src/services/email/templates/orders/mailbox-test.template.ts";
import { renderOrderInvoice } from "../../src/services/email/templates/orders/order-invoice.template.ts";
import { emailTemplates as t } from "../../src/services/email/templates/registry.ts";
import type { SafeAlert } from "../../src/services/observability/types.ts";

export const site = "https://shop.example";
export const admin = "https://admin.example/admin";
export const at = "2026-12-18T11:32:00Z";
const orderNumber = "ORD-2026-001284";
export const order = {
	recipientName: "Алексей",
	orderNumber,
	orderUrl: `${site}/orders/${orderNumber}`,
	itemsCount: 3,
	total: 24800,
	deliveryMethodLabel: "Пункт выдачи СДЭК",
	shipping: "590 ₽",
};
export const invoice = {
	orderNumber,
	fileName: "Счёт № 1284.pdf",
	senderName: "Анна Волкова",
	senderEmail: "anna@example.com",
	comment:
		"Пожалуйста, проверьте реквизиты перед оплатой.\nЕсли нужно что-то исправить, ответьте на это письмо.",
};
export const contact = {
	name: "Алексей Орлов",
	phone: "+7 (900) 000-00-00",
	email: "alexey@example.com",
	adminUrl: `${admin}/collections/contact-requests/123`,
	consentUrl: `${site}/consents/personal-data`,
	consentAcceptedAt: at,
};
export const alert: SafeAlert = {
	errorId: "a32b390f",
	fingerprint: "8a6c3571",
	severity: "error",
	at,
	processName: "web",
	environment: "production",
	hostname: "web-01",
	source: "http",
	http: { method: "GET", route: "/api/catalog/products", status: 503 },
	errorName: "TimeoutError",
	message: "Превышено время ожидания.",
	frames: [],
	causes: [],
	adminUrl: `${admin}/collections/error-events/17`,
	stats: {
		trigger: "burst",
		firstSeen: "2026-12-18T11:27:00Z",
		lastSeen: at,
		occurrences: 18,
		suppressed: 0,
		sendCount: 1,
		budgetExhausted: false,
		budgetSuppressed: 0,
		degraded: false,
	},
};
export const digest = {
	environment: "production",
	from: "2026-12-17T06:00:00Z",
	to: "2026-12-18T06:00:00Z",
	totals: { fatal: 0, error: 0, warning: 0 },
	topGroups: [],
	groupsTotal: 0,
	failedJobs: {},
	retentionDays: 30,
	purged: 0,
	adminUrl: `${admin}/collections/error-events`,
};
const feedback = [
	[
		"bug",
		"Не открывается корзина",
		"После добавления товара нажимаю на корзину,\nно страница остаётся пустой. Использую Safari.",
	],
	[
		"improvement",
		"Повтор заказа",
		"Хочется оформлять повторный заказ из истории покупок, чтобы заново не искать каждую позицию.",
	],
	[
		"question",
		"Документы для бухгалтерии",
		"Подскажите, где можно скачать закрывающие документы по заказу?",
	],
	[
		"order_issue",
		"Неверный пункт выдачи",
		"В заказе указан другой пункт выдачи. Можно ли поменять его до отправки?",
	],
	[
		"account_issue",
		"Не приходит код",
		"Пробую войти в личный кабинет. Код не приходит уже 15 минут, в папке со спамом его тоже нет.",
	],
	[
		"other",
		"Участие в выставке",
		"Подскажите, с кем можно обсудить приглашение вашей компании на выставку?",
	],
];
export const chat = {
	customerName: contact.name,
	topic: "Доставка заказа",
	conversationId: 842,
	consoleUrl: `${admin}/support?c=842`,
};
const review = {
	userName: "Алексей",
	productTitle: "Транспортировочный кейс",
	productUrl: `${site}/category/cases/products/case`,
};
const supportUrl = `${site}/contacts`;
const session = {
	userName: "Алексей",
	deviceLabel: "Safari на macOS",
	ip: "192.0.2.18",
	loginAt: new Date(at),
	sessionsUrl: `${site}/profile?tab=sessions`,
};
const worker = {
	...alert,
	source: "job",
	processName: "worker",
	http: undefined,
} as const;
const fatal: SafeAlert = {
	...worker,
	severity: "fatal",
	errorName: "RuntimeError",
	message: "Процесс завершился с ошибкой.",
	job: { name: "catalog-sync", attempt: "1" },
	hostname: "worker-01",
	errorId: "f25ac781",
	fingerprint: "e94d25ba",
	stats: { ...alert.stats, trigger: "new", firstSeen: at, occurrences: 1 },
};
const warning: SafeAlert = {
	...worker,
	severity: "warning",
	errorName: "SlowJob",
	message: "Задача выполнялась дольше обычного.",
	job: { name: "export" },
	hostname: "worker-02",
	errorId: "a341def9",
	fingerprint: "12f28bba",
	stats: {
		...alert.stats,
		trigger: "cooldown-expired",
		firstSeen: "2026-12-18T11:02:00Z",
		occurrences: 4,
		sendCount: 2,
	},
};

export function examples() {
	return [
		...(
			["email_verify", "login_2fa", "link_oauth", "account_delete"] as const
		).map((purpose, i) =>
			t.otp.render({
				purpose,
				code: ["482196", "725804", "619250", "683291"][i],
				expiresInMinutes: 10,
			}),
		),
		t.passwordReset.render({
			resetUrl: `${site}/auth/password-reset?token=demo-only`,
			expiresInMinutes: 60,
		}),
		t.passwordChanged.render({
			userName: "Алексей",
			changedAt: new Date(at),
			supportUrl,
		}),
		...[false, true].map((deviceRemembered) =>
			t.newSessionLogin.render({ ...session, deviceRemembered }),
		),
		t.accountLocked.render({
			userName: "Алексей",
			lockedUntil: new Date("2026-12-18T11:47:00Z"),
		}),
		t.orderCreatedUser.render(order),
		...(["confirmed", "processing", "shipped", "delivered"] as const).map(
			(status) =>
				t.orderStatusChanged.render({
					...order,
					status,
					trackingNumber: status === "shipped" ? "1248 3760 1592" : null,
				}),
		),
		...(["customer", "admin"] as const).map((initiatedBy) =>
			t.orderCancelled.render({
				recipientName: order.recipientName,
				orderNumber,
				initiatedBy,
				supportUrl,
			}),
		),
		renderOrderInvoice(invoice),
		t.reviewStatusChanged.render({ ...review, status: "approved" }),
		t.reviewStatusChanged.render({
			...review,
			status: "rejected",
			rejectionReason: "В тексте указан личный номер телефона.",
		}),
		t.orderCreatedAdmin.render({
			...order,
			recipientName: contact.name,
			contactPhone: contact.phone,
			contactOwnerLabel: "Получатель",
			paymentMethodLabel: "По счёту",
			adminUrl: `${admin}/collections/orders/1284`,
		}),
		t.contactRequestAdmin.render({
			...contact,
			topic: "general",
			message:
				"Добрый день! Можно забрать заказ со склада\nв пятницу после 16:00?",
		}),
		t.contactRequestAdmin.render({
			...contact,
			topic: "print3d",
			print: { quantity: 50, deadline: "25 декабря 2026", hasAttachment: true },
			message:
				"Нужно напечатать 50 корпусов из чёрного пластика.\nМодель прикрепил к заявке.",
		}),
		t.contactRequestAdmin.render({
			...contact,
			topic: "product",
			product: {
				title: review.productTitle,
				url: review.productUrl,
				quantity: 12,
			},
			message: "Подскажите, когда ожидается следующая поставка?",
		}),
		...feedback.map(([feedbackType, title, description]) =>
			t.feedbackCreatedAdmin.render({
				feedbackType,
				title,
				description,
				userEmail: contact.email,
				adminUrl: `${admin}/collections/feedbacks/42`,
			}),
		),
		t.supportStaffAlert.render({ ...chat, kind: "new" }),
		t.supportStaffAlert.render({
			...chat,
			kind: "overdue",
			waitingMinutes: 15,
		}),
		...[fatal, alert, warning].map((a) => t.errorAlert.render(a)),
		t.errorDigest.render({
			...digest,
			totals: { fatal: 0, error: 8, warning: 4 },
			groupsTotal: 2,
			failedJobs: { export: 1 },
			purged: 12,
			topGroups: [alert, warning].map(
				({ errorName, message, fingerprint, severity }, i) => ({
					errorName,
					message,
					fingerprint,
					severity,
					count: i ? 4 : 8,
					lastAt: "2026-12-18T05:32:00Z",
				}),
			),
		}),
		t.errorDigest.render(digest),
		renderMailboxTest(),
	];
}
export function variants() {
	const long = "А".repeat(300);
	return [
		renderAdminReset("a".repeat(40)),
		t.otp.render({ purpose: "login_2fa", code: "012345", expiresInMinutes: 5 }),
		t.orderCreatedUser.render({
			...order,
			deliveryMethodLabel: "Самовывоз",
			shipping: undefined,
		}),
		t.orderStatusChanged.render({
			...order,
			selfPickup: true,
			status: "processing",
		}),
		t.orderStatusChanged.render({
			...order,
			status: "shipped",
			orderNumber: long,
		}),
		renderOrderInvoice({
			...invoice,
			senderName: long,
			fileName: `${long}.xlsx`,
			comment: "",
		}),
		t.feedbackCreatedAdmin.render({
			feedbackType: "other",
			title: long,
			description: long,
			userEmail: `${long}@example.com`,
			adminUrl: `${admin}/collections/feedbacks/52`,
		}),
		t.errorDigest.render({ ...digest, failedJobs: null }),
		t.errorAlert.render({
			...alert,
			frames: [long, long],
			causes: [long],
			errorId: long,
			adminUrl: undefined,
		}),
		t.contactRequestAdmin.render({
			...contact,
			topic: "general",
			email: undefined,
			phone: undefined,
		}),
	];
}
