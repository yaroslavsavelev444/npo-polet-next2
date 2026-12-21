import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";
import sharp from "sharp";
import { escapeHtml } from "../../src/services/email/templates/shared/escapeHtml.ts";
import { examples, site, variants } from "../email/examples.ts";

process.env.NEXT_PUBLIC_APP_URL = site;
process.env.ADMIN_HOSTNAME = "admin.example";
const root = "out/email";
const items = examples();
assert.equal(items.length, 37);
const all = [...items, ...variants()];
const id = (index: number) => String(index + 1).padStart(2, "0");
const bytes = all.map((item) => Buffer.byteLength(item.html));
for (const dir of ["desktop", "mobile", "compare", "html", "reference", "text"])
	await mkdir(`${root}/${dir}`, { recursive: true });
await cp("public/email/v1", `${root}/html/assets`, { recursive: true });
const pdf = process.env.EMAIL_REFERENCE_PDF;
if (pdf)
	execFileSync("pdftoppm", [
		"-scale-to-x",
		"600",
		"-scale-to-y",
		"-1",
		"-png",
		pdf,
		`${root}/reference/page`,
	]);
const reference = (i: number) => `${root}/reference/page-${id(i)}.png`;
const compare = items.every((_, i) => existsSync(reference(i)));
for (const [i, item] of all.entries()) {
	await writeFile(
		`${root}/html/${id(i)}.html`,
		item.html.replaceAll(`${site}/email/v1/`, "assets/"),
	);
	await writeFile(`${root}/text/${id(i)}.txt`, item.text);
}
const engine = process.env.EMAIL_WEBKIT
	? process.env.EMAIL_PLAYWRIGHT_CORE
		? (await import(process.env.EMAIL_PLAYWRIGHT_CORE)).webkit
		: webkit
	: chromium;
const browser = await engine.launch({
	executablePath: process.env.EMAIL_BROWSER_PATH,
});
let count = 0;
try {
	for (const width of [600, 375, 320, 414]) {
		const page = await browser.newPage({
			viewport: { width, height: 400 },
			colorScheme: width === 375 ? "dark" : "light",
		});
		let blocked = false;
		await page.route("**/*", (route) => {
			const url = new URL(route.request().url());
			if (
				blocked ||
				url.origin !== site ||
				!/^\/email\/v1\/[a-z-]+\.(jpg|png)$/.test(url.pathname)
			)
				return route.abort();
			return route.fulfill({ path: resolve("public" + url.pathname) });
		});
		for (const [i, item] of all.entries()) {
			for (const mode of width === 320
				? ["normal", "no-images", "inline"]
				: ["normal"]) {
				blocked = mode === "no-images";
				await page.setContent(
					blocked
						? item.html.replaceAll(site, "https://blocked.example")
						: mode === "inline"
							? item.html.replace(/<style>[\s\S]*?<\/style>/, "")
							: item.html,
				);
				const result = await page.evaluate(() => ({
					overflow: [
						...document.querySelectorAll<HTMLElement>("body,table,td,div,h1,a"),
					]
						.filter(
							(el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1,
						)
						.map((el) => el.className || el.tagName),
					loaded: [...document.images].filter((el) => el.naturalWidth > 0)
						.length,
					height: document.body.offsetHeight,
					hero: document.images[1].offsetHeight,
				}));
				assert.deepEqual(
					result.overflow,
					[],
					`${width} ${id(i)} ${mode}: ${JSON.stringify(result)}`,
				);
				assert.equal(result.loaded, blocked ? 0 : 2);
				if (blocked) assert.ok(result.hero < 40, JSON.stringify(result));
				count++;
				if (
					engine !== chromium ||
					mode !== "normal" ||
					(width !== 600 && width !== 375)
				)
					continue;
				const target = `${root}/${width === 600 ? "desktop" : "mobile"}/${id(i)}.png`;
				const actual = await page.screenshot({ path: target, fullPage: true });
				if (width === 600 && compare && i < items.length) {
					const ref = reference(i);
					const height = Math.max(
						(await sharp(ref).metadata()).height,
						result.height,
						400,
					);
					await sharp({
						create: { width: 1216, height, channels: 3, background: "#41434b" },
					})
						.composite([
							{ input: ref, top: 0, left: 0 },
							{ input: actual, top: 0, left: 616 },
						])
						.png()
						.toFile(`${root}/compare/${id(i)}.png`);
				}
			}
		}
		await page.close();
		console.log(`${engine.name()} ${width}px OK`);
	}
} finally {
	await browser.close();
}
console.log({ count, maximumBytes: Math.max(...bytes.slice(0, 37)) });
if (engine === chromium) {
	const cards = all
		.map(
			(
				{ subject },
				i,
			) => `${i === 37 ? "<h2>Дополнительные проверки</h2>" : ""}<article><a href="desktop/${id(i)}.png"><img loading="lazy" src="desktop/${id(i)}.png" alt=""></a>
<h3>${id(i)} &nbsp; ${escapeHtml(subject)}</h3><div>${bytes[i]} Б &nbsp; <a href="html/${id(i)}.html">HTML</a> · <a href="text/${id(i)}.txt">Текст</a> · <a href="mobile/${id(i)}.png">375 px</a> ${compare && i < 37 ? `· <a href="compare/${id(i)}.png">Сравнение</a>` : ""}</div></article>`,
		)
		.join("");
	await writeFile(
		`${root}/index.html`,
		`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>НПО Полёт · Письма</title>
<style>body{background:#101115;color:#fafafa;font:16px/1.45 system-ui;margin:4vw}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:36px 22px}article{min-width:0;overflow-wrap:anywhere}h2{grid-column:1/-1}a{color:#ff8857}img{width:100%;display:block}h3{margin:12px 0 6px}p,article div{color:#bcc0cd;font-size:14px}</style>
<h1>НПО «Полёт» · Письма</h1><p>01–37 по макету. Нажмите на письмо, чтобы открыть его в ширине 600 px. ${compare ? "В сравнении слева PDF, справа HTML." : ""} Все данные демонстрационные.</p><main>${cards}</main></html>`,
	);
}
