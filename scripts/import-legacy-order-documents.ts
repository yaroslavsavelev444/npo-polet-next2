import { resolve } from "node:path";
import { importLegacyDocuments } from "../src/modules/order-documents/server/legacy.ts";
import { drizzleOf } from "../src/modules/support-chat/server/db.ts";
import { getPayloadInstance } from "../src/payload/services/getPayload.ts";

async function main() {
	const payload = await getPayloadInstance();
	try {
		const { imported, pending } = await importLegacyDocuments(
			drizzleOf(payload),
			resolve(process.argv[2] ?? "media"),
		);
		console.log(`Перенесено: ${imported}. Требуют проверки файла: ${pending}.`);
		return pending ? 1 : 0;
	} finally {
		await payload.destroy();
	}
}

main().then(
	(code) => process.exit(code),
	() => {
		console.error("Перенос прежних вложений остановлен из-за ошибки.");
		process.exit(1);
	},
);
