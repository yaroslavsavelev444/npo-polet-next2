import { type MigrateDownArgs, type MigrateUpArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
	await db.execute(sql`
		ALTER TABLE "products" ADD COLUMN "sku" varchar;
		ALTER TABLE "_products_v" ADD COLUMN "version_sku" varchar;
		CREATE UNIQUE INDEX "products_sku_idx" ON "products" ("sku");
		CREATE INDEX "_products_v_version_version_sku_idx" ON "_products_v" ("version_sku");
	`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
	await db.execute(sql`
		ALTER TABLE "_products_v" DROP COLUMN "version_sku";
		ALTER TABLE "products" DROP COLUMN "sku";
	`);
}
