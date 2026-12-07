import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { CollectionBeforeChangeHook } from "payload";
import type { Faq } from "../../../../payload-types.ts";

type Question = NonNullable<Faq["questions"]>[number];

export const setFaqFeedbackRevisions: CollectionBeforeChangeHook<Faq> = ({
	data,
	originalDoc,
}) => {
	if (!Array.isArray(data.questions)) return data;
	const originals = new Map(
		originalDoc?.questions?.map((row) => [row.id, row]),
	);

	data.questions = data.questions.map((row: Question) => {
		const previous = row.id ? originals.get(row.id) : undefined;
		const answerChanged =
			previous &&
			row.answer !== undefined &&
			!isDeepStrictEqual(previous.answer, row.answer);
		return {
			...row,
			feedbackRevision: answerChanged
				? randomUUID()
				: (previous?.feedbackRevision ?? null),
		};
	});
	return data;
};
