import { type MigrateDownArgs, type MigrateUpArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
	await db.execute(sql`
		ALTER TABLE "faq_questions" ADD COLUMN "feedback_revision" varchar;
		-- Payload удаляет и заново вставляет строки массива при редактировании темы.
		-- Голоса связаны внешним ключом с темой и сохраняют исходный ID вопроса.
		CREATE TABLE "faq_answer_feedback" (
			"id" serial PRIMARY KEY,
			"topic_id" integer NOT NULL REFERENCES "faq"("id") ON DELETE CASCADE,
			"question_id" varchar NOT NULL,
			"revision" varchar NOT NULL,
			"voter_key" varchar NOT NULL,
			"helpful" boolean NOT NULL,
			"comment" varchar(1000),
			"created_at" timestamptz NOT NULL DEFAULT now(),
			UNIQUE ("topic_id", "question_id", "revision", "voter_key"),
			CHECK ("comment" IS NULL OR NOT "helpful")
		);
		CREATE INDEX "faq_answer_feedback_comments_idx"
			ON "faq_answer_feedback" ("topic_id", "question_id", "created_at" DESC, "id" DESC)
			WHERE "comment" IS NOT NULL;
	`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
	await db.execute(sql`
		DROP TABLE "faq_answer_feedback";
		ALTER TABLE "faq_questions" DROP COLUMN "feedback_revision";
	`);
}
