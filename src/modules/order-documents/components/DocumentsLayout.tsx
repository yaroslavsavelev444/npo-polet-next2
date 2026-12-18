import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Breadcrumbs } from "@/components/Breadcrumbs/Breadcrumbs";
import { PageContainer } from "@/shared/components/PageContainer";
import styles from "./Documents.module.css";

function DocumentStack() {
	return (
		<svg
			className={styles.stack}
			viewBox="0 0 400 240"
			fill="none"
			aria-hidden="true"
		>
			<g stroke="currentColor" opacity=".26">
				<path
					d="M0 94 280 234M54 12 400 185M0 161 322 0M75 240 400 77"
					strokeDasharray="4 5"
				/>
				<path d="M82 85v65m232-65v65M182 135v65" strokeDasharray="3 4" />
				<path d="M41 117h12m-6-6v12m297-9h12m-6-6v12M176 218h12m-6-6v12M330 39h12m-6-6v12" />
			</g>
			<g strokeLinejoin="round" strokeWidth="1.5">
				<path
					d="m82 150 132-66 100 50-132 66z"
					stroke="currentColor"
					fill="var(--surface)"
					opacity=".42"
				/>
				<path
					d="m82 125 132-66 100 50-132 66z"
					stroke="var(--primary)"
					fill="var(--primary)"
					fillOpacity=".85"
				/>
				<path
					d="m82 97 132-66 100 50-132 66z"
					fill="var(--surface)"
					stroke="currentColor"
				/>
			</g>
			<g transform="matrix(1 .5 -1 .5 214 31)">
				<path fill="var(--primary)" d="M12 14h30v10H12z" />
				<path
					stroke="currentColor"
					strokeWidth="2"
					opacity=".65"
					d="M68 16h20m-20 6h20M12 38h76M12 51h76M12 60h76M12 69h54M12 83h76v23H12zm0 11h76m-20-11v23"
				/>
				<circle
					cx="74"
					cy="106"
					r="13"
					stroke="var(--primary)"
					strokeWidth="2"
				/>
				<path d="m67 106 5 5 9-10" stroke="var(--primary)" strokeWidth="3" />
			</g>
		</svg>
	);
}

export function DocumentsLayout({ children }: { children: ReactNode }) {
	return (
		<main className={`full-bleed ${styles.page}`}>
			<header className={styles.hero}>
				<PageContainer className={styles.heroInner}>
					<Breadcrumbs
						items={[
							{ title: "Главная", href: "/" },
							{ title: "Личный кабинет", href: "/profile" },
							{ title: "Мои документы" },
						]}
					/>
					<h1 className={`u-display ${styles.heading}`}>Мои документы</h1>
					<Link href="/orders" prefetch={false} className={styles.orders}>
						Мои заказы <ArrowUpRight size={17} aria-hidden />
					</Link>
					<DocumentStack />
				</PageContainer>
			</header>
			<PageContainer>{children}</PageContainer>
		</main>
	);
}
