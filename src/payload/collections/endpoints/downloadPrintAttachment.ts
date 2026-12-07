import { sql } from "@payloadcms/db-postgres";
import type { Endpoint } from "payload";
import { isAdminOrSuperAdmin } from "../../access/isAdminOrSuperAdmin.ts";

const privateHeaders = {
	"Cache-Control": "private, no-store",
	"X-Robots-Tag": "noindex, nofollow",
};

export const downloadPrintAttachment: Endpoint = {
	path: "/:id/print-attachment",
	method: "get",
	handler: async (req) => {
		if (!(await isAdminOrSuperAdmin({ req }))) {
			return new Response(null, {
				status: req.user ? 403 : 401,
				headers: privateHeaders,
			});
		}

		const id = String(req.routeParams?.id ?? "");
		if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2_147_483_647) {
			return new Response(null, { status: 404, headers: privateHeaders });
		}

		const {
			rows: [file],
		} = await req.payload.db.drizzle.execute<{
			name: string;
			content: Buffer;
		}>(sql`
			SELECT request.print_attachment_name AS name, attachment.content
			FROM contact_request_print_attachments attachment
			JOIN contact_requests request ON request.id = attachment.request_id
			WHERE request.id = ${Number(id)} AND request.topic = 'print3d'
				AND request.print_attachment_name IS NOT NULL
		`);
		if (!file)
			return new Response(null, { status: 404, headers: privateHeaders });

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
				"X-Content-Type-Options": "nosniff",
				"Content-Security-Policy": "default-src 'none'; sandbox",
				"Cross-Origin-Resource-Policy": "same-origin",
			},
		});
	},
};
