"use client";

import {
	DefaultCell,
	useAuth,
	useDocumentInfo,
	useListQuery,
} from "@payloadcms/ui";
import { usePathname, useSearchParams } from "next/navigation";
import type { DefaultCellComponentProps } from "payload";
import { useEffect } from "react";
import { isWorkCollection, workRecordId, workSections } from "../sections";
import { acknowledgeManagerWork } from "./actions";
import {
	useManagerWork,
	useManagerWorkRows,
	useUnreadRows,
} from "./ManagerWorkProvider";
import styles from "./manager-work.module.css";

export function WorkListControls() {
	const { collectionSlug, data } = useListQuery();
	const pathname = usePathname();
	const search = useSearchParams();
	const section =
		isWorkCollection(collectionSlug) &&
		pathname === workSections[collectionSlug].path
			? collectionSlug
			: null;
	const ids = (data?.docs ?? [])
		.map((doc) => workRecordId(doc.id))
		.filter((id) => id !== null);
	useManagerWorkRows(section, ids);

	if (!section) return null;
	const unread = search.get("unread") === "1";
	const params = new URLSearchParams(search);
	params.delete("page");
	params.delete("unread");
	const allHref = params.size ? `${pathname}?${params}` : pathname;
	params.set("unread", "1");
	const unreadHref = `${pathname}?${params}`;
	return (
		<div className={styles.filters}>
			{/* Полный переход сохраняет фильтр, пока Payload инициализирует запрос списка. */}
			<a
				className={styles.filter}
				href={allHref}
				aria-current={unread ? undefined : "true"}
			>
				Все записи
			</a>
			<a
				className={styles.filter}
				href={unreadHref}
				aria-current={unread ? "true" : undefined}
			>
				Непрочитанные
			</a>
		</div>
	);
}

export function WorkTitleCell(props: DefaultCellComponentProps) {
	const section = isWorkCollection(props.collectionSlug)
		? props.collectionSlug
		: null;
	const unread = useUnreadRows(section);
	const id = workRecordId(props.rowData.id);
	return (
		<span className={styles.cell}>
			{section && id && unread?.has(id) ? (
				<span className={styles.dot} role="img" aria-label="Непрочитано" />
			) : null}
			<DefaultCell {...props} />
		</span>
	);
}

export function WorkDocumentRead() {
	const { collectionSlug, id: rawId, data, isInitializing } = useDocumentInfo();
	const { user } = useAuth();
	const managerId = user?.collection === "admins" ? Number(user.id) : null;
	const pathname = usePathname();
	const refresh = useManagerWork()?.refresh;
	const id = workRecordId(rawId);
	const loadedId = workRecordId(data?.id);
	useEffect(() => {
		if (
			!managerId ||
			!isWorkCollection(collectionSlug) ||
			!id ||
			loadedId !== id ||
			isInitializing ||
			pathname !== `${workSections[collectionSlug].path}/${id}`
		)
			return;
		let disposed = false;
		let state: "pending" | "running" | "done" = "pending";
		const mark = async () => {
			if (disposed || document.hidden || state !== "pending") return;
			state = "running";
			try {
				await acknowledgeManagerWork(managerId, collectionSlug, id);
				state = "done";
				refresh?.();
			} catch {
				state = "pending";
			}
		};
		void mark();
		const interval = window.setInterval(mark, 15_000);
		document.addEventListener("visibilitychange", mark);
		window.addEventListener("online", mark);
		return () => {
			disposed = true;
			window.clearInterval(interval);
			document.removeEventListener("visibilitychange", mark);
			window.removeEventListener("online", mark);
		};
	}, [
		collectionSlug,
		id,
		loadedId,
		isInitializing,
		managerId,
		pathname,
		refresh,
	]);
	return null;
}
