export class InvoiceError extends Error {}

export async function invoiceAction<T>(
	action: string,
	run: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; message: string }> {
	try {
		return { ok: true, value: await run() };
	} catch (error) {
		if (error instanceof InvoiceError)
			return { ok: false, message: error.message };
		// Ошибки SQL и почтовых клиентов могут содержать запросы и секреты.
		console.error("[order-invoices] operation failed", action);
		return {
			ok: false,
			message:
				"Операцию не удалось завершить. Обновите данные и проверьте историю.",
		};
	}
}
