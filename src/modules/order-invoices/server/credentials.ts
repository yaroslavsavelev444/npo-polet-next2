import {
	decryptText,
	encryptText,
	parseKeyring,
} from "../../support-chat/server/crypto.ts";
import { InvoiceError } from "./errors.ts";

const envName = "ORDER_INVOICE_MAIL_KEYS";

function keyring() {
	try {
		return parseKeyring(process.env[envName] ?? "");
	} catch {
		throw new InvoiceError(
			"На сервере не настроены ключи защиты корпоративной почты.",
		);
	}
}

function context(adminId: number, email: string) {
	return `order-invoice-smtp:v1:${adminId}:${email}`;
}

export function sealPassword(
	adminId: number,
	email: string,
	password: string,
): string {
	const { activeId, keys } = keyring();
	const key = keys.get(activeId);
	if (!key)
		throw new InvoiceError(
			"На сервере не настроен действующий ключ корпоративной почты.",
		);
	return `${activeId}:${encryptText(key, password, context(adminId, email))}`;
}

export function openPassword(
	adminId: number,
	email: string,
	sealed: string,
): string {
	const { keys } = keyring();
	const separator = sealed.indexOf(":");
	const key = keys.get(sealed.slice(0, separator));
	try {
		if (key && separator > 0)
			return decryptText(
				key,
				sealed.slice(separator + 1),
				context(adminId, email),
			);
	} catch {
		// Место хранения и пароль в сообщении об ошибке не нужны.
	}
	throw new InvoiceError(
		"Пароль приложения недоступен. Попросите администратора подключить почту заново.",
	);
}
