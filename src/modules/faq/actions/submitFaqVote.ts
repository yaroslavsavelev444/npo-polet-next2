"use server";

import { createHmac, randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { env } from "@/env";
import { checkRateLimit } from "@/modules/auth/lib/rateLimit";
import { getRequestMeta } from "@/modules/auth/lib/utils";
import { recordFaqVote } from "@/payload/services/faq-feedback.db";
import { getPayloadInstance } from "@/payload/services/getPayload";
import { captureError } from "@/services/observability/capture";
import { faqVoteSchema } from "../lib/feedback";

const VOTER_COOKIE = "polet-faq-voter";
const VOTER_TTL_SECONDS = 365 * 24 * 60 * 60;
const voterIdPattern =
	/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function digest(parts: string[]) {
	return createHmac("sha256", env.PAYLOAD_SECRET)
		.update(JSON.stringify(parts))
		.digest("hex");
}

export async function submitFaqVote(
	input: unknown,
): Promise<{ success: true } | { success: false; error: string }> {
	const parsed = faqVoteSchema.safeParse(input);
	if (!parsed.success)
		return { success: false, error: "Проверьте оценку и длину комментария." };

	const { ip } = await getRequestMeta();
	const rate = await checkRateLimit(
		`faq_vote:${digest(["faq-ip", ip])}`,
		20,
		15 * 60 * 1000,
		{ failClosed: true },
	);
	if (!rate.allowed)
		return {
			success: false,
			error: "Оценку пока не удалось принять. Попробуйте позже.",
		};

	const vote = parsed.data;
	try {
		const cookieStore = await cookies();
		const storedId = cookieStore.get(VOTER_COOKIE)?.value;
		const voterId =
			storedId && voterIdPattern.test(storedId) ? storedId : randomUUID();
		const voterKey = digest([
			"faq-voter",
			String(vote.topicId),
			vote.questionId,
			vote.revision,
			voterId,
		]);
		const payload = await getPayloadInstance();
		if (!(await recordFaqVote(payload, vote, voterKey))) {
			return {
				success: false,
				error: "Ответ изменился или больше недоступен. Обновите страницу.",
			};
		}
		if (voterId !== storedId) {
			cookieStore.set(VOTER_COOKIE, voterId, {
				httpOnly: true,
				sameSite: "lax",
				secure: process.env.NODE_ENV === "production",
				path: "/",
				maxAge: VOTER_TTL_SECONDS,
			});
		}
		return { success: true };
	} catch {
		// Ошибка SQL может содержать комментарий в параметрах запроса.
		captureError(new Error("FAQ vote could not be stored"), {
			source: "action",
			module: "faq/submit-vote",
		});
		return {
			success: false,
			error: "Не удалось сохранить оценку. Попробуйте ещё раз.",
		};
	}
}
