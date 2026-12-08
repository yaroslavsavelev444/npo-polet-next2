// src/collections/Companies.ts

import type { CollectionConfig } from "payload";
import { isAdminOrSuperAdmin } from "../access/isAdminOrSuperAdmin.ts";
import { ownedByUserOrStaff } from "../access/ownership.ts";
import { legacyIdField } from "../fields/legacyId.ts";
import { createRevalidateCacheHook } from "../hooks/revalidateCache.ts";

export const Companies: CollectionConfig = {
	slug: "companies",
	labels: { singular: "Организация", plural: "Организации" },

	admin: {
		useAsTitle: "companyName",
		defaultColumns: ["companyName", "taxNumber", "contactPerson", "createdAt"],
		group: "Клиенты",
	},

	access: {
		// Владелец — только свои организации, персонал — все. См. ownership.ts.
		read: ownedByUserOrStaff,
		// Создание закрыто для покупателей: поле-владелец `user` не имеет
		// field-level access, поэтому `isLoggedIn` позволял любому вошедшему
		// создать документ, записав в `user` ЧУЖОЙ id (mass assignment), а заодно
		// плодить документы без ограничений. Легитимный путь — сервисы
		// (payload.create с overrideAccess: true), которые подставляют владельца
		// из проверенной сессии; персоналу создание из админки оставлено.
		create: isAdminOrSuperAdmin,
		// Раньше здесь было `isLoggedIn` — любой авторизованный покупатель мог
		// править чужие реквизиты (ИНН, юр. адрес) по прямому id.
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
			index: true,
		},

		{
			name: "companyName",
			type: "text",
			label: "Название организации",
			required: true,
			index: true,
		},

		{
			name: "legalAddress",
			type: "textarea",
			label: "Юридический адрес",
			required: true,
		},

		{
			name: "companyAddress",
			type: "textarea",
			label: "Фактический адрес",
		},

		{
			name: "taxNumber",
			type: "text",
			label: "ИНН",
			required: true,
			index: true,
		},

		// КПП и ОГРН необязательны: у ИП КПП нет, а организации, сохранённые
		// до автозаполнения по ИНН, заведены без них. Нужны в счёте — КПП
		// отличает филиал от головной организации с тем же ИНН.
		{
			name: "kpp",
			type: "text",
			label: "КПП",
		},

		{
			name: "ogrn",
			type: "text",
			label: "ОГРН / ОГРНИП",
		},

		{
			name: "contactPerson",
			type: "text",
			label: "Контактное лицо",
		},

		{
			name: "phone",
			type: "text",
			label: "Телефон",
		},

		{
			name: "email",
			type: "email",
			label: "Электронная почта",
		},

		legacyIdField,
	],

	hooks: {
		beforeChange: [
			({ data }) => {
				if (data?.taxNumber) {
					data.taxNumber = data.taxNumber.replace(/\s/g, "");
				}
				if (data?.kpp) {
					data.kpp = data.kpp.replace(/\s/g, "").toUpperCase();
				}
				if (data?.ogrn) {
					data.ogrn = data.ogrn.replace(/\s/g, "");
				}

				return data;
			},
		],
		afterChange: [createRevalidateCacheHook("companies")],
		afterDelete: [createRevalidateCacheHook("companies")],
	},

	// indexes: [
	//   {
	//     fields: {
	//       taxNumber: 1,
	//       user: 1,
	//     },
	//     options: {
	//       unique: true,
	//     },
	//   },
	//   {
	//     fields: {
	//       companyName: "text",
	//       taxNumber: "text",
	//     },
	//   },
	// ],
};
