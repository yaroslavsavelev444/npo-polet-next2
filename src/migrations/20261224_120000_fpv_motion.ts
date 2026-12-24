import { type MigrateUpArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
	await db.execute(sql`
		ALTER TYPE "public"."product_motion_enum" ADD VALUE IF NOT EXISTS 'fpv-drone-vtol' BEFORE 'triple';
		ALTER TYPE "public"."product_motion_enum" ADD VALUE IF NOT EXISTS 'fpv-drone-acro' BEFORE 'triple';
	`);
}

export async function down(): Promise<void> {
	// PostgreSQL не удаляет значения enum. Сохраняем их для истории версий.
}
