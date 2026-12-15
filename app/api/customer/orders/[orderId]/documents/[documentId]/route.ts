import type { NextRequest } from "next/server";
import { resolveSessionStatus } from "@/modules/auth/lib/session";
import {
	customerDocumentResponse,
	documentError,
} from "@/modules/order-documents/server/customer";
import { invoiceId, recordId } from "@/modules/order-invoices/constants";
import { drizzleOf } from "@/modules/support-chat/server/db";
import { getPayloadInstance } from "@/payload/services/getPayload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
	request: NextRequest,
	context: { params: Promise<{ orderId: string; documentId: string }> },
) {
	try {
		const payload = await getPayloadInstance();
		const session = await resolveSessionStatus(
			payload,
			request.headers,
			request.cookies.get("session-id")?.value,
		);
		if (!session) return documentError(401);

		const params = await context.params;
		let orderId: number;
		let fileId: string;
		try {
			if (!/^[1-9]\d{0,9}$/.test(params.orderId)) return documentError(404);
			orderId = recordId(Number(params.orderId));
			fileId = invoiceId(params.documentId);
		} catch {
			return documentError(404);
		}
		return await customerDocumentResponse(
			drizzleOf(payload),
			recordId(Number(session.userId)),
			orderId,
			fileId,
			request.nextUrl.searchParams.get("view") === "1",
		);
	} catch {
		console.error("[order-documents] customer download failed");
		return documentError(500);
	}
}
