import { execFileSync } from "node:child_process";
import path from "node:path";
import { type BrowserContext, expect, test } from "@playwright/test";
import {
	deliveryMethodButton,
	FIELD,
	fillRecipient,
	openCheckout,
	readOrder,
	resetCart,
	submitButton,
} from "./helpers";

async function local(ctx: BrowserContext) {
	await ctx.route("**/*", (route) =>
		new URL(route.request().url()).origin === "http://127.0.0.1:3266"
			? route.continue()
			: route.abort(),
	);
}
test("Готовность и пробный расчёт в закрытых настройках", async ({
	browser,
}) => {
	const ctx = await browser.newContext({
		baseURL: "http://127.0.0.1:3266",
		storageState: path.join(__dirname, ".auth/admin-state.json"),
	});
	await local(ctx);
	const page = await ctx.newPage();
	await page.goto("/admin/globals/cdek");
	await page.getByText("Готовность, справочники и пробный расчёт").click();
	await page.getByRole("button", { name: "Проверить готовность" }).click();
	await expect(page.getByText(/Не подготовлено для 1 шт. — 0/)).toBeVisible();
	await page.getByRole("button", { name: "Проверить подключение" }).click();
	await expect(page.getByText(/Авторизация СДЭК доступна/)).toBeVisible();
	await page.getByLabel("Код города", { exact: true }).fill("101");
	await page.getByLabel(/ПВЗ назначения/).fill("TEST1");
	await page.getByLabel(/Товары по ID/).fill("1 × 1, 2 × 1");
	await page.getByLabel(/Стоимость после скидок/).fill("4500");
	await page.getByRole("button", { name: "Рассчитать без заказа" }).click();
	await expect(page.getByText(/Канцелярия.*Учебный ПВЗ.*350/s)).toBeVisible();
	await ctx.close();
});
test("Подмена перевозчика и ПВЗ, цена браузера и устаревшие подсказки", async ({
	page,
}, info) => {
	resetCart();
	await local(page.context());
	await openCheckout(page);
	await page.getByRole("button", { name: "Только необходимые" }).click();
	await deliveryMethodButton(page, "Доставка в ПВЗ").click();
	const company = page.locator(FIELD.transportCompany);
	const [manual] = await company.selectOption({ label: "E2E Перевозчик" });
	const [provider] = await company.selectOption({ label: "Учебная СДЭК" });
	const quote = async (transportCompanyId: string, point: string) =>
		page.evaluate(
			async ({ transportCompanyId, point }) => {
				const response = await fetch("/api/cdek", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						action: "quote",
						delivery: {
							method: "pickup_point",
							provider: "cdek",
							transportCompanyId,
							saveAddress: false,
							cdek: {
								point,
								price: 0,
								city: { code: 101, city: "Бумажный", region: "Тестовый край" },
							},
						},
					}),
				});
				return {
					status: response.status,
					cache: response.headers.get("cache-control"),
					data: await response.json(),
				};
			},
			{ transportCompanyId, point },
		);
	expect((await quote(manual, "TEST1")).status).toBe(422);
	expect((await quote(provider, "UNKNOWN")).status).toBe(422);
	const response = await quote(provider, "TEST1");
	expect(response.cache).toContain("no-store");
	expect(response.data.offers[0].price.amount).toBe(350);
	await page.route("**/api/cdek", async (route) => {
		if (route.request().postDataJSON().search !== "Стар")
			return route.fallback();
		await new Promise((resolve) => setTimeout(resolve, 900));
		await route
			.fulfill({ json: { cities: [{ code: 555, label: "Старый ответ" }] } })
			.catch(() => {});
	});
	const search = page.getByLabel("Населённый пункт СДЭК");
	const sent = page.waitForRequest(
		(r) => r.url().endsWith("/api/cdek") && r.postDataJSON().search === "Стар",
	);
	await search.fill("Стар");
	await sent;
	await search.fill("Бумаж");
	const city = page.getByRole("button", { name: /Бумажный.*Тестовый край/ });
	await expect(city).toBeVisible();
	await page.waitForTimeout(1000);
	await expect(page.getByText("Старый ответ")).toHaveCount(0);
	await city.click();
	await page.getByLabel("Поиск ПВЗ").fill("Канцелярская");
	await expect(page.getByRole("button", { name: /TEST1 · ул/ })).toBeVisible();
	await page
		.locator("#cdek-choice")
		.screenshot({ path: info.outputPath("points.png") });
});
test("Одна позиция без замеров — согласование всего заказа", async ({
	page,
}, info) => {
	const seed = (...args: string[]) =>
		execFileSync(
			process.execPath,
			[
				"--experimental-strip-types",
				path.join(__dirname, "cdek-seed.mts"),
				...args,
			],
			{ cwd: path.resolve(__dirname, "../.."), stdio: "pipe" },
		);
	resetCart();
	try {
		seed("--missing-measurements");
		await local(page.context());
		await openCheckout(page);
		await page.getByRole("button", { name: "Только необходимые" }).click();
		await deliveryMethodButton(page, "Доставка в ПВЗ").click();
		await fillRecipient(page);
		await page
			.locator(FIELD.transportCompany)
			.selectOption({ label: "Учебная СДЭК" });
		await page.getByLabel("Населённый пункт СДЭК").fill("Бумаж");
		await page.getByRole("button", { name: /Бумажный.*Тестовый край/ }).click();
		await page.getByRole("button", { name: /TEST1 · ул/ }).click();
		await expect(
			page.getByText("Стоимость доставки уточнит менеджер"),
		).toBeVisible();
		await expect(page.locator("#cdek-choice")).not.toContainText("₽");
		await page
			.locator("#cdek-choice")
			.screenshot({ path: info.outputPath("manual.png") });
		await page
			.getByRole("checkbox", { name: /Я согласен оформить заказ/ })
			.check();
		await submitButton(page).click();
		await expect(page).toHaveURL(/\/orders\/ORD-/);
		const order = readOrder(page.url().split("/").pop()!);
		expect(order.cdek.price).toBeNull();
		expect(order.cdek.confirmed).toBeNull();
		expect(order.pricing.total).toBe(6000);
	} finally {
		seed();
	}
});
for (const manual of [true, false]) {
	test(
		manual
			? "Курьер с явным уточнением без цены"
			: "Новая цена сохраняет адрес, отдельная оплата",
		async ({ page }) => {
			resetCart();
			await local(page.context());
			await openCheckout(page);
			await page.getByRole("button", { name: "Только необходимые" }).click();
			await deliveryMethodButton(page, "Курьер до двери").click();
			await fillRecipient(page);
			await page
				.locator(FIELD.transportCompany)
				.selectOption({ label: "Учебная СДЭК" });
			const invoice = page.getByRole("checkbox", {
				name: /Включать стоимость/,
			});
			await expect(invoice).toBeChecked();
			if (!manual) await invoice.uncheck();
			await page.getByLabel("Населённый пункт СДЭК").fill("Бумаж");
			await page
				.getByRole("button", { name: /Бумажный.*Тестовый край/ })
				.click();
			await page.locator(FIELD.addressCity).fill("Бумажный");
			await page.locator(FIELD.addressStreet).fill("Учебная");
			await page.locator(FIELD.addressHouse).fill("7");
			await page.getByLabel("Квартира / офис").fill("31");
			await page
				.locator(FIELD.addressPostalCode)
				.fill(
					manual
						? "222222"
						: String(Math.floor(100000 + Math.random() * 800000)),
				);
			if (manual) {
				const consent = page.getByRole("checkbox", {
					name: /Я согласен оформить заказ с последующим уточнением стоимости доставки/,
				});
				await expect(
					page.getByText("Стоимость доставки уточнит менеджер"),
				).toBeVisible();
				await expect(
					page.locator("aside").filter({ hasText: "Итого за товары" }),
				).toContainText(/уточняется.*6\s*000/s);
				await expect(consent).not.toBeChecked();
				await consent.check();
				await page.locator(FIELD.addressHouse).fill("8");
				await expect(consent).not.toBeChecked();
				await submitButton(page).click();
				await expect(page).toHaveURL(/checkout/);
				await consent.check();
			} else {
				await expect(
					page.getByRole("button", { name: /Учебный курьер.*350/ }),
				).toBeVisible();
				await submitButton(page).click();
				await expect(
					page.getByText(/Расчёт изменился или истёк/).first(),
				).toBeVisible();
				await expect(
					page.getByRole("button", { name: /Учебный курьер.*390/ }),
				).toBeVisible();
				await expect(page.getByLabel("Квартира / офис")).toHaveValue("31");
			}
			await submitButton(page).click();
			await expect(page).toHaveURL(/\/orders\/ORD-/);
			const order = readOrder(page.url().split("/").pop()!);
			expect(order.cdek.price?.amount ?? null).toBe(manual ? null : 390);
			expect(order.cdek.invoice).toBe(manual);
			expect(order.pricing.total).toBe(6000);
			expect(order.delivery.address.apartment).toBe("31");
		},
	);
}
test("ПВЗ, расчёт, согласование, итог и повторное открытие", async ({
	page,
	browser,
}, info) => {
	resetCart();
	await local(page.context());
	await openCheckout(page);
	await page.getByRole("button", { name: "Только необходимые" }).click();
	await deliveryMethodButton(page, "Доставка в ПВЗ").click();
	await fillRecipient(page);
	await page
		.locator(FIELD.transportCompany)
		.selectOption({ label: "Учебная СДЭК" });
	await page.getByLabel("Населённый пункт СДЭК").fill("Бумаж");
	await page.getByRole("button", { name: /Бумажный.*Тестовый край/ }).click();
	await page.getByLabel("Поиск ПВЗ").fill("TEST1");
	if (info.project.name === "desktop") {
		await page.route("https://api-maps.yandex.ru/**", (route) =>
			route.fulfill({
				contentType: "application/javascript",
				body: `window.ymaps={
 ready:cb=>cb(),Map:class{constructor(el){this.el=el;this.geoObjects={add:c=>c.pins.forEach(pin=>el.append(pin.button))}}destroy(){this.el.replaceChildren()}},
 Clusterer:class{add(pins){this.pins=pins}getBounds(){return null}},
 Placemark:class{constructor(coords){this.button=document.createElement("button");this.button.type="button";this.button.textContent="Выбрать маркер "+coords.join(",");this.events={add:(event,fn)=>this.button.addEventListener(event,fn)}}}
 }`,
			}),
		);
	}
	await page.getByRole("button", { name: "Загрузить Яндекс Карты" }).click();
	if (info.project.name === "desktop") {
		await page
			.getByRole("button", { name: "Выбрать маркер 55.7,37.5" })
			.click();
	} else {
		await expect(page.getByText(/Карта недоступна/)).toBeVisible();
		await page.getByRole("button", { name: /TEST1 · ул/ }).click();
	}
	await expect(
		page.getByRole("checkbox", { name: /Включать стоимость/ }),
	).toBeChecked();
	await page
		.getByRole("checkbox", { name: /Сохранить данные доставки/ })
		.check();
	const cheap = page.getByRole("button", { name: /Учебный ПВЗ.*400/ });
	const express = page.getByRole("button", { name: /Учебный экспресс.*700/ });
	await expect(cheap).toHaveAttribute("aria-pressed", "true");
	await express.click();
	await expect(express).toHaveAttribute("aria-pressed", "true");
	await expect(
		page.locator("aside").filter({ hasText: "Счёт, предварительно" }),
	).toContainText(/6\s*700/);
	await cheap.click();
	await expect(
		page.locator("aside").filter({ hasText: "Счёт, предварительно" }),
	).toContainText(/6\s*400/);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBeTruthy();
	await page
		.locator("#cdek-choice")
		.screenshot({ path: info.outputPath("choice.png") });
	await page
		.locator("aside")
		.filter({ hasText: "Счёт, предварительно" })
		.screenshot({ path: info.outputPath("summary.png") });
	// Первая вкладка теряет ответ после фиксации. Повтор той же попытки
	// уже при пустой корзине и открытие URL в другой вкладке дают тот же заказ.
	let replayed = "";
	let recovered = "";
	if (info.project.name === "desktop") {
		await page.route("**/checkout*", async (route) => {
			const request = route.request();
			if (
				!request.headers()["next-action"] ||
				!request.postData()?.includes("ticket")
			)
				return route.fallback();
			const committed = await route.fetch();
			const number = (await committed.text()).match(/ORD-[A-Za-z0-9-]+/)?.[0];
			expect(number).toBeTruthy();
			const replay = await route.fetch();
			expect(await replay.text()).toContain(number);
			replayed = number!;
			const tab = await page.context().newPage();
			await tab.goto(page.url());
			await expect(tab).toHaveURL(/\/orders\/ORD-/);
			recovered = tab.url().split("/").pop()!;
			await tab.close();
			await route.abort("connectionreset");
		});
	}
	await submitButton(page).dblclick();
	await expect(page).toHaveURL(/\/orders\/ORD-/, { timeout: 20000 });
	const number = page.url().split("/").pop()!;
	if (info.project.name === "desktop") {
		expect(replayed).toBe(number);
		expect(recovered).toBe(number);
	}
	const order = readOrder(number);
	expect(order.cdek.point.code).toBe("TEST1");
	expect(order.cdek.price.amount).toBe(400);
	expect(order.pricing.total).toBe(6000);
	expect(order.cdek.confirmed).toBeNull();
	expect(order.delivery.pickupPoint).toBeFalsy();
	const admin = await browser.newContext({
		baseURL: "http://127.0.0.1:3266",
		storageState: path.join(__dirname, ".auth/admin-state.json"),
		viewport: page.viewportSize(),
	});
	await local(admin);
	const staff = await admin.newPage();
	await staff.goto("/admin/collections/orders/" + order.id);
	await expect(
		staff.getByRole("heading", { name: "Проверка доставки СДЭК" }),
	).toBeVisible();
	await expect(
		staff.getByText(/Первоначальный расчёт перевозчика.*350/),
	).toBeVisible();
	const amount = staff.getByLabel(/Подтверждённая стоимость/);
	await expect(amount).toHaveValue("400");
	await amount.fill("500");
	await staff.getByRole("button", { name: "Пересчитать СДЭК" }).click();
	await expect(
		staff.getByRole("status").filter({ hasText: /Учебный ПВЗ.*350.*400/ }),
	).toBeVisible();
	await expect(amount).toHaveValue("400");
	await staff.getByLabel(/Основание суммы/).fill("Учебное согласование");
	const confirm = staff.getByRole("button", { name: "Подтвердить доставку" });
	await expect(confirm).toBeEnabled();
	await amount.fill("500");
	await expect(confirm).toBeDisabled();
	await staff.getByLabel(/Новые условия и сумма/).check();
	await expect(confirm).toBeEnabled();
	await amount.fill("400");
	await expect(staff.getByLabel(/Новые условия и сумма/)).toHaveCount(0);
	await confirm.click();
	await expect(staff.getByText(/сотрудник №.*400/)).toBeVisible();
	await page.reload();
	await expect(page.getByText(/СДЭК.*подтверждено.*400/).first()).toBeVisible();
	expect(readOrder(number).pricing.total).toBe(6400);
	await admin.close();
	await page.goto("/orders");
	await expect(page.getByText(/СДЭК.*подтверждено.*400/).first()).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBeTruthy();
});
