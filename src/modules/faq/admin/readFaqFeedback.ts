"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { isSuperAdminUser } from "@/payload/access/isSuperAdmin";
import { readFaqFeedback } from "@/payload/services/faq-feedback.db";
import { getPayloadInstance } from "@/payload/services/getPayload";
import { faqQuestionKey } from "../lib/feedback";

const reportInput = faqQuestionKey.extend({
	page: z.number().int().positive().max(2_147_483_647),
});

export async function readFaqFeedbackAction(input: unknown) {
	const result = reportInput.safeParse(input);
	if (!result.success) return null;
	const payload = await getPayloadInstance();
	const { user } = await payload.auth({ headers: await headers() });
	if (!isSuperAdminUser(user)) return null;
	return readFaqFeedback(payload, result.data, result.data.page);
}
