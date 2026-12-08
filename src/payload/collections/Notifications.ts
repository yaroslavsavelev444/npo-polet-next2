import type { CollectionConfig } from "payload";
import { isAdminOrSuperAdmin } from "../access/isAdminOrSuperAdmin.ts";
import { ownedByUserOrStaff } from "../access/ownership.ts";

export const Notifications: CollectionConfig = {
	slug: "notifications",
	labels: { singular: "Уведомление", plural: "Уведомления" },

	admin: {
		useAsTitle: "title",
		group: "Система",
		defaultColumns: [
			"title",
			"user",
			"type",
			"isRead",
			"pushStatus",
			"createdAt",
		],
	},

	access: {
		// Владелец видит и помечает прочитанными только свои уведомления,
		// персонал — все. См. ownership.ts.
		//
		// Кастомный роут app/api/notifications/route.ts перекрывает только сам
		// путь /api/notifications — обращение по id (/api/notifications/42)
		// уходит в REST Payload и упирается ровно в этот access. Раньше проверка
		// шла по одному req.user.role, поэтому покупатель с role=superadmin читал
		// и правил чужие уведомления по прямому id.
		read: ownedByUserOrStaff,
		create: isAdminOrSuperAdmin,
		update: ownedByUserOrStaff,
		delete: isAdminOrSuperAdmin,
	},

	timestamps: true,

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
			name: "type",
			type: "select",
			label: "Тип",
			defaultValue: "system",
			options: [
				{ label: "Системное", value: "system" },
				{ label: "Совпадение по подписке", value: "subscription_match" },
				{ label: "Чат", value: "chat" },
				{ label: "Отзыв", value: "review" },
				{ label: "Заказ", value: "order" },
				{ label: "Акция", value: "promotion" },
				{ label: "Скидка", value: "discount" },
				{ label: "Товар", value: "product" },
				{ label: "Вход с нового устройства", value: "login_from_new_device" },
				// Добавлено для системы уведомлений (см. notificationCenter.ts):
				// security — вход/пароль/блокировка по попыткам, account — действия
				// администратора и изменения профиля.
				{ label: "Безопасность", value: "security" },
				{ label: "Аккаунт", value: "account" },
			],
			index: true,
		},

		{
			name: "title",
			type: "text",
			label: "Заголовок",
			required: true,
			maxLength: 200,
		},

		{
			name: "body",
			type: "textarea",
			label: "Текст уведомления",
			required: true,
		},

		{
			name: "data",
			type: "json",
			label: "Данные",
		},

		{
			name: "link",
			type: "text",
			label: "Ссылка",
		},

		{
			name: "isRead",
			type: "checkbox",
			label: "Прочитано",
			defaultValue: false,
			index: true,
		},

		{
			name: "readAt",
			type: "date",
			label: "Время прочтения",
			admin: {
				readOnly: true,
			},
		},

		{
			name: "pushStatus",
			type: "select",
			label: "Статус отправки уведомления",
			defaultValue: "pending",
			options: [
				{ label: "Ожидает отправки", value: "pending" },
				{ label: "Отправлено", value: "sent" },
				{ label: "Ошибка отправки", value: "failed" },
			],
		},
	],

	hooks: {
		beforeChange: [
			({ data, originalDoc }) => {
				if (data?.isRead && !originalDoc?.isRead) {
					data.readAt = new Date().toISOString();
				}

				return data;
			},
		],
	},
};
