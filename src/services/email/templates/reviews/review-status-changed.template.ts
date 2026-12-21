import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { facts, note } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { renderEmail } from "../shared/layout.ts";

export interface ReviewStatusChangedEmailData {
	userName: string;
	productTitle: string;
	status: "approved" | "rejected";
	rejectionReason?: string | null;
	productUrl: string;
}

function render(data: ReviewStatusChangedEmailData): RenderedEmail {
	const ok = data.status === "approved";
	const intro = ok
		? "спасибо за отзыв! Он прошёл модерацию и появился на странице товара."
		: `ваш отзыв о товаре «${data.productTitle}» не прошёл модерацию.`;
	return renderEmail({
		subject: ok ? "Ваш отзыв опубликован" : "Ваш отзыв отклонён",
		title: ok ? "Отзыв опубликован" : "Отзыв не опубликован",
		section: "Отзывы",
		preview: `Отзыв о товаре «${data.productTitle}» ${ok ? "опубликован" : "не прошёл модерацию"}`,
		illustration: ok ? "star" : "chat",
		intro: `${data.userName}, ${intro}`,
		blocks: [
			ok && facts([["Товар", data.productTitle]]),
			!ok &&
				!!data.rejectionReason?.trim() &&
				note(`Причина отклонения\n${data.rejectionReason}`),
			button("Открыть товар", data.productUrl, "product"),
		],
	});
}
export const reviewStatusChangedEmailTemplate: EmailTemplate<ReviewStatusChangedEmailData> =
	{
		id: "review-status-changed",
		render,
	};
