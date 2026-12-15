"use client";

import styles from "@/modules/order-documents/components/Documents.module.css";
import { PageContainer } from "@/shared/components/PageContainer";

export default function DocumentsError({ reset }: { reset: () => void }) {
	return (
		<PageContainer>
			<section className={styles.page} aria-label="Мои документы">
				<h1 className="u-display">Мои документы</h1>
				<p role="alert">Документы не загрузились. Повторите попытку.</p>
				<button type="button" className={styles.download} onClick={reset}>
					Повторить
				</button>
			</section>
		</PageContainer>
	);
}
