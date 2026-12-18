"use client";

import { Check, Copy, MessageSquareText } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
	isChatAvailable,
	openSupportChat,
	subscribeChatAvailable,
} from "@/modules/support-chat/widget/open-chat";
import styles from "./Documents.module.css";

export function DocumentCorrection({
	orderId,
	orderNumber,
	documentId,
	description,
	showOrder,
}: {
	orderId: number;
	orderNumber: string;
	documentId: string;
	description: string;
	showOrder: boolean;
}) {
	const available = useSyncExternalStore(
		subscribeChatAvailable,
		isChatAvailable,
		() => false,
	);

	if (available)
		return (
			<button
				className={styles.secondary}
				type="button"
				onClick={() => {
					openSupportChat({
						topic: "order",
						context: {
							type: "order",
							id: orderId,
							title: `Заказ №${orderNumber}`,
							url: `/orders/${encodeURIComponent(orderNumber)}?document=${documentId}#document-${documentId}`,
						},
						draftText: `Здравствуйте! Прошу уточнить и исправить документ «${description}» по заказу №${orderNumber}.\n\nЧто нужно исправить: `,
					});
				}}
			>
				{showOrder && <MessageSquareText size={15} aria-hidden />} Запросить
				исправление
			</button>
		);

	return (
		<>
			<Link className={styles.secondary} href="/contacts">
				{showOrder && <MessageSquareText size={15} aria-hidden />} Связаться для
				исправления
			</Link>
			{!showOrder && <CopyOrderNumber orderNumber={orderNumber} />}
		</>
	);
}

export function CopyOrderNumber({
	orderNumber,
	compact = false,
}: {
	orderNumber: string;
	compact?: boolean;
}) {
	const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
	useEffect(() => {
		if (copy !== "copied") return;
		const timer = window.setTimeout(() => setCopy("idle"), 2500);
		return () => window.clearTimeout(timer);
	}, [copy]);
	const Icon = copy === "copied" ? Check : Copy;
	return (
		<>
			<button
				className={compact ? styles.copy : styles.secondary}
				title="Скопировать номер заказа"
				type="button"
				onClick={async () => {
					try {
						await navigator.clipboard.writeText(orderNumber);
						setCopy("copied");
					} catch {
						setCopy("failed");
					}
				}}
			>
				{compact && <Icon size={15} aria-hidden />}
				<span className={compact ? "sr-only" : undefined}>
					Скопировать номер заказа
				</span>
			</button>
			{copy !== "idle" && (
				<span
					role="status"
					className={compact && copy === "copied" ? "sr-only" : styles.meta}
				>
					{copy === "copied"
						? "Номер скопирован"
						: `Выделите и скопируйте номер: ${orderNumber}`}
				</span>
			)}
		</>
	);
}
