import "dotenv/config";
import { sql } from "@payloadcms/db-postgres";
import { getPayload } from "payload";
import config from "../payload.config.ts";
import {
	openPassword,
	sealPassword,
} from "../src/modules/order-invoices/server/credentials.ts";
import { rows } from "../src/modules/order-invoices/server/staff.ts";
import { withTransaction } from "../src/modules/support-chat/server/db.ts";

const payload = await getPayload({ config });
try {
	const count = await withTransaction(payload, async (db) => {
		const mailboxes = await rows<{
			admin_id: number;
			email: string;
			encrypted_password: string;
		}>(
			db,
			sql`SELECT admin_id, email, encrypted_password FROM staff_mailboxes ORDER BY admin_id FOR UPDATE`,
		);
		for (const { admin_id, email, encrypted_password } of mailboxes) {
			const sealed = sealPassword(
				admin_id,
				email,
				openPassword(admin_id, email, encrypted_password),
			);
			await db.execute(
				sql`UPDATE staff_mailboxes SET encrypted_password = ${sealed} WHERE admin_id = ${admin_id}`,
			);
		}
		return mailboxes.length;
	});
	console.info(`Переупакованы пароли приложений: ${count}`);
} catch {
	console.error(
		"Ротация ключей прервана. Проверьте действующий и предыдущие ключи и доступность БД.",
	);
	process.exitCode = 1;
} finally {
	await payload.destroy();
}
