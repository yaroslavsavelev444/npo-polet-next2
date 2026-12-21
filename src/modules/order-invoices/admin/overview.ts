import type { Order } from "../../../../payload-types.ts";
import { type PublicOrder, statusText } from "../../cdek/domain.ts";
import { formatAddress } from "../../checkout/lib/address.ts";
import {
	DELIVERY_METHOD_LABELS,
	PAYMENT_METHOD_LABELS,
	PAYMENT_STATUS_LABELS,
} from "../../orders/lib/labels.ts";
import {
	getOrderContact,
	ORDER_CONTACT_OWNER_LABELS,
} from "../../orders/lib/order-contact.ts";
import { ORDER_STATUS_LABELS } from "../../orders/lib/status.groups.ts";

export type OverviewField = { label: string; value: string };
export type OverviewGroup = { title: string; fields: OverviewField[] };

type Value = string | number | boolean | null | undefined;
export const formatOrderDate = (value: string | null | undefined) => {
	if (!value) return null;
	const date = new Date(value);
	return Number.isNaN(date.getTime())
		? null
		: new Intl.DateTimeFormat("ru-RU", {
				dateStyle: "medium",
				timeStyle: "short",
				timeZone: "Europe/Moscow",
			}).format(date);
};

export function overviewFields(input: [string, Value][]): OverviewField[] {
	return input.flatMap(([label, value]) => {
		if (value == null || (typeof value === "number" && !Number.isFinite(value)))
			return [];
		const text =
			typeof value === "boolean"
				? value
					? "Да"
					: "Нет"
				: String(value).trim();
		return text ? [{ label, value: text }] : [];
	});
}

export function buildOrderOverview(order: Order) {
	const groups: OverviewGroup[] = [];
	const add = (title: string, values: [string, Value][]) => {
		const fields = overviewFields(values);
		if (fields.length) groups.push({ title, fields });
	};
	const contact = getOrderContact(order);
	const recipient = order.recipient;
	const company = order.companyInfo;
	const delivery = order.delivery;
	const address = delivery?.address;
	const carrier =
		typeof delivery?.transportCompany === "object"
			? delivery.transportCompany
			: null;
	const pickup =
		typeof delivery?.pickupPoint === "object" ? delivery.pickupPoint : null;
	const money = (amount: number | null | undefined) =>
		amount == null
			? null
			: `${new Intl.NumberFormat("ru-RU").format(amount)} ${order.pricing?.currency === "RUB" || !order.pricing?.currency ? "₽" : order.pricing.currency}`;
	const payment = order.payment;
	const pricing = order.pricing;
	const hasCompany = Boolean(company && Object.values(company).some(Boolean));
	const legacy = payment?.invoiceFile;

	add("Заказ", [
		["Номер", order.orderNumber],
		["Оформлен", formatOrderDate(order.createdAt)],
		["Статус заказа", ORDER_STATUS_LABELS[order.status]],
		["Покупатель", hasCompany ? "Организация или ИП" : "Физическое лицо"],
	]);
	add("Контакты", [
		["ФИО получателя", recipient?.fullName],
		["Телефон для связи", contact.phone],
		["Чей телефон", contact.owner && ORDER_CONTACT_OWNER_LABELS[contact.owner]],
		[
			"Телефон заказчика",
			contact.customerPhone !== contact.phone ? contact.customerPhone : null,
		],
		[
			"Телефон получателя",
			contact.recipientPhone !== contact.phone ? contact.recipientPhone : null,
		],
		[
			"Email для заказа",
			recipient?.email?.endsWith("@example.invalid") ? null : recipient?.email,
		],
		["Контактное лицо", recipient?.contactPerson],
	]);
	add("Реквизиты", [
		["Название", company?.name],
		["ИНН", company?.taxNumber],
		["КПП", company?.kpp],
		["ОГРН / ОГРНИП", company?.ogrn],
		["Юридический адрес", company?.legalAddress],
		[
			"Фактический адрес",
			company?.companyAddress !== company?.legalAddress
				? company?.companyAddress
				: null,
		],
		[
			"Контактное лицо",
			company?.contactPerson !== recipient?.contactPerson
				? company?.contactPerson
				: null,
		],
	]);
	const shipping = order.cdek as PublicOrder | null;
	add("Доставка", [
		["СДЭК", shipping ? statusText(shipping) : null],
		["Код ПВЗ", shipping?.point?.code],
		["Оценка", money(shipping?.price?.amount)],
		["Подтверждено", money(shipping?.confirmed)],
		["Способ", delivery?.method && DELIVERY_METHOD_LABELS[delivery.method]],
		["Транспортная компания", carrier?.name],
		["Пункт самовывоза", pickup?.name],
		["Адрес пункта", pickup?.address],
		["Часы работы", pickup?.workingHours],
		[
			"Город назначения",
			delivery?.method === "pickup_point" ? address?.city : null,
		],
		[
			"Адрес доставки",
			delivery?.method === "door_to_door"
				? formatAddress(address, { withUnitDetails: true })
				: null,
		],
		["Трек-номер", delivery?.trackingNumber],
		["Ожидаемая доставка", formatOrderDate(delivery?.estimatedDelivery)],
		["Доставка включена в счёт", delivery?.includeShippingInInvoice],
		["Комментарий к доставке", delivery?.notes],
	]);
	add("Стоимость", [
		["Товары", money(pricing?.subtotal)],
		["Скидка на товары", money(pricing?.productDiscounts)],
		["Общая скидка", money(pricing?.centralDiscountAmount)],
		[
			"Процент общей скидки",
			pricing?.centralDiscountPercent == null
				? null
				: `${pricing.centralDiscountPercent} %`,
		],
		["Промокод", order.promoCode?.code],
		["Скидка по промокоду", money(pricing?.promoDiscountAmount)],
		["Все скидки", money(pricing?.discount)],
		[
			shipping ? "Доставка в счёте" : "Доставка",
			shipping && shipping.confirmed == null
				? "Сумма не подтверждена"
				: money(pricing?.shippingCost),
		],
		[
			shipping?.invoice && shipping.confirmed == null
				? "Товары после скидок"
				: "Итого",
			money(pricing?.total),
		],
	]);
	add("Оплата", [
		["Способ", payment?.method && PAYMENT_METHOD_LABELS[payment.method]],
		["Статус оплаты", payment?.status && PAYMENT_STATUS_LABELS[payment.status]],
		["Дата оплаты", formatOrderDate(payment?.paidAt)],
		["Номер операции", payment?.transactionId],
	]);
	add("Комментарии", [
		["Примечание к заказу", order.notes],
		["Внутренние заметки", order.internalNotes],
	]);

	const items = (order.items ?? []).map((item) => {
		const product = typeof item.product === "object" ? item.product : null;
		const article = product?.specifications?.find((spec) =>
			/^(артикул|sku|article)$/i.test(spec.name.trim()),
		)?.value;
		return {
			title: item.name ?? product?.title ?? "Товар",
			fields: overviewFields([
				["Артикул", article],
				["Количество", item.quantity],
				["За единицу", money(item.unitPrice)],
				["Скидка", money(item.discount)],
				["Сумма", money(item.totalPrice)],
			]),
		};
	});
	const discounts = (order.appliedDiscounts ?? []).flatMap((discount) =>
		overviewFields([
			[
				discount.name ?? "Скидка",
				[
					money(discount.discountAmount),
					discount.discountPercent == null
						? null
						: `${discount.discountPercent} %`,
					discount.message,
				]
					.filter(Boolean)
					.join(" · "),
			],
		]),
	);
	if (discounts.length)
		groups.push({ title: "Применённые скидки", fields: discounts });
	return {
		groups,
		items,
		legacyInvoiceName: legacy
			? ((typeof legacy === "object" ? legacy.filename : null) ?? "Файл счёта")
			: null,
	};
}

export function overviewText(group: OverviewGroup): string {
	return [
		group.title,
		...group.fields.map(({ label, value }) => `${label}: ${value}`),
	].join("\n");
}
