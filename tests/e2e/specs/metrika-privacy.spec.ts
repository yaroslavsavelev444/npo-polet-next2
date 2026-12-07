import { expect, type Page, test } from "@playwright/test";

const fakeToken = "local-test-reset-marker";
const resetPath = `/auth/password-reset?token=${fakeToken}`;
const counterScript = "https://mc.yandex.ru/metrika/tag.js";

async function metrikaCalls(page: Page) {
	return page.evaluate(() => {
		const testWindow = window as Window & { metrikaCalls?: unknown[][] };
		return testWindow.metrikaCalls ?? [];
	});
}

test.beforeEach(async ({ page }) => {
	await page.route(/^https:\/\/mc\.yandex\.(ru|com)\//, async (route) => {
		if (route.request().url() !== counterScript) {
			await route.abort();
			return;
		}
		await route.fulfill({
			contentType: "application/javascript",
			body: `
				const queued = window.ym.a || [];
				window.metrikaCalls = [];
				window.ym = (...args) => window.metrikaCalls.push(args);
				queued.forEach((args) => window.ym(...args));
			`,
		});
	});
});

test("до согласия счётчик выключен, после согласия URL содержит только метки атрибуции", async ({
	page,
}) => {
	await page.goto(`/?utm_source=e2e&token=${fakeToken}&from=%2Fprofile`);
	await expect(page.getByRole("button", { name: "Принять все" })).toBeVisible();
	await expect(page.locator("#yandex-metrika")).toHaveCount(0);

	await page.getByRole("button", { name: "Принять все" }).click();
	await expect
		.poll(() => metrikaCalls(page))
		.toEqual([
			[
				0,
				"init",
				expect.objectContaining({ webvisor: true, ecommerce: "dataLayer" }),
			],
			[0, "hit", "/?utm_source=e2e", { referer: "" }],
		]);

	await page.getByRole("link", { name: "Войти", exact: true }).click();
	await expect(page).toHaveURL(/\/auth\/login$/);
	await expect
		.poll(() => metrikaCalls(page))
		.toContainEqual([0, "hit", "/auth/login", { referer: "/" }]);
	await expect(page.locator("body.ym-disable-keys")).toHaveCount(1);
	await expect(
		page.locator('.ym-hide-content input[type="email"]').first(),
	).toBeVisible();
	await expect(
		page.locator('.ym-hide-content input[type="password"]'),
	).toBeVisible();
});

test("событие просмотра товара появляется только после согласия", async ({
	page,
}) => {
	await page.goto("/category");
	await page.getByRole("link", { name: "E2E Категория" }).first().click();
	await expect(page).toHaveURL(/\/category\/e2e-category$/);
	await page.getByRole("link", { name: "E2E Товар обычный" }).first().click();
	await expect(
		page.getByRole("heading", { name: "E2E Товар обычный", level: 1 }),
	).toBeVisible();
	const consent = page.getByRole("button", { name: "Принять все" });
	await expect(consent).toBeVisible();
	const ecommerce = () =>
		page.evaluate(
			() => (window as Window & { dataLayer?: unknown[] }).dataLayer ?? [],
		);
	await expect.poll(ecommerce).toEqual([]);

	await consent.click();
	await expect(consent).toHaveCount(0);
	await page.reload();
	await expect.poll(ecommerce).toContainEqual({
		ecommerce: {
			currencyCode: "RUB",
			detail: {
				products: [expect.objectContaining({ name: "E2E Товар обычный" })],
			},
		},
	});
});

test("сброс пароля разрывает сеанс записи, а при выходе URL с токеном не становится реферером", async ({
	page,
}) => {
	await page.goto("/");
	await page.getByRole("button", { name: "Принять все" }).click();
	await expect
		.poll(() => metrikaCalls(page))
		.toContainEqual([0, "hit", "/", { referer: "" }]);

	// Пройти через клиентский роутер, когда счётчик уже работает.
	const resetResponse = page.waitForResponse((response) => {
		const url = new URL(response.url());
		return (
			url.pathname === "/auth/password-reset" &&
			response.request().isNavigationRequest()
		);
	});
	await page.evaluate((path) => {
		const nextWindow = window as Window & {
			next?: { router: { push: (url: string) => void } };
		};
		if (!nextWindow.next?.router) throw new Error("App Router не загружен");
		nextWindow.next.router.push(path);
	}, resetPath);

	expect((await resetResponse).headers()["referrer-policy"]).toBe(
		"no-referrer",
	);
	await expect(
		page.getByRole("heading", { name: "Новый пароль" }),
	).toBeVisible();
	await expect(page.locator('meta[name="referrer"]')).toHaveAttribute(
		"content",
		"no-referrer",
	);
	await expect(page.locator("#yandex-metrika")).toHaveCount(0);
	expect(await page.evaluate(() => typeof Reflect.get(window, "ym"))).toBe(
		"undefined",
	);

	// Прямое открытие ссылки с уже сохранённым согласием тоже без счётчика.
	await page.reload();
	await expect(
		page.getByRole("heading", { name: "Новый пароль" }),
	).toBeVisible();
	await expect(page.locator("#yandex-metrika")).toHaveCount(0);

	await page.getByRole("link", { name: "Войти", exact: true }).click();
	await page.waitForURL(/\/auth\/login$/);
	await expect
		.poll(() => metrikaCalls(page))
		.toContainEqual([0, "hit", "/auth/login", { referer: "" }]);
	expect(await page.evaluate(() => document.referrer)).toBe("");
});
