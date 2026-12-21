import { randomUUID } from "node:crypto";
import { sql } from "@payloadcms/db-postgres";
import type { Payload, PayloadRequest } from "payload";
import { z } from "zod";
import { checkRateLimit } from "@/modules/auth/lib/rateLimit";
import { redis } from "@/modules/auth/lib/redis";
import { getRequestMeta } from "@/modules/auth/lib/utils";
import { buildCartView } from "@/modules/cart/lib/build-cart-view";
import type { CartView } from "@/modules/cart/types";
import { normalizeAddress } from "@/modules/checkout/lib/address";
import { getCheckoutCartKey } from "@/modules/checkout/lib/checkout-attempt";
import { calculateCheckoutPricing } from "@/modules/checkout/lib/checkout-pricing";
import { deliverySchema } from "@/modules/checkout/lib/checkout-schema";
import { normalizePromoCode } from "@/modules/promo/lib/promo-code";
import type { Executor } from "@/modules/support-chat/server/db";
import { queryOne } from "@/modules/support-chat/server/db";
import { getCartByUserId } from "@/payload/services/carts.service";
import { loadPromoCodeLookup } from "@/payload/services/promo-codes.service";
import { calculate, cities, points, suggestions } from "./calculator";
import {
	type Config,
	configSchema,
	denied,
	type Flags,
	type Offer,
	type PublicOrder,
	pack,
	publicPrice,
	Rejected,
	ready,
	unavailable,
} from "./domain";
import { bounded, cache, client, credentials, digest, namespace } from "./http";

type Delivery = z.infer<typeof deliverySchema>;
export const store = cache(redis);
export async function limit(id: string, scope: string, count: number) {
	const { ip } = await getRequestMeta();
	const results = await bounded(
		Promise.all(
			[
				["user" + id, count],
				["ip" + ip, count * 4],
			].map(([key, n]) =>
				checkRateLimit("cdek:" + scope + ":" + digest(key), Number(n), 60000, {
					failClosed: true,
				}),
			),
		),
	);
	if (results.some((r) => !r.allowed))
		throw new Rejected("Слишком много запросов. Повторите через минуту.");
}
export async function configuration(
	payload: Payload,
	req?: Partial<PayloadRequest>,
) {
	const data = await payload.findGlobal({
		slug: "cdek",
		depth: 0,
		overrideAccess: true,
		req,
	});
	const parsed = configSchema.safeParse(data);
	if (!parsed.success)
		throw new Rejected("Проверьте правила СДЭК в настройках");
	return parsed.data;
}
export function storefront() {
	const keys = credentials();
	if (!keys || keys.env !== "production" || process.env.CDEK_ENABLED !== "true")
		throw new Rejected("СДЭК сейчас отключён");
	return keys;
}
export function lines(cart: CartView) {
	if (cart.unavailable.length || !cart.validation.isValid)
		throw new Rejected(denied);
	return cart.items.map((i) => ({
		product: Number(i.product.id),
		quantity: i.quantity,
	}));
}
export function flags(c: Config, cart: CartView): Flags {
	const off = { pickup: false, door: false, invoice: false, separate: false };
	try {
		storefront();
		const p = pack(c, lines(cart));
		if (!c.invoice && !c.separate) throw new Rejected(unavailable);
		const can = (method: string) =>
			Boolean(
				c.manual ||
					(p.places.length &&
						c.calculate &&
						ready(c) &&
						c.tariffs?.some((t) => t.method === method)),
			);
		const pickup = Boolean(c.pickup && can("pickup_point")),
			door = Boolean(c.door && can("door_to_door"));
		return {
			pickup,
			door,
			invoice: !!c.invoice,
			separate: !!c.separate,
			mapKey: c.map ? process.env.CDEK_MAP_KEY : undefined,
			reason:
				!pickup && !door
					? "Для этого заказа СДЭК сейчас недоступен"
					: undefined,
		};
	} catch (e) {
		return { ...off, reason: e instanceof Rejected ? e.message : unavailable };
	}
}
export async function carrier(
	db: Executor,
	id: string | undefined,
	lock = false,
) {
	if (!id || !/^\d{1,9}$/.test(id))
		throw new Rejected("Выберите транспортную компанию");
	const row = await queryOne(
		db,
		sql`SELECT provider FROM transport_companies WHERE id=${Number(id)} AND is_active IS TRUE ${lock ? sql`FOR SHARE` : sql``}`,
	);
	if (!row) throw new Rejected("Компания недоступна. Выберите другую.");
	return row.provider === "cdek";
}
function check(c: Config, cart: CartView, d: Delivery) {
	const f = flags(c, cart);
	const pickup = d.method === "pickup_point";
	if (
		!d.cdek?.city ||
		d.method === "self_pickup" ||
		!(pickup ? f.pickup : f.door) ||
		pickup !== Boolean(d.cdek.point) ||
		!(d.includeShippingInInvoice ? f.invoice : f.separate)
	)
		throw new Rejected(f.reason || "Проверьте выбор СДЭК и порядок оплаты");
	if (
		!pickup &&
		(!d.address?.street.trim() ||
			!d.address.house.trim() ||
			!/^\d{6}$/.test(d.address.postalCode) ||
			!["Россия", "RU", "Российская Федерация"].includes(d.address.country))
	)
		throw new Rejected("Заполните адрес в России с индексом");
	return d.cdek.city;
}
function binding(
	c: Config,
	cart: CartView,
	d: Delivery,
	goods: number,
	promo: string,
) {
	return digest([
		namespace(storefront()),
		c,
		getCheckoutCartKey(cart),
		goods,
		promo,
		d.method,
		d.transportCompanyId,
		d.includeShippingInInvoice,
		d.cdek?.city?.code,
		d.cdek?.point,
		d.method === "door_to_door" ? d.address : null,
	]);
}
export const requestSchema = z.discriminatedUnion("action", [
	z.object({
		action: z.literal("cities"),
		search: z.string().trim().min(2).max(80),
	}),
	z.object({
		action: z.literal("city"),
		city: z.number().int().positive().max(2147483647),
	}),
	z.object({
		action: z.literal("points"),
		city: z.number().int().positive().max(2147483647),
	}),
	z.object({
		action: z.literal("quote"),
		delivery: deliverySchema,
		promo: z.string().max(80).optional(),
	}),
]);
const ticketKey = (id: number, ticket: string) =>
	namespace(storefront()) + ":quote:" + digest([id, ticket]);
const norm = (value: string) =>
	value
		.toLowerCase()
		.replace(/ё/g, "е")
		.replace(/^(г\.?|с\.?|п\.?|д\.?|город|пос[её]лок|село|деревня|пгт)\s+/, "")
		.trim();
export const sameLocality = (a: string, b: string) =>
	!!a && norm(a) === norm(b);
const region = (s: string) =>
	norm(s)
		.replace(
			/(область|обл\.?|республика|респ\.?|край|автономный округ|ао)/g,
			"",
		)
		.trim();
export async function preview(
	payload: Payload,
	id: number,
	input: z.infer<typeof requestSchema>,
	fresh = false,
) {
	const keys = storefront();
	const [c, cart] = await Promise.all([
		configuration(payload),
		getCartByUserId(String(id)).then((doc) => buildCartView(doc)),
	]);
	const packing = pack(c, lines(cart));
	const f = flags(c, cart);
	if (!f.pickup && !f.door) throw new Rejected(f.reason || unavailable);
	const api = client(keys, store, digest(c));
	if (input.action === "cities")
		return { cities: await suggestions(api, input.search) };
	if (input.action === "city") {
		const city = (await cities(api, input.city)).find(
			(v) => v.code === input.city,
		);
		if (!city) throw new Rejected("Заново выберите населённый пункт СДЭК");
		return { city };
	}
	if (input.action === "points") {
		if (!f.pickup) throw new Rejected(unavailable);
		return {
			points: await points(
				api,
				input.city,
				packing.knownPlaces ?? packing.places,
				fresh,
			),
		};
	}
	const d = input.delivery;
	const city = check(c, cart, d);
	if (!(await carrier(payload.db.drizzle, d.transportCompanyId)))
		throw new Rejected("Проверьте перевозчика");
	const promo = normalizePromoCode(input.promo ?? "");
	const lookup = promo ? await loadPromoCodeLookup(promo, String(id)) : null;
	const pricing = calculateCheckoutPricing(cart, lookup);
	if (promo && !pricing.promo?.applied)
		throw new Rejected("Проверьте промокод");
	const goods = pricing.total;
	const address = d.method === "door_to_door" ? d.address : undefined;
	const calc = await calculate(
		api,
		c,
		{
			city: city.code,
			point: d.cdek?.point,
			address: address
				? [address.street, address.house, address.block]
						.filter(Boolean)
						.join(", ")
				: undefined,
			postal: address?.postalCode,
		},
		packing,
		goods,
		fresh,
		fresh ? d.cdek?.tariff : undefined,
	);
	if (
		address &&
		(!sameLocality(address.settlement || address.city, calc.city.city) ||
			(address.region && region(address.region) !== region(calc.city.region)))
	)
		throw new Rejected("Населённый пункт в адресе и в СДЭК должен совпадать");
	const key = binding(c, cart, d, goods, promo);
	const offers: Offer[] = [];
	for (const price of calc.prices.length ? calc.prices : [null]) {
		const ticket = randomUUID(),
			expires = Date.now() + 5 * 60000;
		const offer = {
			price: publicPrice(price, d.includeShippingInInvoice),
			point: calc.point,
			preparation: c.preparation || undefined,
			ticket,
			expires,
		};
		const fingerprint = digest([
			key,
			calc.city,
			calc.point,
			price,
			offer.price?.amount,
			calc.reason,
		]);
		if (fresh) {
			const s = d.cdek!;
			if (
				!s.ticket ||
				s.tariff !== price?.code ||
				(!price && !s.manual) ||
				(await store.get(ticketKey(id, s.ticket))) !== fingerprint
			)
				throw new Rejected(
					"Расчёт изменился или истёк. Проверьте стоимость и срок и подтвердите заказ снова.",
				);
			const order: PublicOrder = {
				provider: "cdek",
				city: calc.city,
				point: calc.point,
				invoice: d.includeShippingInInvoice,
				price: offer.price,
				estimatedAt: new Date().toISOString(),
				preparation: offer.preparation,
				confirmed: null,
				currency: "RUB",
				goods,
				revision: 1,
			};
			const privateData = {
				initial: {
					...order,
					price,
					address,
					origin: c.origin,
					handover: c.handover,
					sender: c.sender,
					method: d.method,
					places: calc.places,
					reason: calc.reason,
				},
				history: [],
			};
			return {
				verified: { order, privateData, key, until: Date.now() + 30000 },
			};
		}
		await store.put(ticketKey(id, ticket), fingerprint, 300);
		offers.push(offer);
	}
	return { offers };
}
export type Verified = NonNullable<
	Awaited<ReturnType<typeof preview>>["verified"]
>;
export async function verifyDelivery(
	payload: Payload,
	db: Executor,
	req: Partial<PayloadRequest>,
	d: Delivery,
	cart: CartView,
	goods: number,
	promo: string,
	verified?: Verified,
) {
	if (d.method === "self_pickup") {
		if (!d.cdek) return;
		d.address = undefined;
		d.transportCompanyId = undefined;
		d.cdek = undefined;
		d.includeShippingInInvoice = false;
		return;
	}
	d.pickupPointId = undefined;
	if (!(await carrier(db, d.transportCompanyId, true))) {
		if (d.cdek)
			throw new Rejected("Перевозчик изменился. Выберите его заново.");
		return;
	}
	if (!verified || verified.until < Date.now())
		throw new Rejected("Проверьте расчёт СДЭК ещё раз");
	await db.execute(sql`SELECT id FROM cdek FOR SHARE`);
	const c = await configuration(payload, req);
	check(c, cart, d);
	if (verified.key !== binding(c, cart, d, goods, promo))
		throw new Rejected(
			"Условия доставки изменились. Подтвердите новый расчёт.",
		);
	const { point, city } = verified.order;
	if (point)
		d.address = normalizeAddress({
			city: city.city,
			region: city.region,
			fullAddress: point.address,
		});
	else if (d.address) {
		d.address.region = city.region;
		d.address.fullAddress = [
			city.region,
			city.city,
			d.address.street,
			d.address.house,
			d.address.block,
		]
			.filter(Boolean)
			.join(", ");
	}
	d.cdek = { city, point: point?.code, tariff: verified.order.price?.code };
	return verified;
}
