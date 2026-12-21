import assert from "node:assert/strict";

assert.equal(new URL(process.env.DATABASE_URI).hostname, "127.0.0.1");
assert.equal(new URL(process.env.DATABASE_URI).pathname, "/cdek");
assert.equal(process.env.EMAIL_ENABLED, "false");
const changed = new Set();
const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
	const url = new URL(input.url ?? input);
	if (url.hostname === "127.0.0.1" || url.hostname === "localhost")
		return original(input, init);
	assert.equal(url.host, "api.cdek.ru");
	const params = url.searchParams;
	const body =
		init?.body && typeof init.body === "string" ? JSON.parse(init.body) : {};
	switch (url.pathname) {
		case "/v2/oauth/token":
			return Response.json({ access_token: "local", expires_in: 3600 });
		case "/v2/location/suggest/cities":
			return Response.json(
				[101, 102].map((code) => ({
					code,
					country_code: "RU",
					full_name:
						"Бумажный, " + (code === 101 ? "Тестовый край" : "Другая область"),
				})),
			);
		case "/v2/location/cities":
			return Response.json(
				[100, 101, 102]
					.filter((c) =>
						params.has("code") ? c === Number(params.get("code")) : c !== 100,
					)
					.map((code) => ({
						code,
						country_code: "RU",
						region: code === 102 ? "Другая область" : "Тестовый край",
						city: code === 100 ? "Отправитель" : "Бумажный",
					})),
			);
		case "/v2/deliverypoints": {
			const city_code = Number(params.get("city_code"));
			return Response.json([
				{
					code: city_code === 100 ? "TEST0" : "TEST1",
					type: "PVZ",
					is_handout: city_code !== 100,
					is_reception: city_code === 100,
					work_time: "Ежедневно 10–20",
					location: {
						country_code: "RU",
						city_code,
						address:
							"ул. Канцелярская, 7, корпус 8, вход со стороны сквера, за длинной галереей",
						latitude: 55.7,
						longitude: 37.5,
					},
				},
			]);
		}
		case "/v2/calculator/tarifflist":
			assert.equal(body.from_location.code, 100);
			assert.equal(body.to_location.code, 101);
			return Response.json({
				tariff_codes: [
					{ tariff_code: 9993, delivery_mode: 4 },
					{ tariff_code: 9991, delivery_mode: 4 },
					{ tariff_code: 9992, delivery_mode: 3 },
				],
			});
		case "/v2/calculator/tariff":
			if (body.to_location?.postal_code === "222222")
				return Response.json({
					currency: "RUB",
					delivery_sum: 300,
					total_sum: 450,
				});
			const zip = body.to_location?.postal_code;
			const express = body.tariff_code === 9993;
			const amount = express ? 610 : zip && changed.has(zip) ? 390 : 350;
			if (zip) changed.add(zip);
			return Response.json({
				currency: "RUB",
				delivery_sum: amount,
				total_sum: amount,
				period_min: express ? 1 : 2,
				period_max: express ? 1 : 4,
			});
		default:
			throw new Error("Unexpected external request");
	}
};
