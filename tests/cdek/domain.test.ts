import assert from "node:assert/strict";
import { test } from "node:test";
import {
	bill,
	type Config,
	configSchema,
	customerAmount,
	type PublicOrder,
	pack,
	publicPrice,
	validatePlaces,
} from "../../src/modules/cdek/domain.ts";
import { confirmCost, frozen } from "../../src/modules/cdek/orders.ts";
import { requireShipping } from "../../src/modules/order-invoices/server/invoices.ts";

function fixture(): Config {
	return configSchema.parse({
		boxes: [
			{
				key: "small",
				name: "Пакет",
				tare: 20,
				width: 15,
				height: 3,
				length: 20,
			},
			{
				key: "large",
				name: "Короб",
				tare: 100,
				width: 20,
				height: 30,
				length: 40,
				limit: 600,
			},
		],
		profiles: [
			{
				name: "Тетради",
				key: "paper",
				kg: 0.105,
				repeat: true,
				separate: true,
				ranges: [
					{ min: 1, max: 1, fixed: 130, box: "small" },
					{ min: 2, max: 4, box: "large", filler: 15 },
				],
			},
		],
		approvals: [1, 2].map((product) => ({
			product,
			state: "allowed",
			basis: "Тест",
			profile: "paper",
			actor: "1",
			at: "2026-12-01",
		})),
	});
}
const line = (quantity: number, product = 1) => ({ product, quantity });
test("фиксированное брутто и вес в граммах с тарой и заполнителем один раз", () => {
	const c = fixture();
	for (const [quantity, expected] of [
		[1, 130],
		[2, 325],
		[4, 535],
	])
		assert.equal(pack(c, [line(quantity)]).places[0].weight, expected);
	assert.deepEqual(
		pack(c, [line(9)]).places.map((p) => p.count),
		[4, 4, 1],
	);
});
test("раздельная комплектация детерминирована, остаток проверяется", () => {
	const c = fixture();
	assert.deepEqual(
		pack(c, [line(9), line(2, 2)]),
		pack(c, [line(2, 2), line(9)]),
	);
	c.profiles![0].separate = false;
	assert.ok(pack(c, [line(2), line(2, 2)]).reason);
	c.profiles![0].archived = true;
	assert.ok(pack(c, [line(1)]).reason);
});
test("если замеры есть лишь для части корзины, уточнение относится ко всему заказу", () => {
	const c = fixture();
	c.manual = true;
	c.approvals![1].profile = " ";
	assert.equal(configSchema.parse(c).approvals![1].profile, null);
	const basket = [line(1), line(1, 2)];
	for (const lines of [basket, [...basket].reverse()]) {
		const packed = pack(c, lines);
		assert.ok(packed.reason);
		assert.deepEqual(packed.places, []);
		assert.deepEqual(packed.knownPlaces, pack(c, [line(1)]).places);
	}
	c.approvals![1].profile = "paper";
	assert.equal(pack(c, basket).places.length, 2);
	c.profiles![0].repeat = false;
	assert.deepEqual(pack(c, [line(5)]).places, []);
});
test("нельзя скрыть товар ручным режимом или обойти отзыв допуска", () => {
	const c = fixture();
	const basket = [line(1), line(1, 2)];
	assert.equal(pack(c, basket).places.length, 2);
	c.manual = true;
	c.profiles = [];
	for (const state of ["denied", "unchecked"] as const) {
		c.approvals![1].state = state;
		assert.throws(() => pack(c, basket), /недоступен/);
	}
	assert.throws(() => pack(c, [line(1, 3)]));
});
test("диапазоны, габариты, число мест, превышение лимита брутто и подмена состава", () => {
	const c = fixture();
	assert.throws(() => pack(c, [line(201)]));
	assert.throws(() => validatePlaces([line(3)], pack(c, [line(2)]).places));
	c.boxes![1].limit = 400;
	assert.throws(() => pack(c, [line(4)]));
	const r = c.profiles![0].ranges![1];
	for (const min of [1, 3]) {
		r.min = min;
		assert.equal(configSchema.safeParse(c).success, false);
	}
	r.min = 2;
	c.boxes![0].height = 0;
	assert.equal(configSchema.safeParse(c).success, false);
});
test("доставка в счёте округляется один раз, прямая оплата сохраняет копейки", () => {
	for (const [amount, expected] of [
		[0.01, 100],
		[100, 100],
		[737, 800],
		[799.99, 800],
		[800, 800],
		[800.01, 900],
	]) {
		assert.equal(customerAmount(amount, true), expected);
		assert.equal(customerAmount(expected, true), expected);
		assert.equal(customerAmount(amount, false), amount);
	}
	const raw = {
		code: 5,
		name: "Тест",
		term: "1 день",
		amount: 737.45,
		delivery: 710,
		services: [{ code: "FEE", sum: 27.45 }],
	};
	const price = publicPrice(raw, true);
	assert.deepEqual(price, {
		code: 5,
		name: "Тест",
		term: "1 день",
		amount: 800,
	});
	assert.equal(raw.amount, 737.45);
	assert.equal(publicPrice(raw, false)?.amount, 737.45);
	assert.equal(publicPrice(null, true), null);
	assert.equal(publicPrice(null, false), null);
	const c = {
		invoice: true,
		price,
		revision: 1,
		confirmed: null,
		goods: 4500,
	} as PublicOrder;
	assert.equal(
		bill(c.goods, c.invoice, confirmCost(c, 800, false).confirmed),
		5300,
	);
	assert.throws(() => confirmCost(c, 737.45, true), /сотни/);
	assert.throws(() => confirmCost(c, 0, true), /положительную/);
	assert.throws(() => confirmCost(c, 900, false), /Согласуйте/);
	assert.equal(
		confirmCost(
			{ ...c, invoice: false, price: publicPrice(raw, false) },
			737.45,
			false,
		).confirmed,
		737.45,
	);
});
test("товары после скидок, согласование, замена стоимости и отдельная оплата", () => {
	const c = {
		goods: 4500,
		invoice: true,
		price: { amount: 350 },
		revision: 1,
		confirmed: null,
	} as PublicOrder;
	assert.equal(bill(4500, true, c.price!.amount), 4850);
	assert.throws(() => confirmCost(c, 400, false), /Согласуйте/);
	const confirmed = confirmCost(c, 400, true);
	for (const next of [confirmed, confirmCost(confirmed, 400, true)]) {
		assert.equal(bill(c.goods, true, next.confirmed), 4900);
		assert.equal(bill(c.goods, false, next.confirmed), 4500);
	}
	assert.equal(bill(0.1, true, 0.2), 0.3);
	assert.equal(bill(c.goods, true, null), 4500);
	assert.throws(
		() => requireShipping({ shipping_pending: true }),
		/подтвердите/,
	);
	requireShipping({ shipping_pending: false });
	assert.ok(frozen("cancelled"));
	assert.ok(frozen("pending", "paid"));
	assert.ok(frozen("pending", "refunded"));
});
