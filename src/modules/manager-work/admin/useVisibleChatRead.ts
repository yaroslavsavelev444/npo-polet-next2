"use client";

import { type RefObject, useEffect, useRef } from "react";
import type { ConsoleApi } from "@/modules/support-chat/admin/console/useConsole";
import { CLIENT_EVENTS } from "@/modules/support-chat/lib/events";
import { acknowledgeManagerWork } from "./actions";
import { useManagerWork } from "./ManagerWorkProvider";

export function useVisibleChatRead({
	feedRef,
	adminId,
	conversationId,
	latestSeq,
	teamReadSeq,
	request,
}: {
	feedRef: RefObject<HTMLDivElement | null>;
	adminId: number;
	conversationId: number;
	latestSeq: number;
	teamReadSeq: number;
	request: ConsoleApi["request"];
}) {
	const refresh = useManagerWork()?.refresh;
	// Панель диалога перемонтируется при выборе другого чата.
	const personal = useRef({ completed: 0, pending: 0 });
	const team = useRef({ completed: 0, pending: 0 });

	// biome-ignore lint/correctness/useExhaustiveDependencies: новый элемент ленты требует повторной проверки после отрисовки
	useEffect(() => {
		const feed = feedRef.current;
		if (!feed) return;
		let frame = 0;
		const check = () => {
			if (document.hidden || !feed.clientHeight) return;
			const viewport = feed.getBoundingClientRect();
			const top = Math.max(0, viewport.top);
			const bottom = Math.min(window.innerHeight, viewport.bottom);
			const messages = Array.from(
				feed.querySelectorAll<HTMLElement>("[data-manager-read-seq]"),
			);
			const visible = messages.findLast((message) => {
				const bounds = message.getBoundingClientRect();
				return (
					Math.min(bounds.bottom, bottom) - Math.max(bounds.top, top) >=
						Math.min(12, bounds.height) && bounds.height > 0
				);
			});
			const seq = Number(visible?.dataset.managerReadSeq ?? 0);

			if (
				seq > Math.max(personal.current.completed, personal.current.pending)
			) {
				personal.current.pending = seq;
				void acknowledgeManagerWork(adminId, "chats", conversationId, seq)
					.then(() => {
						personal.current.completed = Math.max(
							personal.current.completed,
							seq,
						);
						refresh?.();
					})
					.catch(() => {})
					.finally(() => {
						if (personal.current.pending === seq) personal.current.pending = 0;
					});
			}

			// Общая отметка чата нужна покупателю. Личный счётчик от неё не зависит.
			if (
				seq >
				Math.max(teamReadSeq, team.current.completed, team.current.pending)
			) {
				team.current.pending = seq;
				void request(CLIENT_EVENTS.conversationRead, { conversationId, seq })
					.then(() => {
						team.current.completed = Math.max(team.current.completed, seq);
					})
					.catch(() => {})
					.finally(() => {
						if (team.current.pending === seq) team.current.pending = 0;
					});
			}
		};
		const checkAfterPaint = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(check);
		};
		checkAfterPaint();
		const resize = new ResizeObserver(checkAfterPaint);
		resize.observe(feed);
		feed.addEventListener("scroll", checkAfterPaint, { passive: true });
		document.addEventListener("visibilitychange", checkAfterPaint);
		window.addEventListener("online", checkAfterPaint);
		const retry = window.setInterval(checkAfterPaint, 15_000);
		return () => {
			cancelAnimationFrame(frame);
			resize.disconnect();
			feed.removeEventListener("scroll", checkAfterPaint);
			document.removeEventListener("visibilitychange", checkAfterPaint);
			window.removeEventListener("online", checkAfterPaint);
			window.clearInterval(retry);
		};
	}, [
		adminId,
		conversationId,
		feedRef,
		latestSeq,
		refresh,
		request,
		teamReadSeq,
	]);
}
