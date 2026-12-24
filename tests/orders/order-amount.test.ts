import assert from "node:assert/strict";
import { test } from "node:test";
import {
	formatOrderAmount,
	orderTotalLabel,
} from "../../src/modules/orders/lib/order-amount.ts";

test("заказ отображает копейки только у дробных сумм", () => {
	assert.equal(formatOrderAmount(1234), "1\u00a0234 ₽");
	assert.equal(formatOrderAmount(1234.5), "1\u00a0234,50 ₽");
	assert.equal(formatOrderAmount(0.01), "0,01 ₽");
	assert.equal(formatOrderAmount(2.999999999), "3 ₽");
});
test("подпись учитывает оплату, отмену, возврат, старый заказ и неподтверждённую доставку", () => {
	const shipping = { invoice: true, confirmed: null };
	assert.equal(orderTotalLabel("pending", "pending"), "К оплате");
	assert.equal(
		orderTotalLabel("confirmed", "pending", shipping),
		"Только товары",
	);
	assert.equal(
		orderTotalLabel("confirmed", "pending", { ...shipping, confirmed: 0 }),
		"К оплате",
	);
	assert.equal(orderTotalLabel("confirmed", "paid"), "Оплачено");
	assert.equal(orderTotalLabel("cancelled", "paid"), "Сумма заказа");
	assert.equal(
		orderTotalLabel("cancelled", "pending", shipping),
		"Сумма заказа",
	);
	assert.equal(orderTotalLabel("refunded", "pending"), "Сумма заказа");
	assert.equal(orderTotalLabel("delivered", "refunded"), "Сумма заказа");
	assert.equal(orderTotalLabel("delivered", null), "Сумма заказа");
});
