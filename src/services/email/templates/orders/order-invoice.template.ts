import { escapeHtml } from "../shared/escapeHtml.ts";
import { renderEmailLayout } from "../shared/layout.ts";

export function renderOrderInvoice(input: {
	orderNumber: string;
	senderName: string;
	senderEmail: string;
	comment: string;
}) {
	const intro = `Во вложении счёт на оплату заказа № ${input.orderNumber}.`;
	const signature = `${input.senderName}\n${input.senderEmail}`;
	return {
		subject: `Счёт на оплату заказа № ${input.orderNumber} · НПО «Полёт»`,
		text: [
			"Здравствуйте!",
			intro,
			input.comment,
			`С уважением,\n${signature}\nНПО «Полёт»`,
			"Если у вас есть вопросы по счёту, ответьте на это письмо.",
		]
			.filter(Boolean)
			.join("\n\n"),
		html: renderEmailLayout({
			previewText: intro,
			footerText: "Если у вас есть вопросы по счёту, ответьте на это письмо.",
			bodyHtml: [
				"<p>Здравствуйте!</p>",
				`<p>${escapeHtml(intro)}</p>`,
				input.comment
					? `<p>${escapeHtml(input.comment).replace(/\r?\n/g, "<br>")}</p>`
					: "",
				`<p>С уважением,<br>${escapeHtml(signature).replace("\n", "<br>")}<br>НПО «Полёт»</p>`,
			].join(""),
		}),
	};
}
