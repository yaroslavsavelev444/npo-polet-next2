import { sql } from "@payloadcms/db-postgres";
import type { PayloadRequest } from "payload";
import type { ContactRequest } from "../../../payload-types";
import { getPayloadInstance } from "./getPayload";
import { getTransactionDatabase } from "./transaction.db";

export interface CreateContactRequestInput {
	topic: ContactRequest["topic"];
	name: string;
	/** Не спрашивается в заявке на товар. */
	email?: string;
	phone?: string;
	/** В заявке на товар — необязательный комментарий. */
	message?: string;
	/** Заявка на товар: сам товар и количество. */
	product?: number;
	quantity?: number;
	printQuantity?: number;
	printDeadline?: string;
	printAttachment?: { name: string; data: Buffer };
	/** Аккаунт отправителя, если он авторизован. */
	user?: number;
	/** Момент подтверждения согласия. Ставит сервер, не клиент. */
	consentAcceptedAt: Date;
	/** Slug соглашения, на которое ссылалась форма. */
	consentDocument: string;
	userAgent?: string;
}

/**
 * Создаёт обращение: со страницы контактов, заявку на 3D-печать или заявку
 * на товар.
 *
 * `overrideAccess: true` — намеренно: create в коллекции закрыт (() => false),
 * единственный легитимный путь проходит через server action
 * submitContactRequestAction, который уже выполнил валидацию и rate-limit.
 * Так прямой POST на /api/contact-requests невозможен, а форму при этом может
 * отправить любой посетитель, включая неавторизованного.
 */
export async function createContactRequest(
	input: CreateContactRequestInput,
): Promise<ContactRequest> {
	const payload = await getPayloadInstance();
	const attachment =
		input.topic === "print3d" ? input.printAttachment : undefined;

	const create = (req?: Partial<PayloadRequest>) =>
		payload.create({
			collection: "contact-requests",
			overrideAccess: true,
			req,
			data: {
				topic: input.topic,
				name: input.name,
				email: input.email,
				phone: input.phone,
				message: input.message,
				product: input.product,
				quantity: input.quantity,
				printQuantity: input.printQuantity,
				printDeadline: input.printDeadline,
				printAttachmentName: attachment?.name,
				user: input.user,
				consentAcceptedAt: input.consentAcceptedAt.toISOString(),
				consentDocument: input.consentDocument,
				userAgent: input.userAgent,
				status: "new",
			},
		});

	if (!attachment) return create();

	const transactionID = await payload.db.beginTransaction();
	if (!transactionID)
		throw new Error("Print attachments require a transaction");

	try {
		const request = await create({ transactionID });
		const db = getTransactionDatabase(payload, transactionID);
		try {
			await db.execute(sql`
				INSERT INTO contact_request_print_attachments (request_id, content)
				VALUES (${request.id}, ${attachment.data})
			`);
		} catch {
			// Ошибка драйвера может содержать параметры SQL вместе с исходником.
			throw new Error("Failed to store print request attachment");
		}
		await payload.db.commitTransaction(transactionID);
		return request;
	} catch (error) {
		await payload.db.rollbackTransaction(transactionID);
		throw error;
	}
}
