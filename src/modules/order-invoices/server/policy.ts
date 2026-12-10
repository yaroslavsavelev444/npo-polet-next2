import { z } from "zod";

export function orderMailAddress(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const address = value.trim();
	if (!z.email().safeParse(address).success) return null;
	const at = address.lastIndexOf("@");
	const domain = address.slice(at + 1).toLowerCase();
	if (/(?:^|\.)(?:invalid|localhost|test|example)$/.test(domain)) return null;
	return `${address.slice(0, at)}@${domain}`;
}

export function canMoveToPaymentPending(order: {
	payment_method: string | null;
	payment_status: string | null;
	payment_paid_at: Date | null;
	status: string;
}) {
	return (
		order.payment_method === "invoice" &&
		!order.payment_paid_at &&
		(order.payment_status === null || order.payment_status === "failed") &&
		order.status !== "cancelled" &&
		order.status !== "refunded"
	);
}
