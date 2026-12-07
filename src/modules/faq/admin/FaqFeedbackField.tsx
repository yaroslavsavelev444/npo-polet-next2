import type { UIFieldServerProps } from "payload";
import { isAdminOrSuperAdmin } from "@/payload/access/isAdminOrSuperAdmin";
import { FaqFeedbackPanel } from "./FaqFeedbackPanel";

export async function FaqFeedbackField({
	id,
	req,
	siblingData,
}: UIFieldServerProps) {
	if (!(await isAdminOrSuperAdmin({ req }))) return null;
	if (!id || typeof siblingData.id !== "string") {
		return <p>Оценки станут доступны после сохранения вопроса.</p>;
	}
	return <FaqFeedbackPanel topicId={Number(id)} questionId={siblingData.id} />;
}
