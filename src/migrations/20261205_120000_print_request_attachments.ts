import { type MigrateDownArgs, type MigrateUpArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
	await db.execute(sql`
		ALTER TABLE "contact_requests"
			ADD COLUMN "print_quantity" numeric,
			ADD COLUMN "print_deadline" varchar,
			ADD COLUMN "print_attachment_name" varchar;
		CREATE TABLE "contact_request_print_attachments" (
			"request_id" integer PRIMARY KEY REFERENCES "contact_requests"("id") ON DELETE CASCADE,
			"content" bytea NOT NULL CHECK (octet_length("content") BETWEEN 1 AND 10485760)
		);
	`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
	await db.execute(sql`
		DROP TABLE "contact_request_print_attachments";
		ALTER TABLE "contact_requests"
			DROP COLUMN "print_attachment_name",
			DROP COLUMN "print_deadline",
			DROP COLUMN "print_quantity";
	`);
}
