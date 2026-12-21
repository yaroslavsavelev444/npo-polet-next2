import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";
import { InvoiceError } from "../../order-invoices/server/errors.ts";
import { rows } from "../../order-invoices/server/staff.ts";
import type { Executor } from "../../support-chat/server/db.ts";

export const orderSnapshot = sql`md5(jsonb_build_array(
	(SELECT jsonb_object_agg(key, value) FROM jsonb_each(to_jsonb(o))
	 WHERE (key='cdek' AND value <> 'null'::jsonb AND o.delivery_include_shipping_in_invoice)
		OR key LIKE 'pricing_%' OR key LIKE 'company_info_%' OR key LIKE 'recipient_%'
		OR key LIKE 'delivery_address_%'
		OR key IN ('order_number', 'payment_method', 'delivery_method',
			'delivery_include_shipping_in_invoice', 'delivery_transport_company_id', 'delivery_pickup_point_id')),
	(SELECT jsonb_agg(to_jsonb(item) ORDER BY item._order) FROM orders_items item WHERE item._parent_id = o.id)
)::text)`;

type OrderMailData = {
	shipping_pending: boolean;
	order_number: string;
	recipient_email: string | null;
	version: string;
	user_id: number | null;
	document_owner_version: number;
	snapshot: string;
	status: string;
	payment_status: string | null;
	payment_method: string | null;
	payment_paid_at: Date | null;
};

export async function orderMailData(
	db: Executor,
	orderId: number,
	lock = false,
): Promise<OrderMailData> {
	const [order] = await rows<OrderMailData>(
		db,
		sql`
		SELECT (o.cdek IS NOT NULL AND o.delivery_include_shipping_in_invoice AND (
			o.cdek->>'confirmed' IS NULL
			OR (o.cdek->>'confirmed')::numeric IS DISTINCT FROM o.pricing_shipping_cost
			OR o.pricing_total IS DISTINCT FROM (o.cdek->>'goods')::numeric + o.pricing_shipping_cost
		)) AS shipping_pending, o.user_id, o.document_owner_version, o.order_number, o.recipient_email, o.status, o.payment_status,
			o.payment_method, o.payment_paid_at, o.updated_at::text AS version, ${orderSnapshot} AS snapshot
		FROM orders o WHERE o.id = ${orderId} ${lock ? sql`FOR UPDATE OF o` : sql``}
	`,
	);
	if (!order) throw new InvoiceError("Заказ не найден.");
	return order;
}

export async function assertOrderEditable(
	payload: Payload,
	db: Executor,
	orderId: number,
	actorId: number,
) {
	const locking = payload.collections.orders.config.lockDocuments;
	if (locking === false || !payload.collections["payload-locked-documents"])
		return;

	const duration = typeof locking === "object" ? locking.duration : 300;
	const [lock] = await rows<{ admin_id: number | null }>(
		db,
		sql`
		SELECT editor.admins_id AS admin_id
		FROM payload_locked_documents locked
		JOIN payload_locked_documents_rels document ON document.parent_id = locked.id
			AND document.path = 'document' AND document.orders_id = ${orderId}
		LEFT JOIN payload_locked_documents_rels editor ON editor.parent_id = locked.id
			AND editor.path = 'user'
		WHERE locked.updated_at >= statement_timestamp() - (${duration} * interval '1 second')
		ORDER BY locked.updated_at DESC, locked.id DESC
		LIMIT 1
		FOR SHARE OF locked
	`,
	);
	if (lock && lock.admin_id !== actorId) {
		throw new InvoiceError(
			"Заказ редактирует другой сотрудник. Документы доступны только для просмотра.",
		);
	}
}
