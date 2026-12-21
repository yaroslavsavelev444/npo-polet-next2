import { getCurrentUser } from "@/modules/auth/lib/getCurrentUser";
import { Rejected, unavailable } from "@/modules/cdek/domain";
import { readJson } from "@/modules/cdek/http";
import { limit, preview, requestSchema } from "@/modules/cdek/server";
import { getPayloadInstance } from "@/payload/services/getPayload";

const reply = (body: unknown, status = 200) =>
	Response.json(body, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
export async function POST(request: Request) {
	if (
		request.headers.get("sec-fetch-site") === "cross-site" ||
		!request.headers.get("content-type")?.startsWith("application/json")
	)
		return reply({ error: "Недопустимый запрос" }, 403);
	const user = await getCurrentUser();
	if (!user) return reply({ error: "Войдите в аккаунт" }, 401);
	try {
		const input = requestSchema.safeParse(await readJson(request, 16000));
		if (!input.success)
			return reply({ error: "Проверьте параметры доставки" }, 400);
		await limit(
			String(user.id),
			input.data.action,
			input.data.action === "quote" ? 15 : 45,
		);
		return reply(
			await preview(await getPayloadInstance(), user.id, input.data),
		);
	} catch (e) {
		return reply(
			{ error: e instanceof Rejected ? e.message : unavailable },
			e instanceof Rejected ? 422 : 503,
		);
	}
}
