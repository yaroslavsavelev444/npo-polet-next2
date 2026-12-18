"use client";

import { FileWarning, RotateCw } from "lucide-react";
import styles from "@/modules/order-documents/components/Documents.module.css";
import { DocumentsLayout } from "@/modules/order-documents/components/DocumentsLayout";

export default function DocumentsError({ reset }: { reset: () => void }) {
	return (
		<DocumentsLayout>
			<div className={styles.message} role="alert">
				<FileWarning size={36} aria-hidden />
				<h2>Документы не загрузились</h2>
				<button type="button" className={styles.primary} onClick={reset}>
					<RotateCw size={16} aria-hidden /> Повторить
				</button>
			</div>
		</DocumentsLayout>
	);
}
