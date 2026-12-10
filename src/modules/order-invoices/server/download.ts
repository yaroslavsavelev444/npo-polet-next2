import { sql } from "@payloadcms/db-postgres";
import type { Endpoint } from "payload";
import { isStaffRole } from "../../../payload/access/isAdminOrSuperAdmin.ts";
import { drizzleOf } from "../../support-chat/server/db.ts";
import { invoiceId, recordId } from "../constants.ts";
import { digestFile } from "./files.ts";
import { liveStaff, rows } from "./staff.ts";

const privateHeaders = {
	"Cache-Control": "private, no-store",
	"X-Robots-Tag": "noindex, nofollow",
	"X-Content-Type-Options": "nosniff",
	"Content-Security-Policy": "default-src 'none'; sandbox",
	"Cross-Origin-Resource-Policy": "same-origin",
};

export const downloadOrderInvoice: Endpoint = {
	path: "/:id/invoices/:invoiceId",
	method: "get",
	handler: async (req) => {
		const reply = (status: number) =>
			new Response(null, { status, headers: privateHeaders });
		if (req.user?.collection !== "admins" || !isStaffRole(req.user.role))
			return reply(req.user ? 403 : 401);
		let id: string;
		let orderId: number;
		try {
			id = invoiceId(req.routeParams?.invoiceId);
			const orderParam = String(req.routeParams?.id ?? "");
			if (!/^[1-9]\d{0,9}$/.test(orderParam)) return reply(404);
			orderId = recordId(Number(orderParam));
		} catch {
			return reply(404);
		}
		const db = drizzleOf(req.payload);
		try {
			await liveStaff(db, Number(req.user.id));
		} catch {
			return reply(403);
		}
		try {
			const [file] = await rows<{
				name: string;
				content: Buffer;
				digest: string;
			}>(
				db,
				sql`
				SELECT name, content, digest FROM order_invoices WHERE id = ${id} AND order_id = ${orderId} AND deleted_at IS NULL
			`,
			);
			if (!file) return reply(404);
			if (digestFile(file.content) !== file.digest) return reply(409);
			const filename = encodeURIComponent(file.name).replace(
				/[!'()*]/g,
				(char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
			);
			return new Response(new Uint8Array(file.content), {
				headers: {
					...privateHeaders,
					"Content-Type": "application/octet-stream",
					"Content-Length": String(file.content.length),
					"Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
				},
			});
		} catch {
			console.error("[order-invoices] download failed");
			return reply(500);
		}
	},
};
