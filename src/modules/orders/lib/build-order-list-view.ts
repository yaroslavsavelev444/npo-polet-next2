import type { CustomerDocumentGroup } from "@/modules/order-documents/types";
import type { Order, PickupPoint, TransportCompany } from "@/payload-types";
import type {
	OrderDetailView,
	OrderListItemView,
	OrderStatusHistoryEntry,
} from "../types";
import { getOrderContact } from "./order-contact";
import { mapOrderLineItems } from "./order-line-item";
import { isOrderCancellable } from "./status.groups";

function isPopulated<T>(value: number | T | null | undefined): value is T {
	return typeof value === "object" && value !== null;
}

/** Сколько позиций показывать в свёрнутой строке до «и ещё N». */
const PREVIEW_LIMIT = 3;

export function mapOrderToListItem(order: Order): OrderListItemView {
	const items = order.items ?? [];
	const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);

	return {
		id: String(order.id),
		cdek: order.cdek as OrderListItemView["cdek"],
		orderNumber: order.orderNumber,
		status: order.status,
		createdAt: order.createdAt,
		itemsCount: items.length,
		totalItems,
		total: order.pricing.total,
		currency: order.pricing.currency ?? "RUB",
		deliveryMethod: order.delivery.method,
		paymentMethod: order.payment.method,
		paymentStatus: order.payment.status ?? null,
		// Снимок имён из самого заказа: ни одного лишнего обращения к базе.
		itemsPreview: items.slice(0, PREVIEW_LIMIT).map((item) => ({
			name: item.name,
			quantity: item.quantity,
		})),
		canCancel: isOrderCancellable(order.status),
	};
}

function mapStatusHistory(order: Order): OrderStatusHistoryEntry[] {
	return (order.statusHistory ?? []).map((entry) => ({
		status: entry.status,
		changedAt: entry.changedAt ?? null,
		comment: entry.comment ?? null,
	}));
}

export function mapOrderToDetailView(
	order: Order,
	documents: CustomerDocumentGroup[],
): OrderDetailView {
	const transportCompany = isPopulated<TransportCompany>(
		order.delivery.transportCompany,
	)
		? order.delivery.transportCompany
		: null;
	const pickupPoint = isPopulated<PickupPoint>(order.delivery.pickupPoint)
		? order.delivery.pickupPoint
		: null;

	const contact = getOrderContact(order);

	return {
		...mapOrderToListItem(order),
		contact: {
			phone: contact.phone,
			owner: contact.owner,
			customerPhone: contact.customerPhone,
			recipientPhone: contact.recipientPhone,
		},
		recipient: {
			fullName: order.recipient.fullName,
			phone: order.recipient.phone ?? "",
			email: order.recipient.email,
			contactPerson: order.recipient.contactPerson ?? null,
		},
		delivery: {
			method: order.delivery.method,
			address: order.delivery.address ?? null,
			transportCompanyName: transportCompany?.name ?? null,
			transportCompanyPhone: transportCompany?.phone ?? null,
			pickupPointName: pickupPoint?.name ?? null,
			pickupPointAddress: pickupPoint?.address ?? null,
			trackingNumber: order.delivery.trackingNumber ?? null,
			estimatedDelivery: order.delivery.estimatedDelivery ?? null,
			notes: order.delivery.notes ?? null,
		},
		items: mapOrderLineItems(order),
		promo: order.promoCode?.code
			? {
					code: order.promoCode.code,
					amount: order.pricing.promoDiscountAmount ?? 0,
				}
			: null,
		pricing: {
			subtotal: order.pricing.subtotal,
			discount: order.pricing.discount ?? 0,
			shippingCost: order.pricing.shippingCost ?? 0,
			total: order.pricing.total,
			currency: order.pricing.currency ?? "RUB",
		},
		payment: {
			method: order.payment.method,
			status: order.payment.status ?? null,
			paidAt: order.payment.paidAt ?? null,
		},
		statusHistory: mapStatusHistory(order),
		documents,
		notes: order.notes ?? null,
		companyInfo: order.companyInfo
			? {
					name: order.companyInfo.name ?? null,
					taxNumber: order.companyInfo.taxNumber ?? null,
					kpp: order.companyInfo.kpp ?? null,
					ogrn: order.companyInfo.ogrn ?? null,
					contactPerson: order.companyInfo.contactPerson ?? null,
					legalAddress: order.companyInfo.legalAddress ?? null,
				}
			: null,
	};
}
