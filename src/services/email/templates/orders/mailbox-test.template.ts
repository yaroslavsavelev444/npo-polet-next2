import { renderEmail } from "../shared/layout.ts";
export function renderMailboxTest() {
	return renderEmail({
		subject: "Проверка корпоративной почты · НПО «Полёт»",
		title: "Проверка почты",
		section: "Корпоративная почта",
		preview: "Тестовое письмо из административной панели НПО «Полёт».",
		illustration: "envelope",
		intro:
			"Тестовое письмо из панели управления НПО «Полёт».\nЕсли вы его получили, отправка из вашего\nкорпоративного ящика работает.",
	});
}
