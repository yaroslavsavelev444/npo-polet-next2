import { z } from "zod";

export class Rejected extends Error {}
export class Outage extends Error {}
export const denied =
	"Для части товаров СДЭК недоступен. Выберите другой способ получения.";
export const unavailable = "СДЭК временно недоступен. Повторите запрос позже.";
export const maxPlaces = 50;
export const positive = z.number().int().positive().max(2147483647);
const measure = positive.max(100000);
const name = z.string().trim().min(1).max(120);
const key = name.regex(/^[\p{L}\d_-]+$/u);
const grams = z.number().int().nonnegative().max(100000000);
const sides = { length: measure, width: measure, height: measure };
export const parcel = z.object({
	...sides,
	weight: positive,
	product: positive,
	count: positive,
});
export type Place = z.infer<typeof parcel> & { rule?: string };
export type Line = { product: number; quantity: number };
export const citySchema = z.object({
	code: positive,
	city: name,
	region: z.string().max(200),
	district: z.string().max(200).optional(),
});
export type City = z.infer<typeof citySchema>;
export const pointCode = z.string().trim().min(1).max(50);
export const choice = z.object({
	city: citySchema.optional(),
	point: pointCode.optional(),
	tariff: positive.optional(),
});
export type Choice = z.infer<typeof choice>;
export const submission = choice.extend({
	ticket: z.string().uuid().optional(),
	manual: z.boolean().optional(),
});
export type Selection = z.infer<typeof submission>;
export type Point = {
	code: string;
	address: string;
	hours?: string;
	note?: string;
	name?: string;
	lat?: number;
	lon?: number;
};
export type Flags = {
	pickup: boolean;
	door: boolean;
	invoice: boolean;
	separate: boolean;
	mapKey?: string;
	reason?: string;
};
export type Price = {
	code: number;
	name: string;
	amount: number;
	delivery: number;
	services: { code: string; sum: number }[];
	term: string;
};
export type DisplayPrice = Pick<Price, "code" | "name" | "term" | "amount">;
export type Offer = {
	price: DisplayPrice | null;
	ticket: string;
	expires: number;
	preparation?: string;
	point?: Point;
};
export type PublicOrder = {
	provider: "cdek";
	city: City;
	point?: Point;
	price: DisplayPrice | null;
	preparation?: string;
	invoice: boolean;
	estimatedAt: string;
	currency: "RUB";
	confirmed: number | null;
	goods: number;
	revision: number;
	changed?: boolean;
};
export const money = z
	.number()
	.min(0)
	.max(100000000)
	.refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-5);
export const rubles = (value: number) =>
	value.toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " ₽";
// СДЭК уже включил услуги в общую сумму. Округляем только итог для счёта.
export function customerAmount(carrierAmount: number, invoice: boolean) {
	if (!invoice) return carrierAmount;
	const kopecks = Math.round(carrierAmount * 100);
	return Math.ceil(kopecks / 10_000) * 100;
}
export function publicPrice(
	p: DisplayPrice | null,
	invoice: boolean,
): DisplayPrice | null {
	if (!p) return null;
	return {
		code: p.code,
		name: p.name,
		amount: customerAmount(p.amount, invoice),
		term: p.term,
	};
}
export const bill = (
	goods: number,
	invoice: boolean,
	shipping: number | null,
) =>
	(Math.round(goods * 100) +
		(invoice ? Math.round((shipping ?? 0) * 100) : 0)) /
	100;
export function statusText(c: PublicOrder) {
	const price = c.confirmed ?? c.price?.amount;
	return [
		"СДЭК",
		c.point?.code,
		c.price?.name,
		c.changed
			? "изменения требуют проверки"
			: c.confirmed != null
				? "подтверждено"
				: price != null
					? "предварительно"
					: "стоимость уточнит менеджер",
		price != null ? price.toLocaleString("ru-RU") + " ₽" : null,
		c.invoice ? "в счёте" : "отдельная оплата",
		c.price?.term,
		c.preparation && "Подготовка " + c.preparation,
	]
		.filter(Boolean)
		.join(" · ");
}

const box = z.object({
	key,
	name,
	...sides,
	tare: grams.positive(),
	limit: positive.nullish(),
	inside: z.string().max(80).nullish(),
	archived: z.boolean().nullish(),
});
const range = z.object({
	min: measure,
	max: measure,
	box: key,
	fixed: positive.nullish(),
	filler: grams.nullish(),
});
const profile = z.object({
	key,
	name,
	kg: z.number().positive().max(100000).nullish(),
	individual: z.string().max(120).nullish(),
	repeat: z.boolean().nullish(),
	separate: z.boolean().nullish(),
	archived: z.boolean().nullish(),
	manual: z.boolean().nullish(),
	ranges: z.array(range).max(100).nullish(),
});
const approval = z.object({
	product: positive,
	state: z.enum(["unchecked", "allowed", "denied"]),
	basis: z.string().max(500).nullish(),
	profile: z.preprocess(
		(value) => (typeof value === "string" && !value.trim() ? null : value),
		key.nullish(),
	),
	actor: z.string().nullish(),
	at: z.string().nullish(),
});
const tariff = z.object({
	code: positive,
	name,
	method: z.enum(["pickup_point", "door_to_door"]),
	services: z
		.array(
			z.object({
				code: key,
				parameter: z.string().max(100).nullish(),
				goods: z.boolean().nullish(),
			}),
		)
		.max(15)
		.nullish(),
});
const flag = z.boolean().nullish();
export const configSchema = z
	.object({
		pickup: flag,
		door: flag,
		manual: flag,
		calculate: flag,
		map: flag,
		invoice: flag,
		separate: flag,
		verified: flag,
		origin: positive.nullish(),
		region: z.string().max(200).nullish(),
		handover: z.enum(["drop", "collect"]).nullish(),
		sender: z.string().max(300).nullish(),
		preparation: z.string().max(100).nullish(),
		kind: z.enum(["1", "2"]).nullish(),
		tariffs: z.array(tariff).max(10).nullish(),
		boxes: z.array(box).nullish(),
		profiles: z.array(profile).nullish(),
		approvals: z.array(approval).nullish(),
	})
	.superRefine((s, ctx) => {
		const issue = (message: string) =>
			ctx.addIssue({ code: "custom", message });
		for (const keys of [
			s.boxes?.map((b) => b.key),
			s.profiles?.map((p) => p.key),
			s.approvals?.map((a) => a.product),
			s.tariffs?.map((t) => t.method + t.code),
			...(s.tariffs?.map((t) => t.services?.map((v) => v.code)) ?? []),
		]) {
			if (keys && new Set<string | number>(keys).size !== keys.length)
				issue("Повторяется код, услуга или товар");
		}
		for (const a of s.approvals ?? [])
			if (a.state !== "unchecked" && !a.basis?.trim())
				issue("Укажите основание допуска или запрета");
		for (const p of s.profiles ?? []) {
			let next = 1;
			for (const r of p.ranges ?? []) {
				if (r.min < next || (!p.manual && r.min !== next) || r.max < r.min)
					issue(p.name + " — проверьте границы и порядок диапазонов");
				if (r.fixed != null && (r.min !== r.max || r.filler))
					issue(
						p.name +
							" — фиксированное брутто задаётся для одного количества без добавок",
					);
				if (!r.fixed && !p.kg) issue(p.name + " — укажите массу единицы");
				const box = s.boxes?.find((b) => b.key === r.box);
				if (box && r.fixed && r.fixed <= box.tare)
					issue(p.name + " — брутто должно превышать массу тары");
				if (!box) issue(p.name + " — нет коробки " + r.box);
				next = r.max + 1;
			}
			if (
				p.kg != null &&
				Math.abs(p.kg * 1000 - Math.round(p.kg * 1000)) > 0.000001
			)
				issue(p.name + " — укажите массу до грамма");
			if (!p.manual && !p.ranges?.length)
				issue(p.name + " — добавьте диапазоны или разрешите уточнение");
		}
	});
export type Config = z.infer<typeof configSchema>;
export function ready(c: Config) {
	return Boolean(
		c.origin &&
			c.region?.trim() &&
			c.handover &&
			c.sender?.trim() &&
			c.kind &&
			c.verified &&
			c.tariffs?.length,
	);
}
export function admit(c: Config, lines: Line[]) {
	if (!lines.length) throw new Rejected(denied);
	return lines.map((l) => {
		const a = c.approvals?.find((a) => a.product === l.product);
		if (
			!a ||
			a.state !== "allowed" ||
			!a.basis?.trim() ||
			!a.actor ||
			!a.at ||
			!positive.safeParse(l.quantity).success
		)
			throw new Rejected(denied);
		return a;
	});
}
export function validatePlaces(lines: Line[], places: Place[]) {
	const counts = new Map<number, number>();
	for (const l of lines)
		counts.set(l.product, (counts.get(l.product) ?? 0) + l.quantity);
	if (!places.length || places.length > maxPlaces)
		throw new Rejected("Проверьте число мест");
	for (const p of places) {
		if (!parcel.safeParse(p).success || !counts.has(p.product))
			throw new Rejected("Неверные параметры места");
		counts.set(p.product, counts.get(p.product)! - p.count);
	}
	if ([...counts.values()].some(Boolean))
		throw new Rejected("Состав мест не совпадает с заказом");
	return places;
}
export function pack(c: Config, lines: Line[]) {
	const sorted = [...lines].sort((a, b) => a.product - b.product);
	const allowed = admit(c, sorted);
	const places: Place[] = [];
	let reason = "";
	for (const [i, l] of sorted.entries()) {
		const p = c.profiles?.find(
			(p) => p.key === allowed[i].profile && !p.archived,
		);
		const full = p?.ranges?.at(-1)?.max;
		if (!p || !full) {
			reason = "Нет действующего профиля или диапазонов";
			continue;
		}
		if (lines.length > 1 && !p.separate)
			reason = "Не проверена раздельная упаковка";
		let left = l.quantity;
		while (left > 0) {
			if (places.length >= maxPlaces)
				throw new Rejected("Превышено число мест для расчёта");
			const count = p.repeat ? Math.min(full, left) : left;
			const r = p.ranges?.find((r) => r.min <= count && count <= r.max);
			const b = c.boxes?.find((b) => b.key === r?.box && !b.archived);
			if (!r || !b) {
				reason = "Не определена коробка для количества";
				break;
			}
			const weight =
				r.fixed ??
				Math.round((p.kg ?? 0) * 1000) * count + b.tare + (r.filler ?? 0);
			if (
				(!r.fixed && Math.round((p.kg ?? 0) * 1000) < 1) ||
				!positive.safeParse(weight).success ||
				(b.limit && weight > b.limit)
			)
				throw new Rejected("Проверьте предел массы и упаковку");
			places.push({
				product: l.product,
				count,
				weight,
				length: b.length,
				width: b.width,
				height: b.height,
				rule: [
					p.name,
					b.name,
					r.min + "–" + r.max,
					r.fixed ? "фиксированное брутто" : "сумма масс",
				].join(" · "),
			});
			left -= count;
		}
	}
	return reason
		? { places: [], knownPlaces: places, reason }
		: { places: validatePlaces(lines, places), reason };
}
