import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { caption, facts } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { renderEmail } from "../shared/layout.ts";

export interface SupportStaffAlertEmailData {
	/**
	 * «new» — начат диалог, а на месте нет ни одного менеджера;
	 * «overdue» — покупатель ждёт ответа дольше срока.
	 */
	kind: "new" | "overdue";
	conversationId: number;
	customerName: string;
	topic: string;
	/** Сколько ждёт, минут — для «overdue». */
	waitingMinutes?: number;
	/** Абсолютная ссылка на диалог в консоли. */
	consoleUrl: string;
}

/**
 * Письмо персоналу о чате поддержки.
 *
 * Текста переписки в письме НЕТ и быть не должно: переписка конфиденциальна
 * и в базе хранится зашифрованной (src/modules/support-chat/server/crypto.ts).
 * Письмо же лежит открытым у почтового провайдера, в пересылках и на
 * телефонах. Поэтому — только кто, о чём, сколько ждёт и ссылка в консоль.
 */
function render(data: SupportStaffAlertEmailData): RenderedEmail {
	const fresh = data.kind === "new";
	const time = data.waitingMinutes;
	const minutes =
		time === undefined
			? ""
			: ` ${time} ${({ one: "минуту", few: "минуты" } as Record<string, string>)[new Intl.PluralRules("ru").select(time)] ?? "минут"}`;
	const title = fresh ? "Новый диалог" : `Клиент ждёт${minutes}`;
	return renderEmail({
		subject: fresh
			? `Чат: новый диалог — ${data.customerName}`
			: `Чат: нет ответа ${time ?? ""} мин — ${data.customerName}`,
		preview: fresh
			? "Новый диалог в чате, менеджеров нет на линии"
			: `Покупатель ждёт ответа${minutes}`,
		title,
		section: "Поддержка",
		illustration: fresh ? "staff-chat" : "staff-clock",
		intro: fresh
			? "Покупатель открыл чат. Сейчас ни одного\nменеджера нет на линии."
			: "В чате поддержки пока никто не ответил.",
		blocks: [
			facts(
				[
					["Покупатель", data.customerName],
					["Тема", data.topic],
					["Диалог", `№ ${data.conversationId}`],
				],
				true,
			),
			button(
				fresh ? "Открыть диалог" : "Ответить в чате",
				data.consoleUrl,
				"admin",
			),
			caption("Переписку можно прочитать только в консоли поддержки."),
		],
	});
}
export const supportStaffAlertEmailTemplate: EmailTemplate<SupportStaffAlertEmailData> =
	{
		id: "support-staff-alert",
		render,
	};
