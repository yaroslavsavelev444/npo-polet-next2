import type { PayloadRequest } from "payload";
import type { CheckoutAddress } from "@/modules/checkout/lib/address";
import type { CheckoutPreference } from "../../../payload-types";
import { getPayloadInstance } from "./getPayload";

export async function getCheckoutPreferences(
	userId: string,
	req?: Partial<PayloadRequest>,
): Promise<CheckoutPreference | null> {
	const payload = await getPayloadInstance();
	const { docs } = await payload.find({
		collection: "checkout-preferences",
		where: { user: { equals: userId } },
		limit: 1,
		depth: 1,
		overrideAccess: true,
		req,
	});
	return (docs[0] as unknown as CheckoutPreference) ?? null;
}

interface SaveCheckoutPreferencesInput {
	recipient?: {
		fullName: string;
		/** Телефон оформившего заказ. Подставляется в форму при следующем заказе. */
		customerPhone: string;
		/** Телефон получателя. Пусто, когда отдельного получателя не было. */
		phone?: string;
		email: string;
	};
	delivery?: {
		cdek?: import("../../modules/cdek/domain").Choice;
		method: string;
		/**
		 * Адрес сохраняется целиком, включая справочные идентификаторы: при
		 * следующем оформлении он подставляется в форму как уже выбранный, и без
		 * fiasId/индекса пользователю пришлось бы выбирать адрес заново.
		 */
		address?: Partial<CheckoutAddress>;
		transportCompanyId?: string;
		pickupPointId?: string;
	};
}

/**
 * Пустые строки формы → undefined, чтобы в базе оставался NULL: сохранённый
 * адрес читается тем же кодом, что и адрес заказа, и различие «"" против
 * NULL» между ними приводило бы к разному поведению автозаполнения.
 */
function toStoredAddress(address: Partial<CheckoutAddress> | undefined) {
	if (!address) return undefined;
	const entries = Object.entries(address).map(([key, raw]) => {
		const trimmed = typeof raw === "string" ? raw.trim() : "";
		return [key, trimmed === "" ? undefined : trimmed] as const;
	});
	return Object.fromEntries(entries);
}

export async function saveCheckoutPreferences(
	userId: string,
	input: SaveCheckoutPreferencesInput,
	req?: Partial<PayloadRequest>,
): Promise<void> {
	if (!input.recipient && !input.delivery) return;
	const payload = await getPayloadInstance();
	const existing = await getCheckoutPreferences(userId, req);

	const data: Record<string, unknown> = {};
	if (input.recipient) {
		// Пустой телефон получателя пишем как NULL, а не "": сохранённые
		// предпочтения читаются тем же кодом, что и заказ, и различие
		// «"" против NULL» между ними меняло бы поведение автозаполнения.
		data.recipient = {
			...input.recipient,
			phone: input.recipient.phone?.trim() || undefined,
		};
	}
	if (input.delivery) {
		data.cdek = input.delivery.cdek ?? null;
		data.delivery = {
			method: input.delivery.method,
			address: input.delivery.address
				? toStoredAddress(input.delivery.address)
				: null,
			transportCompany: input.delivery.transportCompanyId
				? Number(input.delivery.transportCompanyId)
				: null,
			pickupPoint: input.delivery.pickupPointId
				? Number(input.delivery.pickupPointId)
				: null,
		};
	}

	if (existing) {
		await payload.update({
			collection: "checkout-preferences",
			id: existing.id,
			data,
			overrideAccess: true,
			req,
		});
		return;
	}

	await payload.create({
		collection: "checkout-preferences",
		data: { user: Number(userId), ...data },
		overrideAccess: true,
		req,
	});
}
