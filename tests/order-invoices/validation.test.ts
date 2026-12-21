import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { utils, write } from "cfb";
import { overviewFields } from "../../src/modules/order-invoices/admin/overview.ts";
import {
	INVOICE_MAX_BYTES,
	INVOICE_TYPES,
} from "../../src/modules/order-invoices/constants.ts";
import {
	openPassword,
	sealPassword,
} from "../../src/modules/order-invoices/server/credentials.ts";
import { validateInvoice } from "../../src/modules/order-invoices/server/files.ts";
import {
	canMoveToPaymentPending,
	orderMailAddress,
} from "../../src/modules/order-invoices/server/policy.ts";
import {
	buildMessage,
	classifySmtp,
	ensureSentCopy,
} from "../../src/modules/order-invoices/server/transport.ts";
import { renderOrderInvoice } from "../../src/services/email/templates/orders/order-invoice.template.ts";
import { invoicePdf } from "./fixtures.ts";

function officeFile(ext: "xlsx" | "docx") {
	const zip = utils.cfb_new();
	utils.cfb_add(
		zip,
		"[Content_Types].xml",
		Buffer.from(
			`<Types><Override ContentType="${INVOICE_TYPES[ext]}.main+xml"/></Types>`,
		),
	);
	utils.cfb_add(
		zip,
		"_rels/.rels",
		Buffer.from(
			'<Relationships><Relationship Type="https://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"/></Relationships>',
		),
	);
	utils.cfb_add(
		zip,
		ext === "docx" ? "word/document.xml" : "xl/workbook.xml",
		Buffer.from(
			ext === "docx"
				? "<w:document xmlns:w='urn:word'></w:document>"
				: "<workbook xmlns='urn:spreadsheet'></workbook>",
		),
	);
	return new Uint8Array(write(zip, { fileType: "zip", type: "buffer" }));
}

test("принимает корректные PDF, XLS, DOCX и XLSX", async () => {
	const oldExcel = utils.cfb_new();
	utils.cfb_add(oldExcel, "Workbook", Buffer.from("0908040000060500", "hex"));
	const formats = {
		pdf: new Uint8Array(invoicePdf()),
		xls: new Uint8Array(write(oldExcel, { type: "buffer" })),
		docx: officeFile("docx"),
		xlsx: officeFile("xlsx"),
	};
	for (const ext of ["pdf", "xls", "docx", "xlsx"] as const) {
		const result = await validateInvoice(
			new File([formats[ext]], `Счёт.${ext}`, { type: INVOICE_TYPES[ext] }),
		);
		assert.deepEqual(new Uint8Array(result.content), formats[ext]);
		assert.equal(result.mime, INVOICE_TYPES[ext]);
	}
});

test("блокирует маскировку, подмену MIME и повреждённые или слишком большие файлы", async () => {
	const bytes = new Uint8Array(invoicePdf());
	await assert.rejects(
		() =>
			validateInvoice(
				new File([bytes], "file.xls", { type: INVOICE_TYPES.xls }),
			),
		/содержимое/,
	);
	await assert.rejects(
		() => validateInvoice(new File([bytes], "file.pdf", { type: "text/html" })),
		/Тип файла/,
	);
	await assert.rejects(
		() => validateInvoice(new File([bytes], "../file.pdf")),
		/имя/,
	);
	await assert.rejects(
		() => validateInvoice(new File(["%PDF-1.7\ntruncated"], "file.pdf")),
		/повреждён/,
	);
	await assert.rejects(
		() =>
			validateInvoice(
				new File([new Uint8Array(INVOICE_MAX_BYTES + 1)], "file.pdf"),
			),
		/10 МБ/,
	);
	const excel = officeFile("xlsx");
	await assert.rejects(
		() => validateInvoice(new File([excel], "file.docx")),
		/содержимое/,
	);
	await assert.rejects(
		() => validateInvoice(new File([excel.subarray(0, -20)], "file.xlsx")),
		/повреждён/,
	);
});

test("обзор скрывает пустые значения и сохраняет ноль и false", () => {
	assert.deepEqual(
		overviewFields([
			["Пусто", "  "],
			["Нет данных", null],
			["Стоимость", 0],
			["Включено", false],
		]),
		[
			{ label: "Стоимость", value: "0" },
			{ label: "Включено", value: "Нет" },
		],
	);
});

test("проверяет один адрес заказа и исключает адреса обезличенных заказов", () => {
	assert.equal(
		orderMailAddress(" Customer@EXAMPLE.COM "),
		"Customer@example.com",
	);
	assert.equal(orderMailAddress("buyer@example.com, person@example.com"), null);
	assert.equal(orderMailAddress("deleted-order-13@example.invalid"), null);
	assert.equal(orderMailAddress("e2e@example.test"), null);
});

test("пароль привязан к сотруднику и адресу, предыдущий ключ читается при ротации", () => {
	const previous = process.env.ORDER_INVOICE_MAIL_KEYS;
	try {
		const key = `old:${randomBytes(32).toString("base64")}`;
		process.env.ORDER_INVOICE_MAIL_KEYS = key;
		const encrypted = sealPassword(10, "staff@example.com", "app-password");
		process.env.ORDER_INVOICE_MAIL_KEYS = `new:${randomBytes(32).toString("base64")},${key}`;
		assert.equal(
			openPassword(10, "staff@example.com", encrypted),
			"app-password",
		);
		assert.throws(() => openPassword(11, "staff@example.com", encrypted));
		assert.throws(() => openPassword(10, "other@example.com", encrypted));
		assert.match(
			sealPassword(10, "staff@example.com", "app-password"),
			/^new:/,
		);
	} finally {
		if (previous === undefined) delete process.env.ORDER_INVOICE_MAIL_KEYS;
		else process.env.ORDER_INVOICE_MAIL_KEYS = previous;
	}
});

test("письмо формируется с исходным вложением и персональным отправителем", async () => {
	const sender = "employee@example.com";
	const result = renderOrderInvoice({
		fileName: "invoice.pdf",
		orderNumber: "ORD-2026-001",
		senderName: "Сотрудник",
		senderEmail: sender,
		comment: "<script>alert(1)</script>\nПроверьте счёт",
	});
	assert.match(result.html, /&lt;script&gt;/);
	assert.match(result.text, /Проверьте счёт/);
	const pdf = invoicePdf();
	const raw = (
		await buildMessage({
			...result,
			from: sender,
			to: "buyer@example.com",
			messageId: "<invoice.test@example.com>",
			attachments: [{ filename: "invoice.pdf", content: pdf }],
		})
	).toString();
	assert.match(raw, /From: employee@example.com\r?\n/);
	assert.match(raw, /Message-ID: <invoice.test@example.com>/i);
	assert.doesNotMatch(raw, /^Reply-To:/im);
	assert.match(raw, /Content-Type: text\/plain/);
	assert.match(raw, /Content-Type: text\/html/);
	assert.ok(raw.replace(/\r?\n/g, "").includes(pdf.toString("base64")));
});

test("неопределённый результат SMTP отличается от отказа", () => {
	assert.equal(
		classifySmtp({ code: "ETIMEDOUT", command: "DATA" }).status,
		"unknown",
	);
	assert.equal(
		classifySmtp({ code: "EAUTH", responseCode: 535 }).status,
		"failed",
	);
	for (const code of ["ETIMEDOUT", "ECONNECTION", "ESOCKET"]) {
		assert.equal(classifySmtp({ code, command: "CONN" }).status, "unknown");
	}
	assert.equal(
		classifySmtp({ code: "EENVELOPE", command: "RCPT TO", responseCode: 550 })
			.status,
		"failed",
	);
});

test("статус оплаты меняется только для подходящих неоплаченных заказов", () => {
	const order = {
		payment_method: "invoice",
		payment_status: "failed",
		payment_paid_at: null,
		status: "confirmed",
	};
	assert.equal(canMoveToPaymentPending(order), true);
	assert.equal(
		canMoveToPaymentPending({ ...order, payment_status: "paid" }),
		false,
	);
	assert.equal(
		canMoveToPaymentPending({ ...order, payment_status: "refunded" }),
		false,
	);
	assert.equal(
		canMoveToPaymentPending({ ...order, status: "cancelled" }),
		false,
	);
	assert.equal(
		canMoveToPaymentPending({ ...order, payment_method: "self_pickup_cash" }),
		false,
	);
});

test("при отказе поиска Яндекса копия сохраняется один раз с датой исходной отправки", async () => {
	const messageId = "<invoice.local@example.com>";
	const raw = Buffer.from("prepared MIME");
	const sentAt = new Date("2026-12-10T09:00:00Z");
	let appended = 0;
	let released = 0;
	const client = {
		mailbox: { exists: 20 },
		getMailboxLock: async () => ({
			path: "Sent",
			release: () => {
				released += 1;
			},
		}),
		search: async (query: unknown) => {
			assert.deepEqual(query, { header: { "message-id": messageId } });
			return false;
		},
		fetch: async function* (range: unknown) {
			assert.equal(range, "1:20");
			yield { seq: 1, uid: 1, envelope: { messageId: "<other@example.com>" } };
			if (appended)
				yield {
					seq: 1,
					uid: 1,
					envelope: { messageId: "invoice.local@example.com" },
				};
		},
		append: async (
			path: string,
			message: Buffer,
			flags?: string[],
			date?: Date,
		) => {
			assert.equal(path, "Sent");
			assert.equal(message, raw);
			assert.deepEqual(flags, ["\\Seen"]);
			assert.equal(date, sentAt);
			appended += 1;
			return { destination: path };
		},
	} as Parameters<typeof ensureSentCopy>[0];
	const check = async () => {
		assert.equal(appended, 0);
	};
	assert.equal(
		await ensureSentCopy(client, "Sent", messageId, null, check, sentAt),
		false,
	);
	assert.equal(
		await ensureSentCopy(client, "Sent", messageId, raw, check, sentAt),
		true,
	);
	assert.equal(
		await ensureSentCopy(client, "Sent", messageId, raw, check, sentAt),
		true,
	);
	assert.equal(appended, 1);
	assert.equal(released, 3);
});

test("ищет старый Message-ID по дате и сохраняет копию только после проверки", async () => {
	const messageId = "<invoice.old@example.com>";
	const sentAt = new Date("2026-10-25T09:00:00Z");
	const raw = Buffer.from("prepared MIME");
	let dateResult: number[] | false = [41];
	const client = {
		mailbox: { exists: 540 },
		getMailboxLock: async () => ({ path: "Sent", release() {} }),
		search: async (query: {
			header?: unknown;
			since?: Date;
			before?: Date;
		}) => {
			if (query.header) return [];
			assert.equal(query.since?.toISOString(), "2026-10-24T09:00:00.000Z");
			assert.equal(query.before?.toISOString(), "2026-10-27T09:00:00.000Z");
			return dateResult;
		},
		fetch: async function* (range: unknown) {
			if (typeof range === "string") {
				assert.equal(range, "341:540");
				yield {
					seq: 1,
					uid: 1,
					envelope: { messageId: "<recent@example.com>" },
				};
			} else {
				assert.deepEqual(range, [41]);
				yield { seq: 1, uid: 41, envelope: { messageId } };
			}
		},
		append: async () => assert.fail("Нельзя добавлять копию до проверки"),
	} as Parameters<typeof ensureSentCopy>[0];
	const authorize = async () => assert.fail("APPEND не требуется");
	assert.equal(
		await ensureSentCopy(client, "Sent", messageId, raw, authorize, sentAt),
		true,
	);
	dateResult = false;
	await assert.rejects(
		() => ensureSentCopy(client, "Sent", messageId, raw, authorize, sentAt),
		/Не удалось проверить старые письма/,
	);
});
