"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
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
}: {
	orderId: number;
	orderNumber: string;
	documentId: string;
	description: string;
}) {
	const available = useSyncExternalStore(
		subscribeChatAvailable,
		isChatAvailable,
		() => false,
	);
	const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");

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
				Запросить исправление
			</button>
		);

	return (
		<>
			<Link className={styles.secondary} href="/contacts">
				Связаться для исправления
			</Link>
			<button
				className={styles.secondary}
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
				Скопировать номер заказа
			</button>
			{copy !== "idle" && (
				<span role="status" className={styles.meta}>
					{copy === "copied"
						? "Номер скопирован"
						: `Выделите и скопируйте номер: ${orderNumber}`}
				</span>
			)}
		</>
	);
}
