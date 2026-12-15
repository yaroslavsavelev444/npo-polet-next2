import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs/Breadcrumbs";
import { getCurrentUser } from "@/modules/auth/lib/getCurrentUser";
import { DocumentList } from "@/modules/order-documents/components/DocumentList";
import { DocumentSession } from "@/modules/order-documents/components/DocumentSession";
import styles from "@/modules/order-documents/components/Documents.module.css";
import { listCustomerDocuments } from "@/modules/order-documents/server/customer";
import {
	DOCUMENT_TYPES,
	type DocumentType,
} from "@/modules/order-documents/types";
import { drizzleOf } from "@/modules/support-chat/server/db";
import { getPayloadInstance } from "@/payload/services/getPayload";
import { PageContainer } from "@/shared/components/PageContainer";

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

	return (
		<DocumentSession userId={user.id}>
			<PageContainer>
				<main className={styles.page}>
					<Breadcrumbs
						items={[
							{ title: "Главная", href: "/" },
							{ title: "Личный кабинет", href: "/profile" },
							{ title: "Мои документы" },
						]}
					/>
					<h1 className="u-display">Мои документы</h1>
					<form
						action="/profile/documents"
						method="get"
						className={styles.filters}
					>
						<label>
							Номер заказа
							<input
								type="search"
								name="order"
								defaultValue={orderNumber}
								maxLength={80}
								autoComplete="off"
							/>
						</label>
						<label>
							Тип документа
							<select name="type" defaultValue={type ?? ""}>
								<option value="">Все документы</option>
								{Object.entries(DOCUMENT_TYPES).map(([key, title]) => (
									<option key={key} value={key}>
										{title}
									</option>
								))}
							</select>
						</label>
						<button className={styles.download} type="submit">
							Найти
						</button>
						{(orderNumber || type) && (
							<Link
								href="/profile/documents"
								prefetch={false}
								className={styles.secondary}
							>
								Сбросить
							</Link>
						)}
					</form>

					{groups.length ? (
						<DocumentList groups={groups} showOrder />
					) : (
						<p role="status">
							{orderNumber || type
								? "По этим условиям документы не найдены."
								: "В ваших заказах пока нет опубликованных документов."}
						</p>
					)}

					{pages > 1 && (
						<nav aria-label="Страницы документов" className={styles.pagination}>
							{page > 1 && (
								<Link
									prefetch={false}
									href={href(page - 1)}
									className={`${styles.secondary} ym-disable-tracklink`}
								>
									Назад
								</Link>
							)}
							<span>
								Страница {page} из {pages}
							</span>
							{page < pages && (
								<Link
									prefetch={false}
									href={href(page + 1)}
									className={`${styles.secondary} ym-disable-tracklink`}
								>
									Дальше
								</Link>
							)}
						</nav>
					)}
				</main>
			</PageContainer>
		</DocumentSession>
	);
}
