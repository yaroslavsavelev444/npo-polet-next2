import { type MigrateUpArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
	await db.execute(sql`
		ALTER TYPE "public"."product_status_enum"
		ADD VALUE IF NOT EXISTS 'coming_soon' BEFORE 'out_of_stock';
	`);
}

export async function down(): Promise<void> {
	// PostgreSQL не удаляет отдельные значения enum. Сохраняем товары и их версии.
}
