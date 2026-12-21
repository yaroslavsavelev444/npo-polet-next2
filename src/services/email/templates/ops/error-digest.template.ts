import type { Severity } from "../../../observability/types.ts";
import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { caption, facts, note } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { formatDate } from "../shared/formatters.ts";
import { renderEmail } from "../shared/layout.ts";

/**
 * Суточная сводка по ошибкам — сигнал «я жив».
 *
 * Письмо об ошибке приходит, когда процесс успел её поймать. OOM-kill,
 * зависший контейнер или сломанная почта не порождают ничего — поэтому
 * сводка приходит каждый день, в том числе при нуле ошибок, и её
 * ОТСУТСТВИЕ само по себе тревога.
 *
 * Состав — те же очищенные поля, что в письмах об ошибках (сообщение из
 * журнала хранится уже очищенным), плюс счётчики.
 */

export interface ErrorDigestGroup {
	fingerprint: string;
	severity: Severity;
	errorName: string;
	message: string;
	module?: string | null;
	count: number;
	lastAt: string;
}

export interface ErrorDigestEmailData {
	environment: string;
	from: string;
	to: string;
	totals: Record<Severity, number>;
	groupsTotal: number;
	topGroups: ErrorDigestGroup[];
	/** Упавшие задачи по очередям; `null` — Redis недоступен. */
	failedJobs: Record<string, number> | null;
	retentionDays: number;
	purged: number;
	adminUrl: string;
}

const SEVERITY_LABEL: Record<Severity, string> = {
	fatal: "падение",
	error: "ошибка",
	warning: "предупреждение",
};

function render(data: ErrorDigestEmailData): RenderedEmail {
	const { totals, failedJobs } = data;
	const total = totals.fatal + totals.error + totals.warning;
	const failedTotal = Object.values(failedJobs ?? {}).reduce(
		(sum, n) => sum + n,
		0,
	);
	const healthy = totals.fatal === 0 && totals.error === 0 && failedTotal === 0;
	const title = healthy ? "Сутки без ошибок" : "Сводка за сутки";
	const groups = data.topGroups.map(
		(g) =>
			`${g.count} × ${g.errorName} · ${SEVERITY_LABEL[g.severity]} · ${g.message}${g.module ? ` · ${g.module}` : ""}\nПоследний раз ${formatDate(g.lastAt)} МСК · отпечаток ${g.fingerprint}`,
	);
	const queues =
		failedJobs === null
			? "неизвестно — Redis недоступен"
			: [
					failedTotal,
					...Object.entries(failedJobs).map(([q, n]) => `${q}: ${n}`),
				].join(" · ");
	return renderEmail({
		subject: `[npo-polet/${data.environment}] Сводка ошибок: ${healthy ? "всё в порядке" : `падений ${totals.fatal}, ошибок ${totals.error}`}${failedTotal > 0 ? `, упавших задач ${failedTotal}` : ""}`,
		preview: healthy ? title : `За сутки: ${total} событий в журнале ошибок`,
		title,
		section: "Мониторинг",
		illustration: healthy ? "staff-check" : "staff-chart",
		intro: `${formatDate(data.from)} — ${formatDate(data.to)} МСК`,
		blocks: [
			facts(
				[
					["Стенд", data.environment],
					["Падений", String(totals.fatal)],
					["Ошибок", String(totals.error)],
					["Предупреждений", String(totals.warning)],
					["Групп событий", String(data.groupsTotal)],
					["Задач с ошибкой", queues],
				],
				true,
			),
			note(groups.join("\n\n")),
			button("Открыть журнал ошибок", data.adminUrl, "admin"),
			caption(
				`Срок хранения записей — ${data.retentionDays} дней.${data.purged > 0 ? ` Удалено старых записей: ${data.purged}.` : ""}\nЕсли сводка не пришла, проверьте работу сайта и почты.`,
			),
		],
	});
}
export const errorDigestEmailTemplate: EmailTemplate<ErrorDigestEmailData> = {
	id: "error-digest",
	render,
};
