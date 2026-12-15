"use client";

import { FileDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import {
	canPrepareCalculation,
	downloadCartCalculation,
} from "../pdf/download";
import { useCartPanel } from "../store/cart-panel.store";
import type { CartView } from "../types";
import styles from "./Cart.module.css";

export function CartCalculationAction({
	view,
	checkingOut,
}: {
	view: CartView;
	checkingOut: boolean;
}) {
	const busy = useCartPanel((state) => state.isPreparingCalculation);
	const canPrepare = useCartPanel(canPrepareCalculation);
	const userId = useCartPanel((state) => state.userId);
	const hintId = useId();
	const active = useRef<AbortController | null>(null);
	const [feedback, setFeedback] = useState<{
		message: string;
		error: boolean;
		userId: string | null;
	} | null>(null);

	useEffect(() => () => active.current?.abort(), []);

	const invalid = !view.validation.isValid;
	const hint = invalid
		? "Исправьте количество в отмеченных позициях."
		: view.unavailable.length
			? "В PDF войдут только доступные позиции."
			: null;

	const start = async () => {
		if (active.current || busy) return;
		const flight = new AbortController();
		active.current = flight;
		setFeedback(null);

		try {
			const result = await downloadCartCalculation(view, flight.signal);
			if (flight.signal.aborted || useCartPanel.getState().userId !== userId)
				return;
			if (!result.ok) {
				setFeedback({ error: true, message: result.message, userId });
				return;
			}

			const url = URL.createObjectURL(result.blob);
			const link = document.createElement("a");
			link.href = url;
			link.download = result.filename;
			link.className = "ym-disable-tracklink";
			document.body.append(link);
			try {
				link.click();
			} finally {
				link.remove();
				window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
			}
			setFeedback({
				error: false,
				message:
					"PDF готов. Если документ открылся, сохраните его из меню браузера.",
				userId,
			});
		} catch {
			if (!flight.signal.aborted)
				setFeedback({
					userId,
					error: true,
					message: "Браузер не открыл загрузку. Попробуйте ещё раз.",
				});
		} finally {
			active.current = null;
		}
	};

	if (view.items.length === 0) return null;
	const message = feedback?.userId === userId ? feedback : null;

	return (
		<div className={styles.calculation}>
			<button
				type="button"
				className={styles.calculationButton}
				disabled={invalid || !canPrepare || busy || checkingOut}
				aria-describedby={hint ? hintId : undefined}
				onClick={() => void start()}
			>
				<FileDown aria-hidden size={16} />
				{busy ? "Готовим PDF…" : "Скачать расчёт"}
				{!busy && <span className={styles.calculationFormat}>PDF</span>}
			</button>
			{hint && (
				<p id={hintId} className={styles.calculationNote}>
					{hint}
				</p>
			)}
			<div role="status" aria-live="polite" className={styles.calculationNote}>
				{busy && <span className="sr-only">Готовим PDF…</span>}
				{!busy && message && (
					<p className={message.error ? styles.calculationError : undefined}>
						{message.message}
					</p>
				)}
			</div>
		</div>
	);
}
