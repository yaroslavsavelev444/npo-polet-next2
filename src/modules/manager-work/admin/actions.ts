"use server";

import { headers } from "next/headers";
import { drizzleOf } from "@/modules/support-chat/server/db";
import { isStaffRole } from "@/payload/access/isAdminOrSuperAdmin";
import { getPayloadInstance } from "@/payload/services/getPayload";
import { isWorkSection, type WorkSection, workRecordId } from "../sections";
import { getWorkOverview, markWorkRead } from "../server/unread";

async function staffSession() {
	const payload = await getPayloadInstance();
	const { user } = await payload.auth({ headers: await headers() });
	if (user?.collection !== "admins" || !isStaffRole(user.role)) {
		throw new Error("Сессия сотрудника недоступна");
	}
	return { db: drizzleOf(payload), adminId: Number(user.id) };
}

export async function loadManagerWork(
	visible: { section: WorkSection; ids: number[] } | null,
) {
	const { db, adminId } = await staffSession();
	const canReadIds =
		visible &&
		isWorkSection(visible.section) &&
		Array.isArray(visible.ids) &&
		visible.ids.length <= 250;
	const ids = canReadIds
		? visible.ids.map(workRecordId).filter((id) => id !== null)
		: [];
	const overview = await getWorkOverview(
		db,
		adminId,
		canReadIds ? { section: visible.section, ids } : null,
	);
	return { adminId, ...overview };
}

export async function acknowledgeManagerWork(
	expectedAdminId: number,
	section: WorkSection,
	recordId: number,
	sequence = 1,
) {
	const { db, adminId } = await staffSession();
	if (expectedAdminId !== adminId) {
		throw new Error("Сессия сотрудника изменилась");
	}
	const id = workRecordId(recordId);
	if (
		!isWorkSection(section) ||
		!id ||
		!Number.isSafeInteger(sequence) ||
		sequence < 1
	) {
		throw new Error("Некорректная запись");
	}
	await markWorkRead(db, adminId, section, id, sequence);
}
