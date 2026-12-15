import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { invoicePdf } from "../../order-invoices/fixtures";
import { readOrder } from "../helpers";

const orderNumber = "ORD-2019-000001";

test.use({ channel: "chromium" });

test("документ в кабинете и заказе, уведомление, просмотр, отзыв и мобильная ширина", async ({
	page,
	browser,
	baseURL,
}) => {
	test.setTimeout(180_000);
	const headers = { Origin: baseURL ?? "http://localhost:3000" };
	const order = readOrder(orderNumber);
	const otherOrder = readOrder("ORD-2020-000002");
	const title = `Акт ${"длинное-название-".repeat(4)} ${Date.now()}`;
	const manager = await browser.newContext({
		baseURL,
		storageState: path.join(__dirname, "../.auth/admin-state.json"),
	});
	const guest = await browser.newContext({ baseURL });
	try {
		const admin = await manager.newPage();
		admin.on("dialog", (dialog) => void dialog.accept());
		await admin.goto(`/admin/collections/orders/${order.id}`);
		await admin.getByLabel("Название", { exact: true }).fill(title);
		await admin.getByLabel("Файл документа", { exact: true }).setInputFiles({
			name: "Акт проверки.pdf",
			mimeType: "application/pdf",
			buffer: invoicePdf(),
		});
		await admin.getByRole("button", { name: "Загрузить черновик" }).click();
		const staffEntry = admin.getByRole("article").filter({ hasText: title });
		await expect(
			staffEntry.getByText("Акт · Черновик", { exact: true }),
		).toBeVisible();

		await page.goto("/profile/documents");
		await expect(
			page.getByRole("heading", { name: "Мои документы" }),
		).toBeVisible();
		await expect(page.getByText(title, { exact: true })).toHaveCount(0);
		await staffEntry
			.getByRole("button", { name: "Опубликовать в кабинете" })
			.click();
		await expect(staffEntry.getByText("Акт · Опубликован")).toBeVisible();

		await page.reload();
		await page.getByLabel("Номер заказа").fill(orderNumber);
		await page.getByLabel("Тип документа").selectOption("act");
		await page.getByRole("button", { name: "Найти" }).click();
		const entry = page.getByRole("article").filter({ hasText: title });
		await expect(entry.getByText("Актуальная версия")).toBeVisible();
		const link = await entry
			.getByRole("link", { name: "Скачать", exact: true })
			.getAttribute("href");
		expect(link).toBeTruthy();
		const downloadPromise = page.waitForEvent("download");
		await entry.getByRole("link", { name: "Скачать", exact: true }).click();
		const download = await downloadPromise;
		expect(download.suggestedFilename()).toBe("Акт проверки.pdf");
		expect(await readFile(await download.path())).toEqual(invoicePdf());

		const preview = await entry
			.getByRole("link", { name: "Открыть PDF" })
			.getAttribute("href");
		expect(preview).toBeTruthy();
		const inline = await page.request.get(preview!, { headers });
		expect(inline.headers()["content-type"]).toBe("application/pdf");
		expect(inline.headers()["content-disposition"]).toMatch(/^inline/);
		expect(inline.headers()["cache-control"]).toContain("no-store");
		expect(await inline.body()).toEqual(invoicePdf());
		const [popup] = await Promise.all([
			page.context().waitForEvent("page", { timeout: 15_000 }),
			entry.getByRole("link", { name: "Открыть PDF" }).click(),
		]);
		await expect(popup).toHaveURL(new URL(preview!, baseURL).toString());
		await popup.close();
		const guestResponse = await guest.request.get(link!);
		expect(guestResponse.status()).toBe(401);
		expect((await manager.request.get(link!, { headers })).status()).toBe(401);
		expect(
			(
				await page.request.get(
					link!.replace(`orders/${order.id}/`, `orders/${otherOrder.id}/`),
					{ headers },
				)
			).status(),
		).toBe(404);

		await page.setViewportSize({ width: 360, height: 800 });
		await expect(
			entry.getByRole("link", { name: "Скачать", exact: true }),
		).toBeVisible();
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth,
			),
		).toBe(true);
		const contacts = entry.getByRole("link", {
			name: "Связаться для исправления",
		});
		await expect(contacts).toHaveAttribute("href", "/contacts");
		await expect(
			entry.getByRole("button", { name: "Скопировать номер заказа" }),
		).toBeVisible();
		await page
			.context()
			.grantPermissions(["clipboard-read", "clipboard-write"]);
		await entry
			.getByRole("button", { name: "Скопировать номер заказа" })
			.click();
		await expect
			.poll(() => page.evaluate(() => navigator.clipboard.readText()))
			.toBe(orderNumber);

		const userId = typeof order.user === "number" ? order.user : order.user.id;
		await page.route("**/api/support/widget", (route) =>
			route.fulfill({ json: { state: "ready", userId, unread: 0 } }),
		);
		let sent = false;
		await page.routeWebSocket(/\/realtime\/socket\.io\//, (socket) => {
			socket.send(
				'0{"sid":"docs","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
			);
			socket.onMessage((message) => {
				const packet = String(message);
				if (packet.startsWith("40")) socket.send('40{"sid":"docs-customer"}');
				if (packet === "2") socket.send("3");
				if (packet.includes('"message:send"')) sent = true;
				const event = /^42(\d+)\["conversation:open"/.exec(packet);
				if (event)
					socket.send(
						`43${event[1]}${JSON.stringify([
							{
								ok: true,
								data: {
									userId,
									conversation: null,
									messages: [],
									hasMore: false,
									eta: { label: "Онлайн", online: true },
									greeting: "",
								},
							},
						])}`,
					);
			});
		});
		await page.reload();
		await entry.getByRole("button", { name: "Запросить исправление" }).click();
		const draft = page.getByRole("textbox", { name: "Сообщение менеджеру" });
		await expect(draft).toHaveValue(
			new RegExp(`исправить документ «${title}.*${orderNumber}`),
		);
		await draft.fill("Проверил текст запроса");
		expect(sent).toBe(false);
		await page.getByRole("button", { name: "Закрыть чат" }).click();
		await entry.getByRole("link", { name: `Заказ №${orderNumber}` }).click();
		await expect(
			page.getByRole("article").filter({ hasText: title }),
		).toBeVisible();

		const notifications = await page.request.get(
			"/api/notifications?limit=30",
			{ headers },
		);
		const data = await notifications.json();
		const documentNotice = data.items?.find(
			(notice: { title: string; link: string | null }) =>
				notice.title === "Новый документ по заказу" &&
				notice.link?.includes(link!.split("/").at(-1)!),
		);
		expect(documentNotice).toBeTruthy();
		await page.goto(documentNotice.link);
		await expect(page.locator(":target")).toContainText(title);

		await page.goto("/orders");
		await page.getByRole("button", { name: new RegExp(orderNumber) }).click();
		await expect(
			page.getByRole("article").filter({ hasText: title }),
		).toBeVisible();

		await staffEntry
			.getByRole("button", { name: "Отозвать публикацию" })
			.click();
		await expect(staffEntry.getByText("Акт · Отозван")).toBeVisible();
		expect((await page.request.get(link!, { headers })).status()).toBe(404);
		expect((await page.request.get(preview!, { headers })).status()).toBe(404);
		await page.goto("/profile/documents?type=act&order=missing");
		await expect(
			page.getByText("По этим условиям документы не найдены."),
		).toBeVisible();
		await page.context().clearCookies();
		await page.evaluate(() => window.dispatchEvent(new Event("focus")));
		await expect(page).toHaveURL(/\/auth\/login/);
	} finally {
		await guest.close();
		await manager.close();
	}
});
