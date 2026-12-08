import type { CollectionConfig } from "payload";

import { isAdminOrSuperAdmin } from "../access/isAdminOrSuperAdmin.ts";
import { ownedByUserOrStaff } from "../access/ownership.ts";
import { legacyIdField } from "../fields/legacyId.ts";

export const Wishlists: CollectionConfig = {
	slug: "wishlists",
	labels: { singular: "Список избранного", plural: "Списки избранного" },

	admin: {
		useAsTitle: "user",
		defaultColumns: ["user", "updatedAt"],
		group: "Магазин",
	},

	access: {
		// Владелец — только своё, персонал — всё. См. ownership.ts.
		read: ownedByUserOrStaff,
		// Создание закрыто для покупателей: поле-владелец `user` не имеет
		// field-level access, поэтому `isLoggedIn` позволял любому вошедшему
		// создать документ, записав в `user` ЧУЖОЙ id (mass assignment), а заодно
		// плодить документы без ограничений. Легитимный путь — сервисы
		// (payload.create с overrideAccess: true), которые подставляют владельца
		// из проверенной сессии; персоналу создание из админки оставлено.
		create: isAdminOrSuperAdmin,
		// Раньше здесь было `!!req.user` — ЛЮБОЙ авторизованный покупатель мог
		// переписать чужое избранное по прямому id (PATCH /api/wishlists/1),
		// даже не повышая себе роль. Проверка владельца обязательна.
		update: ownedByUserOrStaff,
		delete: isAdminOrSuperAdmin,
	},

	fields: [
		{
			name: "user",
			type: "relationship",
			label: "Пользователь",
			relationTo: "users",
			required: true,
			unique: true,
			index: true,
		},

		{
			name: "items",
			type: "array",
			label: "Позиции",
			minRows: 0,

			fields: [
				{
					name: "product",
					type: "relationship",
					label: "Товар",
					relationTo: "products",
					required: true,
				},

				{
					name: "addedAt",
					type: "date",
					label: "Добавлено",
					defaultValue: () => new Date().toISOString(),
				},

				{
					name: "notes",
					type: "textarea",
					label: "Заметки",
					maxLength: 500,
				},
			],
		},

		{
			name: "totalItems",
			type: "number",
			label: "Всего позиций",
			admin: {
				readOnly: true,
			},
		},

		legacyIdField,
	],

	hooks: {
		beforeChange: [
			({ data }) => {
				data.totalItems = data.items?.length ?? 0;

				return data;
			},
		],
	},
};
