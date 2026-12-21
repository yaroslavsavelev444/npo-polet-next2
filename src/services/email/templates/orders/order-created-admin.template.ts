import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { type Fact, facts } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { formatRub } from "../shared/formatters.ts";
import { renderEmail } from "../shared/layout.ts";

export interface OrderCreatedAdminEmailData {
	orderNumber: string;
	recipientName: string;
	/** Номер, по которому покупатель просил связаться по заказу. */
	contactPhone: string;
	/** Чей это номер: «Заказчик» или «Получатель». */
	contactOwnerLabel: string;
	/** Телефон получателя — только если он отличается от номера для связи. */
	recipientPhone?: string;
	itemsCount: number;
	total: number;
	deliveryMethodLabel?: string;
	shipping?: string;
	paymentMethodLabel: string;
	adminUrl: string;
}

function render(data: OrderCreatedAdminEmailData): RenderedEmail {
	const rows: Fact[] = [
		["Получатель", data.recipientName],
		[
			`Звонить (${data.contactOwnerLabel.toLowerCase()})`,
			data.contactPhone,
			"phone",
		],
	];
	if (data.recipientPhone && data.recipientPhone !== data.contactPhone)
		rows.push(["Телефон получателя", data.recipientPhone, "phone"]);
	rows.push(
		["Позиций", String(data.itemsCount)],
		["Оплата", data.paymentMethodLabel],
	);
	if (data.deliveryMethodLabel)
		rows.push(["Способ получения", data.deliveryMethodLabel]);
	if (data.shipping) rows.push(["Доставка", data.shipping]);
	rows.push([
		data.shipping ? "Товары после скидок" : "Сумма",
		formatRub(data.total),
		"accent",
	]);
	return renderEmail({
		subject: `Новый заказ №${data.orderNumber} — ${data.shipping ? "товары " : ""}${formatRub(data.total)}`,
		title: "Новый заказ",
		section: "Отдел продаж",
		preview: `Новый заказ №${data.orderNumber}`,
		illustration: "staff-parcel",
		intro: `№ ${data.orderNumber}`,
		blocks: [
			facts(rows, true),
			button("Открыть заказ в админке", data.adminUrl, "admin"),
		],
	});
}
export const orderCreatedAdminEmailTemplate: EmailTemplate<OrderCreatedAdminEmailData> =
	{
		id: "order-created-admin",
		render,
	};
