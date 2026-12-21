import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { facts } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { renderEmail } from "../shared/layout.ts";
import { progress } from "../shared/progress.ts";

export type TrackedOrderStatus =
	| "confirmed"
	| "processing"
	| "shipped"
	| "delivered";

export interface OrderStatusChangedEmailData {
	recipientName: string;
	orderNumber: string;
	status: TrackedOrderStatus;
	selfPickup?: boolean;
	trackingNumber?: string | null;
	orderUrl: string;
}

function render(data: OrderStatusChangedEmailData): RenderedEmail {
	const n = `№ ${data.orderNumber}`;
	const pickup = data.selfPickup;
	const status = {
		confirmed: {
			step: 1,
			subject: "подтверждён",
			title: "Заказ подтверждён",
			illustration: "check",
			message: `мы проверили заказ ${n} и передали его в обработку.`,
		},
		processing: {
			step: 2,
			subject: "в обработке",
			title: "Собираем ваш заказ",
			illustration: "gear",
			message: `заказ ${n} уже на сборке.${pickup ? "" : " Сообщим, когда передадим его в доставку."}`,
		},
		shipped: {
			step: 3,
			subject: "отправлен",
			title: pickup ? "Заказ отправлен" : "Заказ в пути",
			illustration: "plane",
			message: pickup
				? `статус заказа ${n} изменён на «Отправлен». Способ получения — самовывоз.`
				: `мы передали заказ ${n} в службу доставки.`,
		},
		delivered: {
			step: 4,
			subject: "доставлен",
			title: "Заказ доставлен",
			illustration: "check",
			message: `заказ ${n} доставлен.\nСпасибо за покупку!`,
		},
	} as const;
	const copy = status[data.status];
	return renderEmail({
		subject: `Заказ №${data.orderNumber} ${copy.subject}`,
		title: copy.title,
		section: "Заказы",
		preview: `Заказ №${data.orderNumber} ${copy.subject}`,
		illustration: copy.illustration,
		intro: `${data.recipientName}, ${copy.message}`,
		blocks: [
			!pickup && progress(copy.step),
			!!data.trackingNumber?.trim() &&
				facts([["Трек-номер", data.trackingNumber, "accent"]]),
			button("Посмотреть заказ", data.orderUrl, "order"),
		],
	});
}
export const orderStatusChangedEmailTemplate: EmailTemplate<OrderStatusChangedEmailData> =
	{
		id: "order-status-changed",
		render,
	};
