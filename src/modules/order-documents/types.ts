export const CLOSING_DOCUMENT_TYPES = {
	act: "Акт",
	upd: "УПД",
	waybill: "Накладная",
	other: "Другой документ",
} as const;

export const DOCUMENT_TYPES = { invoice: "Счёт", ...CLOSING_DOCUMENT_TYPES };

export type ClosingDocumentType = keyof typeof CLOSING_DOCUMENT_TYPES;
export type DocumentType = keyof typeof DOCUMENT_TYPES;

export type CustomerDocument = {
	id: string;
	orderId: number;
	orderNumber: string;
	type: DocumentType;
	title: string;
	publishedAt: string | null;
	format: string;
	size: number;
	preview: boolean;
	status: "current" | "history" | "review" | "legacy";
	version: number | null;
	paymentStatus: string | null;
	payable: boolean;
};

export type CustomerDocumentGroup = {
	key: string;
	documents: CustomerDocument[];
};
