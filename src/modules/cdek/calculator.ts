import { z } from "zod";
import {
	type City,
	type Config,
	citySchema,
	money,
	Outage,
	type Place,
	type Point,
	type Price,
	pointCode,
	positive,
	Rejected,
	ready,
	unavailable,
} from "./domain.ts";
import type { Client } from "./http.ts";

const cityDto = citySchema
	.omit({ district: true })
	.extend({ country_code: z.string(), sub_region: z.string().nullish() });
export async function cities(
	api: Client,
	search: string | number,
	fresh = false,
) {
	const rows = await api.pages(
		"/location/cities",
		{
			country_codes: "RU",
			...(typeof search === "number"
				? { code: String(search) }
				: { city: search }),
		},
		cityDto,
		fresh,
	);
	return rows
		.filter((r) => r.country_code === "RU")
		.map(({ code, city, region, sub_region }) => ({
			code,
			city,
			region,
			district: sub_region ?? undefined,
		}));
}
export async function suggestions(api: Client, search: string) {
	const rows = await api.pages(
		"/location/suggest/cities",
		{ country_code: "RU", name: search },
		z.object({
			code: positive,
			full_name: z.string().min(1).max(500),
			country_code: z.string(),
		}),
	);
	return rows
		.filter((r) => r.country_code === "RU")
		.slice(0, 100)
		.map((r) => ({ code: r.code, label: r.full_name }));
}
const optional = z.string().nullish();
const limit = z.number().nonnegative().nullish();
const pointDto = z.object({
	code: pointCode,
	type: z.string(),
	is_handout: z.boolean().nullish(),
	is_reception: z.boolean().nullish(),
	is_active: z.boolean().nullish(),
	status: optional,
	name: optional,
	address_comment: optional,
	note: optional,
	work_time: optional,
	weight_max: limit,
	weight_min: limit,
	length_max: limit,
	width_max: limit,
	height_max: limit,
	location: z.object({
		city_code: positive,
		country_code: z.string(),
		address: z.string().min(1),
		address_full: optional,
		latitude: z.number().min(-90).max(90).nullish(),
		longitude: z.number().min(-180).max(180).nullish(),
	}),
});
export async function points(
	api: Client,
	city: number,
	places: Place[],
	fresh = false,
	receive = false,
	code?: string,
): Promise<Point[]> {
	const rows = await api.pages(
		"/deliverypoints",
		{
			country_code: "RU",
			city_code: String(city),
			type: "PVZ",
			[receive ? "is_reception" : "is_handout"]: "true",
			...(code ? { code } : {}),
		},
		pointDto,
		fresh,
	);
	return rows
		.filter(
			(p) =>
				p.location.country_code === "RU" &&
				p.location.city_code === city &&
				(!code || p.code === code) &&
				p.type === "PVZ" &&
				p.is_active !== false &&
				(p.status == null || p.status === "ACTIVE") &&
				(receive ? p.is_reception : p.is_handout) &&
				places.every(
					(b) =>
						(p.weight_max == null || b.weight <= p.weight_max * 1000) &&
						(p.weight_min == null || b.weight >= p.weight_min * 1000) &&
						(p.length_max == null || b.length <= p.length_max) &&
						(p.width_max == null || b.width <= p.width_max) &&
						(p.height_max == null || b.height <= p.height_max),
				),
		)
		.map((p) => ({
			code: p.code,
			address: p.location.address_full || p.location.address,
			hours: p.work_time ?? undefined,
			note: p.address_comment || p.note || undefined,
			name: p.name ?? undefined,
			lat: p.location.latitude ?? undefined,
			lon: p.location.longitude ?? undefined,
		}));
}
const days = z.number().int().nonnegative().max(1000).nullish();
const service = z.object({
	code: z.string().min(1),
	sum: money,
	total_sum: money.nullish(),
	vat_sum: money.nullish(),
	vat_rate: z.number().nonnegative().nullish(),
	discount_sum: money.nullish(),
});
const detail = z.object({
	currency: z.literal("RUB"),
	delivery_sum: money,
	total_sum: money.refine((value) => value > 0),
	period_min: days,
	period_max: days,
	calendar_min: days,
	calendar_max: days,
	services: z.array(service).nullish(),
});

const kopecks = (rubles: number) => Math.round(rubles * 100);
// В ответах по договору ставка для перевозки отдельно не передаётся.
// Проверяем вариант 22% только при подтверждении ставки суммами услуги.
const vatPercent = 22;
const vat = (base: number) => Math.round((base * vatPercent) / 100);

function reconcile(v: z.infer<typeof detail>) {
	const services: Price["services"] = [];
	let serviceTotal = 0;
	let confirmedVat = false;
	for (const fee of v.services ?? []) {
		const base = kopecks(fee.sum);
		const tax = kopecks(fee.vat_sum ?? 0);
		const gross = kopecks(fee.total_sum ?? fee.sum);
		// Для ненулевой скидки пока нет проверенного способа сверки.
		if (fee.discount_sum || gross !== base + tax) return null;
		if (tax || fee.vat_rate) {
			if (
				fee.total_sum == null ||
				fee.vat_sum == null ||
				(fee.vat_rate != null &&
					fee.vat_rate !== vatPercent &&
					fee.vat_rate !== vatPercent / 100) ||
				tax !== vat(base)
			)
				return null;
			if (tax > 0) confirmedVat = true;
		}
		serviceTotal += gross;
		services.push({ code: fee.code, sum: gross / 100 });
	}
	const base = kopecks(v.delivery_sum);
	const delivery = base + (confirmedVat ? vat(base) : 0);
	if (delivery + serviceTotal !== kopecks(v.total_sum)) return null;
	return { delivery: delivery / 100, services };
}

const list = z.object({
	tariff_codes: z.array(
		z.object({
			tariff_code: positive,
			delivery_mode: positive,
			errors: z.array(z.unknown()).max(0).nullish(),
			warnings: z.array(z.unknown()).max(0).nullish(),
		}),
	),
});
type Destination = {
	city: number;
	point?: string;
	address?: string;
	postal?: string;
};
export type Calculation = {
	city: City;
	point?: Point;
	places: Place[];
	prices: Price[];
	reason: string;
};
function range(min?: number | null, max?: number | null, unit?: string) {
	return min != null && max != null && max >= min
		? (min === max ? min : min + "–" + max) + " " + unit
		: "";
}
export async function calculate(
	api: Client,
	c: Config,
	d: Destination,
	packing: { places: Place[]; knownPlaces?: Place[]; reason: string },
	goods: number,
	fresh = false,
	selected?: number,
): Promise<Calculation> {
	const { places } = packing;
	const known = packing.knownPlaces ?? places;
	const city = (await cities(api, d.city, fresh)).find(
		(v) => v.code === d.city,
	);
	if (!city) throw new Rejected("Заново выберите населённый пункт СДЭК");
	const point = d.point
		? (await points(api, d.city, known, fresh, false, d.point))[0]
		: undefined;
	if (d.point && !point)
		throw new Rejected("Пункт закрыт или не подходит. Выберите другой ПВЗ.");
	const base = { city, point, places, prices: [] };
	function manual(reason: string) {
		if (!c.manual || selected)
			throw new Rejected(
				reason + ". Повторите расчёт или выберите другой способ.",
			);
		return { ...base, reason };
	}
	if (!c.origin || !c.region || !c.handover || !c.sender)
		return manual(packing.reason || "Нет проверенных условий расчёта");
	const mode = (c.handover === "collect" ? 1 : 3) + (point ? 1 : 0);
	const tariffs =
		c.tariffs?.filter(
			(t) =>
				t.method === (point ? "pickup_point" : "door_to_door") &&
				(!selected || t.code === selected),
		) ?? [];

	const origin = (await cities(api, c.origin!, fresh)).find(
		(v) => v.code === c.origin && v.region === c.region?.trim(),
	);
	if (!origin) throw new Rejected("Не подтверждён регион отправления");
	if (
		c.handover === "drop" &&
		!(await points(api, origin.code, known, fresh, true, c.sender!.trim()))
			.length
	)
		throw new Rejected("Пункт отправителя не принимает эти места");
	if (!places.length)
		return manual(packing.reason || "Нет проверенных условий упаковки");
	if (!c.calculate || !ready(c))
		return manual("Нет проверенных условий расчёта");
	if (!tariffs.length) throw new Rejected("Нет разрешённого тарифа");
	const body = {
		type: Number(c.kind),
		from_location: {
			code: origin.code,
			address: c.handover === "collect" ? c.sender.trim() : undefined,
		},
		to_location: {
			code: city.code,
			address: point ? undefined : d.address,
			postal_code: point ? undefined : d.postal,
		},
		shipment_point: c.handover === "drop" ? c.sender.trim() : undefined,
		delivery_point: point?.code,
		packages: places.map(({ length, width, height, weight }) => ({
			length,
			width,
			height,
			weight,
		})),
	};
	try {
		const available = list.safeParse(
			await api.calculate("/calculator/tarifflist", body),
		);
		if (!available.success)
			throw new Rejected("СДЭК не подтвердил список тарифов");
		const compatible = tariffs.filter((t) =>
			available.data.tariff_codes.some(
				(v) => v.delivery_mode === mode && v.tariff_code === t.code,
			),
		);
		if (!compatible.length)
			throw new Rejected("На этом направлении нет подходящего тарифа");
		const prices: Price[] = [];
		let unknown = false;
		for (const t of compatible) {
			const services = t.services?.map((s) => ({
				code: s.code,
				parameter: s.goods ? String(goods) : s.parameter || undefined,
			}));
			try {
				const result = detail.safeParse(
					await api.calculate("/calculator/tariff", {
						...body,
						tariff_code: t.code,
						services: services?.length ? services : undefined,
					}),
				);
				if (!result.success) {
					unknown = true;
					continue;
				}
				const v = result.data;
				const breakdown = reconcile(v);
				if (
					!breakdown ||
					services?.some(
						(s) => !breakdown.services.some((f) => f.code === s.code),
					)
				) {
					unknown = true;
					continue;
				}
				const term = [
					range(v.period_min, v.period_max, "раб. дн."),
					range(v.calendar_min, v.calendar_max, "календ. дн."),
				]
					.filter(Boolean)
					.join(" / ");
				prices.push({
					code: t.code,
					name: t.name,
					amount: v.total_sum,
					...breakdown,
					term,
				});
			} catch (e) {
				if (!(e instanceof Rejected)) throw e;
			}
		}
		if (!prices.length) {
			if (unknown) return manual("Состав цены не подтверждён");
			throw new Rejected("СДЭК не подтвердил тариф и услуги");
		}
		// Сравниваем полную цену до округления для счёта. При равенстве сохраняем порядок настроек.
		prices.sort((a, b) => a.amount - b.amount);
		return { ...base, prices, reason: "" };
	} catch (e) {
		if (e instanceof Outage) return manual(unavailable);
		throw e;
	}
}
