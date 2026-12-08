import type { CollectionConfig } from "payload";
import { isAdminOrSuperAdmin } from "../access/isAdminOrSuperAdmin.ts";
import { legacyIdField } from "../fields/legacyId.ts";
import { createRevalidateCacheHook } from "../hooks/revalidateCache.ts";

const PickupPoints: CollectionConfig = {
	slug: "pickup-points",
	labels: { singular: "Пункт выдачи", plural: "Пункты выдачи" },
	admin: {
		useAsTitle: "name",
		group: "Доставка",
		defaultColumns: ["name", "city", "isActive"],
	},
	access: {
		read: () => true,
		// Явно перечисляем ВСЕ операции. Payload подставляет неуказанным свой
		// дефолт — `({ req }) => Boolean(req.user)` (см.
		// node_modules/payload/dist/auth/defaultAccess.js и
		// addDefaultsToCollectionConfig), а `req.user` — это в том числе
		// обычный покупатель из коллекции `users`. То есть коллекция, где был
		// объявлен только `read`, оставалась открытой на запись любому
		// зарегистрированному пользователю через POST/PATCH/DELETE
		// /api/<slug>: контент публичных страниц и справочники доставки можно
		// было править и удалять из обычного аккаунта.
		create: isAdminOrSuperAdmin,
		update: isAdminOrSuperAdmin,
		delete: isAdminOrSuperAdmin,
	},
	hooks: {
		afterChange: [createRevalidateCacheHook("pickup-points")],
		afterDelete: [createRevalidateCacheHook("pickup-points")],
	},
	fields: [
		{ label: "Название", name: "name", type: "text", required: true },
		{ label: "Адрес", name: "address", type: "text", required: true },
		{ label: "Город", name: "city", type: "text" },
		{ label: "Телефон", name: "phone", type: "text" },
		{ label: "Часы работы", name: "workingHours", type: "text" },
		{
			name: "coordinates",
			type: "group",
			label: "Координаты",
			fields: [
				{ label: "Широта", name: "lat", type: "number" },
				{ label: "Долгота", name: "lng", type: "number" },
			],
		},
		{
			name: "isActive",
			type: "checkbox",
			label: "Активен",
			defaultValue: true,
			index: true,
			admin: {
				position: "sidebar",
				description: "Показывать при оформлении заказа",
			},
		},

		legacyIdField,
	],
};

export default PickupPoints;
