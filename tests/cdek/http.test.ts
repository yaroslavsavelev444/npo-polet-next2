import assert from "node:assert/strict";
import { test } from "node:test";
import {
	calculate,
	cities,
	points,
	suggestions,
} from "../../src/modules/cdek/calculator.ts";
import {
	type Config,
	customerAmount,
	Outage,
} from "../../src/modules/cdek/domain.ts";
import {
	bounded,
	type Cache,
	client,
	namespace,
} from "../../src/modules/cdek/http.ts";

const keys = {
	env: "test" as const,
	id: "synthetic",
	secret: "synthetic-secret",
};
function memory(): Cache {
	const m = new Map<string, string>();
	return {
		get: async (k) => m.get(k) ?? null,
		put: async (k, v, _t, u) => {
			if (u && m.has(k)) return false;
			m.set(k, v);
			return true;
		},
		release: async (k, v) => {
			if (m.get(k) === v) m.delete(k);
		},
	};
}
const auth = () =>
	Response.json({ access_token: "test-access", expires_in: 3600 });
const city = {
	code: 1,
	city: "Посёлок",
	region: "Учебная область",
	country_code: "RU",
};
const pvz = {
	code: "P1",
	is_handout: true,
	is_reception: false,
	type: "PVZ",
	location: { country_code: "RU", city_code: 1, address: "Улица бумаги, 1" },
	weight_max: 1,
};
const box = {
	product: 1,
	count: 1,
	weight: 1000,
	width: 20,
	height: 10,
	length: 40,
};
const packing = { places: [box], reason: "" };
test("единый OAuth для конкурентных запросов, ровно одно обновление после 401", async () => {
	let tokens = 0,
		calls = 0;
	const shared = memory();
	const api = client(keys, shared, "v", async (input, init) => {
		const url = new URL(String(input));
		assert.equal(url.host, "api.edu.cdek.ru");
		if (url.pathname.endsWith("/token")) {
			tokens++;
			assert.equal(init?.method, "POST");
			assert.equal(
				(init!.body as URLSearchParams).get("grant_type"),
				"client_credentials",
			);
			return auth();
		}
		calls++;
		return new Response(null, { status: 401 });
	});
	await Promise.all([api.authorize(), api.authorize(), api.authorize()]);
	assert.equal(tokens, 1);
	await assert.rejects(() => cities(api, "Москва"));
	assert.equal(tokens, 2);
	assert.equal(calls, 2);
	assert.notEqual(namespace(keys), namespace({ ...keys, id: "other" }));
	assert.notEqual(namespace(keys), namespace({ ...keys, env: "production" }));
});
test("пагинация и однозначный код, отбрасываем закрытые, приёмные пункты и постаматы", async () => {
	const api = client(keys, memory(), "v", async (input) => {
		const { pathname, searchParams: q } = new URL(String(input));
		if (pathname.endsWith("/token")) return auth();
		if (pathname.endsWith("/cities")) {
			const page = Number(q.get("page"));
			assert.equal(q.get("country_codes"), "RU");
			return Response.json(
				[{ ...city, code: 1 + page, region: "Область " + page }],
				{ headers: { "X-Total-Pages": "2" } },
			);
		}
		assert.equal(q.get("city_code"), "1");
		return Response.json([
			pvz,
			{ ...pvz, is_handout: false },
			{ ...pvz, is_active: false },
			{ ...pvz, status: "CLOSED" },
			{ ...pvz, type: "POSTAMAT" },
			{ ...pvz, length_max: 39 },
			{ ...pvz, weight_max: 0.9 },
		]);
	});
	assert.deepEqual(
		(await cities(api, "Посёлок")).map((c) => c.code),
		[1, 2],
	);
	assert.equal((await points(api, 1, [box])).length, 1);
	assert.equal((await points(api, 1, [{ ...box, weight: 1001 }])).length, 0);
	assert.equal(
		(await points(api, 1, [box], false, false, "подмена")).length,
		0,
	);
});
for (const [kind, status, count] of [
	["invalid", 200, 2],
	["errors", 200, 1],
	["warnings", 200, 1],
	["forbidden", 403, 1],
	["limit", 429, 1],
	["upstream", 503, 2],
] as const) {
	test("безопасный отказ " + kind, async () => {
		let calls = 0;
		const api = client(keys, memory(), "v", async (input) => {
			if (String(input).endsWith("token")) return auth();
			calls++;
			return new Response(
				kind === "invalid" ? "{" : JSON.stringify({ [kind]: [keys.secret] }),
				{ status, headers: { "Retry-After": "60" } },
			);
		});
		await assert.rejects(
			() => cities(api, "посёлок"),
			(e) => !String(e).includes(keys.secret),
		);
		if (status === 429) await assert.rejects(() => cities(api, "другой"));
		assert.equal(calls, count);
	});
}
test("сбой Redis и истечение бюджета", async () => {
	await assert.rejects(
		() => bounded(Promise.reject(Error(keys.secret))),
		Outage,
	);
	await assert.rejects(() => bounded(new Promise(() => {}), 10), Outage);
	await assert.rejects(
		() => client(keys, memory(), "v", async () => auth(), 0).authorize(),
		Outage,
	);
});
function calculator(mode: number, currency = "RUB", total = 350) {
	const bodies: Record<string, unknown>[] = [];
	const api = client(keys, memory(), "v", async (input, init) => {
		const { pathname, searchParams: q } = new URL(String(input));
		if (pathname.endsWith("/token")) return auth();
		if (pathname.endsWith("/cities")) return Response.json([city]);
		if (pathname.endsWith("deliverypoints"))
			return Response.json([
				{ ...pvz, is_reception: true, code: q.get("code") },
			]);
		const body = JSON.parse(String(init?.body));
		bodies.push(body);
		return Response.json(
			pathname.endsWith("tarifflist")
				? {
						tariff_codes: [
							{ tariff_code: 111, delivery_mode: mode },
							{ tariff_code: 999, delivery_mode: mode },
						],
					}
				: {
						total_sum: total,
						delivery_sum: total === 0 ? 0 : 300,
						services: [{ code: "FEE", sum: total === 0 ? 0 : 50 }],
						period_min: 1,
						period_max: 2,
						calendar_min: 2,
						calendar_max: 4,
						currency,
					},
		);
	});
	return { api, bodies };
}
const c: Config = {
	origin: 1,
	region: city.region,
	handover: "drop",
	sender: "SEND",
	verified: true,
	calculate: true,
	kind: "1",
	tariffs: [
		{
			method: "pickup_point",
			code: 999,
			name: "Тест",
			services: [{ code: "FEE", goods: true }],
		},
	],
};
test("только согласованный тариф и режим, услуги входят в итог, срок после передачи", async () => {
	const { api, bodies } = calculator(4);
	const result = await calculate(
		api,
		c,
		{ city: 1, point: "P1" },
		packing,
		4500,
	);
	assert.equal(result.prices[0].amount, 350);
	assert.equal(result.prices[0].term, "1–2 раб. дн. / 2–4 календ. дн.");
	assert.deepEqual(bodies[0].from_location, { code: 1 });
	assert.deepEqual(bodies[0].to_location, { code: 1 });
	assert.deepEqual(bodies[1], {
		type: 1,
		from_location: { code: 1 },
		to_location: { code: 1 },
		shipment_point: "SEND",
		delivery_point: "P1",
		packages: [{ weight: 1000, width: 20, height: 10, length: 40 }],
		tariff_code: 999,
		services: [{ code: "FEE", parameter: "4500" }],
	});
	await assert.rejects(
		() =>
			calculate(
				calculator(1).api,
				{ ...c, manual: true },
				{ city: 1, point: "P1" },
				packing,
				4500,
			),
		/нет подходящего/,
	);
});
test("забор от двери, курьер, неизвестная валюта и неподтверждённая сумма", async () => {
	for (const bad of [
		calculator(1, "USD"),
		calculator(1, "RUB", 450),
		calculator(1, "RUB", 0),
	]) {
		const result = await calculate(
			bad.api,
			{
				...c,
				handover: "collect",
				manual: true,
				tariffs: [{ ...c.tariffs![0], method: "door_to_door" }],
			},
			{ city: 1, address: "Бумажная, 1" },
			packing,
			4500,
		);
		assert.equal(result.prices.length, 0);
		assert.ok(result.reason);
		assert.deepEqual(bad.bodies[0].to_location, {
			code: 1,
			address: "Бумажная, 1",
		});
	}
});

const insurance = {
	code: "INSURANCE",
	sum: 22.5,
	total_sum: 27.45,
	vat_sum: 4.95,
	discount_sum: 0,
};

async function insuredQuote(
	code: 136 | 137,
	overrides: Record<string, unknown> = {},
) {
	const pickup = code === 136;
	const { api } = calculator(pickup ? 4 : 3);
	api.calculate = async (path, body) => {
		if (path === "/calculator/tarifflist")
			return {
				tariff_codes: [{ tariff_code: code, delivery_mode: pickup ? 4 : 3 }],
			};
		assert.equal(Reflect.get(body, "tariff_code"), code);
		assert.deepEqual(Reflect.get(body, "services"), [
			{ code: "INSURANCE", parameter: "3000" },
		]);
		return {
			currency: "RUB",
			delivery_sum: pickup ? 395 : 655,
			total_sum: pickup ? 509.35 : 826.55,
			period_min: 1,
			period_max: pickup ? 1 : 2,
			calendar_min: 1,
			calendar_max: pickup ? 1 : 2,
			services: [insurance],
			...overrides,
		};
	};
	return calculate(
		api,
		{
			...c,
			manual: true,
			tariffs: [
				{
					code,
					name: "Посылка",
					method: pickup ? "pickup_point" : "door_to_door",
					services: [{ code: "INSURANCE", parameter: "3000" }],
				},
			],
		},
		{ city: 1, point: pickup ? "P1" : undefined },
		packing,
		31000,
	);
}

test("ответы СДЭК 136 и 137 с НДС: сверяем в копейках, в счёт округляем только итог", async () => {
	for (const [code, delivery, amount, invoice] of [
		[136, 481.9, 509.35, 600],
		[137, 799.1, 826.55, 900],
	] as const) {
		const result = await insuredQuote(code);
		assert.equal(result.reason, "");
		const [price] = result.prices;
		assert.equal(price.delivery, delivery);
		assert.deepEqual(price.services, [{ code: "INSURANCE", sum: 27.45 }]);
		assert.equal(price.amount, amount);
		assert.equal(customerAmount(price.amount, false), amount);
		assert.equal(customerAmount(price.amount, true), invoice);
	}
});

test("при противоречии в суммах, НДС или составе услуг нужна ручная сверка", async () => {
	for (const change of [
		{ total_sum: 509.36 },
		{ total_sum: 417.5 },
		{ services: [] },
		{ services: [{ ...insurance, code: "OTHER" }] },
		{ services: [{ code: "INSURANCE", sum: 22.5 }] },
		{ services: [{ ...insurance, total_sum: 27.46 }] },
		{ services: [{ ...insurance, vat_sum: 4.94 }] },
		{ services: [{ ...insurance, vat_rate: 20 }] },
		{ services: [{ ...insurance, discount_sum: 1 }] },
		{
			services: [{ ...insurance, vat_sum: 4.96, total_sum: 27.46 }],
			total_sum: 509.36,
		},
	]) {
		const result = await insuredQuote(136, change);
		assert.deepEqual(result.prices, []);
		assert.equal(result.reason, "Состав цены не подтверждён");
	}
});

test("поиск по части названия, затем проверка по коду", async () => {
	const api = client(keys, memory(), "v", async (input) => {
		const url = new URL(String(input));
		if (url.pathname.endsWith("/token")) return auth();
		if (url.pathname.endsWith("/suggest/cities")) {
			assert.equal(url.searchParams.get("name"), "Пос");
			assert.equal(url.searchParams.get("country_code"), "RU");
			assert.equal(url.searchParams.has("page"), false);
			return Response.json([
				{ code: 1, full_name: "Посёлок, Учебная область", country_code: "RU" },
			]);
		}
		assert.equal(url.searchParams.get("code"), "1");
		return Response.json([city]);
	});
	const [suggestion] = await suggestions(api, "Пос");
	assert.equal((await cities(api, suggestion.code))[0].city, "Посёлок");
});

test("ключ разработчика передаётся только в калькулятор, без попадания в ключ кэша", async () => {
	const account = { ...keys, developer: "private-developer" };
	assert.ok(!namespace(account).includes(account.developer));
	const api = client(account, memory(), "v", async (input, init) => {
		const path = new URL(String(input)).pathname;
		assert.equal(
			new Headers(init?.headers).get("developer-key"),
			path.includes("/calculator/") ? account.developer : null,
		);
		if (path.endsWith("token")) return auth();
		if (path.endsWith("cities")) return Response.json([city]);
		return Response.json({ tariff_codes: [] });
	});
	await cities(api, 1);
	await api.calculate("/calculator/tarifflist", {});
});
