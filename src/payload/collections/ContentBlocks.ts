import type { CollectionConfig } from "payload";
import xss from "xss";
import { getRelationshipUser } from "../access/getRelationshipUser.ts";
import { isAdminOrSuperAdmin } from "../access/isAdminOrSuperAdmin.ts";
import { createRevalidateCacheHook } from "../hooks/revalidateCache.ts";

export const ContentBlocks: CollectionConfig = {
	slug: "content-blocks",
	labels: { singular: "Блок контента", plural: "Блоки контента" },
	admin: {
		useAsTitle: "title",
		group: "Контент",
		defaultColumns: ["title", "variant", "position", "isActive", "updatedAt"],
		// Скрываем системные поля от редактирования в админке
		listSearchableFields: ["title", "subtitle"],
	},
	access: {
		read: () => true,
		create: isAdminOrSuperAdmin,
		update: isAdminOrSuperAdmin,
		delete: isAdminOrSuperAdmin,
	},
	timestamps: true, // автоматически создаёт createdAt / updatedAt
	hooks: {
		beforeChange: [
			({ data, req }) => {
				if (!data) return data;

				// XSS защита
				if (data.title) data.title = xss(data.title);
				if (data.subtitle) data.subtitle = xss(data.subtitle);
				if (data.description) data.description = xss(data.description);
				if (data.button?.text) {
					data.button.text = xss(data.button.text);
				}

				// Нормализация тегов
				if (Array.isArray(data.tags)) {
					data.tags = data.tags
						.filter(Boolean)
						.map((tag: string) => tag.trim().toLowerCase());
				}

				// Автозаполнение createdBy / updatedBy
				const author = getRelationshipUser(req);

				if (author) {
					if (!data.createdBy) {
						data.createdBy = author;
					}

					data.updatedBy = author;
				}

				return data;
			},
		],
		// getCachedContentBlocks кэширует список с revalidate:false — без этого
		// хука новые/изменённые блоки не появлялись бы на сайте до редеплоя.
		afterChange: [createRevalidateCacheHook("content-blocks")],
		afterDelete: [createRevalidateCacheHook("content-blocks")],
	},
	fields: [
		{
			name: "title",
			type: "text",
			label: "Заголовок",
			required: true,
			maxLength: 200,
		},
		{
			name: "subtitle",
			type: "text",
			label: "Подзаголовок",
			required: true,
			maxLength: 500,
		},
		{
			name: "image",
			type: "relationship",
			label: "Изображение",
			relationTo: "media",
		},

		// === Новая вариация размещения блока ===
		{
			name: "variant",
			type: "select",
			label: "Вариант",
			required: true,
			defaultValue: "default",
			options: [
				{ label: "Стандартный", value: "default" },
				{ label: "Слева изображение", value: "image-left" },
				{ label: "Справа изображение", value: "image-right" },
				{ label: "Только текст", value: "text-only" },
				{ label: "Большое изображение", value: "hero" },
				// Добавляй свои варианты по необходимости
			],
			admin: {
				position: "sidebar",
			},
		},

		{
			name: "button",
			type: "group",
			label: "Кнопка",
			fields: [
				{
					name: "text",
					type: "text",
					label: "Текст",
					maxLength: 50,
				},
				{
					name: "action",
					type: "text",
					label: "Действие",
					validate: (value: string | null | undefined) => {
						if (!value) return true;
						const isValid =
							/^(https?:\/\/|\/)[^\s]+$/.test(value) ||
							/^[a-zA-Z0-9_]+$/.test(value);
						return isValid || "Некорректный формат действия кнопки";
					},
				},
				{
					name: "style",
					type: "select",
					label: "Оформление",
					options: [
						{ label: "Основная", value: "primary" },
						{ label: "Дополнительная", value: "secondary" },
						{ label: "Контурная", value: "outline" },
					],
				},
			],
		},

		{
			name: "description",
			type: "textarea",
			label: "Описание",
			maxLength: 2000,
		},

		{
			name: "position",
			type: "number",
			label: "Позиция",
			defaultValue: 0,
			min: 0,
			index: true,
		},
		{
			name: "isActive",
			type: "checkbox",
			label: "Активен",
			defaultValue: true,
			index: true,
		},

		{
			name: "tags",
			type: "array",
			label: "Метки",
			fields: [
				{
					name: "tag",
					type: "text",
					label: "Метка",
				},
			],
		},

		{
			name: "metadata",
			type: "json",
			label: "Метаданные",
		},

		// Системные поля — скрыты в админке
		{
			name: "createdBy",
			type: "relationship",
			label: "Кто создал",
			relationTo: ["users", "admins"],
			admin: { readOnly: true, position: "sidebar" },
		},
		{
			name: "updatedBy",
			type: "relationship",
			label: "Кто обновил",
			relationTo: ["users", "admins"],
			admin: { readOnly: true, position: "sidebar" },
		},
	],
};
