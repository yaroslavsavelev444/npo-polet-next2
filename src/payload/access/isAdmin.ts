import type { Access } from "payload";

export const isManager = (
	user: { collection?: string; role?: unknown } | null | undefined,
) => user?.collection === "admins" && user.role === "admin";

export const isAdmin: Access = ({ req }) => isManager(req.user);
