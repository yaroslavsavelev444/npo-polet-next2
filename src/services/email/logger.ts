type LogContext = Record<string, unknown>;

function buildPayload(level: string, message: string, context?: LogContext) {
	// Ответ SMTP и адреса получателей могут содержать контактные данные.
	if (
		context?.templateId === "order-created-user" ||
		context?.templateId === "order-created-admin"
	) {
		context = {
			templateId: context.templateId,
			attempt: context.attempt,
			maxAttempts: context.maxAttempts,
		};
	}
	return {
		scope: "email",
		level,
		message,
		...context,
		timestamp: new Date().toISOString(),
	};
}

/**
 * Тонкая обёртка вместо прямого console.* — единая точка, откуда в будущем
 * можно переключиться на pino (уже транзитивная зависимость через Payload)
 * без изменений в остальном email-модуле.
 */
export const emailLogger = {
	info(message: string, context?: LogContext) {
		console.log("[Email]", buildPayload("info", message, context));
	},
	warn(message: string, context?: LogContext) {
		console.warn("[Email]", buildPayload("warn", message, context));
	},
	error(message: string, context?: LogContext) {
		console.error("[Email]", buildPayload("error", message, context));
	},
};
