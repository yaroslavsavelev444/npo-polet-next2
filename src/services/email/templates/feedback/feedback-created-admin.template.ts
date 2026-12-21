import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { facts, note } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { renderEmail } from "../shared/layout.ts";

const TYPE_LABELS: Record<string, string> = {
	bug: "Ошибка / баг",
	improvement: "Предложение по улучшению",
	question: "Вопрос",
	order_issue: "Проблема с заказом",
	account_issue: "Проблема с аккаунтом",
	other: "Другое",
};

export interface FeedbackCreatedAdminEmailData {
	feedbackType: string;
	title: string;
	description: string;
	userEmail: string;
	adminUrl: string;
}

function render(data: FeedbackCreatedAdminEmailData): RenderedEmail {
	const typeLabel = Object.hasOwn(TYPE_LABELS, data.feedbackType)
		? TYPE_LABELS[data.feedbackType]
		: data.feedbackType;
	const images = {
		bug: "staff-warning",
		improvement: "staff-chat",
		question: "staff-document",
		order_issue: "staff-parcel",
		account_issue: "staff-lock",
		other: "staff-envelope",
	} as const;
	const illustration = Object.hasOwn(images, data.feedbackType)
		? images[data.feedbackType as keyof typeof images]
		: images.other;
	return renderEmail({
		subject: `Новое обращение: ${typeLabel} — ${data.title}`,
		preview: `Новое обращение обратной связи: ${data.title}`,
		title: data.title,
		section: "Обратная связь",
		illustration,
		intro: "Новое обращение с сайта",
		blocks: [
			facts(
				[
					[
						"Категория",
						data.feedbackType === "bug" ? "Ошибка на сайте" : typeLabel,
					],
					["Почта для связи", data.userEmail, "email"],
				],
				true,
			),
			note(data.description),
			button("Открыть обращение", data.adminUrl, "admin"),
		],
	});
}
export const feedbackCreatedAdminEmailTemplate: EmailTemplate<FeedbackCreatedAdminEmailData> =
	{
		id: "feedback-created-admin",
		render,
	};
