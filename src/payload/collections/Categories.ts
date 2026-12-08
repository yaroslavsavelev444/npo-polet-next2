import type { CollectionConfig } from "payload";
import { isAdminOrSuperAdmin } from "../access/isAdminOrSuperAdmin.ts";
import { legacyIdField } from "../fields/legacyId.ts";
import { createRevalidateCacheHook } from "../hooks/revalidateCache.ts";
import { generateSlug } from "../utils/generateSlug.ts";

export const Categories: CollectionConfig = {
	slug: "categories",
	labels: { singular: "Категория", plural: "Категории" },
	admin: {
		useAsTitle: "name",
		defaultColumns: ["name", "slug", "isActive", "order"],
	},
	access: {
		read: () => true,
		create: isAdminOrSuperAdmin,
		update: isAdminOrSuperAdmin,
		delete: isAdminOrSuperAdmin,
	},
	hooks: {
		// getCachedCategories кэширует список с revalidate:false — без этого
		// хука изменения категорий не появлялись бы на сайте до редеплоя.
		afterChange: [createRevalidateCacheHook("categories")],
		afterDelete: [createRevalidateCacheHook("categories")],
	},
	fields: [
		{
			name: "name",
			type: "text",
			label: "Название",
			required: true,
			localized: true,
		},
		{
			name: "slug",
			type: "text",
			label: "Адрес в ссылке",
			required: true,
			unique: true,
			hooks: {
				beforeValidate: [generateSlug], // добавлен хук
			},
			admin: {
				position: "sidebar",
			},
		},
		{
			name: "subtitle",
			type: "text",
			label: "Подзаголовок",
			localized: true,
		},
		{
			name: "description",
			type: "textarea",
			label: "Описание",
			localized: true,
		},
		{
			name: "image",
			type: "relationship",
			relationTo: "media",
			label: "Изображение категории",
		},
		{
			name: "order",
			type: "number",
			label: "Порядок",
			defaultValue: 0,
			admin: {
				position: "sidebar",
			},
		},
		{
			name: "isActive",
			type: "checkbox",
			label: "Активен",
			defaultValue: true,
			admin: {
				position: "sidebar",
			},
		},
		{
			name: "metaTitle",
			type: "text",
			label: "Метазаголовок",
			localized: true,
			admin: {
				position: "sidebar",
			},
		},
		{
			name: "metaDescription",
			type: "textarea",
			label: "Метаописание",
			localized: true,
			admin: {
				position: "sidebar",
			},
		},
		{
			name: "keywords",
			type: "array",
			label: "Ключевые слова",
			fields: [{ label: "Ключевое слово", name: "keyword", type: "text" }],
			admin: {
				position: "sidebar",
			},
		},
		legacyIdField,
	],
};
