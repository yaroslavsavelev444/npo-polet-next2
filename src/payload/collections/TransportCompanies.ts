import type { CollectionConfig } from "payload";
import { isAdminOrSuperAdmin } from "../access/isAdminOrSuperAdmin.ts";
import { legacyIdField } from "../fields/legacyId.ts";
import { createRevalidateCacheHook } from "../hooks/revalidateCache.ts";

const TransportCompanies: CollectionConfig = {
	slug: "transport-companies",
	labels: {
		singular: "Транспортная компания",
		plural: "Транспортные компании",
	},
	admin: {
		useAsTitle: "name",
		group: "Доставка",
		defaultColumns: ["name", "isActive", "phone"],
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
		afterChange: [createRevalidateCacheHook("transport-companies")],
		afterDelete: [createRevalidateCacheHook("transport-companies")],
	},
	fields: [
		{ label: "Название", name: "name", type: "text", required: true },
		{ label: "Телефон", name: "phone", type: "text" },
		{ label: "Сайт", name: "website", type: "text" },
		{
			name: "trackingUrlTemplate",
			type: "text",
			label: "Шаблон ссылки для отслеживания",
			admin: {
				description:
					"Шаблон URL для отслеживания, например https://track.ru/{trackingNumber}",
			},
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

export default TransportCompanies;
