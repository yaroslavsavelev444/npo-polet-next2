import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";
import {
	FAQ_COMMENTS_PAGE_SIZE,
	type FaqFeedbackReport,
	type FaqVote,
	INITIAL_FAQ_REVISION,
} from "../../modules/faq/lib/feedback.ts";

export async function recordFaqVote(
	payload: Payload,
	vote: FaqVote,
	voterKey: string,
) {
	const { topicId, questionId, revision, helpful, comment } = vote;
	const {
		rows: [result],
	} = await payload.db.drizzle.execute<{ accepted: boolean }>(sql`
		WITH eligible AS (
			SELECT question.id
			FROM faq_questions question JOIN faq topic ON topic.id = question._parent_id
			WHERE topic.id = ${topicId} AND question.id = ${questionId}
				AND topic.is_active = true AND question.is_active IS DISTINCT FROM false
				AND coalesce(question.feedback_revision, ${INITIAL_FAQ_REVISION}) = ${revision}
		), recorded AS (
			INSERT INTO faq_answer_feedback (topic_id, question_id, revision, voter_key, helpful, comment)
			SELECT ${topicId}, id, ${revision}, ${voterKey}, ${helpful}, ${comment || null} FROM eligible
			ON CONFLICT (topic_id, question_id, revision, voter_key) DO NOTHING
		)
		SELECT EXISTS(SELECT 1 FROM eligible) AS accepted
	`);
	return result.accepted;
}

type ReportRow = {
	currentRevision: string;
	revisions: FaqFeedbackReport["revisions"];
	comments: FaqFeedbackReport["comments"];
};

export async function readFaqFeedback(
	payload: Payload,
	{ topicId, questionId }: Pick<FaqVote, "topicId" | "questionId">,
	page: number,
): Promise<FaqFeedbackReport | null> {
	const {
		rows: [report],
	} = await payload.db.drizzle.execute<ReportRow>(sql`
		WITH question AS (
			SELECT coalesce(feedback_revision, ${INITIAL_FAQ_REVISION}) AS revision
			FROM faq_questions WHERE _parent_id = ${topicId} AND id = ${questionId}
		), revisions AS (
			SELECT revision, count(*)::int AS total,
				count(*) FILTER (WHERE helpful)::int AS positive,
				count(*) FILTER (WHERE NOT helpful)::int AS negative,
				min(created_at) AS "firstVoteAt"
			FROM faq_answer_feedback WHERE topic_id = ${topicId} AND question_id = ${questionId}
			GROUP BY revision
		), comments AS (
			SELECT id, revision, comment, created_at AS "createdAt"
			FROM faq_answer_feedback
			WHERE topic_id = ${topicId} AND question_id = ${questionId} AND comment IS NOT NULL
			ORDER BY created_at DESC, id DESC
			LIMIT ${FAQ_COMMENTS_PAGE_SIZE + 1} OFFSET ${(page - 1) * FAQ_COMMENTS_PAGE_SIZE}
		)
		SELECT question.revision AS "currentRevision",
			coalesce((SELECT jsonb_agg(revisions ORDER BY "firstVoteAt" DESC) FROM revisions), '[]'::jsonb) AS revisions,
			coalesce((SELECT jsonb_agg(comments ORDER BY "createdAt" DESC, id DESC) FROM comments), '[]'::jsonb) AS comments
		FROM question
	`);
	if (!report) return null;

	const empty = { total: 0, positive: 0, negative: 0 };
	const total = report.revisions.reduce(
		(sum, item) => ({
			total: sum.total + item.total,
			positive: sum.positive + item.positive,
			negative: sum.negative + item.negative,
		}),
		empty,
	);
	const current = report.revisions.find(
		(item) => item.revision === report.currentRevision,
	) ?? {
		...empty,
		revision: report.currentRevision,
		firstVoteAt: null,
	};
	return {
		currentRevision: report.currentRevision,
		total,
		revisions: [
			current,
			...report.revisions.filter(
				(item) => item.revision !== report.currentRevision,
			),
		],
		comments: report.comments.slice(0, FAQ_COMMENTS_PAGE_SIZE),
		hasNextPage: report.comments.length > FAQ_COMMENTS_PAGE_SIZE,
	};
}
