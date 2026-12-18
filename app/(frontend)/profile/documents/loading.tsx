import { LoaderCircle } from "lucide-react";
import styles from "@/modules/order-documents/components/Documents.module.css";
import { DocumentsLayout } from "@/modules/order-documents/components/DocumentsLayout";

export default function LoadingDocuments() {
	return (
		<DocumentsLayout>
			<div className={styles.message} role="status">
				<LoaderCircle
					className="motion-safe:animate-spin"
					size={32}
					aria-hidden
				/>
				<p>Загружаем документы…</p>
			</div>
		</DocumentsLayout>
	);
}
