import { attachment, note, signature } from "../shared/blocks.ts";
import { renderEmail } from "../shared/layout.ts";

export function renderOrderInvoice(input: {
	orderNumber: string;
	fileName: string;
	senderName: string;
	senderEmail: string;
	comment: string;
}) {
	return renderEmail({
		subject: `Счёт на оплату заказа № ${input.orderNumber} · НПО «Полёт»`,
		title: "Счёт на оплату",
		section: "Заказы",
		preview: `Во вложении счёт на оплату заказа № ${input.orderNumber}.`,
		illustration: "invoice",
		intro: `Здравствуйте! Счёт по заказу № ${input.orderNumber}\nво вложении к этому письму.`,
		blocks: [
			attachment(input.fileName),
			note(input.comment),
			signature(input.senderName, input.senderEmail),
		],
		footer: "Чтобы связаться с менеджером, ответьте на это письмо.",
	});
}
