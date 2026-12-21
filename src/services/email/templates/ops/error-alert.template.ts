import type { SafeAlert, Severity } from "../../../observability/types.ts";
import type { EmailTemplate, RenderedEmail } from "../../types.ts";
import { caption, facts as factTable, note } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { formatDate } from "../shared/formatters.ts";
import { renderEmail } from "../shared/layout.ts";

/**
 * Письмо дежурному о серверной ошибке.
 *
 * Данные — только `SafeAlert`: шаблон физически не получает ни адреса, ни
 * телефона, ни идентификатора покупателя (см. observability/safe-payload.ts).
 * Полная запись открывается по ссылке «Открыть запись» — в админке, только
 * суперадминистратору.
 *
 * Тема — не «Ошибка на сайте»: по списку писем решают, срочно ли это. В
 * теме уровень, класс ошибки, модуль и число повторов. Словами, а не
 * эмодзи: почтовые клиенты обходятся с ними в теме по-разному.
 */

const SEVERITY_LABEL: Record<Severity, string> = {
	fatal: "ПАДЕНИЕ",
	error: "ОШИБКА",
	warning: "ПРЕДУПРЕЖДЕНИЕ",
};

const SOURCE_LABEL: Record<SafeAlert["source"], string> = {
	http: "HTTP-запрос",
	action: "Server Action",
	render: "рендер страницы",
	payload: "API / админка Payload",
	job: "фоновая задача",
	process: "процесс",
};

const TRIGGER_LABEL: Record<SafeAlert["stats"]["trigger"], string> = {
	new: "новая ошибка",
	"cooldown-expired": "сводка за период",
	burst: "резкий рост частоты",
};

export function errorAlertSubject(alert: SafeAlert): string {
	const parts = [
		`[npo-polet/${alert.environment}]`,
		SEVERITY_LABEL[alert.severity],
		`${alert.errorName}${alert.code ? ` (${alert.code})` : ""}`,
	];
	if (alert.module) parts.push(`· ${alert.module}`);
	if (alert.stats.occurrences > 1) parts.push(`· ×${alert.stats.occurrences}`);

	const subject = parts.join(" ");
	return subject.length > 200 ? `${subject.slice(0, 199)}…` : subject;
}

/** Факты о случае. Пустые строки в таблицу не попадают. */
function facts(alert: SafeAlert): [string, string][] {
	const rows: [string, string][] = [
		["Стенд", alert.environment],
		["Время", `${formatDate(alert.at)} МСК`],
		["Процесс", `${alert.processName} · ${SOURCE_LABEL[alert.source]}`],
	];

	if (alert.module) rows.push(["Модуль", alert.module]);

	if (alert.http) {
		const request = [alert.http.method, alert.http.route]
			.filter(Boolean)
			.join(" ");
		if (request) rows.push(["Запрос", request]);
		if (alert.http.status) rows.push(["Код ответа", String(alert.http.status)]);
	}

	if (alert.job) {
		const job = [alert.job.queue, alert.job.name].filter(Boolean).join(" → ");
		if (job) rows.push(["Задача", job]);
		if (alert.job.attempt) rows.push(["Попытка", alert.job.attempt]);
	}

	if (alert.userRef) rows.push(["Пользователь", alert.userRef]);
	rows.push(["Узел", alert.hostname]);

	return rows;
}

function occurrences(alert: SafeAlert): [string, string][] {
	const { stats } = alert;
	const rows: [string, string][] = [["Повторений", String(stats.occurrences)]];

	if (stats.occurrences > 1) {
		rows.push(["Впервые", `${formatDate(stats.firstSeen)} МСК`]);
		rows.push(["Последний раз", `${formatDate(stats.lastSeen)} МСК`]);
	}
	if (stats.suppressed > 0) {
		rows.push(["Скрыто с прошлого письма", String(stats.suppressed)]);
	}
	rows.push(["Письмо по этой ошибке", `№ ${stats.sendCount}`]);

	return rows;
}

/**
 * Состояние самой системы оповещения. Мелко и в конце, но обязательно:
 * исчерпанный лимит и работа без Redis меняют смысл всего письма.
 */
function selfNotices(alert: SafeAlert): string[] {
	const { stats } = alert;
	const notices: string[] = [];

	if (stats.budgetSuppressed > 0) {
		notices.push(
			`С прошлого письма часовой лимит подавил ещё ${stats.budgetSuppressed} уведомлений по другим ошибкам.`,
		);
	}
	if (stats.budgetExhausted) {
		notices.push(
			"Часовой лимит писем исчерпан этим сообщением. До конца часа письма не придут — ошибки при этом продолжают записываться в журнал.",
		);
	}
	if (stats.degraded) {
		notices.push(
			"Redis был недоступен: счётчики посчитаны только по одному процессу, настоящее число повторов может быть больше.",
		);
	}

	return notices;
}

function render(alert: SafeAlert): RenderedEmail {
	const { severity, stats } = alert;
	const heading = {
		fatal: "Сбой процесса",
		error: "Ошибка на сайте",
		warning: "Предупреждение",
	}[severity];
	const trigger = TRIGGER_LABEL[stats.trigger];
	const detail = `${alert.errorName}${alert.code ? ` (${alert.code})` : ""} · ${alert.message}\nerrorId   ${alert.errorId}     fingerprint   ${alert.fingerprint}`;
	return renderEmail({
		subject: errorAlertSubject(alert),
		preview: `${alert.message} — ${alert.module ?? SOURCE_LABEL[alert.source]}`,
		title: heading,
		section: "Мониторинг",
		illustration: severity === "warning" ? "staff-clock" : "staff-warning",
		intro: `${SEVERITY_LABEL[severity][0] + SEVERITY_LABEL[severity].slice(1).toLowerCase()}  ·  ${trigger}`,
		blocks: [
			factTable([...facts(alert), ...occurrences(alert)], true),
			note(detail),
			alert.causes.length > 0 &&
				note(["Причина", ...alert.causes].join("\n"), true),
			alert.frames.length > 0 &&
				note(["Стек вызовов", ...alert.frames].join("\n"), true),
			alert.adminUrl
				? button("Открыть запись", alert.adminUrl, "admin")
				: undefined,
			caption(
				"Полная информация доступна в журнале ошибок. Исходный текст, данные запроса, пользователь и IP остаются на сервере.",
			),
			...selfNotices(alert).map((value) => note(value)),
		],
	});
}
export const errorAlertEmailTemplate: EmailTemplate<SafeAlert> = {
	id: "error-alert",
	render,
};
