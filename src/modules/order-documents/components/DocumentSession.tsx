"use client";

import { type ReactNode, useEffect, useRef } from "react";

export function DocumentSession({
	userId,
	children,
}: {
	userId: number;
	children: ReactNode;
}) {
	const boundary = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const content = boundary.current;
		if (!content) return;
		let pending: AbortController | undefined;
		const hide = () => {
			pending?.abort();
			content.style.visibility = "hidden";
		};
		const verify = () => {
			hide();
			const check = new AbortController();
			pending = check;
			void fetch("/api/auth/session-status", {
				cache: "no-store",
				signal: check.signal,
			})
				.then(async (response) =>
					response.ok
						? (response.json() as Promise<{ user: { id: string } }>)
						: null,
				)
				.then((status) => {
					if (check.signal.aborted) return;
					if (status?.user.id === String(userId))
						content.style.removeProperty("visibility");
					else window.location.reload();
				})
				.catch(() => {
					if (!check.signal.aborted) window.location.reload();
				});
		};
		const visibility = () => (document.hidden ? hide() : verify());
		const restored = (event: PageTransitionEvent) => {
			if (event.persisted && !document.hidden) verify();
		};

		document.addEventListener("visibilitychange", visibility);
		window.addEventListener("pagehide", hide);
		window.addEventListener("pageshow", restored);
		window.addEventListener("focus", verify);
		if (document.hidden) hide();
		return () => {
			pending?.abort();
			content.style.removeProperty("visibility");
			document.removeEventListener("visibilitychange", visibility);
			window.removeEventListener("pagehide", hide);
			window.removeEventListener("pageshow", restored);
			window.removeEventListener("focus", verify);
		};
	}, [userId]);

	return (
		<div ref={boundary} style={{ display: "contents" }}>
			{children}
		</div>
	);
}
