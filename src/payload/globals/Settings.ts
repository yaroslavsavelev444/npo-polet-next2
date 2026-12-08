// src/globals/Settings.ts
import type { GlobalConfig } from "payload";
import { isAdminOrSuperAdmin } from "../access/isAdminOrSuperAdmin.ts";
import { homeDocumentsField } from "../fields/home-documents.ts";
import { seoField } from "../fields/seo.ts";
import { createRevalidateCacheHook } from "../hooks/revalidateCache.ts";

export const Settings: GlobalConfig = {
	slug: "settings",
	label: "Настройки сайта",
	access: {
		read: () => true,
		// Раньше проверялась только req.user.role без учёта коллекции — этому
		// условию мог удовлетворить не только персонал (admins), но и обычный
		// покупатель (users), у которого поле role совпадает по значению
		// ('admin' | 'superadmin'). isAdminOrSuperAdmin — единый хелпер,
		// используемый во всех остальных коллекциях, — дополнительно требует
		// req.user.collection === 'admins', что и есть реальная граница между
		// персоналом и покупателями в этом проекте.
		update: isAdminOrSuperAdmin,
	},
	hooks: {
		// getCachedSettings кэширует global с revalidate:false — без этого хука
		// правки в настройках (включая фон Hero) не были бы видны на сайте
		// до редеплоя.
		afterChange: [createRevalidateCacheHook("settings")],
	},
	fields: [
		// ── Основная информация ──
		{
			name: "companyName",
			type: "text",
			required: true,
			label: "Название компании",
		},
		{
			name: "logo",
			type: "upload",
			relationTo: "media",
			required: true,
			label: "Логотип",
		},
		{
			name: "legalAddress",
			type: "text",
			label: "Юридический адрес",
		},
		{
			name: "physicalAddress",
			type: "text",
			label: "Физический адрес",
		},

		// ── Телефоны ──
		{
			name: "phones",
			type: "array",
			label: "Телефоны",
			fields: [
				{
					name: "type",
					type: "select",
					label: "Тип",
					options: [
						{ label: "Поддержка", value: "support" },
						{ label: "Продажи", value: "sales" },
						{ label: "Общий", value: "general" },
						{ label: "Факс", value: "fax" },
						{ label: "Бухгалтерия", value: "accounting" },
						{ label: "Другое", value: "other" },
					],
					defaultValue: "general",
				},
				{
					name: "value",
					type: "text",
					required: true,
					label: "Номер телефона",
					validate: (value: string | string[] | null | undefined) => {
						if (!value || typeof value !== "string")
							return "Номер телефона обязателен";
						const cleaned = value.replace(/[\s\-()]/g, "");
						return /^\+?\d{10,15}$/.test(cleaned) || "Неверный формат телефона";
					},
				},
				{
					name: "description",
					type: "text",
					label: "Описание",
				},
				{
					name: "isPrimary",
					type: "checkbox",
					label: "Основной",
					defaultValue: false,
				},
				{
					name: "sortOrder",
					type: "number",
					label: "Порядок сортировки",
					defaultValue: 0,
				},
			],
		},

		// ── Email-адреса ──
		{
			name: "emails",
			type: "array",
			label: "Электронная почта",
			fields: [
				{
					name: "type",
					type: "select",
					label: "Тип",
					options: [
						{ label: "Общий", value: "general" },
						{ label: "Поддержка", value: "support" },
						{ label: "Информация", value: "info" },
						{ label: "Продажи", value: "sales" },
						{ label: "Безопасность", value: "security" },
						{ label: "Кадры", value: "hr" },
						{ label: "Другое", value: "other" },
					],
					defaultValue: "general",
				},
				{
					name: "value",
					type: "email",
					required: true,
					label: "Электронная почта",
				},
				{
					name: "description",
					type: "text",
					label: "Описание",
				},
				{
					name: "isPrimary",
					type: "checkbox",
					label: "Основной",
					defaultValue: false,
				},
				{
					name: "sortOrder",
					type: "number",
					label: "Порядок сортировки",
					defaultValue: 0,
				},
			],
		},

		// ── Социальные сети ──
		// Выводятся плитками в подвале и списком на /contacts. Площадки —
		// закрытый список, а не «Другое» со свободной ссылкой: у каждой есть
		// свой знак, и в список не попадает ничего, что заблокировано или
		// признано запрещённым в РФ (Telegram оставлен сознательно).
		{
			name: "socialLinks",
			type: "array",
			label: "Социальные сети",
			admin: {
				description:
					"Показываются в подвале сайта и на странице контактов. Площадка без ссылки не выводится.",
			},
			fields: [
				{
					name: "platform",
					type: "select",
					label: "Платформа",
					required: true,
					options: [
						{ label: "Telegram", value: "telegram" },
						{ label: "ВКонтакте", value: "vk" },
						{ label: "Max", value: "max" },
						{ label: "Одноклассники", value: "ok" },
						{ label: "Rutube", value: "rutube" },
						{ label: "Дзен", value: "dzen" },
					],
				},
				{
					name: "url",
					type: "text",
					required: true,
					label: "Адрес ссылки",
					validate: (value: string | string[] | null | undefined) => {
						if (!value || typeof value !== "string") return "URL обязателен";
						try {
							const { protocol } = new URL(value);
							return (
								protocol === "https:" ||
								protocol === "http:" ||
								"Ссылка должна начинаться с https://"
							);
						} catch {
							return "Неверный формат URL";
						}
					},
				},
				{
					name: "title",
					type: "text",
					label: "Название (опционально)",
				},
				{
					name: "sortOrder",
					type: "number",
					label: "Порядок сортировки",
					defaultValue: 0,
				},
			],
		},

		// ── Прочие контакты ──
		{
			name: "otherContacts",
			type: "array",
			label: "Другие контакты",
			fields: [
				{
					name: "type",
					type: "select",
					label: "Тип",
					required: true,
					options: [
						{ label: "Мессенджер", value: "messenger" },
						{ label: "Форум", value: "forum" },
						{ label: "Пользовательский", value: "custom" },
						{ label: "Чат", value: "chat" },
						{ label: "Бот", value: "bot" },
					],
				},
				{
					name: "name",
					type: "text",
					required: true,
					label: "Название",
				},
				{
					name: "value",
					type: "text",
					required: true,
					label: "Значение",
				},
				{
					name: "description",
					type: "text",
					label: "Описание",
				},
				{
					name: "sortOrder",
					type: "number",
					label: "Порядок сортировки",
					defaultValue: 0,
				},
			],
		},

		// ── Ограничения ──
		{
			name: "restrictions",
			type: "group",
			label: "Ограничения",
			fields: [
				{
					name: "disableRegistration",
					type: "checkbox",
					label: "Отключить регистрацию",
					defaultValue: false,
				},
				{
					name: "disableOrdering",
					type: "checkbox",
					label: "Отключить возможность заказать товар",
					defaultValue: false,
				},
			],
		},

		// ── Услуга «3D-печать на заказ» (страница /3d-printing) ──
		// Свободные мощности — состояние временное: когда принтеры загружены,
		// услуга снимается здесь, без выкладки кода. Отметка управляет и
		// пунктом меню, и самой страницей (выключено — 404), см.
		// isPrintServiceEnabled в src/utils/settings-helpers.ts.
		{
			name: "printService",
			type: "group",
			label: "3D-печать на заказ",
			fields: [
				{
					name: "enabled",
					type: "checkbox",
					label: "Услуга 3D-печати включена",
					defaultValue: true,
					admin: {
						description:
							"Включает страницу /3d-printing и пункт «Дополнительные услуги → 3D-печать» в шапке сайта. Выключено — пункт пропадает, а страница отвечает 404. Заявки со страницы приходят в «Поддержка → Обращения» с темой «3D-печать» и письмом администраторам.",
					},
				},
			],
		},

		// ── Вход через Яндекс ID (src/modules/auth/oauth) ──
		// Выключатель здесь, а не в окружении: включение зависит от даты
		// вступления в силу документов /consents, и владелец решает его сам,
		// без выкладки. Ключи приложения остаются в окружении (секрет).
		{
			name: "yandexId",
			type: "group",
			label: "Вход через Яндекс ID",
			fields: [
				{
					name: "enabled",
					type: "checkbox",
					label: "Разрешить вход и регистрацию через Яндекс ID",
					defaultValue: false,
					admin: {
						description:
							"Показывает кнопку «Войти с Яндекс ID» на формах входа и регистрации и привязку в кабинете. Работает, только если на сервере заданы YANDEX_CLIENT_ID и YANDEX_CLIENT_SECRET. Уже привязанный Яндекс ID при выключении остаётся в профиле покупателя; войти можно по почте и паролю или через восстановление пароля.",
					},
				},
			],
		},

		// ── Фон первого экрана (Hero) ──
		{
			name: "heroBackground",
			type: "group",
			label: "Фон первого экрана (Hero)",
			fields: [
				{
					name: "type",
					type: "select",
					label: "Тип фона",
					defaultValue: "none",
					options: [
						{ label: "Нет (стандартный фон)", value: "none" },
						{ label: "Изображение", value: "image" },
						{ label: "Видео", value: "video" },
					],
				},
				{
					name: "image",
					type: "upload",
					relationTo: "media",
					label: "Фоновое изображение",
					admin: {
						condition: (_, siblingData) => siblingData?.type === "image",
						description: "Горизонтальное изображение, не менее 1920×1080px.",
					},
				},
				{
					name: "video",
					type: "upload",
					relationTo: "media",
					label: "Фоновое видео",
					admin: {
						condition: (_, siblingData) => siblingData?.type === "video",
						description:
							"MP4/WebM без звука, короткий зацикленный ролик. Для быстрой загрузки желательно сжать файл (H.264, до ~8МБ).",
					},
				},
				{
					name: "videoPoster",
					type: "upload",
					relationTo: "media",
					label: "Постер видео",
					admin: {
						condition: (_, siblingData) => siblingData?.type === "video",
						description:
							"Показывается, пока видео ещё грузится, и на медленном интернете.",
					},
				},
			],
		},

		// ── Изображения страниц входа и регистрации (split-screen) ──
		{
			name: "authImages",
			type: "group",
			label: "Изображения страниц входа/регистрации",
			admin: {
				description:
					"Показываются справа на страницах входа и регистрации (split-screen). Если не задано — используется стандартная заглушка. Рекомендуется вертикальное изображение высокого качества, не менее 1200×1600px.",
			},
			fields: [
				{
					name: "loginImage",
					type: "upload",
					relationTo: "media",
					label: "Изображение для страницы входа",
				},
				{
					name: "registerImage",
					type: "upload",
					relationTo: "media",
					label: "Изображение для страницы регистрации",
				},
			],
		},

		// ── Документы блока «Доверие» на главной ──
		homeDocumentsField,

		// ── Рабочие часы и карта ──
		{
			name: "workingHours",
			type: "text",
			label: "Часы работы",
		},
		{
			name: "map",
			type: "textarea",
			label: "Код карты (iframe src или embed)",
		},

		// ── SEO ──
		seoField,
	],
};
