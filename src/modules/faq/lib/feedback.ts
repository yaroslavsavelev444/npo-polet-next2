import { z } from "zod";

export const INITIAL_FAQ_REVISION = "initial";
export const FAQ_COMMENT_MAX_LENGTH = 1000;
export const FAQ_COMMENTS_PAGE_SIZE = 20;

export const faqQuestionKey = z.object({
	topicId: z.number().int().positive().max(2_147_483_647),
	questionId: z.string().regex(/^[\w-]{1,128}$/),
});

export const faqVoteSchema = faqQuestionKey
	.extend({
		revision: z.union([z.literal(INITIAL_FAQ_REVISION), z.uuid()]),
		helpful: z.boolean(),
		comment: z.string().trim().max(FAQ_COMMENT_MAX_LENGTH).optional(),
	})
	.refine(
		({ helpful, comment }) => !(helpful && comment) && !comment?.includes("\0"),
	);

export type FaqVote = z.infer<typeof faqVoteSchema>;

export type FaqFeedbackCounts = {
	total: number;
	positive: number;
	negative: number;
};

export type FaqFeedbackReport = {
	currentRevision: string;
	total: FaqFeedbackCounts;
	revisions: (FaqFeedbackCounts & {
		revision: string;
		firstVoteAt: string | null;
	})[];
	comments: {
		id: number;
		revision: string;
		comment: string;
		createdAt: string;
	}[];
	hasNextPage: boolean;
};
