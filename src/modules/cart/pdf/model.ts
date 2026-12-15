import { getProductHref } from "../../productCard/lib/routing.ts";
import { MAX_ITEM_QUANTITY } from "../lib/cart-entries.ts";
import { formatCartPrice } from "../lib/cart-money.ts";
import type { CartView } from "../types/index.ts";

export const CART_PDF_TITLE = "Предварительный расчёт корзины";

export interface CartPdfModel {
	rows: {
		title: string;
		href: string | null;
		quantity: number;
		unit: number;
		subtotal: number;
	}[];
	lines: number;
	units: number;
	beforeDiscounts: number;
	discounts: { label: string; amount: number }[];
	total: number;
	hasExcludedItems: boolean;
	contact: {
		name: string | null;
		phone: string | null;
		email: string | null;
		site: string;
	};
	timestamp: string;
	filename: string;
}

export type CartPdfErrorCode = "empty" | "quantity" | "totals";

export class CartPdfError extends Error {
	readonly code: CartPdfErrorCode;
	constructor(code: CartPdfErrorCode, message: string) {
		super(message);
		this.code = code;
	}
}

function inconsistent(): never {
	throw new CartPdfError(
		"totals",
		"Суммы корзины расходятся. Обновите корзину и скачайте расчёт снова.",
	);
}

/** All document amounts are integer kopecks, including the discounted line totals. */
function kopecks(value: number): number {
	const integer = Math.round(value * 100);
	if (!Number.isSafeInteger(integer) || integer < 0 || !Number.isFinite(value))
		inconsistent();
	return integer;
}

export function formatCartPdfMoney(amount: number): string {
	return formatCartPrice(amount / 100, true);
}

function itemTitle(title: string): string {
	return title.replace(/\s+/gu, " ").trim() || "Товар";
}

const slugPattern = /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u;

function productHref(
	product: CartView["items"][number]["product"],
	site: URL,
): string | null {
	// Legacy ID links remain valid on the storefront. The PDF contains canonical public slugs.
	if (
		!slugPattern.test(product.slug) ||
		!product.category ||
		!slugPattern.test(product.category.slug)
	)
		return null;
	return new URL(
		getProductHref({
			...product,
			slug: encodeURIComponent(product.slug),
			category: {
				...product.category,
				slug: encodeURIComponent(product.category.slug),
			},
		}),
		site,
	).href;
}

export function buildCartPdfModel(
	view: CartView,
	contact: {
		name?: string | null;
		phone?: string | null;
		email?: string | null;
		baseUrl: string;
	},
	createdAt: Date,
): CartPdfModel {
	if (!view.items.length)
		throw new CartPdfError(
			"empty",
			"В корзине нет доступных товаров для расчёта.",
		);
	if (!view.validation.isValid)
		throw new CartPdfError(
			"quantity",
			"Проверьте количество товаров и минимальные партии перед скачиванием.",
		);

	const site = new URL(contact.baseUrl);
	const formatContact = (value?: string | null) =>
		value?.trim().replace(/\s+/gu, " ") || null;
	let units = 0;
	let beforeLines = 0;
	let afterLines = 0;

	const rows = view.items.map((row) => {
		const maximum = Math.min(
			row.product.maxOrderQuantity || MAX_ITEM_QUANTITY,
			MAX_ITEM_QUANTITY,
		);
		const minimum = Math.max(row.product.minOrderQuantity || 1, 1);
		if (
			!Number.isSafeInteger(row.quantity) ||
			row.quantity < minimum ||
			row.quantity > maximum
		)
			throw new CartPdfError(
				"quantity",
				`Проверьте количество товара «${itemTitle(row.product.title).slice(0, 100)}». Допустимо от ${minimum} до ${maximum} шт.`,
			);
		const unit = kopecks(row.unitFinalPrice);
		const subtotal = kopecks(row.subtotal);
		const original = kopecks(row.subtotalWithoutDiscount);
		// Subtotals are rounded after multiplication, as in CartView.
		if (
			subtotal !== kopecks(row.unitFinalPrice * row.quantity) ||
			original !== kopecks(row.unitPrice * row.quantity) ||
			subtotal > original ||
			original - subtotal !== kopecks(row.itemDiscount)
		)
			inconsistent();
		units += row.quantity;
		afterLines += subtotal;
		beforeLines += original;
		return {
			title: itemTitle(row.product.title),
			href: productHref(row.product, site),
			quantity: row.quantity,
			unit,
			subtotal,
		};
	});

	const s = view.summary;
	const beforeDiscounts = kopecks(s.priceWithoutDiscount);
	const productDiscount = kopecks(s.productDiscountAmount);
	const cartDiscount = kopecks(s.centralDiscountAmount);
	const totalDiscount = kopecks(s.totalDiscount);
	const total = kopecks(s.totalPrice);
	const actualProductDiscount = beforeDiscounts - afterLines;
	const actualCartDiscount = afterLines - total;
	if (
		s.itemsCount !== rows.length ||
		s.totalItems !== units ||
		beforeLines !== beforeDiscounts ||
		beforeDiscounts - total !== totalDiscount ||
		actualProductDiscount < 0 ||
		actualCartDiscount < 0
	)
		inconsistent();

	const matchesBreakdown =
		productDiscount === actualProductDiscount &&
		cartDiscount === actualCartDiscount;
	// At most one kopeck per discount remains explainable by rounding.
	if (
		!matchesBreakdown &&
		(Math.abs(productDiscount - actualProductDiscount) > 1 ||
			Math.abs(cartDiscount - actualCartDiscount) > 1)
	)
		inconsistent();
	const discounts = (
		matchesBreakdown
			? [
					{ label: "Скидки на товары", amount: productDiscount },
					{ label: "Скидка корзины", amount: cartDiscount },
				]
			: [{ label: "Общая скидка", amount: totalDiscount }]
	).filter(({ amount }) => amount > 0);

	const date = Object.fromEntries(
		new Intl.DateTimeFormat("en-GB", {
			timeZone: "Europe/Moscow",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		})
			.formatToParts(createdAt)
			.map(({ type, value }) => [type, value]),
	);
	const { year, month, day, hour, minute } = date;

	return {
		rows,
		units,
		lines: s.itemsCount,
		beforeDiscounts,
		discounts,
		total,
		hasExcludedItems: view.unavailable.length > 0,
		contact: {
			name: formatContact(contact.name),
			phone: formatContact(contact.phone),
			email: formatContact(contact.email),
			site: site.origin,
		},
		timestamp: `${day}.${month}.${year}, ${hour}:${minute} МСК`,
		filename: `npo-polet-cart-${year}-${month}-${day}-${hour}${minute}.pdf`,
	};
}
