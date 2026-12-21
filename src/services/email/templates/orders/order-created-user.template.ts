import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { type Fact, facts } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { formatRub } from "../shared/formatters.ts";
import { renderEmail } from "../shared/layout.ts";

export interface OrderCreatedUserEmailData {
	recipientName: string;
	orderNumber: string;
	itemsCount: number;
	total: number;
	shipping?: string;
	deliveryMethodLabel: string;
	orderUrl: string;
}

function render(data: OrderCreatedUserEmailData): RenderedEmail {
	const rows: Fact[] = [
		["Номер заказа", data.orderNumber],
		["Позиций", String(data.itemsCount)],
		["Способ получения", data.deliveryMethodLabel],
	];
	if (data.shipping) rows.push(["Доставка", data.shipping]);
	rows.push([
		data.shipping ? "Товары после скидок" : "Сумма заказа",
		formatRub(data.total),
		"accent",
	]);
	return renderEmail({
		subject: `Заказ №${data.orderNumber} принят`,
		title: "Спасибо за заказ!",
		section: "Заказы",
		preview: `Ваш заказ №${data.orderNumber} принят в обработку`,
		illustration: "parcel",
		intro: `${data.recipientName}, мы получили ваш заказ и скоро\nприступим к обработке.`,
		blocks: [facts(rows), button("Посмотреть заказ", data.orderUrl, "order")],
	});
}
export const orderCreatedUserEmailTemplate: EmailTemplate<OrderCreatedUserEmailData> =
	{
		id: "order-created-user",
		render,
	};
