import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { caption, type Fact, facts, note } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { formatDate } from "../shared/formatters.ts";
import { renderEmail } from "../shared/layout.ts";

export interface ContactRequestAdminEmailData {
	/**
	 * «general» — форма на /contacts, «print3d» — заявка на 3D-печать с
	 * главной, «product» — заявка на недоступный товар.
	 */
	topic: "general" | "print3d" | "product";
	name: string;
	email?: string;
	phone?: string;
	message?: string;
	/** Заявка на товар: название, абсолютная ссылка, количество. */
	product?: { title: string; url: string; quantity: number };
	print?: { quantity?: number; deadline?: string; hasAttachment: boolean };
	/** ISO-строка момента подтверждения согласия на обработку ПДн. */
	consentAcceptedAt: string;
	consentUrl: string;
	adminUrl: string;
}

/**
 * Письмо персоналу о новом сообщении со страницы контактов.
 *
 * В теле письма — ВСЁ, что отправил посетитель, плюс отметка о согласии на
 * обработку персональных данных. Карточка обращения даёт доступ к файлу
 * заявки и позволяет менять её статус.
 *
 * Тема письма содержит тип обращения и имя отправителя: в общем ящике отдела
 * продаж список писем должен читаться без открытия каждого, а заявку на
 * 3D-печать — отличаться от вопроса о продукции уже в списке.
 */
const HEADINGS = {
	general: {
		illustration: "staff-envelope",
		intro: "Посетитель заполнил форму на странице «Контакты».",
		title: "Новое сообщение со страницы «Контакты»",
		subject: "Сообщение с сайта",
	},
	print3d: {
		illustration: "staff-print",
		intro: "Запрос на расчёт стоимости и срока изготовления.",
		title: "Новая заявка на 3D-печать",
		subject: "Заявка на 3D-печать",
	},
	product: {
		illustration: "staff-parcel",
		intro: "Покупатель оставил заявку на товар.",
		title: "Новая заявка на товар",
		subject: "Заявка на товар",
	},
} as const;

function render(data: ContactRequestAdminEmailData): RenderedEmail {
	const heading = HEADINGS[data.topic];
	const rows: Fact[] = [["Имя", data.name]];
	if (data.email) rows.push(["Почта", data.email, "email"]);
	if (data.phone) rows.push(["Телефон", data.phone, "phone"]);
	if (data.product)
		rows.push(
			["Товар", data.product.title, { product: data.product.url }],
			["Количество", `${data.product.quantity} шт.`],
		);
	if (data.topic === "print3d" && data.print) {
		const { quantity, deadline, hasAttachment } = data.print;
		if (quantity !== undefined) rows.push(["Тираж", `${quantity} шт.`]);
		if (deadline) rows.push(["Желаемый срок", deadline]);
		rows.push([
			"Вложение",
			hasAttachment ? "Доступно в карточке заявки" : "Без файла",
		]);
	}
	return renderEmail({
		subject: `${heading.subject}: ${data.name}`,
		preview: `${heading.title} от ${data.name}`,
		title: heading.subject,
		section: "Отдел продаж",
		illustration: heading.illustration,
		intro: heading.intro,
		blocks: [
			facts(rows, true),
			note(data.message),
			button(
				data.topic === "general" ? "Открыть обращение" : "Открыть заявку",
				data.adminUrl,
				"admin",
			),
			caption(
				`Согласие на обработку персональных данных получено\n${formatDate(data.consentAcceptedAt)} МСК`,
				data.consentUrl,
			),
		],
	});
}
export const contactRequestAdminEmailTemplate: EmailTemplate<ContactRequestAdminEmailData> =
	{
		id: "contact-request-admin",
		render,
	};
