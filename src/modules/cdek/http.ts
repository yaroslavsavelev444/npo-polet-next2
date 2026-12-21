import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type Redis from "ioredis";
import { z } from "zod";
import { Outage, Rejected, unavailable } from "./domain.ts";

export function digest(data: unknown) {
	return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}
const hosts = {
	test: "https://api.edu.cdek.ru/v2",
	production: "https://api.cdek.ru/v2",
};
export function credentials() {
	const env = process.env.CDEK_ENV;
	const id = process.env.CDEK_CLIENT_ID?.trim(),
		secret = process.env.CDEK_CLIENT_SECRET?.trim();
	if ((env !== "production" && env !== "test") || !id || !secret) return null;
	return {
		env: env as keyof typeof hosts,
		id,
		secret,
		...(process.env.CDEK_DEVELOPER_KEY?.trim()
			? { developer: process.env.CDEK_DEVELOPER_KEY.trim() }
			: {}),
	};
}
export type Credentials = NonNullable<ReturnType<typeof credentials>>;
export function namespace(c: Credentials) {
	return "cdek:v1:" + c.env + ":" + digest([c.id, c.secret, c.developer]);
}
export async function bounded<T>(task: Promise<T>, ms = 1400) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			task,
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Outage(unavailable)), ms);
			}),
		]);
	} catch {
		throw new Outage(unavailable);
	} finally {
		clearTimeout(timer);
	}
}
export interface Cache {
	get: (k: string) => Promise<string | null>;
	put: (
		k: string,
		v: string,
		ttl: number,
		unique?: boolean,
	) => Promise<boolean>;
	release: (k: string, v: string) => Promise<void>;
}
export function cache(redis: Redis): Cache {
	return {
		get: (k) => bounded(redis.get(k)),
		put: async (k, v, t, u) =>
			Boolean(
				await bounded(
					u ? redis.set(k, v, "EX", t, "NX") : redis.set(k, v, "EX", t),
				),
			),
		release: async (k, v) => {
			await bounded(
				redis.eval(
					"if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
					1,
					k,
					v,
				),
			);
		},
	};
}
export async function readJson(response: Response | Request, max: number) {
	const reader = response.body?.getReader();
	if (!reader || Number(response.headers.get("content-length")) > max)
		throw new Outage(unavailable);
	const chunks: Buffer[] = [];
	let size = 0;
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.length;
		if (size > max) {
			await reader.cancel();
			throw new Outage(unavailable);
		}
		chunks.push(Buffer.from(value));
	}
	return JSON.parse(Buffer.concat(chunks).toString()) as unknown;
}
function inspect(value: unknown) {
	if (!value || typeof value !== "object") throw new Outage(unavailable);
	const data = value as Record<string, unknown>;
	if (
		data.error ||
		[data.errors, data.warnings].some(
			(v) => v != null && (!Array.isArray(v) || v.length),
		)
	)
		throw new Rejected(
			"СДЭК не подтвердил условия для этого направления. Проверьте данные или выберите другой способ.",
		);
}
type Path =
	| "/location/suggest/cities"
	| "/location/cities"
	| "/deliverypoints"
	| "/calculator/tarifflist"
	| "/calculator/tariff";
export function client(
	keys: Credentials,
	store: Cache,
	version: string,
	request = fetch,
	budget = 15000,
) {
	const prefix = namespace(keys);
	const deadline = Date.now() + budget;
	const tokenKey = prefix + ":oauth";
	const cooling = prefix + ":cooldown";
	async function send(
		path: Path | "/oauth/token",
		init: RequestInit,
		query = "",
		retry = true,
	): Promise<{ value: unknown; pages: number; unauthorized?: boolean }> {
		const remaining = deadline - Date.now();
		if (remaining <= 0 || (await store.get(cooling)))
			throw new Outage(unavailable);
		try {
			const res = await request(hosts[keys.env] + path + query, {
				...init,
				cache: "no-store",
				redirect: "error",
				signal: AbortSignal.timeout(Math.min(4500, remaining)),
			});
			if (!res.ok) {
				await res.body?.cancel();
				if (res.status === 401)
					return { value: null, pages: 0, unauthorized: true };
				if (res.status === 429) {
					const time = res.headers.get("retry-after") ?? "30";
					const seconds = /^\d+$/.test(time)
						? Number(time)
						: Math.ceil((Date.parse(time) - Date.now()) / 1000);
					await store.put(
						cooling,
						"1",
						Math.max(1, Math.min(seconds || 30, 86400)),
					);
					throw new Outage(unavailable);
				}
				if (res.status >= 500 && retry) {
					await delay(150);
					return send(path, init, query, false);
				}
				if (res.status >= 500) throw new Outage(unavailable);
				throw new Rejected(
					"СДЭК отклонил запрос. Проверьте доступ и условия доставки.",
				);
			}
			const value = await readJson(res, 3000000);
			inspect(value);
			if (Array.isArray(value)) value.forEach(inspect);
			return { value, pages: Number(res.headers.get("x-total-pages")) };
		} catch (e) {
			if (e instanceof Outage || e instanceof Rejected) throw e;
			if (retry && Date.now() < deadline) {
				await delay(120);
				return send(path, init, query, false);
			}
			throw new Outage(unavailable);
		}
	}
	async function token() {
		const lock = tokenKey + ":refresh",
			id = randomUUID();
		while (Date.now() < deadline) {
			const current = await store.get(tokenKey);
			if (current) return current;
			if (!(await store.put(lock, id, 12, true))) {
				await delay(80);
				continue;
			}
			try {
				const fresh = await store.get(tokenKey);
				if (fresh) return fresh;
				const body = new URLSearchParams({
					grant_type: "client_credentials",
					client_id: keys.id,
					client_secret: keys.secret,
				});
				const result = await send("/oauth/token", {
					method: "POST",
					body,
					headers: { "Content-Type": "application/x-www-form-urlencoded" },
				});
				const parsed = z
					.object({
						access_token: z.string().min(1),
						expires_in: z.number().int().min(2),
					})
					.safeParse(result.value);
				if (!parsed.success)
					throw new Rejected("Не удалось авторизоваться в СДЭК");
				const { access_token, expires_in } = parsed.data;
				await store.put(
					tokenKey,
					access_token,
					expires_in - Math.min(60, Math.ceil(expires_in / 5)),
				);
				return access_token;
			} finally {
				await store.release(lock, id);
			}
		}
		throw new Outage(unavailable);
	}
	async function call(path: Path, body?: object, query = "") {
		for (let i = 0; i < 2; i++) {
			const bearer = await token();
			const response = await send(
				path,
				{
					method: body ? "POST" : "GET",
					headers: {
						Authorization: "Bearer " + bearer,
						...(body && keys.developer
							? { "developer-key": keys.developer }
							: {}),
						"Content-Type": "application/json",
					},
					body: body ? JSON.stringify(body) : undefined,
				},
				query,
				!i,
			);
			if (!response.unauthorized) return response;
			await store.release(tokenKey, bearer);
		}
		throw new Rejected("Авторизация СДЭК отклонена");
	}
	async function pages<T>(
		path: "/location/cities" | "/deliverypoints" | "/location/suggest/cities",
		filters: Record<string, string>,
		schema: z.ZodType<T>,
		fresh = false,
	) {
		const key = prefix + ":" + digest([version, path, filters]);
		const array = z.array(schema);
		const hit = !fresh && (await store.get(key));
		if (hit) return array.parse(JSON.parse(hit));
		const all: T[] = [];
		const seen = new Set<string>();
		const size = 500;
		for (let page = 0; page < 30; page++) {
			const { value, pages } = await call(
				path,
				undefined,
				"?" +
					new URLSearchParams({
						...filters,
						...(path === "/location/suggest/cities"
							? {}
							: { size: String(size), page: String(page) }),
					}),
			);
			const parsed = array.safeParse(value);
			if (!parsed.success || seen.has(digest(value)))
				throw new Outage(unavailable);
			seen.add(digest(value));
			all.push(...parsed.data);
			if (
				path === "/location/suggest/cities" ||
				(pages > 0 ? page + 1 >= pages : parsed.data.length < size)
			) {
				await store.put(
					key,
					JSON.stringify(all),
					path === "/deliverypoints" ? 1800 : 43200,
				);
				return all;
			}
		}
		throw new Outage(unavailable);
	}
	return {
		pages,
		authorize: async (refresh = false) => {
			if (refresh) {
				const previous = await store.get(tokenKey);
				if (previous) await store.release(tokenKey, previous);
			}
			await token();
		},
		calculate: async (
			path: "/calculator/tarifflist" | "/calculator/tariff",
			body: object,
		) => (await call(path, body)).value,
	};
}
export type Client = ReturnType<typeof client>;
