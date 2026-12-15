import { readGuestCart, subscribeToGuestCart } from "../lib/guest-cart-storage";
import {
	applyConfirmedCartView,
	useCartPanel,
} from "../store/cart-panel.store";
import type { CartView } from "../types";
import { cartSnapshot, guestCartSnapshot, hashCartSnapshot } from "./snapshot";

const checkMessage =
	"Корзина изменилась во время подготовки PDF. Проверьте её и попробуйте ещё раз.";
const sessionMessage =
	"Сессия изменилась. Обновите страницу и проверьте корзину.";

type DownloadResult =
	| { ok: true; blob: Blob; filename: string }
	| { ok: false; message: string };

export function canPrepareCalculation(
	state: ReturnType<typeof useCartPanel.getState>,
) {
	return (
		state.status === "ready" &&
		!state.isMutating &&
		state.queuedOperations === 0
	);
}

async function currentSession(signal: AbortSignal) {
	const session = await fetch("/api/auth/session-status", {
		cache: "no-store",
		signal,
	});
	if (session.status === 401) return null;
	if (!session.ok) throw new Error("session check");
	const result = (await session.json()) as { user?: { id?: string } };
	if (!result.user?.id) throw new Error("session response");
	return result.user.id;
}

export async function downloadCartCalculation(
	visible: CartView,
	lifetime: AbortSignal,
): Promise<DownloadResult> {
	const initial = useCartPanel.getState();
	if (
		initial.isPreparingCalculation ||
		!canPrepareCalculation(initial) ||
		!initial.view
	)
		return { ok: false, message: "Дождитесь обновления корзины." };

	const userId = initial.userId;
	const snapshot = cartSnapshot(visible, userId);
	if (snapshot !== cartSnapshot(initial.view, userId))
		return { ok: false, message: checkMessage };
	const entries = userId === null ? readGuestCart() : [];
	const guestSnapshot = guestCartSnapshot(entries);
	const controller = new AbortController();
	const cancel = () => controller.abort();
	lifetime.addEventListener("abort", cancel, { once: true });
	const stopStore = useCartPanel.subscribe((state) => {
		if (
			state.userId !== userId ||
			state.isMutating ||
			!state.view ||
			(state.view !== initial.view &&
				cartSnapshot(state.view, userId) !== snapshot)
		)
			cancel();
	});
	const stopGuest =
		userId === null
			? subscribeToGuestCart((updated) => {
					if (guestCartSnapshot(updated) !== guestSnapshot) cancel();
				})
			: undefined;
	const signal = controller.signal;

	const stillCurrent = () => {
		const state = useCartPanel.getState();
		return (
			!signal.aborted &&
			!lifetime.aborted &&
			state.userId === userId &&
			canPrepareCalculation(state) &&
			state.view !== null &&
			cartSnapshot(state.view, userId) === snapshot &&
			(userId !== null || guestCartSnapshot(readGuestCart()) === guestSnapshot)
		);
	};

	useCartPanel.setState({ isPreparingCalculation: true });
	try {
		const hash = await hashCartSnapshot(snapshot);
		if (!stillCurrent()) return { ok: false, message: checkMessage };
		const response = await fetch("/api/cart/calculation", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				snapshot: hash,
				mode: userId ? "account" : "guest",
				entries,
			}),
			cache: "no-store",
			signal,
		});
		if (!response.ok) {
			const failure = (await response.json()) as {
				message?: string;
				code?: string;
				view?: CartView;
			};
			if (failure.code === "changed" && failure.view) {
				if ((await currentSession(signal)) !== userId)
					return { ok: false, message: sessionMessage };
				if (!stillCurrent()) return { ok: false, message: checkMessage };
				stopStore();
				applyConfirmedCartView(failure.view);
			}
			return {
				ok: false,
				message:
					failure.message ?? "Не удалось сформировать PDF. Попробуйте ещё раз.",
			};
		}

		const filename =
			/^attachment; filename="(npo-polet-cart-\d{4}-\d{2}-\d{2}-\d{4}\.pdf)"$/.exec(
				response.headers.get("Content-Disposition") ?? "",
			)?.[1];
		const blob = await response.blob();
		if (!filename || blob.type !== "application/pdf" || blob.size === 0)
			return {
				ok: false,
				message: "Сервер не вернул PDF. Попробуйте ещё раз.",
			};
		if ((await currentSession(signal)) !== userId)
			return { ok: false, message: sessionMessage };
		if (!stillCurrent()) return { ok: false, message: checkMessage };

		return { ok: true, blob, filename };
	} catch {
		return {
			ok: false,
			message: signal.aborted
				? checkMessage
				: "Не удалось получить PDF. Проверьте соединение и попробуйте ещё раз.",
		};
	} finally {
		stopStore();
		stopGuest?.();
		lifetime.removeEventListener("abort", cancel);
		useCartPanel.setState({ isPreparingCalculation: false });
	}
}
