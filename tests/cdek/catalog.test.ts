import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { getPayload } from "payload";

test("каталог СДЭК — артикул необязателен, уникален и сохраняет связь по ID", {
	skip: process.env.CDEK_DB_TEST !== "1",
}, async (t) => {
	const uri = new URL(process.env.DATABASE_URI!);
	assert.equal(uri.hostname, "127.0.0.1");
	assert.equal(uri.pathname, "/cdek");
	assert.equal(process.env.EMAIL_ENABLED, "false");
	const { default: config } = await import("../../payload.config.ts");
	const payload = await getPayload({ config });
	t.after(() => payload.destroy());
	const { productIds } = JSON.parse(
		readFileSync("tests/e2e/.auth/fixtures.json", "utf8"),
	);
	const [first, second] = productIds;
	assert(first && second && first !== second);
	const set = (id: number, sku: string | null) =>
		payload.update({
			collection: "products",
			id,
			depth: 0,
			data: { sku },
		});
	const settings = () => payload.findGlobal({ slug: "cdek", depth: 0 });
	const before = (await settings()).approvals;
	assert(before?.some((a) => a.product === first));
	const products = await payload.find({
		collection: "products",
		depth: 0,
		where: { id: { in: [first, second] } },
	});
	assert.equal(products.docs.length, 2);
	assert(products.docs.every((p) => p.sku == null));
	try {
		const item = await set(first, "  тетрадь-a1  ");
		assert.equal(item.sku, "ТЕТРАДЬ-A1");
		assert.equal(item.id, first);
		await assert.rejects(
			() => set(second, "Тетрадь-A1"),
			(error: unknown) =>
				error instanceof Error && error.name === "ValidationError",
		);
		const found = await payload.find({
			collection: "products",
			depth: 0,
			where: { sku: { equals: "ТЕТРАДЬ-A1" } },
		});
		assert.deepEqual(
			found.docs.map((p) => p.id),
			[first],
		);
		assert.deepEqual((await settings()).approvals, before);
		assert.equal((await set(first, "  ")).sku, null);
		assert.equal((await set(second, "")).sku, null);
	} finally {
		await set(first, null);
		await set(second, null);
	}
});
