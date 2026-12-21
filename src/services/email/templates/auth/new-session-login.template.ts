import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { caption, facts, note } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { formatDate } from "../shared/formatters.ts";
import { renderEmail } from "../shared/layout.ts";

export interface NewSessionLoginEmailData {
	userName: string;
	deviceLabel: string;
	ip: string;
	loginAt: Date;
	sessionsUrl: string;
	/**
	 * Устройство добавлено в доверенные — код с него больше не спросят.
	 *
	 * Это письмо теперь уходит только на входы, которым ПОТРЕБОВАЛСЯ код (см.
	 * verifyOtp.ts), то есть на незнакомый браузер или новую сеть. Почти
	 * всегда такой вход заодно делает устройство доверенным, и умолчать об
	 * этом нельзя: до появления механизма письмо сообщало о разовом событии, а
	 * теперь — о правиле, которое будет действовать дальше.
	 */
	deviceRemembered: boolean;
}

function render(data: NewSessionLoginEmailData): RenderedEmail {
	const trusted = data.deviceRemembered;
	return renderEmail({
		subject: trusted
			? "Новый вход: устройство добавлено в доверенные"
			: "Новый вход в ваш аккаунт",
		title: trusted ? "Устройство запомнено" : "Новый вход в аккаунт",
		section: "Личный кабинет",
		preview: trusted
			? `«${data.deviceLabel}» запомнено — код с него больше не потребуется`
			: "Зафиксирован вход в ваш аккаунт",
		illustration: trusted ? "shield" : "lock",
		intro: `${data.userName}, ${trusted ? "при следующем входе с этого устройства в той же сети понадобится только пароль." : "в ваш аккаунт вошли с нового устройства."}`,
		blocks: [
			facts([
				["Устройство", data.deviceLabel],
				["IP-адрес", data.ip],
				["Время входа", `${formatDate(data.loginAt)} МСК`],
			]),
			trusted &&
				note(
					"На чужом или общем компьютере сразу отзовите доверие к устройству.",
				),
			button(
				trusted ? "Устройства и доверие" : "Управление сеансами",
				data.sessionsUrl,
				"sessions",
			),
			caption(
				`Не узнаёте вход? ${trusted ? "Отзовите доверие, смените" : "Смените"} пароль и завершите все сеансы в настройках профиля. Смена пароля снимает доверие со всех устройств.`,
			),
		],
	});
}
export const newSessionLoginEmailTemplate: EmailTemplate<NewSessionLoginEmailData> =
	{
		id: "new-session-login",
		render,
	};
