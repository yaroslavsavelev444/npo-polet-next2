import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { caption, note } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { renderEmail } from "../shared/layout.ts";

export interface OrderCancelledEmailData {
	recipientName: string;
	orderNumber: string;
	/** Кто инициировал отмену — влияет на формулировку письма */
	initiatedBy: "customer" | "admin";
	/** Только причина для покупателя. Внутренние заметки сюда не передаются. */
	reason?: string | null;
	supportUrl: string;
}

function render(data: OrderCancelledEmailData): RenderedEmail {
	const customer = data.initiatedBy === "customer";
	const order = `№ ${data.orderNumber}`;
	const message = customer
		? `мы отменили заказ ${order} по вашей просьбе.`
		: `менеджер отменил ваш заказ ${order}.`;
	return renderEmail({
		subject: `Заказ №${data.orderNumber} отменён`,
		title: "Заказ отменён",
		section: "Заказы",
		preview: customer
			? "Заказ отменён по вашему запросу."
			: "Заказ отменён менеджером.",
		illustration: "cancel",
		intro: `${data.recipientName}, ${message}`,
		blocks: [
			!!data.reason?.trim() && note(`Причина отмены\n${data.reason}`),
			button("Связаться с поддержкой", data.supportUrl, "support"),
			customer && caption("Остались вопросы по заказу? Напишите нам."),
		],
	});
}
export const orderCancelledEmailTemplate: EmailTemplate<OrderCancelledEmailData> =
	{
		id: "order-cancelled",
		render,
	};
