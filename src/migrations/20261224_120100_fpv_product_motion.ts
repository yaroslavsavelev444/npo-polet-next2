import { type MigrateUpArgs, sql } from "@payloadcms/db-postgres";

// Новые значения enum доступны только после фиксации предыдущей миграции.
// Привязываем ролики к карточкам без выбранного видео. Черновики и историю
// редактирования оставляем без изменений.
export async function up({ db }: MigrateUpArgs): Promise<void> {
	await db.execute(sql`
		WITH attached AS (
			UPDATE products p
			SET motion_enabled = true, motion_product = p.slug::public.product_motion_enum
			FROM categories c
			WHERE p.slug IN ('fpv-drone-vtol', 'fpv-drone-acro')
				AND p.category_id = c.id AND c.slug = 'drones'
				AND p._status = 'published' AND p.motion_product IS NULL
			RETURNING p.id, p.slug, p.motion_product
		)
		UPDATE _products_v v
		SET version_motion_enabled = true, version_motion_product = a.motion_product
		FROM attached a
		WHERE v.parent_id = a.id AND v.version_slug = a.slug AND v.latest
			AND v.version__status = 'published' AND v.version_motion_product IS NULL;
	`);
}

export async function down(): Promise<void> {
	// Не затираем настройки редактора при откате. Старый адаптер игнорирует
	// незнакомые значения, а повторный запуск не меняет выбранный ролик.
}
