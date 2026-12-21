import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { caption } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { renderEmail } from "../shared/layout.ts";

export interface PasswordResetEmailData {
	resetUrl: string;
	expiresInMinutes: number;
}

function render(data: PasswordResetEmailData): RenderedEmail {
	return renderEmail({
		subject: "Восстановление пароля",
		title: "Восстановление пароля",
		section: "Личный кабинет",
		preview: "Восстановление пароля",
		illustration: "lock",
		intro: `Чтобы задать новый пароль, перейдите по ссылке.\nОна действует ${data.expiresInMinutes} минут.`,
		blocks: [
			button("Задать новый пароль", data.resetUrl, "reset"),
			caption(
				"Если вы не запрашивали восстановление,\nпросто проигнорируйте это письмо.",
			),
		],
	});
}
export const passwordResetEmailTemplate: EmailTemplate<PasswordResetEmailData> =
	{
		id: "password-reset",
		render,
	};
