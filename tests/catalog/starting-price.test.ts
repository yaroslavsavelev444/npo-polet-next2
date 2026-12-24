import assert from "node:assert/strict";
import { test } from "node:test";
import type { Product } from "../../payload-types.ts";
import { mapProductToCardData } from "../../src/modules/productCard/lib/adapter.ts";
import { formatPrice } from "../../src/modules/productCard/lib/format.ts";
import { getProductStatusLabel } from "../../src/modules/productCard/lib/status.ts";

const cost = {
	group: "Условия заказа",
	name: "Стоимость",
	value: "от 200 000 ₽ в зависимости от комплектации",
};
const product = {
	id: 1,
	title: "Товар",
	description: "",
	category: 1,
	updatedAt: "",
	createdAt: "",
	inventory: { status: "preorder" },
	pricing: { priceForIndividual: 200000 },
	specifications: [cost],
} satisfies Product;

test("Под заказ — начальная цена только для явного условия о стоимости", () => {
	const card = mapProductToCardData(product);
	assert.equal(getProductStatusLabel(card.status), "Под заказ");
	assert.equal(card.priceForIndividual, 200000);
	assert.equal(
		formatPrice(card.priceForIndividual, card.startingPrice),
		"от 200\u00a0000 ₽",
	);
	assert.equal(formatPrice(card.priceForIndividual), "200\u00a0000 ₽");
	for (const specifications of [
		[],
		[{ ...cost, isVisible: false }],
		[{ ...cost, value: "Фиксированная" }],
	]) {
		assert.equal(
			mapProductToCardData({ ...product, specifications }).startingPrice,
			false,
		);
	}
	assert.equal(
		mapProductToCardData({ ...product, inventory: { status: "available" } })
			.startingPrice,
		false,
	);
});
