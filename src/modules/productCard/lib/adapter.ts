// modules/productCard/lib/adapter.ts
import type { Category, Media, Product } from "../../../../payload-types";
import type {
	ProductAvailabilityStatus,
	ProductCardCategory,
	ProductCardData,
	ProductCardImage,
} from "../types";

// ===== Вспомогательные функции (уже есть) =====
function isPopulatedMedia(
	value: number | Media | null | undefined,
): value is Media {
	return typeof value === "object" && value !== null;
}

function isPopulatedCategory(
	value: number | Category | null | undefined,
): value is Category {
	return typeof value === "object" && value !== null;
}

function mapImages(images: Product["images"]): ProductCardImage[] {
	if (!images || images.length === 0) return [];
	return images.filter(isPopulatedMedia).map((media) => ({
		url: media.url ?? "",
		alt: media.alt || "",
	}));
}

function mapCategory(
	category: Product["category"],
): ProductCardCategory | null {
	if (!isPopulatedCategory(category)) return null;
	return {
		id: String(category.id),
		slug: category.slug ?? "",
		title: category.name,
	};
}

type RawInventoryStatus = NonNullable<Product["inventory"]>["status"];

function mapStatus(status: RawInventoryStatus): ProductAvailabilityStatus {
	switch (status) {
		case "available":
		case "preorder":
		case "coming_soon":
		case "out_of_stock":
		case "discontinued":
			return status;
		default:
			return "available";
	}
}

// Экспортируется: переиспользуется модулем поиска (src/modules/search)
// для расчёта цены со скидкой в выпадающих подсказках поиска — единая
// логика расчёта скидки на всём сайте.
export function mapDiscountPercentage(
	discount: NonNullable<Product["pricing"]>["discount"],
	priceForIndividual: number,
): { isActive: boolean; percentage: number | null } {
	if (!discount?.isActive || !discount.value) {
		return { isActive: false, percentage: null };
	}
	if (discount.type === "fixed") {
		if (priceForIndividual <= 0) return { isActive: false, percentage: null };
		const percentage = (discount.value / priceForIndividual) * 100;
		return { isActive: true, percentage };
	}
	// type === 'percentage'
	return { isActive: true, percentage: Math.min(discount.value, 100) };
}

/**
 * Агрегат рейтинга товара (среднее + количество одобренных отзывов).
 * Хранится денормализованным в analytics товара (см. product-rating.db.ts) и
 * прокидывается сюда вызывающей стороной.
 */
export interface ProductRatingAggregate {
	average: number;
	count: number;
}

// Значение цены всегда берём из pricing. Характеристика из раздела
// «Условия заказа» задаёт только способ её показа на витрине.
export function hasStartingPrice(product: Product): boolean {
	return (
		product.inventory?.status === "preorder" &&
		!!product.specifications?.some(
			(row) =>
				row.isVisible !== false &&
				row.group === "Условия заказа" &&
				row.name === "Стоимость" &&
				/^от\s/i.test(row.value),
		)
	);
}

// ===== Основная функция =====
export function mapProductToCardData(
	product: Product,
	rating?: ProductRatingAggregate,
): ProductCardData {
	const priceForIndividual = product.pricing?.priceForIndividual ?? 0;
	const discount =
		product.inventory?.status === "coming_soon"
			? undefined
			: product.pricing?.discount;
	const discountInfo = mapDiscountPercentage(discount, priceForIndividual);

	const images = mapImages(product.images);
	const category = mapCategory(product.category);
	const status = mapStatus(product.inventory?.status);
	const minOrderQuantity = product.inventory?.minOrderQuantity ?? 1;
	const maxOrderQuantity = product.inventory?.maxOrderQuantity ?? 9999;

	return {
		id: String(product.id),
		title: product.title,
		sku: product.sku ?? null,
		slug: product.slug ?? "",
		description: product.description ?? "",
		images,
		category,
		startingPrice: hasStartingPrice(product),
		priceForIndividual: status === "coming_soon" ? null : priceForIndividual,
		discount: {
			isActive: discountInfo.isActive,
			percentage: discountInfo.percentage,
		},
		status,
		minOrderQuantity,
		maxOrderQuantity,
		brand: product.brand?.manufacturer ?? undefined,
		rating: rating?.average ?? 0,
		reviewsCount: rating?.count ?? 0,
	};
}
