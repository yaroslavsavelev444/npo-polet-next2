import { getProductHref } from "../../productCard/lib/routing.ts";
import type { CartEntry, CartView } from "../types/index.ts";

export function cartSnapshot(view: CartView, userId: string | null): string {
	const s = view.summary;
	return JSON.stringify([
		userId,
		view.items.map((row) => [
			row.product.id,
			row.product.title,
			getProductHref(row.product),
			row.product.minOrderQuantity,
			row.product.maxOrderQuantity,
			row.quantity,
			row.unitPrice,
			row.unitFinalPrice,
			row.subtotal,
			row.subtotalWithoutDiscount,
			row.itemDiscount,
		]),
		view.unavailable.map((row) => [
			row.productId,
			row.quantity,
			row.reason,
			row.statusLabel,
		]),
		view.validation.isValid,
		[
			s.itemsCount,
			s.totalItems,
			s.priceWithoutDiscount,
			s.productDiscountAmount,
			s.centralDiscountAmount,
			s.centralDiscountPercent,
			s.totalDiscount,
			s.totalPrice,
		],
	]);
}

export async function hashCartSnapshot(snapshot: string): Promise<string> {
	const bytes = await globalThis.crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(snapshot),
	);
	return Array.from(new Uint8Array(bytes), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");
}

export function guestCartSnapshot(entries: CartEntry[]): string {
	return JSON.stringify(
		entries.map(({ productId, quantity }) => [productId, quantity]),
	);
}
