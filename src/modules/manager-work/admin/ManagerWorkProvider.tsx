"use client";

import { useAuth } from "@payloadcms/ui";
import { usePathname } from "next/navigation";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useState,
} from "react";
import type { WorkSection } from "../sections";
import { loadManagerWork } from "./actions";

type VisibleRows = { section: WorkSection; ids: number[] };
type Snapshot = NonNullable<Awaited<ReturnType<typeof loadManagerWork>>> & {
	visible: VisibleRows | null;
};

const WorkContext = createContext<{
	counts?: Snapshot["counts"];
	unread?: Set<number>;
	section?: WorkSection;
	refresh: () => void;
	registerRows: (rows: VisibleRows) => () => void;
} | null>(null);

export function ManagerWorkProvider({ children }: { children: ReactNode }) {
	const { user, token } = useAuth();
	const adminId = user?.collection === "admins" ? Number(user.id) : null;
	const pathname = usePathname();
	const [visible, setVisible] = useState<VisibleRows | null>(null);
	const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
	const [pausedSession, setPausedSession] = useState<{
		adminId: number;
		token: string | undefined;
	} | null>(null);
	const pollingPaused =
		pausedSession?.adminId === adminId && pausedSession.token === token;
	const [revision, setRevision] = useState(0);
	const refresh = useCallback(() => setRevision((value) => value + 1), []);
	const registerRows = useCallback((rows: VisibleRows) => {
		setVisible(rows);
		return () => setVisible((current) => (current === rows ? null : current));
	}, []);

	// Запросы фоновых вкладок приостанавливаются. При ошибке сохраняется
	// последний подтверждённый счётчик, а результаты старого запроса игнорируются.
	// biome-ignore lint/correctness/useExhaustiveDependencies: маршрут и ревизия запускают повторную сверку
	useEffect(() => {
		if (!adminId || pollingPaused) return;
		let disposed = false;
		let inFlight = false;
		const load = async () => {
			if (document.hidden || inFlight) return;
			inFlight = true;
			try {
				const result = await loadManagerWork(visible);
				if (disposed) return;
				if (!result) {
					setPausedSession({ adminId, token });
					return;
				}
				if (result.adminId === adminId) {
					setSnapshot({ ...result, visible });
				}
			} catch {
				// Следующий опрос или возвращение во вкладку повторит запрос.
			} finally {
				inFlight = false;
			}
		};
		void load();
		const interval = window.setInterval(load, 20_000);
		document.addEventListener("visibilitychange", load);
		window.addEventListener("online", load);
		window.addEventListener("focus", load);
		return () => {
			disposed = true;
			window.clearInterval(interval);
			document.removeEventListener("visibilitychange", load);
			window.removeEventListener("online", load);
			window.removeEventListener("focus", load);
		};
	}, [adminId, token, pollingPaused, visible, pathname, revision]);

	const current = snapshot?.adminId === adminId ? snapshot : null;
	return (
		<WorkContext.Provider
			value={{
				counts: current?.counts,
				unread:
					current?.visible === visible ? new Set(current?.unread) : undefined,
				section: current?.visible?.section,
				refresh,
				registerRows,
			}}
		>
			{children}
		</WorkContext.Provider>
	);
}

export function useManagerWork() {
	return useContext(WorkContext);
}

export function useManagerWorkRows(section: WorkSection | null, ids: number[]) {
	const registerRows = useManagerWork()?.registerRows;
	const key = ids.join(",");
	useEffect(() => {
		if (section && registerRows) {
			return registerRows({
				section,
				ids: key ? key.split(",").map(Number) : [],
			});
		}
	}, [key, registerRows, section]);
}

export function useUnreadRows(section: WorkSection | null) {
	const work = useManagerWork();
	return work?.section === section ? work.unread : undefined;
}
