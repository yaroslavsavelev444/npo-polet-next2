import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getPayload } from "payload";
import config from "../../payload.config.ts";

const uri = new URL(process.env.DATABASE_URI!);
assert.equal(uri.hostname, "127.0.0.1");
assert.equal(uri.pathname, "/cdek");
assert.equal(process.env.EMAIL_ENABLED, "false");
const payload = await getPayload({ config });
const fixtures = JSON.parse(
	readFileSync("tests/e2e/.auth/fixtures.json", "utf8"),
);
const admin = (
	await payload.find({
		collection: "admins",
		where: { email: { equals: fixtures.adminEmail } },
	})
).docs[0];
const user = {
	...(await payload.update({
		collection: "admins",
		id: admin.id,
		data: { role: "superadmin" },
	})),
	collection: "admins" as const,
};
const old = (
	await payload.find({
		collection: "transport-companies",
		where: { name: { equals: "Учебная СДЭК" } },
	})
).docs[0];
if (!old)
	await payload.create({
		collection: "transport-companies",
		data: { name: "Учебная СДЭК", isActive: true, provider: "cdek" },
		user,
	});
const settings = await payload.updateGlobal({
	slug: "cdek",
	user,
	depth: 0,
	data: {
		pickup: true,
		door: true,
		calculate: true,
		verified: true,
		manual: true,
		invoice: true,
		separate: true,
		map: true,
		kind: "1",
		origin: 100,
		region: "Тестовый край",
		handover: "drop",
		sender: "TEST0",
		preparation: "2 рабочих дня",
		tariffs: [
			{ code: 9993, name: "Учебный экспресс", method: "pickup_point" },
			{ code: 9991, name: "Учебный ПВЗ", method: "pickup_point" },
			{ code: 9992, name: "Учебный курьер", method: "door_to_door" },
		],
		boxes: [
			{
				key: "case",
				name: "Учебная коробка",
				length: 30,
				width: 20,
				height: 10,
				tare: 100,
			},
		],
		profiles: [
			{
				key: "paper",
				name: "Канцелярия",
				kg: 0.1,
				repeat: true,
				separate: true,
				ranges: [{ min: 1, max: 4, box: "case", filler: 20 }],
			},
		],
		approvals: fixtures.productIds.map((product: number, index: number) => ({
			product,
			state: "allowed",
			basis: "Тестовые канцелярские товары",
			profile:
				index === 1 && process.argv.includes("--missing-measurements")
					? null
					: "paper",
		})),
	},
});
assert(settings.approvals?.[0].actor);
console.log("Настройки сохранены", settings.approvals.length);
await payload.destroy();
process.exit(0);
