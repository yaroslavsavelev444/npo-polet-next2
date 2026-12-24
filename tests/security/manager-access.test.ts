import assert from "node:assert/strict";
import { test } from "node:test";
import type { Field, PayloadRequest } from "payload";
import {
	managerCollection,
	managerGlobal,
} from "../../src/payload/access/manager.ts";

process.env.PAYLOAD_SECRET ??= "manager-access-test";
process.env.DATABASE_URI ??= "postgres://localhost/unused";
process.env.EMAIL_ENABLED = "false";

// Проверяем итоговую конфигурацию Payload без запуска БД.
const config = await (await import("../../payload.config.ts")).default;
const manager = { id: 7, role: "admin", collection: "admins" };
const supervisor = { ...manager, id: 8, role: "superadmin" };
const request = (user: typeof manager | null) => ({
	req: { user } as PayloadRequest,
});
const args = request(manager);
const elevated = request(supervisor);
const allowed = [
	"orders",
	"feedbacks",
	"contact-requests",
	"products",
	"categories",
	"product-reviews",
	"restock-subscriptions",
	"support-canned-responses",
	"pickup-points",
	"transport-companies",
];
function collection(slug: string) {
	const result = config.collections.find((c) => c.slug === slug);
	assert.ok(result, slug);
	return result;
}

test("меню и права менеджера совпадают с разрешённым списком", async () => {
	const visible: string[] = [];
	for (const c of config.collections) {
		if (c.slug.startsWith("payload-")) continue;
		const hidden = c.admin.hidden;
		if (!(typeof hidden === "function" ? hidden({ user: manager }) : hidden))
			visible.push(c.slug);
		const read = await c.access.read(args);
		if (c.slug === "admins") {
			assert.deepEqual(read, { id: { equals: manager.id } });
			assert.deepEqual(await c.access.update(args), read);
		} else assert.equal(Boolean(read), allowed.includes(c.slug), c.slug);
		if (c.slug !== "support-canned-responses") {
			assert.equal(await c.access.create(args), false, c.slug);
			assert.equal(await c.access.delete(args), false, c.slug);
			assert.equal(
				Boolean(await c.access.update(args)),
				[
					"admins",
					"product-reviews",
					"orders",
					"contact-requests",
					"feedbacks",
				].includes(c.slug),
				c.slug,
			);
		}
		if (c.versions)
			assert.equal(await c.access.readVersions(args), false, c.slug);
		if (c.auth) assert.equal(await c.access.unlock(args), false, c.slug);
	}
	assert.deepEqual(visible.sort(), [...allowed].sort());
	for (const g of config.globals) {
		assert.equal(await g.access.read(args), false, g.slug);
		assert.equal(await g.access.update(args), false, g.slug);
	}
});

test("новые разделы закрыты менеджеру даже при доступе на чтение для витрины", async () => {
	const example = {
		slug: "new-section",
		fields: [],
		access: { read: () => true, update: () => true },
	};
	for (const entity of [managerCollection(example), managerGlobal(example)]) {
		assert.equal(await entity.access?.read?.(args), false);
		assert.equal(await entity.access?.update?.(args), false);
		assert.equal(await entity.access?.read?.(elevated), true);
		assert.equal(await entity.access?.read?.(request(null)), true);
		assert.equal(
			await entity.access?.read?.(request({ ...manager, collection: "users" })),
			true,
		);
	}
	assert.equal(await collection("users").access.read(elevated), true);
	assert.equal(await collection("products").access.update(elevated), true);
	assert.deepEqual(
		await collection("orders").access.read(
			request({ ...manager, collection: "users" }),
		),
		{ user: { equals: 7 } },
	);
});

function field(fields: Field[], path: string): Exclude<Field, { type: "ui" }> {
	const [key, ...rest] = path.split(".");
	const found = fields.find((f) => "name" in f && f.name === key);
	assert.ok(found && found.type !== "ui", path);
	if (!rest.length) return found;
	assert.ok("fields" in found);
	return field(found.fields, rest.join("."));
}

test("обработка заказа и модерация не дают менять цены, авторов и роли", async () => {
	for (const [slug, paths] of Object.entries({
		orders: [
			"user",
			"companyInfo.companyId",
			"ipAddress",
			"userAgent",
			"payment.transactionId",
		],
		"product-reviews": ["user"],
		"contact-requests": ["user", "userAgent"],
		"restock-subscriptions": ["user"],
	})) {
		for (const path of paths) {
			const f = field(collection(slug).fields, path);
			assert.equal(await f.access?.read?.(args), false, path);
			assert.equal(await f.access?.read?.(elevated), true, path);
		}
	}
	for (const [slug, paths] of Object.entries({
		orders: [
			"user",
			"pricing.total",
			"items",
			"payment.method",
			"recipient.email",
			"companyInfo.name",
		],
		admins: ["role"],
		"product-reviews": ["rating", "comment"],
		feedbacks: ["description"],
		"contact-requests": ["email"],
	})) {
		for (const path of paths)
			assert.equal(
				await field(collection(slug).fields, path).access?.update?.(args),
				false,
				path,
			);
	}
	for (const path of ["status", "payment.status"])
		assert.notEqual(
			await field(collection("orders").fields, path).access?.update?.(args),
			false,
		);
});

test("менеджер управляет только собственными личными ответами", async () => {
	const { access } = collection("support-canned-responses");
	assert.equal(await access.create(args), true);
	for (const op of [access.update, access.delete]) {
		assert.deepEqual(await op(args), {
			and: [{ scope: { equals: "personal" } }, { owner: { equals: 7 } }],
		});
		assert.equal(await op(elevated), true);
	}
});
