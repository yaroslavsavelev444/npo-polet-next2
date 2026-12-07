/**
 * Наполнение FAQ стартовым набором тем и вопросов.
 *
 *   node --experimental-strip-types scripts/seed-faq.ts
 *
 * Скрипт ИДЕМПОТЕНТЕН: тема ищется по slug и обновляется, а не дублируется.
 * Запускать повторно безопасно — например, после правки текстов здесь.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ЧТО ЗДЕСЬ ПРАВДА, А ЧТО НЕТ
 * ────────────────────────────────────────────────────────────────────────────
 * Ответы, начинающиеся с «[ЗАПОЛНИТЬ]», содержат ЗАГЛУШКУ вместо реальных
 * характеристик: дистанций, сроков, гарантий. Их нужно заменить настоящими
 * данными в админке (Контент → FAQ) до публикации. Всё остальное — либо
 * описание принципа работы, либо сведения, подтверждённые заказчиком.
 *
 * Придумывать ТТХ и сроки скрипт не имеет права: неверная характеристика в
 * FAQ хуже отсутствующей — на неё сошлются в споре.
 */

// dotenv ПЕРЕД импортом конфига: src/env.ts валидирует переменные окружения
// на этапе загрузки модуля, а payload.config.ts тянет его за собой. Без этой
// строки скрипт падает на отсутствующих PAYLOAD_SECRET и DATABASE_URI ещё до
// первой строки main() — той же граблей, что описана в scripts/payload-cli.mts.
import "dotenv/config";
import { getPayload } from "payload";
import { slugify } from "transliteration";
import config from "../payload.config.ts";

const TODO = "[ЗАПОЛНИТЬ] ";

/**
 * Минимальный документ Lexical из набора абзацев.
 *
 * `as const` на строковых литералах обязателен: сгенерированные Payload типы
 * объявляют `format` не строкой, а объединением ("" | "left" | "center" | …).
 * Без уточнения TypeScript выводит просто string, и вызов payload.create не
 * проходит проверку типов.
 */
function richText(paragraphs: string[]) {
	return {
		root: {
			type: "root",
			format: "" as const,
			indent: 0,
			version: 1,
			direction: "ltr" as const,
			children: paragraphs.map((text) => ({
				type: "paragraph",
				format: "" as const,
				indent: 0,
				version: 1,
				direction: "ltr" as const,
				textFormat: 0,
				children: [
					{
						type: "text",
						text,
						format: 0,
						style: "",
						mode: "normal",
						detail: 0,
						version: 1,
					},
				],
			})),
		},
	};
}

interface SeedQuestion {
	question: string;
	answer: string[];
	isFeatured?: boolean;
}

interface SeedTopic {
	slug: string;
	title: string;
	description: string;
	order: number;
	questions: SeedQuestion[];
}

const TOPICS: SeedTopic[] = [
	{
		slug: "primenenie",
		title: "Применение",
		description: "Как работают изделия и в каких условиях их применяют.",
		order: 10,
		questions: [
			{
				question: "Чем сеткомёт лучше стрелкового оружия против дрона?",
				isFeatured: true,
				answer: [
					"Выстрел по дрону из стрелкового оружия переносит проблему, а не снимает её: пуля, не попавшая в цель, продолжает лететь, а попавшая разрушает аппарат и разбрасывает обломки над тем, что вы защищаете.",
					"Сеть останавливает аппарат целиком. Она наматывается на винты, аппарат теряет тягу и падает в пределах прогнозируемой зоны — вместе с полезной нагрузкой и картой памяти, то есть остаётся вещественным доказательством.",
					"Отсюда и основная область применения: места, где стрелять нельзя — жилая застройка, склады, производственные площадки, объекты с людьми и техникой рядом.",
				],
			},
			{
				question: "На какой дистанции работает изделие?",
				isFeatured: true,
				answer: [
					`${TODO}Указать реальную рабочую дистанцию по каждой линейке: ручные сеткомёты «Паук», стационарные установки, комплексы РЭП «Вултур».`,
					`${TODO}Отдельно оговорить, как на дистанцию влияют ветер и высота цели.`,
				],
			},
			{
				question: "Можно ли использовать сеть повторно?",
				isFeatured: true,
				answer: [
					`${TODO}Указать, подлежит ли сеть повторной укладке, сколько раз и при каких условиях.`,
					"Картриджи и снаряды — расходные материалы, они есть в каталоге отдельными позициями.",
				],
			},
			{
				question: "Работает ли изделие в дождь, снег и мороз?",
				answer: [
					`${TODO}Указать реальный диапазон рабочих температур и ограничения по осадкам и ветру.`,
				],
			},
			{
				question: "Нужен ли специально обученный оператор?",
				answer: [
					"Ручным сеткомётом работает один человек с рук, без подготовки позиции.",
					`${TODO}Описать реальный объём подготовки: инструктаж, учебные пуски, выдаваемые материалы.`,
				],
			},
		],
	},
	{
		slug: "pokupka-i-dokumenty",
		title: "Покупка и документы",
		description: "Что нужно, чтобы купить, и какие документы вы получите.",
		order: 20,
		questions: [
			{
				question: "Нужно ли разрешение на покупку и хранение?",
				isFeatured: true,
				answer: [
					"Разрешение не требуется. Изделие классифицируется как пиротехническое и не относится к оружию, поэтому покупка не требует лицензии, а хранение — специальных разрешительных документов.",
					"Соблюдать нужно обычные правила обращения с пиротехническими изделиями: хранить в сухом месте, вдали от источников огня и вне доступа детей.",
				],
			},
			{
				question: "Работаете ли вы с организациями по безналичному расчёту?",
				answer: [
					"Да. Организациям выставляем счёт, работаем по договору и передаём полный комплект закрывающих документов.",
					`${TODO}Указать реальные условия: отсрочка платежа, работа по 44-ФЗ/223-ФЗ, если применимо.`,
				],
			},
			{
				question: "Можно ли подобрать конфигурацию под конкретный объект?",
				answer: [
					"Да. Для стационарных установок это обычная практика: число стволов, длина выносного провода и схема размещения зависят от геометрии периметра.",
					"Напишите нам параметры объекта — предложим схему и состав комплекта.",
				],
			},
			{
				question: "Есть ли сертификаты и протоколы испытаний?",
				answer: [
					`${TODO}Перечислить реальные документы и приложить их файлами: декларации соответствия, протоколы испытаний, сертификаты.`,
				],
			},
		],
	},
	{
		slug: "dostavka-i-servis",
		title: "Доставка и обслуживание",
		description: "Сроки, доставка по России, гарантия и запасные части.",
		order: 30,
		questions: [
			{
				question: "Как быстро отгружаете и куда доставляете?",
				isFeatured: true,
				answer: [
					"Доставляем по всей России транспортными компаниями.",
					`${TODO}Указать реальные сроки отгрузки со склада и под заказ, список транспортных компаний и условия самовывоза из Рязани.`,
				],
			},
			{
				question: "Какая гарантия на изделия?",
				answer: [
					`${TODO}Указать реальный гарантийный срок и что именно он покрывает.`,
				],
			},
			{
				question: "Что делать, если изделие вышло из строя?",
				answer: [
					`${TODO}Описать реальный порядок: куда обращаться, сроки ремонта, наличие подменного фонда.`,
				],
			},
			{
				question: "Можно ли докупить расходные материалы отдельно?",
				answer: [
					"Да. Картриджи и снаряды — отдельные позиции каталога, их можно заказывать без самого сеткомёта.",
				],
			},
		],
	},
];

async function main() {
	const payload = await getPayload({ config });

	for (const topic of TOPICS) {
		const existing = await payload.find({
			collection: "faq",
			where: { slug: { equals: topic.slug } },
			limit: 1,
			overrideAccess: true,
		});
		const previousQuestions = existing.docs[0]?.questions ?? [];
		const matchedIds = new Set<string>();

		const data = {
			title: topic.title,
			slug: topic.slug,
			description: topic.description,
			order: topic.order,
			isActive: true,
			questions: topic.questions.map((question, index) => {
				const candidates = previousQuestions.filter(
					(row) => row.id && !matchedIds.has(row.id),
				);
				const slug = slugify(question.question, { lowercase: true });
				const previous =
					candidates.find((row) => row.question === question.question) ??
					candidates.find((row) => slug && row.slug === slug);
				if (previous?.id) matchedIds.add(previous.id);
				return {
					id: previous?.id,
					slug: previous?.slug,
					question: question.question,
					answer: richText(question.answer),
					isFeatured: Boolean(question.isFeatured),
					isActive: true,
					order: (index + 1) * 10,
				};
			}),
		};

		if (existing.docs.length > 0) {
			await payload.update({
				collection: "faq",
				id: existing.docs[0].id,
				data,
				overrideAccess: true,
			});
			console.log(`обновлена тема: ${topic.title}`);
		} else {
			await payload.create({
				collection: "faq",
				data,
				overrideAccess: true,
			});
			console.log(`создана тема:   ${topic.title}`);
		}
	}

	const featured = TOPICS.flatMap((topic) =>
		topic.questions.filter((question) => question.isFeatured),
	).length;
	const total = TOPICS.reduce((sum, topic) => sum + topic.questions.length, 0);

	console.log(
		`\nГотово: тем ${TOPICS.length}, вопросов ${total}, из них на главной ${featured}.`,
	);
	console.log(
		'Ответы с пометкой "[ЗАПОЛНИТЬ]" нужно заменить реальными данными в админке.',
	);

	process.exit(0);
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
