import { sql } from "@payloadcms/db-postgres";
import {
	type Executor,
	intArray,
	query,
	type SQL,
} from "../../support-chat/server/db.ts";
import {
	isWorkSection,
	type WorkCollection,
	type WorkSection,
	workSectionKeys,
} from "../sections.ts";

const recordTables: Record<WorkCollection, string> = {
	orders: "orders",
	"contact-requests": "contact_requests",
	feedbacks: "feedbacks",
};

const rollout = sql`(SELECT started_at FROM manager_work_rollout WHERE singleton)`;

// Общая очередь и назначенные менеджеру активные диалоги. Используется
// одинаково в меню и в фильтре консоли, чтобы счётчик совпадал со списком.
export function unreadChatFilter(adminId: number): SQL {
	return sql`
		c.status = 'open'
		AND (c.assignee_id IS NULL OR c.assignee_id = ${adminId})
		AND (c.snoozed_until IS NULL OR c.snoozed_until <= now())
		AND EXISTS (
			SELECT 1
			FROM support_messages m
			WHERE m.conversation_id = c.id
				AND m.author_type = 'customer'
				AND m.kind = 'text'
				AND m.deleted_at IS NULL
				AND m.created_at >= ${rollout}
				AND m.seq > COALESCE((
					SELECT r.sequence
					FROM manager_work_reads r
					WHERE r.admin_id = ${adminId}
						AND r.kind = 'chats'
						AND r.record_id = c.id
				), 0)
		)
	`;
}

function unreadSource(adminId: number, section: WorkSection): SQL {
	if (section === "chats") {
		return sql`FROM support_conversations c WHERE ${unreadChatFilter(adminId)}`;
	}
	return sql`
		FROM ${sql.identifier(recordTables[section])} c
		WHERE c.created_at >= ${rollout}
			AND NOT EXISTS (
				SELECT 1 FROM manager_work_reads r
				WHERE r.admin_id = ${adminId}
					AND r.kind = ${section}
					AND r.record_id = c.id
			)
	`;
}

export async function getWorkOverview(
	db: Executor,
	adminId: number,
	visible: { section: WorkSection; ids: number[] } | null,
) {
	const queries = workSectionKeys.map((section) => {
		const ids =
			visible?.section === section && visible.ids.length
				? sql`array_agg(c.id) FILTER (WHERE c.id = ANY(${intArray(visible.ids)}))`
				: sql`NULL::int[]`;
		return sql`
			SELECT ${section}::text AS section, count(*)::int AS total, ${ids} AS unread
			${unreadSource(adminId, section)}
		`;
	});

	const counts: Record<WorkSection, number> = {
		orders: 0,
		chats: 0,
		"contact-requests": 0,
		feedbacks: 0,
	};
	let unread: number[] = [];
	for (const row of await query(db, sql.join(queries, sql` UNION ALL `))) {
		if (!isWorkSection(row.section)) continue;
		counts[row.section] = Number(row.total);
		if (row.section === visible?.section && Array.isArray(row.unread)) {
			unread = row.unread.map(Number);
		}
	}
	return { counts, unread };
}

export async function getUnreadIds(
	db: Executor,
	adminId: number,
	section: WorkSection,
	ids?: number[],
): Promise<number[]> {
	if (ids?.length === 0) return [];
	const filter = ids ? sql`AND c.id = ANY(${intArray(ids)})` : sql``;
	const rows = await query(
		db,
		sql`SELECT c.id ${unreadSource(adminId, section)} ${filter}`,
	);
	return rows.map((row) => Number(row.id));
}

export async function markWorkRead(
	db: Executor,
	adminId: number,
	section: WorkSection,
	id: number,
	sequence: number,
): Promise<void> {
	const source =
		section === "chats"
			? sql`
			SELECT ${adminId}, 'chats', m.conversation_id, m.seq
			FROM support_messages m
			WHERE m.conversation_id = ${id} AND m.seq = ${sequence}
				AND m.author_type = 'customer' AND m.kind = 'text'
				AND m.deleted_at IS NULL
				AND m.created_at >= ${rollout}
		`
			: sql`
			SELECT ${adminId}, ${section}, c.id, 1
			FROM ${sql.identifier(recordTables[section])} c
			WHERE c.id = ${id} AND c.created_at >= ${rollout}
		`;
	await db.execute(sql`
		INSERT INTO manager_work_reads (admin_id, kind, record_id, sequence)
		${source}
		ON CONFLICT (admin_id, kind, record_id) DO UPDATE
		SET sequence = EXCLUDED.sequence
		WHERE manager_work_reads.sequence < EXCLUDED.sequence
	`);
}
