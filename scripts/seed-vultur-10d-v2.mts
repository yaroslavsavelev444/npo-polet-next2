// По умолчанию только проверка. Для публикации на сервере см. deploy/vultur-10d-v2.sh.
import "dotenv/config";
import { sql } from "@payloadcms/db-postgres";
import {
	getPayload,
	type Payload,
	type RequiredDataFromCollectionSlug,
} from "payload";
import config from "../payload.config.ts";

const title = "Вултур 10D v2";
const slug = "vultur-10d-v2";
const categorySlug = "drones";
const motion = "vooltoor-10d-v2";

const description = [
	"«Вултур 10D v2» — беспилотник-перехватчик для защиты промышленных объектов и логистических комплексов, а также для сопровождения транспорта.",
	"На усиленной карбоновой раме установлен фронтальный модуль с сеткой размером 2,4 × 2,4 м. Оператор получает цифровое видео с низкой задержкой и дистанционно активирует модуль.",
	"Система стабилизации автоматически удерживает высоту и горизонт. Для питания можно использовать один или два аккумулятора.",
	"Максимальная скорость полёта достигает 150 км/ч, продолжительность полёта — до 40 минут. Показатели зависят от конфигурации и условий полёта.",
].join(" ");

function group(group: string, rows: [string, string, string?][]) {
	return rows.map(([name, value, unit]) => ({
		group,
		name,
		value,
		unit,
		isVisible: true,
	}));
}

const specifications = [
	...group("Платформа и конструкция", [
		["Тип платформы", "10-дюймовый квадрокоптер"],
		["Материал рамы", "Карбон"],
		["Конструкция рамы", "Усиленная, с боковыми распорками"],
		["Диаметр пропеллеров", "10", "дюймов"],
		["Корпус", "Закрытый, с защитными панелями"],
		["Система охлаждения", "Сквозная воздушная вентиляция"],
	]),
	...group("Лётные характеристики", [
		["Максимальная скорость", "До 150", "км/ч"],
		["Продолжительность полёта", "До 40", "минут"],
		["Полезная нагрузка", "До 3,5", "кг"],
	]),
	...group("Электропитание", [
		["Система питания", "Один или два АКБ"],
		["Силовой разъём", "XT90"],
		["Крепление АКБ", "Нижнее, ременное"],
	]),
	...group("Видео и управление", [
		["Видеосистема", "Мощная цифровая система с низкой задержкой"],
		["Система управления", "Конфигурируемая под требования заказчика"],
		["Система стабилизации", "Автоматическое удержание высоты и горизонта"],
	]),
	...group("Модуль перехвата", [
		["Модуль перехвата", "Фронтальный, сеточного типа"],
		["Размер сетки", "2,4 × 2,4", "м"],
		["Площадь сетки", "5,76", "м²"],
		["Активация модуля", "Дистанционная, оператором"],
	]),
];

async function seed(payload: Payload, apply: boolean) {
	const { rows } = await payload.db.drizzle.execute(sql`
		SELECT t.typname FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
		WHERE t.typnamespace = 'public'::regnamespace AND
			((t.typname = 'product_status_enum' AND e.enumlabel = 'coming_soon')
			OR (t.typname = 'product_motion_enum' AND e.enumlabel = ${motion}))
	`);
	if (rows.length !== 2)
		throw new Error(
			"Сначала примените миграции статуса и 3D-ролика от 18.12.2026.",
		);

	const {
		docs: [category],
	} = await payload.find({
		collection: "categories",
		locale: "ru",
		depth: 0,
		limit: 1,
		where: { slug: { equals: categorySlug } },
	});
	if (!category?.isActive)
		throw new Error("Нет активной категории «Дроны» (drones).");

	// Отдельно проверяем опубликованную запись и последнюю версию с правками редактора.
	for (const draft of [false, true]) {
		const {
			docs: [existing],
		} = await payload.find({
			collection: "products",
			locale: "ru",
			depth: 0,
			limit: 1,
			draft,
			where: {
				or: [
					{ slug: { equals: slug } },
					{ "previousSlugs.slug": { equals: slug } },
					{ title: { equals: title } },
				],
			},
		});
		if (existing) {
			console.log(
				`Уже есть товар №${existing.id} «${existing.title}» (${existing.slug}, ${existing._status}, ${existing.inventory?.status}). Изменений нет.`,
			);
			return;
		}
	}

	const data: RequiredDataFromCollectionSlug<"products"> = {
		title,
		slug,
		description,
		category: category.id,
		images: [],
		specifications,
		brand: { manufacturer: "ООО «НПО Полет»" },
		pricing: { priceForIndividual: null, discount: { isActive: false } },
		inventory: {
			status: "coming_soon",
			isVisible: true,
			showOnMainPage: false,
		},
		motion: { enabled: true, product: motion },
		_status: "published",
	};

	console.log(
		`${category.name} → ${title} · Скоро в продаже · без цены и фото · 3D включено`,
	);
	console.log(`/category/${category.slug}/products/${slug}`);
	if (!apply) {
		console.log(description);
		console.table(
			specifications.map(({ group, name, value, unit }) => ({
				group,
				name,
				value,
				unit: unit ?? "",
			})),
		);
		console.log("Проверка завершена. Для публикации добавьте --apply.");
		return;
	}
	const created = await payload.create({
		collection: "products",
		locale: "ru",
		draft: false,
		depth: 0,
		data,
	});
	console.log(
		`Опубликован товар №${created.id}. Характеристик — ${created.specifications?.length}.`,
	);
}

const args = process.argv.slice(2);
if (
	args.length > 1 ||
	(args.length === 1 && !["--apply", "--dry-run"].includes(args[0]))
) {
	throw new Error("Допустим один параметр --dry-run или --apply.");
}
async function main() {
	const payload = await getPayload({ config });
	try {
		await seed(payload, args[0] === "--apply");
	} finally {
		await payload.destroy();
	}
}

// Как и в остальных скриптах Payload, завершаем процесс после закрытия пула.
main()
	.then(() => process.exit(0))
	.catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});
