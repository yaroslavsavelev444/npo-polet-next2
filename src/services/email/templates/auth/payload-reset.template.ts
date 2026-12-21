import { adminUrl } from "../../../notifications/admin-url.ts";
import { caption } from "../shared/blocks.ts";
import { button } from "../shared/button.ts";
import { renderEmail } from "../shared/layout.ts";
import { passwordResetEmailTemplate } from "./password-reset.template.ts";

export function renderAdminReset(token: string) {
	const url = adminUrl(
		`/admin/reset/${encodeURIComponent(token)}`,
		process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
	);
	const action = button("Задать новый пароль", url, "admin");
	if (!token || !action)
		throw new Error(
			"Не удалось сформировать ссылку сброса пароля администратора",
		);
	return renderEmail({
		subject: "Восстановление пароля",
		title: "Восстановление пароля",
		preview: "Смена пароля администратора НПО «Полёт»",
		section: "Корпоративная почта",
		illustration: "staff-lock",
		intro:
			"Чтобы задать новый пароль для панели управления, перейдите по ссылке. Она действует 60 минут.",
		blocks: [
			action,
			caption(
				"Если вы не запрашивали восстановление, проигнорируйте это письмо.",
			),
		],
	});
}

export function renderCustomerReset(token: string) {
	if (!token) throw new Error("Нет токена восстановления");
	const url = new URL(
		"/auth/password-reset",
		process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
	);
	url.searchParams.set("token", token);
	return passwordResetEmailTemplate.render({
		resetUrl: url.href,
		expiresInMinutes: 60,
	});
}

// Встроенный forgotPassword передаёт адаптеру только HTML и локализованную
// тему. Добавляем text лишь при полном совпадении с нашим шаблоном.
export function payloadResetText(html: string) {
	const token = html.match(
		/href="https?:\/\/[^/"]+\/admin\/reset\/([a-f0-9]{40})"/,
	)?.[1];
	const customerToken = html.match(
		/href="https?:\/\/[^/"]+\/auth\/password-reset\?token=([a-f0-9]{40})"/,
	)?.[1];
	if (!token && !customerToken) return;
	const content = token
		? renderAdminReset(token)
		: renderCustomerReset(customerToken ?? "");
	return content.html === html ? content.text : undefined;
}
