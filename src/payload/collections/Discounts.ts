// src/payload/collections/Discounts.ts

import type { CollectionConfig } from "payload";
import { getRelationshipUser } from "../access/getRelationshipUser.ts";
import { isAdminOrSuperAdmin } from "../access/isAdminOrSuperAdmin.ts";
import { legacyIdField } from "../fields/legacyId.ts";
import { createRevalidateCacheHook } from "../hooks/revalidateCache.ts";

export const DiscountType = {
	PERCENTAGE: "percentage",
	FIXED: "fixed",
	QUANTITY_BASED: "quantity_based",
} as const;
export type DiscountTypeType = (typeof DiscountType)[keyof typeof DiscountType];

export const Discounts: CollectionConfig = {
	slug: "discounts",
	labels: { singular: "Скидка", plural: "Скидки" },
	admin: {
		useAsTitle: "name",
		group: "Скидки и промокоды",
		defaultColumns: [
			"name",
			"type",
			"discountPercent",
			"isActive",
			"priority",
			"updatedAt",
		],
	},
	access: {
		read: () => true,
		create: isAdminOrSuperAdmin,
		update: isAdminOrSuperAdmin,
		delete: isAdminOrSuperAdmin,
	},
	hooks: {
		beforeChange: [
			({ req, data }) => {
				const author = getRelationshipUser(req);
				if (author) {
					if (!data.createdBy) {
						data.createdBy = author;
					}

					data.updatedBy = author;
				}
			},
		],
		// Discounts are cached with revalidate:false — without this, admin edits
		// would never be visible to shoppers until a redeploy.
		afterChange: [createRevalidateCacheHook("discounts")],
		afterDelete: [createRevalidateCacheHook("discounts")],
	},
	fields: [
		{ label: "Название", name: "name", type: "text", required: true },
		{ label: "Описание", name: "description", type: "textarea" },
		{
			name: "type",
			type: "select",
			label: "Тип",
			required: true,
			defaultValue: DiscountType.PERCENTAGE,
			options: [
				{ label: "Процентная", value: DiscountType.PERCENTAGE },
				{ label: "Фиксированная", value: DiscountType.FIXED },
				{ label: "По количеству", value: DiscountType.QUANTITY_BASED },
			],
		},
		{
			label: "Скидка, %",
			name: "discountPercent",
			type: "number",
			min: 0,
			max: 100,
		},
		{
			label: "Фиксированная сумма",
			name: "fixedAmount",
			type: "number",
			min: 0,
		},
		{
			label: "Минимальное количество товаров",
			name: "minTotalQuantity",
			type: "number",
			min: 1,
		},
		{
			label: "Минимальная сумма заказа",
			name: "minTotalAmount",
			type: "number",
			min: 0,
		},
		{
			label: "На все товары",
			name: "appliesToAllProducts",
			type: "checkbox",
			defaultValue: true,
		},
		{
			name: "applicableCategories",
			type: "relationship",
			label: "Категории со скидкой",
			relationTo: "categories",
			hasMany: true,
		},
		{
			name: "applicableProducts",
			type: "relationship",
			label: "Товары со скидкой",
			relationTo: "products",
			hasMany: true,
		},
		{
			label: "Активен",
			name: "isActive",
			type: "checkbox",
			defaultValue: true,
			index: true,
		},
		{
			label: "Бессрочно",
			name: "isUnlimited",
			type: "checkbox",
			defaultValue: false,
		},
		{
			name: "startAt",
			type: "date",
			label: "Начало действия",
			required: true,
			defaultValue: () => new Date().toISOString(),
		},
		{ label: "Окончание действия", name: "endAt", type: "date" },
		{
			name: "priority",
			type: "number",
			label: "Приоритет",
			defaultValue: 1,
			min: 1,
			max: 10,
			index: true,
		},
		{
			name: "code",
			type: "text",
			label: "Код",
			unique: true,
			index: true,
			hooks: {
				beforeValidate: [
					({ value }) => (value ? String(value).trim().toUpperCase() : value),
				],
			},
		},
		{
			name: "totalUses",
			type: "number",
			label: "Количество применений",
			defaultValue: 0,
			admin: { readOnly: true },
		},
		{
			name: "totalDiscountAmount",
			type: "number",
			label: "Общая сумма скидок",
			defaultValue: 0,
			admin: { readOnly: true },
		},
		{
			name: "createdBy",
			type: "relationship",
			label: "Кто создал",
			relationTo: "admins",
			admin: { readOnly: true },
		},
		{
			name: "updatedBy",
			type: "relationship",
			label: "Кто обновил",
			relationTo: "admins",
			admin: { readOnly: true },
		},
		{
			name: "isCurrentlyActive",
			type: "checkbox",
			label: "Действует сейчас",
			virtual: true,
			admin: { readOnly: true },
			hooks: {
				afterRead: [
					({ data }) => {
						const now = new Date();
						if (!data?.isActive) return false;
						if (data.startAt && now < new Date(data.startAt)) return false;
						if (!data.isUnlimited && data.endAt && now > new Date(data.endAt))
							return false;
						return true;
					},
				],
			},
		},

		legacyIdField,
	],
	timestamps: true,
	// indexes: [
	//   { fields: { isActive: 1, startAt: 1, endAt: 1 } },
	//   { fields: { priority: 1, createdAt: -1 } },
	// ],
};
