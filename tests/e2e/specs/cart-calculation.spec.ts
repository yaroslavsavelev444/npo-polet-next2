import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { resetCart } from "../helpers";

const endpoint = "**/api/cart/calculation";
const storageKey = "polet:cart:guest:v1";

function fixtures() {
	return JSON.parse(
		readFileSync(path.join(__dirname, "../.auth/fixtures.json"), "utf8"),
	) as {
		productIds: number[];
		userId: number;
	};
}

async function startGuest(page: Page) {
	await page.context().clearCookies();
	const { productIds } = fixtures();
	await page.addInitScript(
		({ storageKey, productIds }) => {
			if (localStorage.getItem(storageKey)) return;
			localStorage.setItem(
				storageKey,
				JSON.stringify({
					v: 1,
					items: productIds.map((productId) => ({
						productId: String(productId),
						quantity: 2,
						addedAt: null,
					})),
					updatedAt: new Date().toISOString(),
				}),
			);
		},
		{ storageKey, productIds },
	);
	await page.goto("/cart");
	await expect(
		page.getByRole("button", { name: /Скачать расчёт/ }),
	).toBeEnabled();
}

async function download(
	page: Page,
	button: Locator,
	total: string,
	exclusions = false,
) {
	const pending = page.waitForEvent("download", { timeout: 25_000 });
	await button.click();
	const file = await pending;
	expect(file.suggestedFilename()).toMatch(
		/^npo-polet-cart-\d{4}-\d{2}-\d{2}-\d{4}\.pdf$/,
	);
	const bytes = await readFile(await file.path());
	expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
	const extractor = process.env.CART_PDF_PDFTOTEXT;
	if (extractor) {
		const text = execFileSync(extractor, ["-layout", "-", "-"], {
			input: bytes,
			encoding: "utf8",
		});
		expect(text).toContain("Предварительный расчёт корзины");
		expect(text).toContain("Сформирован");
		expect(text).toContain("МСК");
		expect(text).toContain("Страница 1 из 1");
		expect(text.replace(/\s+/gu, " ")).toContain(`Итого за товары ${total} ₽`);
		if (exclusions) expect(text).toContain("только доступные");
		expect(text).not.toContain("Подменённый товар");
		expect(text).not.toMatch(/localhost|e2e.checkout@|Частный покупатель/u);
	}
}

async function openDrawer(page: Page) {
	await page.getByRole("button", { name: /^Корзина,/ }).click();
	const drawer = page.getByRole("dialog", { name: "Корзина" });
	await expect(
		drawer.getByRole("button", { name: /Скачать расчёт/ }),
	).toBeEnabled();
	return drawer;
}

test("гость скачивает PDF на странице и в панели 360 px, подменённые цены игнорируются", async ({
	page,
}) => {
	await startGuest(page);
	await page.route(endpoint, async (route) => {
		const data = route.request().postDataJSON();
		data.entries = data.entries.map((entry: object) => ({
			...entry,
			title: "Подменённый товар",
			unitPrice: 1,
		}));
		data.totalPrice = 2;
		await route.continue({ postData: JSON.stringify(data) });
	});
	const button = page.getByRole("button", { name: /Скачать расчёт/ });
	await download(page, button, "6 000,00");
	await expect(page).toHaveURL(/\/cart$/);
	await expect(
		page.getByRole("button", { name: "Войти и оформить" }),
	).toBeVisible();
	await expect(page.getByRole("dialog")).toHaveCount(0);

	await page.setViewportSize({ width: 360, height: 640 });
	const drawer = await openDrawer(page);
	await download(
		page,
		drawer.getByRole("button", { name: /Скачать расчёт/ }),
		"6 000,00",
	);
	await expect(drawer).toBeVisible();
	await expect(
		drawer.getByRole("button", { name: "Войти и оформить" }),
	).toBeInViewport();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
});

test("покупатель скачивает PDF на обеих поверхностях и может оформить заказ", async ({
	page,
}) => {
	test.setTimeout(90_000);
	resetCart();
	await page.setViewportSize({ width: 360, height: 640 });
	await page.goto("/cart");
	await download(
		page,
		page.getByRole("button", { name: /Скачать расчёт/ }),
		"6 000,00",
	);
	await expect(page.getByRole("spinbutton").first()).toHaveValue("2");

	await page.setViewportSize({ width: 1280, height: 800 });
	const drawer = await openDrawer(page);
	await download(
		page,
		drawer.getByRole("button", { name: /Скачать расчёт/ }),
		"6 000,00",
	);
	await drawer.getByRole("button", { name: "Оформить заказ" }).click();
	await expect(
		page.getByRole("heading", { name: "Оформление заказа" }),
	).toBeVisible({ timeout: 35_000 });
});

test("изменившиеся цены и наличие требуют нового подтверждения", async ({
	page,
	browser,
	baseURL,
}) => {
	await startGuest(page);
	const shop = await browser.newContext({
		baseURL,
		storageState: path.join(__dirname, "../.auth/admin-state.json"),
	});
	const headers = { Origin: baseURL ?? "http://localhost:3000" };
	const [first, second] = fixtures().productIds;
	const patch = async (id: number, data: object) => {
		const result = await shop.request.patch(`/api/products/${id}`, {
			headers,
			data,
		});
		expect(result.ok()).toBe(true);
	};
	let downloads = 0;
	page.on("download", () => {
		downloads++;
	});
	try {
		await patch(first, { pricing: { priceForIndividual: 1200.25 } });
		await patch(second, { inventory: { status: "out_of_stock" } });
		const button = page.getByRole("button", { name: /Скачать расчёт/ });
		await button.click();
		await expect(
			page.getByText("Состав, цены или наличие изменились.", { exact: false }),
		).toBeVisible();
		await expect(
			page.getByText("В PDF войдут только доступные позиции."),
		).toBeVisible();
		expect(downloads).toBe(0);
		await expect(page.getByText(/^2\s400,50\s₽$/).last()).toBeVisible();
		await download(page, button, "2 400,50", true);
	} finally {
		await patch(first, { pricing: { priceForIndividual: 1000 } });
		await patch(second, { inventory: { status: "available" } });
		await shop.close();
	}
});

async function pauseResponse(page: Page) {
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	let count = 0;
	await page.route(endpoint, async (route) => {
		count++;
		const response = await route.fetch();
		entered.resolve();
		await release.promise;
		await route.fulfill({ response }).catch(() => undefined);
	});
	return {
		entered: entered.promise,
		release: release.resolve,
		count: () => count,
	};
}

test("два быстрых нажатия и редактирование во время генерации", async ({
	page,
}) => {
	await startGuest(page);
	const flight = await pauseResponse(page);
	const button = page.getByRole("button", { name: /Скачать расчёт/ });
	let downloads = 0;
	page.on("download", () => {
		downloads++;
	});
	try {
		await button.evaluate((element: HTMLButtonElement) => {
			element.click();
			element.click();
		});
		await flight.entered;
		await expect(
			page.getByRole("button", { name: "Готовим PDF…" }),
		).toBeDisabled();
		await page
			.getByRole("button", { name: /Увеличить количество «E2E Товар обычный»/ })
			.click();
		flight.release();
		await expect(
			page.getByText(/Корзина изменилась во время подготовки PDF/),
		).toBeVisible();
		expect(flight.count()).toBe(1);
		expect(downloads).toBe(0);
	} finally {
		flight.release();
	}
});

test("ответ прежней сессии не скачивается после выхода", async ({ page }) => {
	resetCart();
	await page.goto("/cart");
	const flight = await pauseResponse(page);
	let downloads = 0;
	page.on("download", () => {
		downloads++;
	});
	try {
		await page.getByRole("button", { name: /Скачать расчёт/ }).click();
		await flight.entered;
		await page.context().clearCookies();
		flight.release();
		await expect(page.getByText(/Сессия изменилась/)).toBeVisible();
		expect(downloads).toBe(0);
	} finally {
		flight.release();
	}
});
