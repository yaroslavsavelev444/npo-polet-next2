/**
 * modules/productCard/types
 *
 * Типы модуля карточки товара.
 *
 * `ProductCardData` — нормализованная вью-модель карточки. Она НЕ совпадает
 * один в один с Payload-типом `Product`: часть полей (rating, reviewsCount,
 * priceForWholesale и т.д.) в текущей схеме Payload ещё не существует.
 * Чтобы не размазывать риск "схема ещё не готова" по всем компонентам,
 * вся мапа Product -> ProductCardData живёт в одном месте — `lib/adapter.ts`.
 * Когда поля появятся в Payload, поменяется только адаптер.
 */

export type ProductAvailabilityStatus =
	| "available"
	| "preorder"
	| "coming_soon"
	| "out_of_stock"
	| "discontinued";

export interface ProductCardImage {
	url: string;
	alt: string;
}

export interface ProductCardDiscount {
	isActive: boolean;
	/** Итоговый процент скидки, уже посчитанный (0-100). */
	percentage: number | null;
}

export interface ProductCardCategory {
	id: string;
	slug: string;
	title?: string;
}

/**
 * Нормализованные данные, которых достаточно для рендера карточки товара.
 * Получаются через `mapProductToCardData` из `lib/adapter.ts`.
 */
export interface ProductCardData {
	id: string;
	title: string;
	sku?: string | null;
	slug: string;
	description?: string;
	images: ProductCardImage[];
	category: ProductCardCategory | null;

	priceForIndividual: number | null;
	startingPrice?: boolean;
	discount: ProductCardDiscount;

	status: ProductAvailabilityStatus;
	minOrderQuantity: number;
	maxOrderQuantity: number;

	/** Производитель (brand.manufacturer). Уходит в Product JSON-LD как brand. */
	brand?: string;

	/**
	 * Средняя оценка и количество ОДОБРЕННЫХ отзывов. Денормализованы в
	 * `analytics.ratingAverage/reviewsCount` товара (см.
	 * payload/services/product-rating.db.ts) и прокидываются в adapter вторым
	 * аргументом. Если агрегат не передан — 0.
	 */
	rating: number;
	reviewsCount: number;
}

export interface ProductCardProps {
	product: ProductCardData;
	/**
	 * Slug категории текущей страницы листинга — используется для построения
	 * ссылки на товар без обращения к product.category, если страница уже
	 * находится в контексте конкретной категории.
	 */
	currentCategorySlug?: string;
	/** Показывать ли кнопку быстрого просмотра. */
	showQuickView?: boolean;
	onQuickView?: (product: ProductCardData) => void;
	onProductNavigate?: (productId: string) => void;
	productLinkId?: string;
	/** Приоритетная загрузка изображения (для первых карточек above-the-fold). */
	priorityImage?: boolean;
	className?: string;
}

export interface ProductImageProps {
	images: ProductCardImage[];
	productId: string;
	hasDiscount: boolean;
	discountPercentage: number | null;
	status: ProductAvailabilityStatus;
	priority?: boolean;
}

export interface ProductActionsProps {
	showQuickView: boolean;
	onQuickView?: () => void;
}

export interface ProductPriceProps {
	startingPrice?: boolean;
	finalPrice: number;
	originalPrice: number;
	hasDiscount: boolean;
	/**
	 * "card" — одна строка с итоговой ценой (сетка каталога);
	 * "detail" — крупная цена со старой ценой и процентом скидки.
	 */
	size?: "card" | "detail";
	/** Показывается только при size="detail" рядом со старой ценой. */
	discountPercentage?: number | null;
	className?: string;
}

export interface ProductTitleProps {
	title: string;
}

export interface ProductStatusBadgeProps {
	status: ProductAvailabilityStatus;
}

export interface ProductQuantitySelectorProps {
	minOrderQuantity: number;
	maxOrderQuantity: number;
	/**
	 * "card" — одна кнопка во всю ширину (узкая колонка сетки, количество не
	 * настраивается); "full" — степпер + кнопка (страница товара, липкая панель).
	 */
	variant?: "card" | "full";
}
