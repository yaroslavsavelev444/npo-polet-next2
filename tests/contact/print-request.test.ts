import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesPrintAttachmentFormat } from "../../src/modules/contact/lib/print-attachment.server.ts";
import {
	PRINT_ATTACHMENT_MAX_BYTES,
	validatePrintAttachment,
} from "../../src/modules/contact/lib/print-attachment.ts";
import { contactRequestSchema } from "../../src/modules/contact/schemas/contact-request.schema.ts";

const request = {
	topic: "print3d",
	name: "Иван",
	email: "ivan@example.com",
	phone: "",
	message: "Нужна консультация по печати детали",
	consent: true,
};

test("заявка на консультацию принимается без тиража и срока", () => {
	assert.ok(contactRequestSchema.safeParse(request).success);
	assert.ok(
		contactRequestSchema.safeParse({
			...request,
			printQuantity: "",
			printDeadline: "",
		}).success,
	);
});

test("параметры печати принимаются только для 3D-заявки и валидируются", () => {
	assert.deepEqual(
		contactRequestSchema.parse({
			...request,
			printQuantity: " 100000 ",
			printDeadline: " до 20 декабря ",
		}),
		{
			...request,
			printQuantity: "100000",
			printDeadline: "до 20 декабря",
		},
	);
	for (const printQuantity of ["0", "-1", "1.5", "1e2", "100001"]) {
		assert.equal(
			contactRequestSchema.safeParse({ ...request, printQuantity }).success,
			false,
			printQuantity,
		);
	}
	for (const printDeadline of ["д".repeat(101), "декабрь\nянварь"]) {
		assert.equal(
			contactRequestSchema.safeParse({ ...request, printDeadline }).success,
			false,
		);
	}
	assert.ok(
		contactRequestSchema.safeParse({ ...request, topic: "general" }).success,
	);
	assert.equal(
		contactRequestSchema.safeParse({
			...request,
			topic: "general",
			printQuantity: "1",
		}).success,
		false,
	);
});

test("вложение проверяется по имени, размеру и разрешённому расширению", () => {
	assert.equal(
		validatePrintAttachment({
			name: "Деталь.STEP",
			size: PRINT_ATTACHMENT_MAX_BYTES,
		}),
		undefined,
	);
	assert.match(
		validatePrintAttachment({
			name: "Эскиз.png",
			size: PRINT_ATTACHMENT_MAX_BYTES + 1,
		}) ?? "",
		/больше/,
	);
	assert.match(
		validatePrintAttachment({ name: "Чертёж.pdf", size: 0 }) ?? "",
		/пуст/,
	);
	assert.match(
		validatePrintAttachment({ name: "Чертёж.svg", size: 20 }) ?? "",
		/Выберите файл STL/,
	);
	assert.match(
		validatePrintAttachment({ name: "../Схема.pdf", size: 20 }) ?? "",
		/Переименуйте/,
	);
});

test("проверка содержимого принимает модели и эскизы и отклоняет файл с подменённым расширением", () => {
	const binaryStl = Buffer.alloc(134);
	binaryStl.write("solid header");
	binaryStl.writeUInt32LE(1, 80);
	const asciiStl = Buffer.from(
		"solid part\nfacet normal 0 0 1\nendfacet\nendsolid part\n",
	);
	const step = Buffer.from(
		"ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n",
	);
	const png = Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0yQAAAAASUVORK5CYII=",
		"base64",
	);
	assert.ok(matchesPrintAttachmentFormat("part.stl", binaryStl));
	assert.ok(matchesPrintAttachmentFormat("part.STL", asciiStl));
	assert.ok(matchesPrintAttachmentFormat("part.stp", step));
	assert.ok(matchesPrintAttachmentFormat("sketch.png", png));
	assert.ok(
		matchesPrintAttachmentFormat(
			"sketch.pdf",
			Buffer.from("%PDF-1.7\n%%EOF\n"),
		),
	);
	assert.ok(
		matchesPrintAttachmentFormat(
			"sketch.jpeg",
			Buffer.from([255, 216, 255, 255, 217]),
		),
	);
	assert.equal(matchesPrintAttachmentFormat("sketch.pdf", png), false);
	assert.equal(
		matchesPrintAttachmentFormat("part.stl", binaryStl.subarray(0, -1)),
		false,
	);
});
