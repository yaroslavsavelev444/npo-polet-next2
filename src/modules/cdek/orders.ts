import { sql } from "@payloadcms/db-postgres";
import {
	APIError,
	type CollectionBeforeChangeHook,
	type Payload,
} from "payload";
import { z } from "zod";
import type { Order } from "../../../payload-types.ts";
import { getTransactionDatabase } from "../../payload/services/transaction.db.ts";
import { assertOrderEditable } from "../order-documents/server/order.ts";
import { liveStaff } from "../order-invoices/server/staff.ts";
import {
	type Executor,
	queryOne,
	withTransaction,
} from "../support-chat/server/db.ts";
import {
	admit,
	bill,
	type Config,
	customerAmount,
	type Line,
	maxPlaces,
	money,
	type Place,
	type PublicOrder,
	parcel,
	positive,
	Rejected,
	validatePlaces,
} from "./domain.ts";

export function frozen(
	status: string,
	payment?: string | null,
	paid?: unknown,
) {
	return (
		!!paid ||
		["paid", "refunded", "partially_refunded"].includes(payment ?? "") ||
		["cancelled", "refunded", "delivered"].includes(status)
	);
}
const relation = (v: unknown) =>
	typeof v === "object" && v && "id" in v ? v.id : v;
function terms(o: Order) {
	const d = o.delivery;
	const address = d?.address;
	return JSON.stringify([
		d?.method,
		relation(d?.transportCompany),
		!!d?.includeShippingInInvoice,
		address &&
			Object.entries(address)
				.filter(([, v]) => v)
				.sort(),
		o.payment?.method,
		o.companyInfo &&
			Object.entries(o.companyInfo)
				.filter(([, v]) => v)
				.map(([k, v]) => [k, relation(v)])
				.sort(),
		o.items?.map((i) => [
			relation(i.product),
			i.quantity,
			i.unitPrice,
			i.totalPrice,
			i.discount || 0,
		]),
		o.pricing?.subtotal,
		o.pricing?.discount ?? 0,
		o.pricing?.currency,
	]);
}
export const guardOrder: CollectionBeforeChangeHook<Order> = async ({
	data,
	req,
	originalDoc: prev,
	operation,
}) => {
	delete data.cdek;
	if (operation !== "update" || !prev?.cdek) return data;
	const tx = await req.transactionID;
	if (!tx) throw new APIError("Для изменения заказа нужна транзакция", 409);
	const db = getTransactionDatabase(req.payload, tx);
	const saved = await queryOne(
		db,
		sql`SELECT cdek, updated_at FROM orders WHERE id=${prev.id} FOR UPDATE`,
	);
	const current = saved?.cdek as PublicOrder;
	if (
		!current ||
		current.revision !== (prev.cdek as PublicOrder).revision ||
		new Date(saved!.updated_at as string).getTime() !==
			Date.parse(prev.updatedAt)
	)
		throw new APIError("Заказ изменился. Обновите страницу.", 409);
	const next = {
		...prev,
		...data,
		delivery: {
			...prev.delivery,
			...data.delivery,
			address: { ...prev.delivery.address, ...data.delivery?.address },
		},
		payment: { ...prev.payment, ...data.payment },
		pricing: { ...prev.pricing, ...data.pricing },
	} as Order;
	const changed = terms(prev) !== terms(next);
	if (changed) {
		if (
			frozen(prev.status, prev.payment.status, prev.payment.paidAt) ||
			frozen(next.status, next.payment.status, next.payment.paidAt)
		)
			throw new APIError(
				"Условия оплаченного или закрытого заказа защищены",
				409,
			);
		if (
			next.delivery.method !== prev.delivery.method ||
			relation(next.delivery.transportCompany) !==
				relation(prev.delivery.transportCompany) ||
			next.payment.method !== "invoice" ||
			next.pricing.currency !== "RUB"
		)
			throw new APIError(
				"Нельзя менять перевозчика, способ получения, валюту или способ оплаты заказа СДЭК",
				409,
			);
		await ensureIdle(db, prev.id);
		current.confirmed = null;
		current.changed = true;
		current.revision++;
		current.invoice = !!next.delivery.includeShippingInInvoice;
		current.goods = money.parse(
			Math.round((next.pricing.subtotal - (next.pricing.discount ?? 0)) * 100) /
				100,
		);
		await db.execute(
			sql`UPDATE orders SET cdek_private=jsonb_set(cdek_private,'{resets}',coalesce(cdek_private->'resets','[]'::jsonb)||jsonb_build_array(jsonb_build_object('actor',${String(req.user?.id ?? "system")}::text,'at',now(),'before',cdek->'confirmed','reason','Изменены условия заказа'))) WHERE id=${prev.id}`,
		);
		data.cdek = current;
	}
	data.pricing = {
		...next.pricing,
		shippingCost: current.invoice ? (current.confirmed ?? 0) : 0,
		total: bill(current.goods, current.invoice, current.confirmed),
	};
	return data;
};
async function ensureIdle(db: Executor, id: number) {
	if (
		await queryOne(
			db,
			sql`SELECT 1 FROM order_invoice_attempts a JOIN order_invoices i ON a.invoice_id=i.id WHERE i.order_id=${id} AND a.smtp_status='sending'`,
		)
	)
		throw new Rejected("Дождитесь завершения отправки счёта");
}
type History = {
	actor: number;
	at: string;
	before: number | null;
	amount: number;
	reason: string;
	agreed: boolean;
	places: Place[];
};
export type Shipment = {
	initial: PublicOrder & {
		places: Place[];
		reason: string;
		handover: string;
		origin: number;
		sender: string;
	};
	history: History[];
};
type RecordData = {
	cdek: PublicOrder;
	cdek_private: Shipment;
	version: string;
	status: string;
	payment_status: string;
	payment_paid_at: Date | null;
	lines: Line[];
	delivery_address_city: string;
	delivery_address_settlement: string;
	delivery_address_street: string;
	delivery_address_house: string;
	delivery_address_block: string;
	delivery_address_postal_code: string;
	delivery_address_full_address: string;
};
export async function readShipment(db: Executor, id: number, lock = false) {
	const row = (await queryOne(
		db,
		sql`SELECT cdek,cdek_private,updated_at::text AS version,status,payment_status,payment_paid_at,delivery_address_city,delivery_address_settlement,delivery_address_street,delivery_address_house,delivery_address_block,delivery_address_postal_code,delivery_address_full_address,
 (SELECT jsonb_agg(jsonb_build_object('product',product_id,'quantity',quantity) ORDER BY _order) FROM orders_items WHERE _parent_id=o.id) AS lines
 FROM orders o WHERE id=${id} ${lock ? sql`FOR UPDATE` : sql``}`,
	)) as RecordData | null;
	if (!row?.cdek || !row.cdek_private) throw new Rejected("Нет данных СДЭК");
	return row;
}
export const decision = z.object({
	id: positive,
	version: z.string().min(1).max(64),
	places: z.array(parcel).max(maxPlaces),
	amount: money,
	reason: z.string().trim().min(3).max(400),
	agreed: z.boolean(),
});
export function confirmCost(c: PublicOrder, amount: number, agreed: boolean) {
	if (!money.safeParse(amount).success || amount <= 0)
		throw new Rejected("Укажите положительную стоимость доставки");
	if (amount !== customerAmount(amount, c.invoice))
		throw new Rejected(
			"Округлите стоимость доставки в счёте вверх до сотни рублей",
		);
	if (
		(amount !== c.price?.amount ||
			c.changed ||
			(c.confirmed != null && c.confirmed !== amount)) &&
		!agreed
	)
		throw new Rejected(
			"Согласуйте условия с покупателем и зафиксируйте согласование",
		);
	return { ...c, confirmed: amount, changed: false, revision: c.revision + 1 };
}
export async function confirmShipment(
	payload: Payload,
	actor: number,
	data: z.infer<typeof decision>,
	config: Config,
	settingsVersion: string,
) {
	return withTransaction(payload, async (db) => {
		await liveStaff(db, actor, true);
		await assertOrderEditable(payload, db, data.id, actor);
		const row = await readShipment(db, data.id, true);
		if (
			row.version !== data.version ||
			frozen(row.status, row.payment_status, row.payment_paid_at)
		)
			throw new Rejected("Заказ изменён или закрыт. Обновите страницу.");
		const settings = await queryOne(
			db,
			sql`SELECT updated_at FROM cdek FOR SHARE`,
		);
		if (
			!settings ||
			new Date(settings.updated_at as string).toISOString() !== settingsVersion
		)
			throw new Rejected("Настройки изменились. Повторите проверку.");
		await ensureIdle(db, data.id);
		admit(config, row.lines);
		if (!(row.cdek.invoice ? config.invoice : config.separate))
			throw new Rejected("Проверьте режим оплаты");
		const places = validatePlaces(row.lines, data.places);
		const next = confirmCost(row.cdek, data.amount, data.agreed);
		const audit = row.cdek_private;
		audit.history.push({
			actor,
			at: new Date().toISOString(),
			before: row.cdek.confirmed ?? row.cdek.price?.amount ?? null,
			amount: data.amount,
			reason: data.reason,
			agreed: data.agreed,
			places,
		});
		const total = bill(next.goods, next.invoice, data.amount);
		await db.execute(sql`UPDATE orders SET cdek=${JSON.stringify(next)}::jsonb,cdek_private=${JSON.stringify(audit)}::jsonb,
 pricing_shipping_cost=${next.invoice ? data.amount : 0},pricing_total=${total},updated_at=clock_timestamp() WHERE id=${data.id}`);
		return total;
	});
}
