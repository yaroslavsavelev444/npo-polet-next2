import assert from "node:assert/strict";
import { test } from "node:test";
import {
	faqVoteSchema,
	INITIAL_FAQ_REVISION,
} from "../../src/modules/faq/lib/feedback.ts";
import { setFaqFeedbackRevisions } from "../../src/modules/faq/lib/feedback-revision.ts";

const vote = {
	topicId: 1,
	questionId: "question-1",
	revision: INITIAL_FAQ_REVISION,
	helpful: false,
};

test("FAQ: принимает оценку без комментария и очищает пробелы в отрицательном отзыве", () => {
	assert.ok(faqVoteSchema.safeParse({ ...vote, helpful: true }).success);
	assert.ok(faqVoteSchema.safeParse(vote).success);
	assert.equal(
		faqVoteSchema.parse({ ...vote, comment: " Нет сроков \n доставки " })
			.comment,
		"Нет сроков \n доставки",
	);
});

test("FAQ: проверяет тип оценки, ключ вопроса, редакцию и допустимость комментария", () => {
	for (const input of [
		{ topicId: "1" },
		{ topicId: -1 },
		{ questionId: "../1" },
		{ revision: "other" },
		{ helpful: "true" },
		{ comment: "д".repeat(1001) },
		{ comment: "Недопустимый\0символ" },
		{ helpful: true, comment: "Можно только после оценки «Нет»" },
	]) {
		assert.equal(faqVoteSchema.safeParse({ ...vote, ...input }).success, false);
	}
});

test("FAQ: изменение текста ответа создаёт редакцию, перестановка вопросов её сохраняет", async () => {
	const first = {
		id: "first",
		answer: { root: { children: ["Первый ответ"] } },
		feedbackRevision: "previous-revision",
	};
	const second = {
		id: "second",
		answer: { root: { children: ["Другой ответ"] } },
		feedbackRevision: null,
	};
	const edited = {
		...first,
		answer: { root: { children: ["Уточнили ответ"] } },
	};
	const run = async (questions: unknown[], originals: unknown[]) =>
		setFaqFeedbackRevisions({
			data: { questions },
			originalDoc: { questions: originals },
		} as Parameters<typeof setFaqFeedbackRevisions>[0]);
	const changed = await run([second, edited], [first, second]);
	assert.equal(changed.questions[0].feedbackRevision, null);
	assert.notEqual(
		changed.questions[1].feedbackRevision,
		first.feedbackRevision,
	);
	assert.ok(
		faqVoteSchema.safeParse({
			...vote,
			revision: changed.questions[1].feedbackRevision,
		}).success,
	);
	const repeated = await run([first, second], changed.questions);
	assert.notEqual(
		repeated.questions[0].feedbackRevision,
		first.feedbackRevision,
	);
	assert.notEqual(
		repeated.questions[0].feedbackRevision,
		changed.questions[1].feedbackRevision,
	);
	const moved = await run(
		[
			{ ...second, question: "Уточнили вопрос", order: 0 },
			{ ...first, order: 1 },
		],
		[first, second],
	);
	assert.equal(moved.questions[1].feedbackRevision, first.feedbackRevision);
});
