import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { invoicePdf } from "../../order-invoices/fixtures";
import { readOrder } from "../helpers";

const legacyOrder = "ORD-2019-000001";
const origin = process.env.E2E_BASE_URL ?? "http://localhost:3000";

test.use({ storageState: path.join(__dirname, "../.auth/admin-state.json") });
test.setTimeout(180_000);

test.beforeEach(async ({ context }) => {
	const localOrigin = new URL(origin).origin;
	await context.route(/^https?:\/\//, (route) =>
		new URL(route.request().url()).origin === localOrigin
			? route.continue()
			: route.abort(),
	);
});

async function attachTestInvoice(page: Page) {
	const filename = `Счёт E2E ${Date.now()}.pdf`;
	await page.getByLabel("Файл счёта", { exact: true }).setInputFiles({
		name: filename,
		mimeType: "application/pdf",
		buffer: invoicePdf(),
	});
	await page.getByRole("button", { name: "Прикрепить", exact: true }).click();
	const invoice = page.getByRole("article").filter({ hasText: filename });
	await expect(invoice).toBeVisible();
	return invoice;
}

test("обзор заказа, копирование и несохранённые изменения формы", async ({
	page,
	context,
}) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	const order = readOrder(legacyOrder);
	const note = `Тестовая заметка менеджера ${Date.now()}`;
	await page.goto(`/admin/collections/orders/${order.id}`);
	const overview = page.getByRole("button", {
		name: "Обзор заказа",
		exact: true,
	});
	const edit = page.getByRole("button", {
		name: "Редактирование",
		exact: true,
	});
	await expect(overview).toHaveAttribute("aria-pressed", "true");
	await expect(
		page.getByRole("heading", { name: "Состав заказа" }),
	).toBeVisible({ timeout: 45_000 });
	await expect(
		page.getByText("г. Тула, ул. Старая, д. 7, кв. 3", { exact: true }),
	).toBeVisible();
	await expect(page.getByText("КПП", { exact: true })).toHaveCount(0);
	await expect(page.locator("#field-status")).toBeVisible();
	await expect(
		page.getByText("Статус оплаты", { exact: true }).last(),
	).toBeVisible();
	await expect(
		page.getByLabel("Комментарий к доставке", { exact: true }),
	).toBeHidden();

	const orderValue = page.getByRole("button", {
		name: `Скопировать: Номер — ${legacyOrder}`,
		exact: true,
	});
	await orderValue.getByText(legacyOrder, { exact: true }).click();
	await expect(orderValue.getByRole("status")).toHaveText("Скопировано");
	await expect
		.poll(() => page.evaluate(() => navigator.clipboard.readText()))
		.toBe(legacyOrder);

	const address = "г. Тула, ул. Старая, д. 7, кв. 3";
	const addressValue = page.getByRole("button").filter({
		has: page.getByText(address, { exact: true }),
	});
	await addressValue.focus();
	await addressValue.press("Enter");
	await expect
		.poll(() => page.evaluate(() => navigator.clipboard.readText()))
		.toBe(address);

	await edit.click();
	await expect(page.locator("#field-notes")).not.toBeEditable();
	await page.getByLabel("Комментарий к доставке", { exact: true }).fill(note);
	await overview.click();
	await expect(page.getByText(/несохранённые изменения/)).toBeVisible();
	await expect(
		page.locator("dd").getByText(note, { exact: true }),
	).toBeHidden();
	await edit.click();
	await expect(
		page.getByLabel("Комментарий к доставке", { exact: true }),
	).toHaveValue(note);
	await page.getByRole("button", { name: "Сохранить", exact: true }).click();
	await expect(
		page.getByRole("button", { name: "Сохранить", exact: true }),
	).toBeDisabled();
	await overview.click();
	await expect(
		page.locator("dd").getByText(note, { exact: true }),
	).toBeVisible();

	await page.setViewportSize({ width: 390, height: 840 });
	await expect(overview).toBeVisible();
	const fits = await page.evaluate(
		() => document.documentElement.scrollWidth <= window.innerWidth,
	);
	expect(fits).toBe(true);
});

test("загрузка и скачивание доступны сотруднику, адрес другого заказа не выдаёт файл", async ({
	page,
	browser,
}) => {
	const order = readOrder(legacyOrder);
	const other = readOrder("ORD-2020-000002");
	await page.goto(`/admin/collections/orders/${order.id}`);
	const file = page.getByLabel("Файл счёта", { exact: true });
	await file.setInputFiles({
		name: "bad.pdf",
		mimeType: "application/pdf",
		buffer: Buffer.from("broken"),
	});
	await page.getByRole("button", { name: "Прикрепить", exact: true }).click();
	await expect(page.getByText(/Файл повреждён/)).toBeVisible();

	const invoice = await attachTestInvoice(page);
	const link = await invoice
		.getByRole("link", { name: "Скачать", exact: true })
		.getAttribute("href");
	expect(link).toBeTruthy();
	expect(
		await invoice
			.getByRole("button", { name: "Отправить счёт", exact: true })
			.isDisabled(),
	).toBe(true);
	const headers = { Origin: origin };
	const authorised = await page.request.get(link!, { headers });
	expect(authorised.status()).toBe(200);
	expect(authorised.headers()["cache-control"]).toContain("no-store");
	expect(await authorised.body()).toEqual(invoicePdf());
	expect(
		(
			await page.request.get(
				link!.replace(`orders/${order.id}/`, `orders/${other.id}/`),
				{ headers },
			)
		).status(),
	).toBe(404);

	const guest = await browser.newContext({
		storageState: { cookies: [], origins: [] },
	});
	expect(
		(await guest.request.get(`${origin}${link}`, { headers })).status(),
	).toBe(401);
	await guest.close();

	page.once("dialog", (dialog) => dialog.accept());
	await invoice
		.getByRole("button", { name: "Удалить файл", exact: true })
		.click();
	await expect(invoice).toHaveCount(0);
});

test("после отправки счёта можно сразу отредактировать заказ и сохранить новый статус оплаты", async ({
	page,
}) => {
	const order = readOrder(legacyOrder);
	const api = `/api/orders/${order.id}`;
	const adminPath = `/admin/collections/orders/${order.id}`;
	const headers = { Origin: origin };
	const initial = await page.request.patch(api, {
		headers,
		data: { payment: { status: "failed" } },
	});
	expect(initial.ok()).toBe(true);
	const previousUpdatedAt = (await initial.json()).doc.updatedAt;
	let flightRoot: string | undefined;
	let actionChunkId: string | undefined;
	let simulatedSend = false;

	// The integration suite exercises the SMTP action and its database write.
	// Here the browser receives its successful result while Payload observes the
	// same version change in the database, without a network call to SMTP.
	await page.route(`**${adminPath}`, async (route) => {
		const request = route.request();
		if (request.method() !== "POST" || !request.headers()["next-action"]) {
			await route.continue();
			return;
		}
		if (request.postData()?.includes('"latestAttempt"')) {
			expect(flightRoot).toBeTruthy();
			expect(actionChunkId).toBeTruthy();
			const update = await page.request.patch(api, {
				headers,
				data: { payment: { status: "pending" } },
			});
			expect(update.ok()).toBe(true);
			const updatedAt = (await update.json()).doc.updatedAt;
			simulatedSend = true;
			await route.fulfill({
				contentType: "text/x-component",
				body: `${flightRoot}\n${actionChunkId}:${JSON.stringify({
					ok: true,
					value: {
						status: "accepted",
						paymentUpdate: { previousUpdatedAt, updatedAt, status: "pending" },
					},
				})}\n`,
			});
			return;
		}
		if (request.postData() !== JSON.stringify([order.id])) {
			await route.continue();
			return;
		}
		const response = await route.fetch();
		const body = await response.text();
		const line = body
			.split("\n")
			.find(
				(value) =>
					/^[0-9a-f]+:\{"ok":true,"value":\{"recipient":/.test(value) &&
					value.includes('"orderSnapshot"'),
			);
		if (!line) {
			await route.fulfill({ response, body });
			return;
		}
		const colon = line.indexOf(":");
		const result = JSON.parse(line.slice(colon + 1));
		actionChunkId = line.slice(0, colon);
		flightRoot = body.split("\n").find((value) => value.startsWith("0:"));
		Object.assign(result.value, {
			recipient: "buyer@example.com",
			sender: {
				email: "sender@example.com",
				revision: "a11edb57-5975-4e16-bc08-eeba87b431ed",
			},
			canSend: true,
		});
		await route.fulfill({
			response,
			body: body.replace(
				line,
				() => `${actionChunkId}:${JSON.stringify(result)}`,
			),
		});
	});

	await page.goto(adminPath);
	const invoice = await attachTestInvoice(page);
	await invoice
		.getByRole("button", { name: "Отправить счёт", exact: true })
		.click();
	const confirmation = page.getByRole("dialog", {
		name: "Подтвердите отправку счёта",
	});
	await confirmation
		.getByRole("button", { name: "Отправить счёт", exact: true })
		.click();
	await expect(confirmation).toBeHidden();
	expect(simulatedSend).toBe(true);
	await expect(
		page
			.locator("#field-orderPaymentStatus")
			.getByText("Ожидает оплаты", { exact: true }),
	).toBeVisible();

	await page
		.getByRole("button", { name: "Редактирование", exact: true })
		.click();
	const staleCheck = page.waitForResponse(
		(response) =>
			response.request().postData()?.includes('"checkForStaleData":true') ??
			false,
	);
	const note = `Заметка после отправки ${Date.now()}`;
	await page.getByLabel("Комментарий к доставке", { exact: true }).fill(note);
	await staleCheck;
	await expect(page.locator("#document-stale-data-reload")).toBeHidden();
	await page.getByRole("button", { name: "Сохранить", exact: true }).click();
	await expect
		.poll(async () => {
			const response = await page.request.get(api, { headers });
			const saved = await response.json();
			return { notes: saved.delivery.notes, status: saved.payment.status };
		})
		.toEqual({ notes: note, status: "pending" });

	await page.getByRole("button", { name: "Обзор заказа", exact: true }).click();
	page.once("dialog", (dialog) => dialog.accept());
	await invoice
		.getByRole("button", { name: "Удалить файл", exact: true })
		.click();
	await expect(invoice).toHaveCount(0);
});

test("в режиме просмотра заблокированного заказа счёт можно скачать, но нельзя изменить", async ({
	page,
	browser,
}) => {
	const order = readOrder("ORD-2020-000002");
	const adminPath = `/admin/collections/orders/${order.id}`;
	const headers = { Origin: origin };
	await page.goto(adminPath);
	const invoice = await attachTestInvoice(page);

	const me = await page.request.get("/api/admins/me", { headers });
	expect(me.ok()).toBe(true);
	const actor = (await me.json()).user;
	const locked = await page.request.post("/api/payload-locked-documents", {
		headers,
		data: {
			document: { relationTo: "orders", value: order.id },
			user: { relationTo: "admins", value: actor.id },
		},
	});
	expect(locked.ok()).toBe(true);
	const lock = (await locked.json()).doc;

	const viewer = await browser.newContext({
		storageState: path.join(__dirname, "../.auth/admin-colleague-state.json"),
	});
	try {
		const readOnly = await viewer.newPage();
		await readOnly.goto(`${origin}${adminPath}`);
		await readOnly
			.getByRole("button", { name: "Просмотр только для чтения" })
			.click();
		await expect(
			readOnly.getByText("Счета доступны только для просмотра и скачивания."),
		).toBeVisible();
		await expect(
			readOnly.getByLabel("Файл счёта", { exact: true }),
		).toBeDisabled();
		await expect(
			readOnly.getByRole("button", { name: "Прикрепить", exact: true }),
		).toBeDisabled();
		const readOnlyInvoice = readOnly
			.getByRole("article")
			.filter({ hasText: await invoice.getByRole("heading").innerText() });
		await expect(
			readOnlyInvoice.getByRole("button", {
				name: "Удалить файл",
				exact: true,
			}),
		).toBeDisabled();
		await expect(
			readOnlyInvoice.getByRole("button", {
				name: "Отправить счёт",
				exact: true,
			}),
		).toBeDisabled();
		const download = await readOnlyInvoice
			.getByRole("link", { name: "Скачать", exact: true })
			.getAttribute("href");
		expect(download).toBeTruthy();
		const response = await viewer.request.get(`${origin}${download}`, {
			headers,
		});
		expect(response.status()).toBe(200);
		expect(await response.body()).toEqual(invoicePdf());
	} finally {
		await viewer.close();
		await page.request.delete(`/api/payload-locked-documents/${lock.id}`, {
			headers,
		});
	}
	page.once("dialog", (dialog) => dialog.accept());
	await invoice
		.getByRole("button", { name: "Удалить файл", exact: true })
		.click();
	await expect(invoice).toHaveCount(0);
});
