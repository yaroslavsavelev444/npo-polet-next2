import type { CollectionConfig } from "payload";
import { showcaseProducts } from "../../modules/home/content/showcase-content.ts";
import { isAdminOrSuperAdmin } from "../access/isAdminOrSuperAdmin.ts";
import { legacyIdField } from "../fields/legacyId.ts";
import { normalizeProductForCatalog } from "../hooks/normalizeProductForCatalog.ts";
import { createRevalidateCacheHook } from "../hooks/revalidateCache.ts";
import { scheduleRestockNotifications } from "../hooks/scheduleRestockNotifications.ts";
import { trackPreviousSlug } from "../hooks/trackPreviousSlug.ts";
import { generateSlug } from "../utils/generateSlug.ts";

export const Products: CollectionConfig = {
	slug: "products",
	labels: { singular: "Товар", plural: "Товары" },
	admin: {
		useAsTitle: "title",
		defaultColumns: [
			"title",
			"sku",
			"category",
			"priceForIndividual",
			"status",
		],
		listSearchableFields: ["title", "sku", "slug"],
	},
	versions: {
		drafts: true,
	},
	access: {
		read: () => true,
		create: isAdminOrSuperAdmin,
		update: isAdminOrSuperAdmin,
		delete: isAdminOrSuperAdmin,
	},
	hooks: {
		beforeChange: [trackPreviousSlug, normalizeProductForCatalog],
		// getCachedProducts кэширует список/карточки с revalidate:false — без
		// этого хука изменения товаров не появлялись бы на сайте до редеплоя.
		// scheduleRestockNotifications — «товар снова в продаже» для тех, кто
		// просил сообщить о поступлении (ставит задачу в очередь, не ждёт её).
		afterChange: [
			createRevalidateCacheHook("products"),
			scheduleRestockNotifications,
		],
		afterDelete: [createRevalidateCacheHook("products")],
	},
	fields: [
		// ─── Основная информация ───────────────────────────────────────────────
		{
			type: "row",
			fields: [
				{
					name: "title",
					type: "text",
					label: "Заголовок",
					required: true,
					localized: true,
				},
				{
					name: "sku",
					label: "Артикул",
					type: "text",
					unique: true,
					index: true,
					maxLength: 100,
					admin: {
						description:
							"Можно заполнить позже. Артикул должен быть уникальным и сохраняется заглавными буквами.",
					},
					hooks: {
						beforeValidate: [
							({ value }) =>
								typeof value === "string"
									? value.trim().normalize("NFC").toUpperCase() || null
									: value,
						],
					},
				},
				{
					name: "slug",
					type: "text",
					label: "Адрес в ссылке",
					unique: true,
					index: true,
					hooks: {
						beforeValidate: [generateSlug],
					},
					admin: {
						readOnly: true,
						position: "sidebar",
						description: "Автоматически генерируется из названия при создании",
					},
				},
				{
					name: "previousSlugs",
					type: "array",
					label: "Прежние адреса товара",
					admin: {
						readOnly: true,
						position: "sidebar",
						description:
							"Заполняется автоматически при смене slug. Старый URL уводит " +
							"301-редиректом на текущий — снимать это поле нельзя, иначе " +
							"проиндексированная страница отдаст 404.",
					},
					fields: [
						{
							label: "Адрес в ссылке",
							name: "slug",
							type: "text",
							required: true,
						},
					],
				},
			],
		},
		{
			name: "description",
			type: "textarea",
			label: "Описание",
			required: true,
			localized: true,
		},
		{
			name: "category",
			type: "relationship",
			label: "Категория",
			relationTo: "categories",
			required: true,
		},

		// ─── Медиа ──────────────────────────────────────────────────────────────
		{
			name: "images",
			type: "relationship",
			relationTo: "media",
			hasMany: true,
			label: "Изображения товара",
		},

		// ─── Цена и скидки ─────────────────────────────────────────────────────
		{
			type: "group",
			name: "pricing",
			label: "Цена и скидки",
			fields: [
				{
					name: "priceForIndividual",
					type: "number",
					admin: {
						description:
							"Для статуса «Скоро в продаже» оставьте поле пустым. Для начала продаж укажите цену и выберите «Доступен».",
					},
					validate: (
						value: number | null | undefined,
						{ data }: { data?: { inventory?: { status?: string | null } } },
					) => {
						const status = data?.inventory?.status;
						if (status === "coming_soon") {
							return (
								value == null || "Для статуса «Скоро в продаже» очистите цену."
							);
						}
						return (
							(typeof value === "number" &&
								Number.isFinite(value) &&
								value > 0) ||
							"Укажите цену больше нуля."
						);
					},
					min: 0,
					label: "Цена для физ. лиц",
				},
				{
					name: "discount",
					type: "group",
					label: "Скидка",
					fields: [
						{
							name: "isActive",
							type: "checkbox",
							label: "Активен",
							defaultValue: false,
						},
						{
							name: "type",
							type: "select",
							label: "Тип",
							options: [
								{ label: "Процент", value: "percentage" },
								{ label: "Фиксированная сумма", value: "fixed" },
							],
							defaultValue: "percentage",
						},
						{
							name: "value",
							type: "number",
							min: 0,
							label: "Значение скидки",
						},
						{
							name: "validFrom",
							type: "date",
							label: "Действует с",
						},
						{
							name: "validUntil",
							type: "date",
							label: "Действует до",
						},
						{
							name: "minQuantity",
							type: "number",
							label: "Минимальное количество",
							defaultValue: 1,
							min: 1,
						},
					],
				},
			],
		},

		// ─── Остатки и статусы ─────────────────────────────────────────────────
		{
			type: "group",
			name: "inventory",
			label: "Склад и статусы",
			fields: [
				{
					name: "status",
					type: "select",
					label: "Статус",
					options: [
						{ label: "Доступен", value: "available" },
						{ label: "Под заказ", value: "preorder" },
						{ label: "Скоро в продаже", value: "coming_soon" },
						{ label: "Нет в наличии", value: "out_of_stock" },
						{ label: "Снят с производства", value: "discontinued" },
					],
					defaultValue: "available",
					enumName: "product_status_enum",
					admin: {
						position: "sidebar",
					},
				},
				{
					name: "minOrderQuantity",
					type: "number",
					label: "Минимальное количество в заказе",
					defaultValue: 1,
					min: 1,
					max: 1000,
				},
				{
					name: "maxOrderQuantity",
					type: "number",
					label: "Максимальное количество в заказе",
					min: 1,
					max: 10000,
					// `!= null` (а не `!== undefined`) — принципиально: поле
					// необязательное, и «не задано» приходит сюда как undefined
					// только при create. При update Payload подставляет значение из
					// БД, где пустое поле хранится как NULL, а `null < 1` — это
					// true. Из-за этого товар без maxOrderQuantity вообще нельзя
					// было сохранить: и админка, и повторный прогон миграции
					// падали на «Максимальное количество должно быть больше или
					// равно минимальному», хотя максимум просто не указан.
					validate: (
						value: number | null | undefined,
						{
							siblingData,
						}: { siblingData: { minOrderQuantity?: number | null } },
					) => {
						if (
							value != null &&
							siblingData?.minOrderQuantity != null &&
							value < siblingData.minOrderQuantity
						) {
							return "Максимальное количество должно быть больше или равно минимальному";
						}
						return true;
					},
				},
				{
					name: "isVisible",
					type: "checkbox",
					label: "Показывать на сайте",
					defaultValue: true,
					admin: {
						position: "sidebar",
					},
				},
				{
					name: "showOnMainPage",
					type: "checkbox",
					label: "Показывать на главной",
					defaultValue: false,
					admin: {
						position: "sidebar",
					},
				},
			],
		},

		// ─── Инструкция ────────────────────────────────────────────────────────
		{
			name: "instruction",
			type: "group",
			label: "Инструкция",
			fields: [
				{
					name: "type",
					type: "select",
					label: "Тип",
					options: [
						{ label: "Файл", value: "file" },
						{ label: "Ссылка", value: "link" },
					],
					enumName: "instruction_type_enum",
				},
				{
					name: "file",
					type: "relationship",
					relationTo: "media",
					label: "Файл инструкции",
					admin: {
						condition: (_, siblingData) => siblingData?.type === "file",
					},
				},
				{
					name: "link",
					type: "text",
					label: "Ссылка на инструкцию",
					admin: {
						condition: (_, siblingData) => siblingData?.type === "link",
					},
					validate: (value: string | null | undefined) => {
						if (value && !/^https?:\/\//.test(value)) {
							return "Введите корректный URL (начинается с http:// или https://)";
						}
						return true;
					},
				},
			],
		},

		// ─── Характеристики ────────────────────────────────────────────────────
		{
			name: "copySpecifications",
			type: "ui",
			label: "Копирование характеристик",
			admin: {
				components: {
					Field:
						"@/payload/fields/CopySpecifications/CopySpecificationsField#CopySpecificationsField",
				},
			},
		},
		{
			name: "specifications",
			type: "array",
			label: "Характеристики",
			fields: [
				{ label: "Название", name: "name", type: "text", required: true },
				{ label: "Значение", name: "value", type: "text", required: true },
				{ label: "Единица измерения", name: "unit", type: "text" },
				{ label: "Группа", name: "group", type: "text" },
				{
					label: "Показывать на сайте",
					name: "isVisible",
					type: "checkbox",
					defaultValue: true,
				},
				// Ключи для фасетов каталога — вычисляются хуком
				// normalizeProductForCatalog, в админке не показываются.
				{ name: "nameKey", type: "text", admin: { hidden: true } },
				{ name: "valueKey", type: "text", admin: { hidden: true } },
				{ name: "valueNum", type: "number", admin: { hidden: true } },
				{ name: "unitKey", type: "text", admin: { hidden: true } },
			],
		},

		// ─── Моушн-ролик ───────────────────────────────────────────────────────
		// Ролик «Как это работает» из витрины главной страницы. На странице
		// товара показывается под характеристиками — только выбранный, без
		// переключения на другие изделия. Варианты берутся из того же списка,
		// что и на главной (showcase-content.ts), поэтому ролика, которого
		// нет на главной, здесь выбрать нельзя.
		{
			name: "motion",
			type: "group",
			label: "Моушн-ролик «Как это работает»",
			admin: {
				description:
					"Ролик из блока «Как это работает» на главной. Показывается на " +
					"странице товара под характеристиками.",
			},
			fields: [
				{
					name: "enabled",
					type: "checkbox",
					defaultValue: false,
					label: "Показывать ролик на странице товара",
				},
				{
					name: "product",
					type: "select",
					label: "Ролик",
					enumName: "product_motion_enum",
					options: showcaseProducts.map((item) => ({
						label: item.name,
						value: item.id,
					})),
					admin: {
						condition: (_, siblingData) => Boolean(siblingData?.enabled),
					},
					validate: (
						value: unknown,
						{ siblingData }: { siblingData?: { enabled?: boolean } },
					) =>
						siblingData?.enabled && !value
							? "Выберите, какой ролик показывать"
							: true,
				},
			],
		},

		// ─── Связи ─────────────────────────────────────────────────────────────
		{
			type: "group",
			name: "relations",
			label: "Связанные товары",
			fields: [
				{
					name: "upsellProducts",
					type: "relationship",
					relationTo: "products",
					hasMany: true,
					label: "Товары для апсейла",
				},
			],
		},

		// ─── Производитель и гарантия ─────────────────────────────────────────
		{
			type: "group",
			name: "brand",
			label: "Бренд и гарантия",
			fields: [
				{
					name: "manufacturer",

					type: "text",
					label: "Производитель",
				},
				{
					// Нормализованный производитель для фасета каталога — см.
					// normalizeProductForCatalog.
					name: "manufacturerKey",
					type: "text",
					admin: { hidden: true },
				},
				{
					name: "warrantyMonths",
					type: "number",
					min: 0,
					max: 120,
					label: "Гарантия (месяцев)",
				},
			],
		},

		// ─── Габариты и вес ────────────────────────────────────────────────────
		{
			name: "dimensions",
			type: "group",
			label: "Габариты и вес",
			fields: [
				{ name: "weight", type: "number", min: 0, label: "Вес (кг)" },
				{ name: "length", type: "number", min: 0, label: "Длина (см)" },
				{ name: "width", type: "number", min: 0, label: "Ширина (см)" },
				{ name: "height", type: "number", min: 0, label: "Высота (см)" },
			],
		},

		// ─── SEO ───────────────────────────────────────────────────────────────
		{
			type: "group",
			name: "seo",
			label: "SEO",
			admin: {
				position: "sidebar",
			},
			fields: [
				{
					name: "metaTitle",
					type: "text",
					label: "Метазаголовок",
					localized: true,
				},
				{
					name: "metaDescription",
					type: "textarea",
					label: "Метаописание",
					localized: true,
				},
				{
					name: "keywords",
					type: "array",
					label: "Ключевые слова",
					fields: [{ label: "Ключевое слово", name: "keyword", type: "text" }],
				},
			],
		},

		// ─── Аналитика ─────────────────────────────────────────────────────────
		{
			type: "group",
			name: "analytics",
			label: "Аналитика",
			admin: {
				readOnly: true,
			},
			fields: [
				{
					name: "viewsCount",
					type: "number",
					label: "Просмотры",
					defaultValue: 0,
				},
				{
					name: "purchasesCount",
					type: "number",
					label: "Покупки",
					defaultValue: 0,
				},
				// Денормализованный агрегат одобренных отзывов — для сортировки
				// каталога по рейтингу (см. product-rating.db.ts).
				{
					name: "ratingAverage",
					type: "number",
					label: "Средняя оценка",
				},
				{
					name: "reviewsCount",
					type: "number",
					defaultValue: 0,
					label: "Одобренных отзывов",
				},
			],
		},

		legacyIdField,
	],
};
