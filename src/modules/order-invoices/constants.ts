export const INVOICE_MAX_BYTES = 10 * 1024 * 1024;
export const INVOICE_COMMENT_LIMIT = 2000;

export const INVOICE_TYPES = {
	pdf: "application/pdf",
	xls: "application/vnd.ms-excel",
	xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;

export const INVOICE_ACCEPT = Object.keys(INVOICE_TYPES)
	.map((type) => `.${type}`)
	.join(",");

export function invoiceId(value: unknown): string {
	if (
		typeof value !== "string" ||
		!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
	) {
		throw new Error("Некорректный идентификатор счёта.");
	}
	return value.toLowerCase();
}

export function recordId(value: unknown): number {
	if (
		typeof value !== "number" ||
		!Number.isInteger(value) ||
		value < 1 ||
		value > 2_147_483_647
	) {
		throw new Error("Некорректный номер записи.");
	}
	return value;
}
