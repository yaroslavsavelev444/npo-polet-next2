import type { OrderDetailView } from "../types";

const whole = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const fractional = new Intl.NumberFormat("ru-RU", {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
});

export function formatOrderAmount(value: number): string {
	const formatter = Math.round(value * 100) % 100 ? fractional : whole;
	return formatter.format(value) + " ₽";
}

export function orderTotalLabel(
	status: OrderDetailView["status"],
	payment: OrderDetailView["payment"]["status"],
	shipping?: Pick<
		NonNullable<OrderDetailView["cdek"]>,
		"invoice" | "confirmed"
	> | null,
) {
	if (status === "cancelled" || status === "refunded" || payment === "refunded")
		return "Сумма заказа";
	if (payment === "paid") return "Оплачено";
	if (shipping?.invoice && shipping.confirmed == null) return "Только товары";
	if (!payment) return "Сумма заказа";
	return "К оплате";
}
