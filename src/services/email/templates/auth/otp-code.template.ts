import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { caption, code } from "../shared/blocks.ts";
import { renderEmail } from "../shared/layout.ts";

export type OtpEmailPurpose =
	| "email_verify"
	| "login_2fa"
	| "link_oauth"
	| "account_delete";

export interface OtpEmailData {
	purpose: OtpEmailPurpose;
	code: string;
	expiresInMinutes: number;
}

const COPY = {
	email_verify: {
		subject: "Подтверждение email",
		title: "Подтвердите почту",
		illustration: "envelope",
		intro: "Введите код на сайте, чтобы завершить регистрацию.",
		warning: "Если вы не запрашивали код, никому его не сообщайте.",
	},
	login_2fa: {
		subject: "Код входа",
		title: "Код для входа",
		illustration: "lock",
		intro:
			"Введите этот код на сайте НПО «Полёт»,\nчтобы войти в личный кабинет.",
		warning:
			"Никому не сообщайте код, даже сотрудникам НПО «Полёт».\nЕсли вы не пытались войти, проигнорируйте письмо.",
	},
	link_oauth: {
		subject: "Привязка Яндекс ID",
		title: "Привязка Яндекс ID",
		illustration: "link",
		intro:
			"Введите код на сайте, чтобы связать Яндекс ID\nс вашим аккаунтом НПО «Полёт» и войти.",
		warning:
			"Если вы не входили через Яндекс ID, не вводите код\nи никому его не сообщайте.",
	},
	account_delete: {
		subject: "Удаление аккаунта",
		title: "Удаление аккаунта",
		illustration: "cancel",
		intro:
			"Введите код, только если хотите подать заявку\nна удаление своего аккаунта НПО «Полёт».",
		warning:
			"Не запрашивали удаление? Никому не сообщайте код\nи смените пароль в личном кабинете.",
	},
} as const;
function render(data: OtpEmailData): RenderedEmail {
	const copy = COPY[data.purpose];
	return renderEmail({
		...copy,
		subject: `${copy.subject} — ${data.code}`,
		preview: copy.intro,
		section: "Личный кабинет",
		blocks: [code(data.code, data.expiresInMinutes), caption(copy.warning)],
	});
}
export const otpEmailTemplate: EmailTemplate<OtpEmailData> = {
	id: "otp-code",
	render,
};
