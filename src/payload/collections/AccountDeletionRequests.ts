import type { CollectionConfig } from "payload";
import { isAdminOrSuperAdmin } from "../access/isAdminOrSuperAdmin.ts";

/**
 * Immutable operational/audit record for an account deletion request.
 *
 * `user` is deliberately nullable: it is cleared in the same database
 * transaction that deletes the account. `subjectReference` is an HMAC, not an
 * identifier, and is retained only as a minimal proof that the request was
 * processed.
 */
export const AccountDeletionRequests: CollectionConfig = {
	slug: "account-deletion-requests",
	labels: {
		singular: "Запрос на удаление аккаунта",
		plural: "Запросы на удаление аккаунтов",
	},
	admin: {
		group: "Система",
		useAsTitle: "subjectReference",
		defaultColumns: ["status", "scheduledFor", "requestedAt", "executedAt"],
		description:
			"Заявки на удаление аккаунта. Доступны только уполномоченным сотрудникам.",
	},
	access: {
		// The public UI uses the application service with an authenticated Payload
		// request; no direct REST/Admin API mutations by a user are allowed.
		read: isAdminOrSuperAdmin,
		create: () => false,
		update: isAdminOrSuperAdmin,
		delete: () => false,
	},
	fields: [
		{
			name: "user",
			type: "relationship",
			label: "Пользователь",
			relationTo: "users",
			index: true,
			admin: { position: "sidebar", readOnly: true },
		},
		{
			name: "subjectReference",
			type: "text",
			label: "Идентификатор владельца аккаунта",
			required: true,
			index: true,
			admin: {
				readOnly: true,
				description: "Односторонний HMAC для минимального журнала исполнения",
			},
		},
		{
			name: "status",
			type: "select",
			label: "Статус",
			required: true,
			defaultValue: "pending",
			index: true,
			options: [
				{ label: "Ожидает окончания периода", value: "pending" },
				{ label: "Отменена пользователем", value: "cancelled" },
				{ label: "Выполняется", value: "executing" },
				{ label: "Выполнена", value: "completed" },
				{ label: "Требует ручной обработки", value: "failed" },
			],
			admin: { position: "sidebar", readOnly: true },
		},
		{
			name: "requestedAt",
			type: "date",
			label: "Дата запроса",
			required: true,
			index: true,
			admin: { readOnly: true },
		},
		{
			name: "scheduledFor",
			type: "date",
			label: "Запланирован на",
			required: true,
			index: true,
			admin: { readOnly: true },
		},
		{
			label: "Отменён",
			name: "cancelledAt",
			type: "date",
			admin: { readOnly: true },
		},
		{
			label: "Выполнен",
			name: "executedAt",
			type: "date",
			admin: { readOnly: true },
		},
		{
			name: "executionLeaseUntil",
			type: "date",
			label: "Заблокирован до",
			admin: {
				readOnly: true,
				description: "Защита от параллельного выполнения worker-ами",
			},
		},
		{
			name: "executionAttempts",
			type: "number",
			label: "Попытки выполнения",
			defaultValue: 0,
			admin: { readOnly: true },
		},
		{
			name: "lastErrorCode",
			type: "text",
			label: "Код последней ошибки",
			admin: {
				readOnly: true,
				description: "Технический код без персональных данных",
			},
		},
		{
			name: "retentionJustification",
			type: "textarea",
			label: "Основание хранения данных",
			required: true,
			defaultValue:
				"Минимальный журнал исполнения права субъекта данных; персональные данные и связь с аккаунтом удаляются после завершения.",
			admin: { readOnly: true },
		},
	],
};
