import { type MigrateUpArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
	await db.execute(sql`
		ALTER TYPE "public"."product_motion_enum"
		ADD VALUE IF NOT EXISTS 'vooltoor-10d-v2' BEFORE 'triple';
	`);
}

export async function down(): Promise<void> {
	// PostgreSQL не удаляет отдельные значения enum. Оставляем их для
	// сохранности версий товаров. Старый адаптер игнорирует неизвестный id.
}
