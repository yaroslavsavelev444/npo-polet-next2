import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { caption, note } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { formatDate } from "../shared/formatters.ts";
import { renderEmail } from "../shared/layout.ts";

export interface PasswordChangedEmailData {
	userName: string;
	changedAt: Date;
	supportUrl: string;
}

function render(data: PasswordChangedEmailData): RenderedEmail {
	const subject = "Пароль вашего аккаунта был изменён";
	return renderEmail({
		subject,
		title: "Пароль изменён",
		section: "Личный кабинет",
		preview: subject,
		illustration: "shield",
		intro: `${data.userName}, пароль от вашего аккаунта изменён\n${formatDate(data.changedAt)} МСК.`,
		blocks: [
			note("Если вы не меняли пароль, сразу свяжитесь\nс поддержкой."),
			button("Связаться с поддержкой", data.supportUrl, "support"),
			caption("Если пароль изменили вы, ничего делать не нужно."),
		],
	});
}
export const passwordChangedEmailTemplate: EmailTemplate<PasswordChangedEmailData> =
	{
		id: "password-changed",
		render,
	};
