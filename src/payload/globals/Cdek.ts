import { APIError, type Field, type GlobalConfig } from "payload";
import { configSchema } from "../../modules/cdek/domain.ts";

const check = (name: string, label: string): Field => ({
	name,
	label,
	type: "checkbox",
	defaultValue: false,
});
const number = (
	name: string,
	label: string,
	required = false,
	min = 1,
): Field => ({ name, label, type: "number", required, min });
const text = (name: string, label: string, required = false): Field => ({
	name,
	label,
	type: "text",
	required,
});
const list = (name: string, label: string, fields: Field[]): Field => ({
	type: "array",
	name,
	label,
	fields,
	admin: { initCollapsed: true },
});
const named = [
	text("key", "Код для привязки (буквы, цифры, дефис, подчёркивание)", true),
	text("name", "Название", true),
	check("archived", "В архиве"),
];
export const Cdek: GlobalConfig = {
	slug: "cdek",
	label: "СДЭК",
	admin: {
		group: "Доставка",
		description:
			"У существующей транспортной компании выберите провайдер СДЭК. Вначале сохраните правила, затем проверьте подключение и расчёт.",
	},
	access: {
		read: ({ req }) =>
			req.user?.collection === "admins" && req.user.role === "superadmin",
		update: ({ req }) =>
			req.user?.collection === "admins" && req.user.role === "superadmin",
	},
	hooks: {
		beforeChange: [
			({ data, originalDoc, req }) => {
				const result = configSchema.safeParse({ ...originalDoc, ...data });
				if (!result.success)
					throw new APIError(
						"СДЭК. " +
							result.error.issues
								.map((i) => i.path.join(".") + " " + i.message)
								.join(". "),
						400,
						undefined,
						true,
					);
				const prev = configSchema.safeParse(originalDoc ?? {});
				for (const entry of data.approvals ?? []) {
					const old = prev.data?.approvals?.find(
						(a) => a.product === entry.product,
					);
					const changed =
						!old || old.basis !== entry.basis || old.state !== entry.state;
					entry.actor = changed
						? req.user?.collection === "admins"
							? String(req.user.id)
							: null
						: old.actor;
					entry.at = changed ? new Date().toISOString() : old.at;
					if (entry.state === "allowed" && !entry.actor)
						throw new APIError("Не удалось определить сотрудника", 403);
				}
				return data;
			},
		],
	},
	fields: [
		{
			name: "checks",
			type: "ui",
			admin: { components: { Field: "@/modules/cdek/Admin#Diagnostics" } },
		},
		{
			type: "tabs",
			tabs: [
				{
					label: "Условия",
					fields: [
						check("pickup", "Поиск и выбор ПВЗ"),
						check("door", "Курьер до двери"),
						check("calculate", "Показывать расчёт"),
						check("manual", "Разрешить уточнение неизвестной цены менеджером"),
						check("map", "Карта по запросу покупателя"),
						check("invoice", "Разрешить включение доставки в счёт"),
						check("separate", "Разрешить отдельную оплату по договору"),
						number("origin", "Код города отправителя в СДЭК"),
						text("region", "Регион из справочника СДЭК"),
						{
							name: "handover",
							label: "Передача",
							type: "select",
							options: [
								{ label: "Сдаём в пункте", value: "drop" },
								{ label: "Забирает курьер", value: "collect" },
							],
						},
						text("sender", "Код пункта приёма или адрес при заборе"),
						text(
							"preparation",
							"Срок подготовки с единицами (показывается отдельно)",
						),
						{
							name: "kind",
							label: "Тип отправления по договору",
							type: "select",
							options: [
								{ label: "Интернет-магазин", value: "1" },
								{ label: "Доставка", value: "2" },
							],
						},
						check(
							"verified",
							"Проверено по договору — итог API в рублях включает все услуги и сборы",
						),
						list("tariffs", "Разрешённые тарифы в порядке показа", [
							number("code", "Код", true),
							text("name", "Название для покупателя", true),
							{
								type: "select",
								name: "method",
								label: "Получение",
								required: true,
								options: [
									{ label: "ПВЗ", value: "pickup_point" },
									{ label: "Дверь", value: "door_to_door" },
								],
							},
							list("services", "Обязательные услуги", [
								text("code", "Код услуги", true),
								text("parameter", "Параметр услуги"),
								check(
									"goods",
									"Использовать сумму товаров в рублях как параметр",
								),
							]),
						]),
					],
				},
				{
					label: "Коробки",
					fields: [
						list("boxes", "Коробки", [
							...named,
							number("length", "Длина снаружи, см", true),
							number("width", "Ширина снаружи, см", true),
							number("height", "Высота снаружи, см", true),
							text("inside", "Внутри, Д × Ш × В, см"),
							number("tare", "Тара, г", true),
							number("limit", "Предел брутто, г"),
						]),
					],
				},
				{
					label: "Комплектация",
					fields: [
						list("profiles", "Профили", [
							...named,
							number(
								"kg",
								"Масса единицы с индивидуальной упаковкой, кг",
								false,
								0.001,
							),
							text("individual", "Индивидуальная упаковка, Д × Ш × В, см"),
							check(
								"separate",
								"В смешанном заказе проверена раздельная упаковка",
							),
							check(
								"repeat",
								"Повторять максимальную партию, остаток по диапазонам",
							),
							check("manual", "Разрешить ручное уточнение для пропусков"),
							list(
								"ranges",
								"Диапазоны по возрастанию. Для готового места на единицу задайте 1–1 и повтор",
								[
									number("min", "От, шт.", true),
									number("max", "До, шт.", true),
									text("box", "Код коробки", true),
									number(
										"fixed",
										"Фиксированное брутто, г (только одно количество)",
									),
									number(
										"filler",
										"Заполнитель на место, г (при суммировании)",
										false,
										0,
									),
								],
							),
						]),
					],
				},
				{
					label: "Допуски",
					fields: [
						list(
							"approvals",
							"Только обычные товары. Без записи товар не проверен. Не допускайте запрещённые вложения.",
							[
								{
									name: "product",
									label: "Товар",
									type: "relationship",
									relationTo: "products",
									required: true,
								},
								{
									name: "state",
									type: "select",
									label: "Допуск",
									required: true,
									defaultValue: "unchecked",
									options: [
										{ label: "Не проверено", value: "unchecked" },
										{ label: "Разрешено", value: "allowed" },
										{ label: "Запрещено", value: "denied" },
									],
								},
								text("basis", "Основание по договору и документам"),
								text("profile", "Код профиля комплектации"),
								{
									name: "actor",
									type: "text",
									label: "ID сотрудника",
									admin: { readOnly: true },
								},
								{
									name: "at",
									type: "date",
									label: "Дата проверки",
									admin: { readOnly: true },
								},
							],
						),
					],
				},
			],
		},
	],
};
