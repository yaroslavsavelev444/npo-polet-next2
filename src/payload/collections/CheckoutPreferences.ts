import type { CollectionConfig } from "payload";
import { isAdminOrSuperAdmin } from "../access/isAdminOrSuperAdmin.ts";
import { ownedByUserOrStaff } from "../access/ownership.ts";
import { DeliveryMethod } from "./Orders.ts";

export const CheckoutPreferences: CollectionConfig = {
	slug: "checkout-preferences",
	labels: {
		singular: "Настройка оформления заказа",
		plural: "Настройки оформления заказа",
	},

	admin: {
		useAsTitle: "user",
		group: "Магазин",
		description:
			"Сохранённые получатель/адрес для автозаполнения оформления заказа",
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
		// Раньше здесь было `!!req.user` — любой авторизованный покупатель мог
		// переписать чужие сохранённые данные получателя (ФИО, телефон, email,
		// адрес доставки) по прямому id, без всякого повышения привилегий.
		update: ownedByUserOrStaff,
		delete: isAdminOrSuperAdmin,
	},

	fields: [
		{
			name: "cdek",
			label: "СДЭК",
			type: "json",
			admin: { hidden: true },
			access: { update: () => false, create: () => false },
		},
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
			name: "recipient",
			type: "group",
			label: "Сохранённый получатель",
			fields: [
				{ label: "ФИО", name: "fullName", type: "text" },
				// Собственный номер покупателя. В профиле телефон не хранится, а
				// вводится он при каждом оформлении — без этого поля пользователю
				// пришлось бы набирать его заново на каждый заказ.
				{
					name: "customerPhone",
					type: "text",
					label: "Телефон заказчика",
				},
				{
					name: "phone",
					type: "text",
					label: "Телефон получателя",
					admin: {
						description:
							"У предпочтений, сохранённых до разделения номеров, здесь лежит единственный введённый тогда номер — чей именно, неизвестно, поэтому в форму он не подставляется",
					},
				},
				{ label: "Электронная почта", name: "email", type: "email" },
			],
		},

		{
			name: "delivery",
			type: "group",
			label: "Сохранённая доставка",
			fields: [
				{
					name: "method",
					type: "select",
					label: "Способ доставки",
					options: [
						{ label: "Курьер до двери", value: DeliveryMethod.DOOR_TO_DOOR },
						{ label: "Доставка в ПВЗ", value: DeliveryMethod.PICKUP_POINT },
						{ label: "Самовывоз", value: DeliveryMethod.SELF_PICKUP },
					],
				},
				{
					name: "address",
					// Набор полей намеренно повторяет delivery.address в Orders: это
					// черновик будущего заказа, и любое расхождение означало бы, что
					// сохранённый адрес нельзя подставить в форму без потерь.
					type: "group",
					label: "Адрес",
					fields: [
						{ name: "fullAddress", type: "text", label: "Адрес одной строкой" },
						{ label: "Почтовый индекс", name: "postalCode", type: "text" },
						{ label: "Страна", name: "country", type: "text" },
						{ label: "Регион", name: "region", type: "text" },
						{ label: "Район", name: "area", type: "text" },
						{ label: "Город", name: "city", type: "text" },
						{ label: "Населённый пункт", name: "settlement", type: "text" },
						{ label: "Улица", name: "street", type: "text" },
						{ name: "house", type: "text", label: "Дом" },
						{ name: "block", type: "text", label: "Корпус / строение" },
						{ name: "apartment", type: "text", label: "Квартира / офис" },
						{ name: "entrance", type: "text", label: "Подъезд" },
						{ name: "floor", type: "text", label: "Этаж" },
						{ label: "Код ФИАС", name: "fiasId", type: "text" },
						{ label: "Уровень ФИАС", name: "fiasLevel", type: "text" },
						{ label: "Код КЛАДР", name: "kladrId", type: "text" },
						{ label: "Широта", name: "geoLat", type: "text" },
						{ label: "Долгота", name: "geoLon", type: "text" },
						{ label: "Точность координат", name: "qcGeo", type: "text" },
						{
							name: "source",
							type: "select",
							label: "Источник",
							options: [
								{ label: "Подсказки (DaData)", value: "dadata" },
								{ label: "Ручной ввод", value: "manual" },
							],
						},
					],
				},
				{
					name: "transportCompany",
					type: "relationship",
					label: "Транспортная компания",
					relationTo: "transport-companies",
				},
				{
					name: "pickupPoint",
					type: "relationship",
					label: "Пункт выдачи",
					relationTo: "pickup-points",
				},
			],
		},
	],
};
