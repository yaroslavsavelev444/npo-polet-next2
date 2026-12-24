// src/payload/collections/Admins.ts

import type { CollectionConfig } from "payload";
import { SUPPORT_TOPICS } from "../../modules/support-chat/lib/constants.ts";
import { renderAdminReset } from "../../services/email/templates/auth/payload-reset.template.ts";
import { isSuperAdminUser } from "../access/isSuperAdmin.ts";

export const Admins: CollectionConfig = {
	slug: "admins",
	labels: { singular: "Администратор", plural: "Администраторы" },

	admin: {
		useAsTitle: "email",
		group: "Система",
		description: "Учётные записи персонала. НЕ связано с покупателями (users).",
	},

	auth: {
		forgotPassword: {
			generateEmailHTML: (args) => renderAdminReset(args?.token ?? "").html,
		},
		tokenExpiration: 60 * 60 * 8,

		maxLoginAttempts: 5,

		lockTime: 15 * 60 * 1000,

		// ВАЖНО: в установленной версии Payload (3.85.1) имя auth-cookie задаётся
		// ТОЛЬКО глобально, через `cookiePrefix` в payload.config.ts (по умолчанию
		// "payload" → cookie "payload-token"), и одинаково для ВСЕХ auth-коллекций
		// сразу — `auth.cookies` каждой отдельной коллекции такого свойства не
		// имеет (см. IncomingAuthType в node_modules/payload/dist/auth/types.d.ts).
		// То есть развести admins и users по разным именам cookie на уровне
		// коллекции в этой версии Payload архитектурно невозможно — и это не
		// баг: раз admin.npo-polet.ru и npo-polet.ru — разные хосты, а cookie
		// здесь ставится без Domain (host-only), браузер и так хранит её отдельно
		// для каждого хоста и коллизии со стороны customer-сессии не будет.
		// Настоящая причина 403 на Settings/Media и 400 на logout — не эта
		// cookie, а ALLOWED_ORIGINS/CSRF в payload.config.ts, см. подробный
		// комментарий там.
		cookies: {
			secure: process.env.NODE_ENV === "production",

			sameSite: "Lax",
		},
	},

	access: {
		read: ({ req }) => {
			if (req.user?.collection !== "admins") return false;
			return req.user.role === "superadmin" || { id: { equals: req.user.id } };
		},
		// Создавать нового админа может ТОЛЬКО superadmin. Публичная регистрация невозможна в принципе.
		create: ({ req }) =>
			req.user?.collection === "admins" && req.user?.role === "superadmin",
		update: ({ req }) => {
			if (req.user?.collection !== "admins") return false;
			if (req.user.role === "superadmin") return true;
			return { id: { equals: req.user.id } }; // обычный admin правит только себя
		},
		delete: ({ req }) =>
			req.user?.collection === "admins" && req.user?.role === "superadmin",
	},

	fields: [
		{ name: "name", type: "text", required: true, label: "Имя" },
		{
			name: "role",
			type: "select",
			label: "Роль",
			access: {
				update: ({ req }) =>
					req.user?.collection === "admins" && req.user?.role === "superadmin",
			},
			required: true,
			defaultValue: "admin",
			options: [
				{ label: "Администратор", value: "admin" },
				{ label: "Суперадминистратор", value: "superadmin" },
			],
		},
		// Чат поддержки. Менеджер = любой сотрудник с доступом в админку:
		// новый администратор сразу получает диалоги, отдельной роли или
		// отметки нет (решение владельца, 11.10.2026). Здесь — только то, как
		// его видит покупатель, и на каких темах он специализируется.
		{
			name: "support",
			type: "group",
			label: "Чат поддержки",
			fields: [
				{
					name: "displayName",
					type: "text",
					label: "Имя для покупателей",
					admin: {
						description:
							"Только имя, например «Анна». Пусто — берётся поле «Имя».",
					},
				},
				{
					name: "avatar",
					access: {
						read: ({ req }) => isSuperAdminUser(req.user),
						update: ({ req }) => isSuperAdminUser(req.user),
					},
					type: "upload",
					relationTo: "media",
					label: "Фото для покупателей",
				},
				{
					name: "topics",
					type: "select",
					hasMany: true,
					label: "Темы",
					options: SUPPORT_TOPICS.map(({ value, label }) => ({ value, label })),
					admin: {
						description:
							"При автоматическом распределении диалоги этих тем достаются в первую очередь. Пусто — любые.",
					},
				},
			],
		},
		{
			name: "corporateMail",
			type: "ui",
			admin: {
				components: {
					Field: "@/modules/order-invoices/admin/StaffMailbox#StaffMailbox",
				},
			},
		},
	],
};
