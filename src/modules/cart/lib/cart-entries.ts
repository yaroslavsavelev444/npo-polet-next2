import type { CartEntry } from "../types/index.ts";

// Верхняя граница на позицию в корзине. Ниже по потоку количество умножается
// на цену и попадает в заказ, поэтому дробное/огромное/NaN значение из клиента
// не должно доходить до БД: клиентский <input type="number"> ничего не
// гарантирует, а Server Action вызывается и напрямую.
export const MAX_ITEM_QUANTITY = 1000;

/**
 * Верхняя граница на число ПОЗИЦИЙ в гостевой корзине. Гостевой список
 * приходит из localStorage, то есть полностью под контролем клиента: без
 * этого предела один запрос мог бы попросить расчёт по десяткам тысяч
 * товаров. Для настоящей корзины такого предела нет — её состав пишем мы
 * сами, позиция за позицией.
 */
export const MAX_GUEST_ENTRIES = 50;

export function normalizeQuantity(quantity: number): number | null {
	if (!Number.isSafeInteger(quantity)) return null;
	if (quantity > MAX_ITEM_QUANTITY) return null;
	return quantity;
}

/** Идентификатор товара в этой схеме — числовой id Payload. */
export function normalizeProductId(productId: string): string | null {
	const numeric = Number(productId);
	if (!Number.isSafeInteger(numeric) || numeric <= 0) return null;
	return String(numeric);
}

/**
 * Приводит присланный клиентом список к тому, с чем безопасно работать:
 * валидные id, целые количества в диапазоне, без дублей и не длиннее предела.
 * Единственная точка входа гостевых данных на сервер — и расчёт цен, и
 * слияние после входа проходят через неё.
 */
export function normalizeEntries(entries: CartEntry[]): CartEntry[] {
	if (!Array.isArray(entries)) return [];

	const byProduct = new Map<string, CartEntry>();

	for (const entry of entries) {
		const id = normalizeProductId(String(entry?.productId ?? ""));
		const quantity = normalizeQuantity(Number(entry?.quantity));
		if (!id || quantity === null || quantity < 1) continue;

		// Дубли складываем, а не берём последний: список пришёл из localStorage и
		// теоретически мог накопить две строки одного товара (две вкладки писали
		// одновременно). Потерять при этом количество нельзя.
		const existing = byProduct.get(id);
		const merged = Math.min(
			(existing?.quantity ?? 0) + quantity,
			MAX_ITEM_QUANTITY,
		);
		byProduct.set(id, {
			productId: id,
			quantity: merged,
			addedAt: entry?.addedAt ?? existing?.addedAt ?? null,
		});

		if (byProduct.size >= MAX_GUEST_ENTRIES) break;
	}

	return [...byProduct.values()];
}
