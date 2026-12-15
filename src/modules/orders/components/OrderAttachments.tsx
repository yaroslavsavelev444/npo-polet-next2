import { FileText } from "lucide-react";
import { DocumentList } from "@/modules/order-documents/components/DocumentList";
import type { CustomerDocumentGroup } from "@/modules/order-documents/types";
import styles from "./Orders.module.css";

export function OrderAttachments({
	documents,
	target,
}: {
	documents: CustomerDocumentGroup[];
	target?: string;
}) {
	return (
		<section className={styles.block}>
			<div className={styles.blockHead}>
				<h3 className={styles.blockTitle}>
					<FileText size={13} aria-hidden /> Документы
				</h3>
			</div>
			<DocumentList groups={documents} target={target} />
		</section>
	);
}
