import type { NextRequest } from "next/server";
import { z } from "zod";
import { checkRateLimit } from "@/modules/auth/lib/rateLimit";
import { resolveSessionStatus } from "@/modules/auth/lib/session";
import { getRequestMeta } from "@/modules/auth/lib/utils";
import {
	buildCartView,
	buildCartViewFromEntries,
} from "@/modules/cart/lib/build-cart-view";
import {
	MAX_GUEST_ENTRIES,
	normalizeEntries,
} from "@/modules/cart/lib/cart-entries";
import { buildCartPdfModel, CartPdfError } from "@/modules/cart/pdf/model";
import { cartSnapshot, hashCartSnapshot } from "@/modules/cart/pdf/snapshot";
import { getCartByUserId } from "@/payload/services/carts.service";
import { getPayloadInstance } from "@/payload/services/getPayload";
import { getCachedSettings } from "@/payload/services/settings.service";
import { baseURL } from "@/resources/content";
import {
	getCompanyName,
	getPrimaryEmail,
	getPrimaryPhone,
} from "@/utils/settings-helpers";

export const runtime = "nodejs";

const privateHeaders = {
	"Cache-Control": "private, no-store",
	"X-Content-Type-Options": "nosniff",
};

const requestSchema = z.object({
	snapshot: z.string().regex(/^[a-f0-9]{64}$/),
	mode: z.enum(["account", "guest"]),
	entries: z
		.array(
			z.object({
				productId: z.string().max(20),
				quantity: z.number(),
				addedAt: z.string().max(40).nullable(),
			}),
		)
		.max(MAX_GUEST_ENTRIES)
		.optional(),
});

const sessionMessage =
	"Сессия изменилась. Обновите страницу и проверьте корзину.";
const changedMessage =
	"Состав, цены или наличие изменились. Проверьте обновлённую корзину и скачайте расчёт снова.";

function error(status: number, code: string, message: string) {
	return Response.json({ code, message }, { status, headers: privateHeaders });
}

async function parseRequest(request: NextRequest) {
	const reader = request.body?.getReader();
	if (!reader) return null;
	const limit = 12 * 1024;
	let size = 0;
	const chunks: Uint8Array[] = [];
	try {
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > limit) {
				await reader.cancel();
				return null;
			}
			chunks.push(value);
		}
		const parsed = requestSchema.safeParse(
			JSON.parse(Buffer.concat(chunks).toString("utf8")),
		);
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

export async function POST(request: NextRequest) {
	const origin = request.headers.get("origin");
	const browserSite = request.headers.get("sec-fetch-site");
	const canonicalOrigin = new URL(baseURL).origin;
	if (
		!origin ||
		(origin !== request.nextUrl.origin && origin !== canonicalOrigin) ||
		browserSite === "cross-site"
	)
		return error(
			403,
			"origin",
			"Откройте корзину на сайте и повторите скачивание.",
		);
	if (!request.headers.get("content-type")?.startsWith("application/json"))
		return error(400, "input", "Не удалось прочитать состав корзины.");

	const input = await parseRequest(request);
	if (!input)
		return error(400, "input", "Не удалось прочитать состав корзины.");
	try {
		const payload = await getPayloadInstance();
		const readSession = () =>
			resolveSessionStatus(
				payload,
				request.headers,
				request.cookies.get("session-id")?.value,
			);
		const session = await readSession();
		if ((input.mode === "account") !== Boolean(session))
			return error(401, "session", sessionMessage);

		const userId = session?.userId ?? null;
		const { ip } = await getRequestMeta();
		if (
			!(
				await checkRateLimit(
					`cart-pdf:${userId ? `user:${userId}` : `ip:${ip}`}`,
					20,
					60_000,
				)
			).allowed
		)
			return error(
				429,
				"limit",
				"Слишком много попыток. Повторите скачивание через минуту.",
			);

		const entries = userId ? [] : normalizeEntries(input.entries ?? []);
		const readCart = async () =>
			userId
				? buildCartView(await getCartByUserId(userId), {})
				: buildCartViewFromEntries(entries, { fresh: true });
		const sameSnapshot = async (view: Awaited<ReturnType<typeof readCart>>) =>
			(await hashCartSnapshot(cartSnapshot(view, userId))) === input.snapshot;
		const changed = (view: Awaited<ReturnType<typeof readCart>>) =>
			Response.json(
				{ code: "changed", message: changedMessage, view },
				{ status: 409, headers: privateHeaders },
			);

		const view = await readCart();
		if (!(await sameSnapshot(view))) return changed(view);
		const settings = await getCachedSettings();
		const model = buildCartPdfModel(
			view,
			{
				name: getCompanyName(settings),
				phone: getPrimaryPhone(settings),
				email: getPrimaryEmail(settings),
				baseUrl: canonicalOrigin,
			},
			new Date(),
		);

		const { renderCartPdf } = await import("@/modules/cart/pdf/render");
		const pdf = await renderCartPdf(model);

		// Product visibility and prices can change while the renderer runs.
		if (((await readSession())?.userId ?? null) !== userId)
			return error(401, "session", sessionMessage);
		const latest = await readCart();
		if (!(await sameSnapshot(latest))) return changed(latest);

		return new Response(new Uint8Array(pdf), {
			headers: {
				...privateHeaders,
				"Content-Type": "application/pdf",
				"Content-Disposition": `attachment; filename="${model.filename}"`,
				"Content-Length": String(pdf.byteLength),
			},
		});
	} catch (cause) {
		if (cause instanceof CartPdfError)
			return error(422, cause.code, cause.message);
		console.error("[cart-calculation] unable to generate PDF");
		return error(
			500,
			"generation",
			"Не удалось сформировать PDF. Попробуйте ещё раз.",
		);
	}
}
