import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { caption, facts } from "../shared/blocks.ts";
import { formatDate } from "../shared/formatters.ts";
import { renderEmail } from "../shared/layout.ts";

export interface AccountLockedEmailData {
	userName: string;
	lockedUntil: Date;
}

function render(data: AccountLockedEmailData): RenderedEmail {
	return renderEmail({
		subject: "Ваш аккаунт временно заблокирован",
		title: "Вход временно закрыт",
		section: "Личный кабинет",
		preview: "Обнаружены подозрительные попытки входа",
		illustration: "lock",
		intro: `${data.userName}, мы временно заблокировали вход после нескольких неудачных попыток.`,
		blocks: [
			facts([["Войти снова можно", `${formatDate(data.lockedUntil)} МСК`]]),
			caption(
				"Если это были не вы, смените пароль,\nкак только доступ восстановится.",
			),
		],
	});
}
export const accountLockedEmailTemplate: EmailTemplate<AccountLockedEmailData> =
	{
		id: "account-locked",
		render,
	};
