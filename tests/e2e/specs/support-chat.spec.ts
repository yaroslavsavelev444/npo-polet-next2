import path from "node:path";
import {
	type Browser,
	type BrowserContextOptions,
	expect,
	type Page,
	test,
} from "@playwright/test";

/**
 * Чат поддержки целиком, как его видят люди: покупатель на витрине и
 * менеджер в консоли /admin/support, два контекста с разными сессиями.
 *
 *   pnpm test:e2e:support
 *
 * Один длинный сценарий, а не набор независимых тестов: у покупателя один
 * открытый диалог, и шаги (первое сообщение → ответ → закрытие → оценка)
 * строятся друг на друге. Сиды — scripts/seed-support-e2e.ts.
 */

const AUTH = path.join(__dirname, "../.auth");
const CUSTOMER_NAME = "Чат Покупатель";
const MANAGER_NAME = "Ольга";

const PDF = Buffer.from(
	"%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n",
);

async function contextPage(
	browser: Browser,
	state: string,
	options?: BrowserContextOptions,
): Promise<Page> {
	const context = await browser.newContext({
		...options,
		storageState: path.join(AUTH, state),
	});
	return context.newPage();
}

test("рабочее меню показывает личное непрочитанное до открытия карточки", async ({
	browser,
}) => {
	const manager = await contextPage(browser, "support-manager.json", {
		viewport: { width: 1440, height: 900 },
	});
	const colleague = await contextPage(browser, "support-colleague.json", {
		viewport: { width: 390, height: 844 },
	});
	try {
		await manager.goto("/admin");
		await expect(manager.locator("aside.nav--nav-hydrated")).toBeAttached();
		const managerToggle = manager.locator("button.nav-toggler").first();
		await expect(managerToggle).toBeVisible();
		if (
			(await managerToggle.getAttribute("aria-label"))?.match(/открыть меню/i)
		) {
			await managerToggle.click();
		}
		const menu = manager.getByRole("region", { name: "Работа менеджера" });
		await expect(menu.getByRole("link", { name: "Заказы" })).toBeVisible();
		await expect(
			menu.getByRole("link", { name: "Чаты поддержки" }),
		).toBeVisible();
		await expect(menu.getByRole("link", { name: "Обращения" })).toBeVisible();
		const unread = menu.getByRole("link", {
			name: "Обратная связь, непрочитанных записей: 1",
		});
		await expect(unread).toBeInViewport();
		await unread.click({ timeout: 10_000 });
		await expect(manager).toHaveURL(
			(url) => url.pathname === "/admin/collections/feedbacks",
		);
		await expect(unread).toBeVisible();
		await manager
			.getByRole("link", { name: "Непрочитанные", exact: true })
			.click();
		await expect(manager).toHaveURL(
			(url) => url.searchParams.get("unread") === "1",
		);
		const record = manager.getByRole("link", {
			name: "Новое сообщение для менеджера",
		});
		await expect(record).toBeVisible();
		await expect(manager.getByRole("img", { name: "Непрочитано" })).toHaveCount(
			1,
		);
		await expect(
			manager.getByText("Историческое сообщение для менеджера"),
		).toHaveCount(0);
		await record.click();
		await expect(
			manager.getByRole("heading", { name: "Новое сообщение для менеджера" }),
		).toBeVisible();
		await expect(
			menu.getByRole("link", { name: "Обратная связь", exact: true }),
		).toBeVisible();

		await colleague.goto("/admin/collections/feedbacks");
		await expect(colleague.locator("aside.nav--nav-hydrated")).toBeAttached();
		await colleague
			.locator("button.app-header__mobile-nav-toggler")
			.click({ timeout: 10_000 });
		await expect(
			colleague.getByRole("link", {
				name: "Обратная связь, непрочитанных записей: 1",
			}),
		).toBeInViewport();
	} finally {
		await Promise.all([manager.context().close(), colleague.context().close()]);
	}
});

test("ссылка ЧОП на главной открывает раздел на телефоне и компьютере", async ({
	browser,
}) => {
	for (const viewport of [
		{ width: 320, height: 568 },
		{ width: 390, height: 844 },
		{ width: 1280, height: 900 },
	]) {
		const mobile = viewport.width < 768;
		const page = await browser.newPage({
			viewport,
			isMobile: mobile,
			hasTouch: mobile,
		});
		try {
			await page.goto("/");
			await page.getByRole("button", { name: "Только необходимые" }).click();
			const link = page
				.locator("section")
				.getByRole("link", { name: "Готовые решения для ЧОП", exact: true });
			await link.scrollIntoViewIfNeeded();
			await expect(link).toBeInViewport({ ratio: 0.95 });
			if (mobile) await link.tap();
			else await link.click();
			await expect(page).toHaveURL(/\/security-solutions$/);
			await expect(
				page.getByRole("heading", {
					name: "Готовые решения для ЧОП",
					level: 1,
				}),
			).toBeVisible();
		} finally {
			await page.close();
		}
	}
});

test("переписка покупателя и менеджера: сообщения, «печатает», прочтение, вложение, заметка, оценка", async ({
	browser,
}) => {
	const customer = await contextPage(browser, "support-customer.json");
	const manager = await contextPage(browser, "support-manager.json", {
		viewport: { width: 390, height: 844 },
		isMobile: true,
		hasTouch: true,
	});

	// ── Покупатель открывает чат ──────────────────────────────────────────────
	await customer.goto("/");
	// Баннер cookie (новый контекст — он всегда есть) лежит поверх нижнего
	// края, а значит и поверх кнопки чата.
	await customer.getByRole("button", { name: "Только необходимые" }).click();
	// Пилотную группу шлюз и Next видят не сразу: настройки в кэше до 30 с.
	const launcher = customer.getByRole("button", { name: /^Чат с менеджером/ });
	await expect(launcher).toBeVisible({ timeout: 45_000 });
	await launcher.click();

	// Заголовок окна меняется на «Ольга, менеджер», когда диалог назначен, —
	// поэтому окно ищется по связи с заголовком, а не по его тексту.
	const widget = customer.locator(
		'[role="dialog"][aria-labelledby="support-chat-title"]',
	);
	await expect(widget).toBeVisible();
	const input = widget.getByRole("textbox", { name: "Сообщение менеджеру" });
	await input.fill("Здравствуйте! Есть ли сертификаты на сеткомёт?");

	// Без согласия первое сообщение не уходит.
	await widget.getByRole("button", { name: "Отправить" }).click();
	await expect(widget.getByRole("alert")).toContainText(/согласи/i);

	await widget.getByRole("checkbox").check();
	await widget.getByRole("button", { name: "Отправить" }).click();
	// Тот же кэш настроек: диалог грузится через Next, а сокет шлюз пускает
	// только когда сам увидит пилотную группу — до тех пор сообщение ждёт
	// переподключения (на чистой базе CI шлюз стартует раньше сида).
	// Подтверждённое сообщение может появиться раньше, чем исчезнет локальная копия.
	await expect(widget.getByText("отправляется…")).toHaveCount(0, {
		timeout: 45_000,
	});
	await expect(widget.getByRole("button", { name: "Повторить" })).toHaveCount(
		0,
	);
	const sentMessage = widget.getByText(
		"Здравствуйте! Есть ли сертификаты на сеткомёт?",
		{ exact: true },
	);
	await expect(sentMessage).toHaveCount(1);
	await expect(sentMessage).toBeVisible();

	// ── Менеджер видит диалог ─────────────────────────────────────────────────
	await manager.goto("/admin/support");
	await expect(
		manager.getByRole("heading", { name: "Чат поддержки" }),
	).toBeVisible({ timeout: 60_000 });
	const row = manager
		.getByRole("navigation", { name: "Диалоги" })
		.getByRole("button", { name: new RegExp(CUSTOMER_NAME) })
		.first();
	await manager.getByRole("tab", { name: "Непрочитанные" }).click();
	await expect(row.getByRole("img", { name: "Непрочитано" })).toBeVisible();
	await manager.getByRole("tab", { name: "Все открытые" }).click();
	await expect(row).toBeVisible();
	await row.click();

	const pane = manager.getByRole("region", {
		name: `Диалог с ${CUSTOMER_NAME}`,
	});
	await expect(
		pane.getByText("Здравствуйте! Есть ли сертификаты на сеткомёт?"),
	).toBeVisible();

	const reply = pane.getByRole("textbox", { name: "Текст ответа" });
	await test.step("мобильная консоль: список, действия, заготовки и короткая видимая область", async () => {
		const list = manager.getByRole("navigation", { name: "Диалоги" });
		const actions = pane.getByRole("button", { name: "Действия" });
		const resolve = pane.getByRole("button", { name: "Закрыть диалог" });
		await expect(list).toBeHidden();
		await expect(resolve).toBeHidden();
		await actions.tap();
		await expect(actions).toHaveAttribute("aria-expanded", "true");
		await expect(resolve).toBeVisible();
		await actions.tap();
		await expect(resolve).toBeHidden();
		await pane.getByRole("button", { name: "К диалогам" }).tap();
		await expect(list).toBeVisible();
		await expect(pane).toBeHidden();
		await row.tap();

		await reply.fill("/e2e-mobile");
		const matches = pane.getByRole("listbox", { name: "Заготовки" });
		await expect(matches.getByRole("option")).toHaveCount(8);
		for (let index = 0; index < 7; index++) {
			await reply.press("ArrowDown");
		}
		const active = matches.getByRole("option", { selected: true });
		await expect(active).toContainText("/e2e-mobile-8");
		await expect(active).toBeInViewport({ ratio: 0.95 });
		await reply.press("ArrowDown");
		await expect(active).toContainText("/e2e-mobile-1");
		await expect(active).toBeInViewport({ ratio: 0.95 });
		await reply.press("Enter");
		await expect(reply).toHaveValue("Ответ из заготовки 1");

		// Меняем только visualViewport, как при открытии клавиатуры.
		await manager.evaluate(() => {
			const viewport = window.visualViewport;
			if (!viewport) throw new Error("visualViewport недоступен");
			Object.defineProperty(viewport, "height", {
				configurable: true,
				value: 300,
			});
			viewport.dispatchEvent(new Event("resize"));
		});
		await expect
			.poll(() => pane.evaluate((node) => node.getBoundingClientRect().bottom))
			.toBeLessThanOrEqual(300);
		const send = pane.getByRole("button", { name: "Отправить", exact: true });
		await send.scrollIntoViewIfNeeded();
		await expect
			.poll(() => send.evaluate((node) => node.getBoundingClientRect().bottom))
			.toBeLessThanOrEqual(300);
		await send.tap();
		await expect(widget.getByText("Ответ из заготовки 1")).toBeVisible();
		await manager.evaluate(() => {
			const viewport = window.visualViewport;
			if (!viewport) return;
			Reflect.deleteProperty(viewport, "height");
			viewport.dispatchEvent(new Event("resize"));
		});
		await manager.setViewportSize({ width: 844, height: 390 });
		await expect(list).toBeHidden();
		await expect(actions).toBeVisible();
		await manager.setViewportSize({ width: 1280, height: 900 });
		await expect(list).toBeVisible();
		await expect(actions).toBeHidden();
	});

	const claim = pane.getByRole("button", { name: "Взять себе" });
	if (await claim.isVisible()) await claim.click();

	// ── «Печатает» в обе стороны ──────────────────────────────────────────────
	// Сигнал «печатает» обе стороны шлют не чаще раза в несколько секунд —
	// поэтому печатаем, пока сигнал не дойдёт, как это и бывает у человека.
	await expect(async () => {
		await reply.pressSequentially("а", { delay: 20 });
		await expect(widget.getByText(`${MANAGER_NAME} печатает…`)).toBeVisible({
			timeout: 1_500,
		});
	}).toPass({ timeout: 20_000 });

	await expect(async () => {
		await input.pressSequentially("ж", { delay: 20 });
		await expect(pane.getByText("Покупатель печатает…")).toBeVisible({
			timeout: 1_500,
		});
	}).toPass({ timeout: 20_000 });
	await input.fill("");

	// ── Ответ доходит; сообщение покупателя — прочитано ───────────────────────
	await reply.fill("Да, сертификаты есть — пришлю в этот чат.");
	await pane.getByRole("button", { name: "Отправить", exact: true }).click();
	await expect(
		widget.getByText("Да, сертификаты есть — пришлю в этот чат."),
	).toBeVisible();
	await expect(
		customer.getByRole("heading", { name: `${MANAGER_NAME}, менеджер` }),
	).toBeVisible();
	await expect(widget.getByText(/прочитано/).first()).toBeVisible();

	// ── Заметка до покупателя не доходит ──────────────────────────────────────
	await manager.setViewportSize({ width: 390, height: 844 });
	await pane.getByRole("checkbox", { name: "Заметка" }).check();
	const note = pane.getByRole("textbox", { name: "Текст заметки" });
	await note.fill("Внутреннее: клиент из тендера");
	await pane.locator('input[type="file"]').setInputFiles({
		name: "заметка.pdf",
		mimeType: "application/pdf",
		buffer: PDF,
	});
	await expect(
		pane.getByRole("button", { name: "Убрать заметка.pdf" }),
	).toBeVisible();
	await pane.getByRole("button", { name: "К диалогам" }).tap();
	await expect(pane).toBeHidden();
	await row.tap();
	await expect(pane.getByRole("checkbox", { name: "Заметка" })).toBeChecked();
	await expect(note).toHaveValue("Внутреннее: клиент из тендера");
	await expect(
		pane.getByRole("button", { name: "Убрать заметка.pdf" }),
	).toBeVisible();
	await pane.getByRole("button", { name: "Сохранить заметку" }).tap();
	await expect(pane.getByText("Внутреннее: клиент из тендера")).toBeVisible();
	await pane.getByRole("checkbox", { name: "Заметка" }).uncheck();
	await manager.setViewportSize({ width: 1280, height: 900 });

	// ── Вложение от покупателя ────────────────────────────────────────────────
	await widget.locator('input[type="file"]').setInputFiles({
		name: "реквизиты.pdf",
		mimeType: "application/pdf",
		buffer: PDF,
	});
	await expect(
		widget.getByRole("button", { name: "Убрать реквизиты.pdf" }),
	).toBeVisible();
	await input.fill("Реквизиты во вложении");
	await widget.getByRole("button", { name: "Отправить" }).click();
	await expect(pane.getByText("Реквизиты во вложении")).toBeVisible();
	await expect(pane.getByText(/реквизиты\.pdf/)).toBeVisible();

	// Заметка так и не появилась у покупателя — проверяем после того, как
	// дошло более позднее сообщение, а не «сразу».
	await expect(widget.getByText("Внутреннее: клиент из тендера")).toHaveCount(
		0,
	);
	await expect(widget.getByText(/заметка\.pdf/)).toHaveCount(0);

	// ── Закрытие и оценка ─────────────────────────────────────────────────────
	await pane.getByRole("button", { name: "Закрыть диалог" }).click();
	await expect(pane.getByRole("button", { name: "Переоткрыть" })).toBeVisible();
	await expect(
		widget.getByText("Оцените, пожалуйста, помощь менеджера"),
	).toBeVisible();
	await widget.getByRole("radio", { name: "5 из 5" }).click();
	await widget
		.getByRole("textbox", { name: "Комментарий к оценке" })
		.fill("Быстро ответили");
	await widget.getByRole("button", { name: "Отправить оценку" }).click();
	await expect(widget.getByText(/Спасибо за оценку/)).toBeVisible();

	await customer.context().close();
	await manager.context().close();
});

test("WebSocket заблокирован прокси — чат работает через long-polling", async ({
	browser,
}) => {
	const customer = await contextPage(browser, "support-customer.json");
	// Корпоративный прокси: соединение WebSocket не устанавливается — браузер
	// сообщает error и close, open не бывает. Подмена конструктора, а не
	// routeWebSocket (тот сначала «открывает» сокет странице) и не блокировка
	// через CDP (на WebSocket она не действует).
	await customer.addInitScript(() => {
		const Native = window.WebSocket;
		// Только шлюз чата: HMR dev-сервера тоже ходит по WebSocket.
		const Blocked = function (
			this: unknown,
			url: string | URL,
			protocols?: string | string[],
		) {
			if (!String(url).includes("/realtime/"))
				return new Native(url, protocols);
			const socket = new EventTarget() as WebSocket & {
				readyState: number;
			};
			Object.assign(socket, {
				url: String(url),
				readyState: 0,
				binaryType: "blob",
				send() {},
				close() {},
			});
			setTimeout(() => {
				socket.readyState = 3;
				const error = new Event("error");
				socket.onerror?.(error);
				socket.dispatchEvent(error);
				const close = new CloseEvent("close", { code: 1006 });
				socket.onclose?.(close);
				socket.dispatchEvent(close);
			}, 50);
			return socket;
		} as unknown as typeof WebSocket;
		Object.assign(Blocked, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
		window.WebSocket = Blocked;
	});
	const polling = customer.waitForRequest(
		(request) =>
			request.url().includes("/realtime/socket.io/") &&
			request.url().includes("transport=polling") &&
			request.method() === "POST",
	);

	await customer.goto("/?chat=open");
	await customer.getByRole("button", { name: "Только необходимые" }).click();
	const widget = customer.locator(
		'[role="dialog"][aria-labelledby="support-chat-title"]',
	);
	await expect(widget).toBeVisible({ timeout: 45_000 });

	const consent = widget.getByRole("checkbox");
	if (await consent.isVisible()) await consent.check();
	await widget
		.getByRole("textbox", { name: "Сообщение менеджеру" })
		.fill("Пишу из-за прокси");
	await widget.getByRole("button", { name: "Отправить" }).click();
	// Текст сообщения — в <span> внутри пузыря (автоссылки), поэтому по тексту
	// находится и пузырь, и span: берём первый, а отсутствие дубля проверяем
	// ниже по самим пузырям.
	await expect(widget.getByText("Пишу из-за прокси").first()).toBeVisible();
	await expect(widget.getByText("отправляется…")).toHaveCount(0);
	await expect(
		widget.locator("p", { hasText: "Пишу из-за прокси" }),
	).toHaveCount(1);
	await expect(widget.getByRole("button", { name: "Повторить" })).toHaveCount(
		0,
	);
	await expect(widget.getByText(/Нет связи/)).toHaveCount(0);
	await polling;

	await customer.context().close();
});
