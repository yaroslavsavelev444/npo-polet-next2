import { sql } from "@payloadcms/db-postgres";
import { digestFile } from "../../order-invoices/server/files.ts";
import { rows } from "../../order-invoices/server/staff.ts";
import { type Executor, iso, type SQL } from "../../support-chat/server/db.ts";
import type {
	CustomerDocument,
	CustomerDocumentGroup,
	DocumentType,
} from "../types.ts";
import { orderSnapshot } from "./order.ts";
import { documentHead } from "./publication.ts";

const belongsToBuyer = (userId: number) => sql`
	o.user_id = ${userId} AND EXISTS (SELECT 1 FROM users u WHERE u.id = o.user_id AND u.status = 'active')
`;

const legacySourceStillAttached = sql`
	i.kind <> 'legacy' OR (
		i.legacy_media_id = o.payment_invoice_file_id
		AND EXISTS (
			SELECT 1 FROM order_private_media p WHERE p.media_id = i.legacy_media_id AND NOT p.shared
		)
		AND NOT EXISTS (
			SELECT 1 FROM order_invoices duplicate
			WHERE duplicate.order_id = i.order_id AND duplicate.kind = 'invoice'
				AND duplicate.publication_sequence IS NOT NULL AND duplicate.digest = i.digest
		)
	)
`;

const availableDocument = sql`
	i.publication_sequence IS NOT NULL AND i.revoked_at IS NULL AND i.deleted_at IS NULL
	AND i.publication_owner_id = o.user_id AND i.publication_owner_version = o.document_owner_version
	AND (${legacySourceStillAttached})
`;

type DocumentRow = {
	id: string;
	order_id: number;
	order_number: string;
	kind: DocumentType | "legacy";
	title: string;
	mime: string;
	format: string;
	size: number;
	group_key: string;
	published_at: Date | null;
	version: number | null;
	state: CustomerDocument["status"];
	payment_status: string | null;
	payable: boolean;
};

function groupDocuments(list: DocumentRow[]): CustomerDocumentGroup[] {
	const groups = new Map<string, CustomerDocumentGroup>();
	for (const item of list) {
		const group = groups.get(item.group_key) ?? {
			key: item.group_key,
			documents: [],
		};
		group.documents.push({
			id: item.id,
			orderId: item.order_id,
			orderNumber: item.order_number,
			type: item.kind === "legacy" ? "invoice" : item.kind,
			title: item.title,
			publishedAt: iso(item.published_at),
			format: item.format,
			size: item.size,
			preview: item.mime === "application/pdf",
			status: item.state,
			version: item.version,
			paymentStatus: item.payment_status,
			payable: item.payable,
		});
		groups.set(item.group_key, group);
	}
	return [...groups.values()];
}

const DOCUMENTS_PAGE_SIZE = 12;

function customerDocuments(userId: number, filter: SQL) {
	return sql`
		WITH order_selection AS MATERIALIZED (
			SELECT o.id, o.user_id, o.document_owner_version, o.order_number, o.payment_invoice_file_id,
				o.status, o.payment_status, o.payment_paid_at, o.payment_method,
				${orderSnapshot} AS current_snapshot
			FROM orders o WHERE ${belongsToBuyer(userId)} AND ${filter}
				AND EXISTS (
					SELECT 1 FROM order_invoices i WHERE i.order_id = o.id AND i.publication_owner_id = ${userId}
				)
		), versions AS (
			SELECT i.id, i.order_id, i.kind, COALESCE(i.title, i.name) AS title, i.mime, i.size,
				upper(substring(i.name from '\\.[A-Za-z0-9]+$')) AS extension,
				COALESCE(i.document_group::text, 'invoice-' || i.order_id) AS group_key,
				i.published_at, i.publication_sequence, o.order_number, o.payment_status,
				CASE WHEN i.kind = 'legacy' THEN
					CASE WHEN EXISTS (SELECT 1 FROM order_invoices newer WHERE newer.order_id = i.order_id
						AND newer.kind = 'invoice' AND newer.publication_sequence IS NOT NULL)
					THEN 'history' ELSE 'legacy' END
				WHEN NOT (${documentHead}) THEN 'history'
				WHEN i.kind = 'invoice' AND i.publication_snapshot IS DISTINCT FROM o.current_snapshot THEN 'review'
				ELSE 'current' END AS state,
				(i.kind = 'invoice' AND ${documentHead} AND i.publication_snapshot = o.current_snapshot
					AND o.payment_method = 'invoice' AND o.payment_status = 'pending'
					AND o.payment_paid_at IS NULL AND o.status NOT IN ('cancelled', 'refunded')) IS TRUE AS payable,
				i.version_number AS version
			FROM order_selection o JOIN order_invoices i ON i.order_id = o.id WHERE ${availableDocument}
		)
	`;
}

const documentColumns = sql`v.id, v.order_id, v.order_number, v.kind, v.title, v.mime, v.size, v.group_key,
	v.published_at, v.version, v.state, v.payment_status, v.payable, COALESCE(ltrim(v.extension, '.'), '—') AS format`;

export async function listOrderDocuments(
	db: Executor,
	userId: number,
	orderId: number,
) {
	return groupDocuments(
		await rows<DocumentRow>(
			db,
			sql`
		${customerDocuments(userId, sql`o.id = ${orderId}`)}
		SELECT ${documentColumns} FROM versions v
		ORDER BY max(v.published_at) OVER (PARTITION BY v.group_key) DESC NULLS LAST,
			v.group_key, CASE WHEN v.kind = 'legacy' THEN 1 ELSE 0 END, v.publication_sequence DESC
	`,
		),
	);
}

export async function listCustomerDocuments(
	db: Executor,
	userId: number,
	{
		orderNumber,
		type,
		page,
	}: { orderNumber: string; type: DocumentType | null; page: number },
) {
	const numberFilter = orderNumber
		? sql`position(lower(${orderNumber}) in lower(o.order_number)) > 0`
		: sql`true`;
	const typeFilter =
		type === "invoice"
			? sql`kind IN ('invoice', 'legacy')`
			: type
				? sql`kind = ${type}`
				: sql`true`;
	const [result] = await rows<{ documents: DocumentRow[]; total: number }>(
		db,
		sql`
		${customerDocuments(userId, numberFilter)}, groups AS (
			SELECT group_key, max(published_at) AS recent FROM versions WHERE ${typeFilter} GROUP BY group_key
		), selected_groups AS (
			SELECT group_key, recent FROM groups ORDER BY recent DESC NULLS LAST, group_key
			LIMIT ${DOCUMENTS_PAGE_SIZE} OFFSET ${(page - 1) * DOCUMENTS_PAGE_SIZE}
		)
		SELECT (SELECT count(*)::integer FROM groups) AS total, COALESCE((
			SELECT jsonb_agg(document ORDER BY g.recent DESC NULLS LAST, g.group_key, document.legacy, document.sequence)
			FROM selected_groups g JOIN LATERAL (
				SELECT ${documentColumns}, (v.kind = 'legacy') AS legacy, -v.publication_sequence AS sequence
				FROM versions v WHERE v.group_key = g.group_key
			) document ON true
		), '[]'::jsonb) AS documents
	`,
	);
	return {
		groups: groupDocuments(result?.documents ?? []),
		pages: Math.ceil((result?.total ?? 0) / DOCUMENTS_PAGE_SIZE),
	};
}

const privateHeaders = {
	"Cache-Control": "private, no-store",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
	"Cross-Origin-Resource-Policy": "same-origin",
};

export function documentError(status: number) {
	return new Response(null, { status, headers: privateHeaders });
}

export async function customerDocumentResponse(
	db: Executor,
	userId: number,
	orderId: number,
	id: string,
	preview: boolean,
) {
	const [file] = await rows<{
		name: string;
		mime: string;
		content: Buffer;
		digest: string;
		size: number;
	}>(
		db,
		sql`
		SELECT i.name, i.mime, i.content, i.digest, i.size
		FROM orders o JOIN order_invoices i ON i.order_id = o.id
		WHERE o.id = ${orderId} AND i.id = ${id} AND ${belongsToBuyer(userId)} AND ${availableDocument}
	`,
	);
	if (!file) return documentError(404);
	if (
		file.content.length !== file.size ||
		digestFile(file.content) !== file.digest
	)
		return documentError(409);

	const filename = encodeURIComponent(file.name).replace(
		/[!'()*]/g,
		(char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
	);
	const inline = preview && file.mime === "application/pdf";
	return new Response(new Uint8Array(file.content), {
		headers: {
			...privateHeaders,
			"Content-Type": inline ? "application/pdf" : "application/octet-stream",
			"Content-Length": String(file.size),
			"Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${filename}`,
			"Content-Security-Policy":
				"default-src 'none'; script-src 'none'; frame-ancestors 'none'; form-action 'none'",
			"X-Frame-Options": "DENY",
		},
	});
}
