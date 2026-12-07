import type { BasePayload } from "payload";
import { getEmailConfig } from "../email/config.ts";
import {
	contactRequestAdminEmailTemplate,
	emailService,
} from "../email/index.ts";
import { emailLogger } from "../email/logger.ts";
import { getAdminEmailAddresses } from "../email/recipients/getAdminEmails.ts";
import type { ContactRequestAdminEmailData } from "../email/templates/contact/contact-request-admin.template.ts";
import { adminUrl } from "./admin-url.ts";

export interface NewContactRequestNotification {
	id: number | string;
	topic: "general" | "print3d" | "product";
	name: string;
	email?: string;
	phone?: string;
	message?: string;
	/** Заявка на товар: что и сколько. */
	product?: { title: string; url: string; quantity: number };
	print?: ContactRequestAdminEmailData["print"];
	consentAcceptedAt: Date;
	consentDocument: string;
}

/**
 * Уведомляет персонал (коллекция admins — и `admin`, и `superadmin`) о новом
 * обращении с сайта: сообщении со страницы контактов или заявке на 3D-печать.
 *
 * Вызывается из server action ПОСЛЕ успешного создания записи. Ошибки
 * доставки логируются, но НЕ пробрасываются: для отправителя сообщение уже
 * принято и лежит в базе, и сбой SMTP не должен превращаться в «форма не
 * отправилась» — иначе он отправит его второй раз, и в админке появится дубль.
 */
export async function notifyNewContactRequest(
	request: NewContactRequestNotification,
	payload: BasePayload,
): Promise<void> {
	try {
		const admins = await getAdminEmailAddresses(payload);
		if (admins.length === 0) {
			emailLogger.warn("Новое обращение с сайта: нет админов для уведомления", {
				contactRequestId: request.id,
			});
			return;
		}

		const { appUrl } = getEmailConfig();

		await emailService.send(
			contactRequestAdminEmailTemplate,
			{
				topic: request.topic,
				name: request.name,
				email: request.email,
				phone: request.phone,
				message: request.message,
				print: request.print,
				product: request.product
					? {
							title: request.product.title,
							url: `${appUrl}${request.product.url}`,
							quantity: request.product.quantity,
						}
					: undefined,
				consentAcceptedAt: request.consentAcceptedAt.toISOString(),
				consentUrl: `${appUrl}/consents/${request.consentDocument}`,
				adminUrl: adminUrl(
					`/admin/collections/contact-requests/${request.id}`,
					appUrl,
				),
			},
			{
				to: admins,
				// Ответить можно прямо из почтового клиента — сразу отправителю.
				// В заявке на товар почты нет: там отвечают звонком.
				...(request.email ? { replyTo: request.email } : {}),
			},
		);
	} catch (error) {
		emailLogger.error("Не удалось уведомить админов об обращении с сайта", {
			contactRequestId: request.id,
			error: error instanceof Error ? error.message : String(error),
		});
	}
}
