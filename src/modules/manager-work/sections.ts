export const workSections = {
	orders: { label: "Заказы", path: "/admin/collections/orders" },
	chats: { label: "Чаты поддержки", path: "/admin/support" },
	"contact-requests": {
		label: "Обращения",
		path: "/admin/collections/contact-requests",
	},
	feedbacks: { label: "Обратная связь", path: "/admin/collections/feedbacks" },
} as const;

export type WorkSection = keyof typeof workSections;
export type WorkCollection = Exclude<WorkSection, "chats">;

export const workSectionKeys = Object.keys(workSections) as WorkSection[];

export function isWorkSection(value: unknown): value is WorkSection {
	return typeof value === "string" && Object.hasOwn(workSections, value);
}

export function isWorkCollection(value: unknown): value is WorkCollection {
	return isWorkSection(value) && value !== "chats";
}

export function workRecordId(value: unknown): number | null {
	const id =
		typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
	return typeof id === "number" &&
		Number.isInteger(id) &&
		id > 0 &&
		id <= 2_147_483_647
		? id
		: null;
}

export const managerGroups = [
	{
		label: "Магазин",
		links: [
			["products", "Товары"],
			["categories", "Категории"],
			["product-reviews", "Отзывы о товарах"],
			["restock-subscriptions", "Ожидают поступления"],
		],
	},
	{
		label: "Поддержка",
		links: [["support-canned-responses", "Заготовки ответов"]],
	},
	{
		label: "Доставка",
		links: [
			["pickup-points", "Пункты выдачи"],
			["transport-companies", "Транспортные компании"],
		],
	},
] as const;
