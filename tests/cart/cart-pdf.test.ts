import assert from "node:assert/strict";
import { test } from "node:test";
import {
	buildCartPdfModel,
	CartPdfError,
	formatCartPdfMoney,
} from "../../src/modules/cart/pdf/model.ts";
import {
	cartSnapshot,
	hashCartSnapshot,
} from "../../src/modules/cart/pdf/snapshot.ts";
import type {
	CartItemView,
	CartView,
} from "../../src/modules/cart/types/index.ts";

const round = (amount: number) => Math.round(amount * 100) / 100;
const clock = new Date("2026-12-14T20:50:00Z");
const contact = { baseUrl: "https://npo-polet.ru", phone: "  ", email: null };

function item(
	id: string,
	quantity: number,
	before: number,
	after: number,
): CartItemView {
	const original = round(before * quantity);
	const subtotal = round(after * quantity);
	return {
		product: {
			id,
			title: `Тестовый товар №${id}`,
			slug: `product-${id}`,
			images: [],
			category: { id: "1", slug: "demo" },
			priceForIndividual: before,
			discount: { isActive: false, percentage: null },
			status: "available",
			minOrderQuantity: 1,
			maxOrderQuantity: 1000,
			rating: 0,
			reviewsCount: 0,
		},
		quantity,
		addedAt: clock.toISOString(),
		unitPrice: before,
		unitFinalPrice: after,
		subtotal,
		subtotalWithoutDiscount: original,
		itemDiscount: round(original - subtotal),
	};
}

function cart(items: CartItemView[], central = 0): CartView {
	const before = round(
		items.reduce((sum, row) => sum + row.subtotalWithoutDiscount, 0),
	);
	const after = round(items.reduce((sum, row) => sum + row.subtotal, 0));
	const productDiscount = round(before - after);
	return {
		items,
		summary: {
			itemsCount: items.length,
			totalItems: items.reduce((sum, row) => sum + row.quantity, 0),
			priceWithoutDiscount: before,
			productDiscountAmount: productDiscount,
			centralDiscountAmount: central,
			centralDiscountPercent: 0,
			totalDiscount: round(productDiscount + central),
			totalPrice: round(after - central),
		},
		unavailable: [],
		validation: { isValid: true, issues: [] },
		discounts: { applied: [], hints: [] },
		updatedAt: null,
	};
}

test("расчёт сохраняет цены строк и применяет скидку корзины один раз", () => {
	const model = buildCartPdfModel(
		cart([item("1", 2, 1000, 900), item("2", 1, 200, 200)], 100),
		contact,
		clock,
	);
	assert.deepEqual(
		model.rows.map(({ quantity, unit, subtotal }) => [
			quantity,
			unit,
			subtotal,
		]),
		[
			[2, 90000, 180000],
			[1, 20000, 20000],
		],
	);
	assert.equal(model.lines, 2);
	assert.equal(model.units, 3);
	assert.equal(model.beforeDiscounts, 220000);
	assert.deepEqual(
		model.discounts.map(({ amount }) => amount),
		[20000, 10000],
	);
	assert.equal(model.total, 190000);
	assert.equal(model.filename, "npo-polet-cart-2026-12-14-2350.pdf");
	assert.match(model.timestamp, /14\.12\.2026, 23:50 МСК/);
	assert.equal(
		model.rows[0].href,
		"https://npo-polet.ru/category/demo/products/product-1",
	);
	assert.deepEqual(model.contact, {
		name: null,
		phone: null,
		email: null,
		site: contact.baseUrl,
	});
});

test("одна строка, копейки и отдельные виды скидок", () => {
	const simple = buildCartPdfModel(
		cart([item("1", 1, 99.05, 99.05)]),
		contact,
		clock,
	);
	assert.equal(simple.total, 9905);
	assert.deepEqual(simple.discounts, []);
	assert.equal(formatCartPdfMoney(123456780), "1\u00a0234\u00a0567,80\u00a0₽");

	const fractional = buildCartPdfModel(
		cart([item("1", 3, 10.105, 10.105)]),
		contact,
		clock,
	);
	assert.equal(fractional.rows[0].unit, 1011);
	assert.equal(fractional.rows[0].subtotal, 3032);
	const product = buildCartPdfModel(
		cart([item("1", 1, 99.05, 98.05)]),
		contact,
		clock,
	);
	assert.deepEqual(
		product.discounts.map((discount) => discount.amount),
		[100],
	);
	const central = buildCartPdfModel(
		cart([item("1", 1, 99.05, 99.05)], 0.01),
		contact,
		clock,
	);
	assert.deepEqual(
		central.discounts.map((discount) => discount.amount),
		[1],
	);
});

test("копейка округления скрывает детализацию, противоречивый итог блокирует расчёт", () => {
	const view = cart([item("1", 1, 2200, 2000)], 100);
	view.summary.productDiscountAmount -= 0.01;
	view.summary.centralDiscountAmount += 0.01;
	assert.deepEqual(buildCartPdfModel(view, contact, clock).discounts, [
		{ label: "Общая скидка", amount: 30000 },
	]);
	view.summary.totalPrice += 0.01;
	assert.throws(
		() => buildCartPdfModel(view, contact, clock),
		(error) => error instanceof CartPdfError && error.code === "totals",
	);
});

test("пустая корзина, недоступные позиции и ограничения партии", () => {
	const line = item("1", 1, 210, 210);
	const view = cart([line]);
	view.unavailable = [
		{
			productId: "2",
			title: "Скрытый товар",
			quantity: 75,
			reason: "unavailable",
			product: null,
			statusLabel: "Нет в наличии",
		},
	];
	const mixed = buildCartPdfModel(view, contact, clock);
	assert.equal(mixed.hasExcludedItems, true);
	assert.equal(mixed.units, 1);
	assert.doesNotMatch(JSON.stringify(mixed), /Скрытый товар/);
	assert.throws(
		() =>
			buildCartPdfModel(
				{ ...cart([]), unavailable: view.unavailable },
				contact,
				clock,
			),
		(error) => error instanceof CartPdfError && error.code === "empty",
	);

	line.product.minOrderQuantity = 2;
	assert.throws(
		() => buildCartPdfModel(view, contact, clock),
		(error) => error instanceof CartPdfError && error.code === "quantity",
	);
	line.product.minOrderQuantity = 1;
	view.validation.isValid = false;
	assert.throws(
		() => buildCartPdfModel(view, contact, clock),
		(error) => error instanceof CartPdfError && error.code === "quantity",
	);
});

test("длинные названия сохраняются и небезопасные или неполные ссылки пропускаются", () => {
	const row = item("4", 1, 10, 10);
	row.product.title = `«Длинное наименование – Ё №4» ${"длинныйкод".repeat(40)}`;
	row.product.slug = "../checkout?token=hidden";
	const view = cart([row]);
	const first = buildCartPdfModel(view, contact, clock);
	assert.equal(first.rows[0].href, null);
	assert.equal(first.rows[0].title, row.product.title);
	row.product.slug = "";
	assert.equal(buildCartPdfModel(view, contact, clock).rows[0].href, null);
});

test("снимок не зависит от времени и подсказок, учитывает цены, доступность и владельца", async () => {
	const view = cart([item("7", 1, 500, 500)]);
	const before = cartSnapshot(view, "1");
	view.updatedAt = new Date().toISOString();
	view.items[0].addedAt = view.updatedAt;
	view.discounts.hints.push({
		message: "Подсказка",
		discountPercent: 5,
		needed: { quantity: 10 },
		current: { quantity: 1 },
	});
	assert.equal(cartSnapshot(view, "1"), before);
	assert.notEqual(cartSnapshot(view, "2"), before);
	view.items[0].unitFinalPrice += 0.01;
	assert.notEqual(cartSnapshot(view, "1"), before);
	assert.match(await hashCartSnapshot(before), /^[a-f0-9]{64}$/);
});
