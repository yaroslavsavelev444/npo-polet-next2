import {
	ArrowLeft,
	ArrowRight,
	ChevronDown,
	Files,
	FolderOpen,
	Search,
	SearchX,
	X,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/modules/auth/lib/getCurrentUser";
import { DocumentList } from "@/modules/order-documents/components/DocumentList";
import { DocumentSession } from "@/modules/order-documents/components/DocumentSession";
import styles from "@/modules/order-documents/components/Documents.module.css";
import { DocumentsLayout } from "@/modules/order-documents/components/DocumentsLayout";
import { listCustomerDocuments } from "@/modules/order-documents/server/customer";
import {
	DOCUMENT_TYPES,
	type DocumentType,
} from "@/modules/order-documents/types";
import { drizzleOf } from "@/modules/support-chat/server/db";
import { getPayloadInstance } from "@/payload/services/getPayload";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
	title: "Мои документы",
	robots: { index: false, follow: false },
};

type Query = Record<string, string | string[] | undefined>;

export default async function DocumentsPage({
	searchParams,
}: {
	searchParams: Promise<Query>;
}) {
	const user = await getCurrentUser();
	if (!user) redirect("/auth/login?from=%2Fprofile%2Fdocuments");

	const query = await searchParams;
	const orderNumber =
		typeof query.order === "string" ? query.order.trim().slice(0, 80) : "";
	const type =
		typeof query.type === "string" && Object.hasOwn(DOCUMENT_TYPES, query.type)
			? (query.type as DocumentType)
			: null;
	const page =
		typeof query.page === "string" && /^\d{1,8}$/.test(query.page)
			? Math.max(1, Number(query.page))
			: 1;
	const href = (nextPage: number) => {
		const params = new URLSearchParams();
		if (orderNumber) params.set("order", orderNumber);
		if (type) params.set("type", type);
		if (nextPage > 1) params.set("page", String(nextPage));
		const suffix = params.toString();
		return suffix ? `/profile/documents?${suffix}` : "/profile/documents";
	};
	const { groups, pages } = await listCustomerDocuments(
		drizzleOf(await getPayloadInstance()),
		user.id,
		{ orderNumber, type, page },
	).catch(() => {
		throw new Error("Не удалось получить документы покупателя.");
	});
	if (page > Math.max(1, pages)) redirect(href(pages));

	const filtered = Boolean(orderNumber || type);

	return (
		<DocumentSession userId={user.id}>
			<DocumentsLayout>
				<form
					action="/profile/documents"
					method="get"
					className={styles.filters}
					key={href(1)}
				>
					<label className={styles.search}>
						<span className="sr-only">Номер заказа</span>
						<Search size={19} aria-hidden />
						<input
							type="search"
							name="order"
							placeholder="Номер заказа"
							defaultValue={orderNumber}
							maxLength={80}
							autoComplete="off"
						/>
					</label>
					<label className={styles.select}>
						<span className="sr-only">Тип документа</span>
						<Files size={18} aria-hidden />
						<select name="type" defaultValue={type ?? ""}>
							<option value="">Все документы</option>
							{Object.entries(DOCUMENT_TYPES).map(([key, title]) => (
								<option key={key} value={key}>
									{title}
								</option>
							))}
						</select>
						<ChevronDown size={16} aria-hidden />
					</label>
					<button className={styles.primary} type="submit">
						Найти <ArrowRight size={17} aria-hidden />
					</button>
					{filtered && (
						<Link
							href="/profile/documents"
							prefetch={false}
							className={styles.reset}
						>
							<X size={16} aria-hidden /> Сбросить
						</Link>
					)}
				</form>

				{groups.length ? (
					<DocumentList groups={groups} showOrder />
				) : (
					<div className={styles.message} role="status">
						{filtered ? (
							<SearchX size={36} aria-hidden />
						) : (
							<FolderOpen size={36} aria-hidden />
						)}
						<h2>
							{filtered
								? "По этим условиям документы не найдены."
								: "Документов пока нет"}
						</h2>
						<p>
							{filtered
								? "Проверьте номер заказа или выберите другой тип документа."
								: "Здесь появятся счета, акты и накладные, когда менеджер опубликует их в вашем кабинете."}
						</p>
						<Link
							href={filtered ? "/profile/documents" : "/orders"}
							prefetch={false}
							className={styles.orders}
						>
							{filtered ? "Показать все документы" : "Перейти к заказам"}{" "}
							<ArrowRight size={17} aria-hidden />
						</Link>
					</div>
				)}

				{pages > 1 && (
					<nav aria-label="Страницы документов" className={styles.pagination}>
						{page > 1 && (
							<Link
								prefetch={false}
								href={href(page - 1)}
								className={`${styles.reset} ym-disable-tracklink`}
							>
								<ArrowLeft size={16} aria-hidden /> Назад
							</Link>
						)}
						<span>
							Страница {page} из {pages}
						</span>
						{page < pages && (
							<Link
								prefetch={false}
								href={href(page + 1)}
								className={`${styles.reset} ym-disable-tracklink`}
							>
								Дальше <ArrowRight size={16} aria-hidden />
							</Link>
						)}
					</nav>
				)}
			</DocumentsLayout>
		</DocumentSession>
	);
}
