import { type MigrateDownArgs, type MigrateUpArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
	await db.execute(sql`
		CREATE TABLE manager_work_rollout (
			singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
			started_at timestamptz NOT NULL DEFAULT clock_timestamp()
		);
		INSERT INTO manager_work_rollout DEFAULT VALUES;

		CREATE TABLE manager_work_reads (
			admin_id integer NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
			kind text NOT NULL CHECK (kind IN ('orders', 'contact-requests', 'feedbacks', 'chats')),
			record_id integer NOT NULL CHECK (record_id > 0),
			sequence bigint NOT NULL CHECK (sequence > 0),
			PRIMARY KEY (admin_id, kind, record_id)
		);
	`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
	await db.execute(sql`
		DROP TABLE manager_work_reads;
		DROP TABLE manager_work_rollout;
	`);
}
