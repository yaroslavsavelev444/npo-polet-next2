import { buildCartView } from "@/modules/cart/lib/build-cart-view";
import { getCartByUserId } from "@/payload/services/carts.service";
import { getCheckoutPreferences } from "@/payload/services/checkout-preferences.service";
import { getCachedCompaniesByUser } from "@/payload/services/companies.service";
import { getPayloadInstance } from "@/payload/services/getPayload";
import { getCachedPickupPoints } from "@/payload/services/pickup-points.service";
import { getCachedTransportCompanies } from "@/payload/services/transport-companies.service";
import { choice } from "../../cdek/domain";
import { configuration, flags } from "../../cdek/server";
import { isDadataConfigured } from "../server/dadata-client";
import type {
	CheckoutView,
	PickupPointOption,
	SavedDelivery,
	TransportCompanyOption,
} from "../types";
import { normalizeAddress } from "./address";

export async function buildCheckoutView(userId: string): Promise<CheckoutView> {
	const [
		cartDoc,
		preferences,
		companiesResult,
		pickupPointsResult,
		transportCompaniesResult,
	] = await Promise.all([
		getCartByUserId(userId),
		getCheckoutPreferences(userId),
		getCachedCompaniesByUser(userId, { limit: 20, sort: "-createdAt" }),
		getCachedPickupPoints({ limit: 100 }),
		getCachedTransportCompanies({ limit: 100 }),
	]);

	const cart = await buildCartView(cartDoc);

	// Телефон больше не входит в условие: сохранённые данные полезны и без
	// него (ФИО + email), а телефоны подставляются отдельно — см. ниже.
	const savedRecipient =
		preferences?.recipient?.fullName && preferences.recipient.email
			? {
					fullName: preferences.recipient.fullName,
					email: preferences.recipient.email,
					// Пусто у предпочтений, сохранённых до разделения номеров:
					// принадлежность единственного тогдашнего номера неизвестна, и
					// форма намеренно им не пользуется (CheckoutPageClient).
					customerPhone: preferences.recipient.customerPhone ?? "",
					recipientPhone: preferences.recipient.phone ?? "",
				}
			: null;

	const savedDelivery: SavedDelivery | null = preferences?.delivery?.method
		? {
				cdek: choice.safeParse(preferences.cdek).data,
				method: preferences.delivery.method as SavedDelivery["method"],
				// normalizeAddress приводит и старый сохранённый адрес (только
				// город/улица/дом), и новый к одной форме: форма оформления работает
				// с полной моделью и не должна знать, из какого поколения данные.
				address: preferences.delivery.address
					? normalizeAddress(preferences.delivery.address)
					: undefined,
				transportCompanyId: preferences.delivery.transportCompany
					? String(
							typeof preferences.delivery.transportCompany === "object"
								? preferences.delivery.transportCompany.id
								: preferences.delivery.transportCompany,
						)
					: undefined,
				pickupPointId: preferences.delivery.pickupPoint
					? String(
							typeof preferences.delivery.pickupPoint === "object"
								? preferences.delivery.pickupPoint.id
								: preferences.delivery.pickupPoint,
						)
					: undefined,
			}
		: null;

	const pickupPoints: PickupPointOption[] = pickupPointsResult.docs
		.filter((p) => p.isActive !== false)
		.map((p) => ({
			id: String(p.id),
			name: p.name,
			address: p.address,
			city: p.city ?? null,
			workingHours: p.workingHours ?? null,
		}));

	const settings = transportCompaniesResult.docs.some(
		(t) => t.provider === "cdek",
	)
		? await configuration(await getPayloadInstance()).catch(() => null)
		: null;
	const transportCompanies: TransportCompanyOption[] =
		transportCompaniesResult.docs
			.filter((company) => company.isActive !== false)
			.map((company) => ({
				id: String(company.id),
				cdek:
					company.provider === "cdek" ? flags(settings ?? {}, cart) : undefined,
				name: company.name,
				phone: company.phone ?? null,
			}));

	return {
		cart,
		savedRecipient,
		savedDelivery,
		companies: companiesResult.docs,
		pickupPoints,
		transportCompanies,
		// Наличие ключа проверяется на сервере: клиенту знать сам ключ не нужно,
		// а знать, доступны ли подсказки, — нужно, чтобы сразу показать нужный
		// режим ввода адреса.
		addressSuggestionsEnabled: isDadataConfigured(),
	};
}
