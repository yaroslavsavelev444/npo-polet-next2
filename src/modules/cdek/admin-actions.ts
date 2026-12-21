"use server";
import { sql } from "@payloadcms/db-postgres";
import { headers } from "next/headers";
import { z } from "zod";
import { getPayloadInstance } from "@/payload/services/getPayload";
import { InvoiceError } from "../order-invoices/server/errors";
import { liveStaff } from "../order-invoices/server/staff";
import { query, queryOne } from "../support-chat/server/db";
import { calculate, cities, points } from "./calculator";
import {
	admit,
	configSchema,
	customerAmount,
	money,
	pack,
	pointCode,
	positive,
	Rejected,
	ready,
	rubles,
	unavailable,
	validatePlaces,
} from "./domain";
import { client, credentials, digest } from "./http";
import { confirmShipment, decision, frozen, readShipment } from "./orders";
import { limit, sameLocality, store, storefront } from "./server";

async function session(superOnly: boolean) {
	const payload = await getPayloadInstance();
	const { user } = await payload.auth({ headers: await headers() });
	if (user?.collection !== "admins")
		throw new Rejected("Требуется вход сотрудника");
	const db = payload.db.drizzle;
	const actor = await liveStaff(db, user.id);
	if (superOnly && actor.role !== "superadmin")
		throw new Rejected("Только для суперадминистратора");
	await limit(String(actor.id), "admin", 30);
	const data = await payload.findGlobal({
		slug: "cdek",
		depth: 0,
		overrideAccess: true,
	});
	const config = configSchema.parse(data);
	return { payload, db, actor, config, version: data.updatedAt ?? "" };
}
async function run<T>(job: () => Promise<T>) {
	try {
		return { ok: true as const, data: await job() };
	} catch (e) {
		return {
			ok: false as const,
			error:
				e instanceof Rejected || e instanceof InvoiceError
					? e.message
					: e instanceof z.ZodError
						? "Проверьте заполнение полей и единицы измерения"
						: unavailable,
		};
	}
}
const line = z.object({ product: positive, quantity: positive });
const probeSchema = z.discriminatedUnion("task", [
	z.object({ task: z.literal("status") }),
	z.object({ task: z.literal("connect") }),
	z.object({
		task: z.literal("cities"),
		search: z.string().trim().min(2).max(80),
	}),
	z.object({ task: z.literal("points"), city: positive, receive: z.boolean() }),
	z.object({
		task: z.literal("calculate"),
		city: positive,
		point: pointCode.optional(),
		lines: z.array(line).min(1).max(50),
		goods: money,
		synthetic: z.boolean(),
	}),
]);
export async function diagnose(input: z.input<typeof probeSchema>) {
	return run(async () => {
		const { config: c, db } = await session(true);
		const args = probeSchema.parse(input);
		const keys = credentials();
		const enabled = process.env.CDEK_ENABLED === "true";
		if (args.task === "status") {
			const company = await queryOne(
				db,
				sql`SELECT name FROM transport_companies WHERE provider='cdek' AND is_active`,
			);
			const products = await query(
				db,
				sql`SELECT p.id,p.sku,l.title FROM products p LEFT JOIN products_locales l ON l._parent_id=p.id AND l._locale='ru' ORDER BY p.id`,
			);
			const issues: string[] = [];
			for (const p of products) {
				let problem = "";
				try {
					problem = pack(c, [{ product: Number(p.id), quantity: 1 }]).reason;
				} catch (e) {
					problem =
						c.approvals?.find((a) => a.product === p.id)?.state === "denied"
							? "запрещено"
							: e instanceof Rejected && e.message.includes("массы")
								? "превышение массы"
								: "нет подтверждённого допуска";
				}
				if (problem)
					issues.push(
						[p.id, p.sku, p.title].filter(Boolean).join(" · ") +
							" — " +
							problem,
					);
			}
			const show = (v: unknown) => (v ? "да" : "нет");
			const common =
				enabled &&
				keys?.env === "production" &&
				company &&
				(c.invoice || c.separate);
			const pricing =
				common &&
				ready(c) &&
				c.calculate &&
				c.tariffs?.some((t) =>
					t.method === "pickup_point" ? c.pickup : c.door,
				);
			const pickup =
				common &&
				c.pickup &&
				(c.manual ||
					(pricing && c.tariffs?.some((t) => t.method === "pickup_point")));
			return [
				"Среда — " +
					(keys?.env ?? "не настроена") +
					" · ключи — " +
					show(keys) +
					" · ключ разработчика — " +
					show(keys?.developer) +
					" · сервер включён — " +
					show(enabled),
				"Компания — " + (company?.name ?? "нет привязки"),
				"Отправитель заполнен — " +
					show(c.origin && c.region && c.handover && c.sender) +
					" · тарифов — " +
					(c.tariffs?.length ?? 0) +
					" · состав цены проверен — " +
					show(c.verified),
				"Коробок — " +
					(c.boxes?.length ?? 0) +
					" · профилей — " +
					(c.profiles?.length ?? 0),
				"Витрина для подготовленных товаров · поиск ПВЗ — " +
					show(pickup) +
					" · расчёт — " +
					show(pricing) +
					" · уточнение — " +
					show(c.manual),
				"Не подготовлено для 1 шт. — " +
					issues.length +
					" из " +
					products.length,
				...issues,
			].join("\n");
		}
		if (!keys || !enabled)
			throw new Rejected("Проверьте ключи, среду и CDEK_ENABLED");
		const api = client(keys, store, digest(c));
		if (args.task === "connect") {
			await api.authorize(true);
			if (c.origin) await cities(api, c.origin, true);
			return "Авторизация СДЭК доступна · " + keys.env;
		}
		if (args.task === "cities")
			return (
				(await cities(api, args.search, true))
					.slice(0, 100)
					.map((o) =>
						[o.code, o.city, o.district, o.region].filter(Boolean).join(" · "),
					)
					.join("\n") || "Нет совпадений"
			);
		if (args.task === "points")
			return (
				(await points(api, args.city, [], true, args.receive))
					.map((p) => p.code + " · " + p.address)
					.join("\n") || "Нет пунктов"
			);
		if (keys.env === "test" && !args.synthetic)
			throw new Rejected("Для стенда используйте только учебные данные");
		const packed = pack(c, args.lines);
		const result = await calculate(
			api,
			// Только закрытая проба позволяет сверить итог до подтверждения договора.
			{ ...c, manual: true, calculate: true, verified: true },
			args,
			packed,
			args.goods,
			true,
		);
		return [
			keys.env,
			!c.verified && "Пробный результат. Состав цены ещё не сверен с договором",
			result.city.city,
			result.point?.address,
			...result.places.map((p) =>
				[
					p.rule,
					p.count + " шт.",
					p.weight + " г",
					[p.length, p.width, p.height].join(" × ") + " см",
				].join(" · "),
			),
			...result.prices.map((p) => describePrice(p, !!c.invoice)),
			result.reason,
		]
			.filter(Boolean)
			.join("\n");
	});
}
function describePrice(
	p: { name: string; amount: number; term: string },
	invoice: boolean,
) {
	return [
		p.name,
		"СДЭК " + rubles(p.amount),
		invoice && "в счёт " + rubles(customerAmount(p.amount, invoice)),
		p.term,
	]
		.filter(Boolean)
		.join(" · ");
}
export async function loadShipping(id: number) {
	return run(async () => {
		const { db } = await session(false);
		const r = await readShipment(db, positive.parse(id));
		const { initial, history } = r.cdek_private;
		return {
			version: r.version,
			blocked: frozen(r.status, r.payment_status, r.payment_paid_at),
			current: r.cdek,
			originalAmount: initial.price?.amount,
			places: history.at(-1)?.places ?? initial.places,
			history,
			reason: initial.reason,
			original: initial.places,
			lines: r.lines,
		};
	});
}
export async function manageShipping(
	input: z.input<typeof decision> & { confirm: boolean },
) {
	return run(async () => {
		const { config: c, db, payload, actor, version } = await session(false);
		const data = decision.extend({ confirm: z.boolean() }).parse(input);
		const r = await readShipment(db, data.id);
		if (
			r.version !== data.version ||
			frozen(r.status, r.payment_status, r.payment_paid_at)
		)
			throw new Rejected("Обновите заказ перед изменением");
		admit(c, r.lines);
		const places = validatePlaces(r.lines, data.places);
		const api = client(storefront(), store, digest(c));
		const point = r.cdek.point;
		if (
			!point &&
			(!r.delivery_address_street ||
				!r.delivery_address_house ||
				!/^\d{6}$/.test(r.delivery_address_postal_code) ||
				!sameLocality(
					r.delivery_address_settlement || r.delivery_address_city,
					r.cdek.city.city,
				))
		)
			throw new Rejected(
				"Проверьте курьерский адрес и исходный населённый пункт СДЭК",
			);
		if (point && r.delivery_address_full_address !== point.address)
			throw new Rejected("Верните адрес выбранного ПВЗ перед подтверждением");
		const destination = {
			city: r.cdek.city.code,
			point: point?.code,
			address: point
				? undefined
				: [
						r.delivery_address_street,
						r.delivery_address_house,
						r.delivery_address_block,
					]
						.filter(Boolean)
						.join(", "),
			postal: point ? undefined : r.delivery_address_postal_code,
		};
		if (data.confirm) {
			if (
				c.handover === "drop" &&
				c.origin &&
				c.sender &&
				!(await points(api, c.origin, places, true, true, c.sender.trim()))
					.length
			)
				throw new Rejected("Пункт приёма не подходит для этих мест");
			if (
				point &&
				!(
					await points(api, destination.city, places, true, false, point.code)
				).some((p) => p.address === point.address)
			)
				throw new Rejected("ПВЗ недоступен для этих мест");
			const total = await confirmShipment(payload, actor.id, data, c, version);
			return {
				message: "Доставка подтверждена. Сумма заказа " + total + " ₽",
				amount: data.amount,
			};
		}
		const result = await calculate(
			api,
			{ ...c, calculate: true },
			destination,
			{ places, reason: "" },
			r.cdek.goods,
			true,
			r.cdek.price?.code,
		);
		if (!result.prices.length) throw new Rejected(result.reason);
		return {
			message: result.prices
				.map((p) => describePrice(p, r.cdek.invoice))
				.join("\n"),
			amount:
				result.prices.length === 1
					? customerAmount(result.prices[0].amount, r.cdek.invoice)
					: null,
		};
	});
}
