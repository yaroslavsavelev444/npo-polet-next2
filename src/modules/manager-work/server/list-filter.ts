import type { BaseFilter } from "payload";
import { isStaffRole } from "../../../payload/access/isAdminOrSuperAdmin.ts";
import { drizzleOf } from "../../support-chat/server/db.ts";
import type { WorkCollection } from "../sections.ts";
import { getUnreadIds } from "./unread.ts";

export function workListFilter(collection: WorkCollection): BaseFilter {
	return async ({ req }) => {
		const user = req.user;
		if (
			req.query.unread !== "1" ||
			user?.collection !== "admins" ||
			!isStaffRole(user.role)
		) {
			return null;
		}
		const ids = await getUnreadIds(
			drizzleOf(req.payload),
			Number(user.id),
			collection,
		);
		return ids.length ? { id: { in: ids } } : { id: { equals: 0 } };
	};
}
