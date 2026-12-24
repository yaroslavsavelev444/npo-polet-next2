"use client";

import { Link, useAuth, useNav, useWindowInfo } from "@payloadcms/ui";
import { usePathname } from "next/navigation";
import { isManager } from "@/payload/access/isAdmin";
import { managerGroups, workSectionKeys, workSections } from "../sections";
import { useManagerWork } from "./ManagerWorkProvider";
import styles from "./manager-work.module.css";

export function ManagerNavigation() {
	const { user } = useAuth();
	const pathname = usePathname();
	const counts = useManagerWork()?.counts;
	const { setNavOpen } = useNav();
	const { breakpoints } = useWindowInfo();

	if (user?.collection !== "admins") return null;
	const link = (label: string, path: string, count = 0) => {
		const active = pathname === path || pathname?.startsWith(`${path}/`);
		return (
			<Link
				key={path}
				href={path}
				onClick={() => {
					if (breakpoints.m) setNavOpen(false);
				}}
				className={`nav__link ${styles.link}`}
				aria-current={active ? "page" : undefined}
				aria-label={
					count > 0 ? `${label}, непрочитанных записей: ${count}` : label
				}
			>
				<span>{label}</span>
				{count > 0 && (
					<span className={styles.badge} aria-hidden="true">
						{count > 99 ? "99+" : count}
					</span>
				)}
			</Link>
		);
	};
	return (
		<>
			<section className={styles.navigation} aria-label="Работа менеджера">
				<h2 className={styles.heading}>Работа менеджера</h2>
				{workSectionKeys.map((section) => {
					const { label, path } = workSections[section];
					return link(label, path, counts?.[section]);
				})}
			</section>
			{isManager(user) &&
				managerGroups.map((group) => (
					<section
						key={group.label}
						className={styles.navigation}
						aria-label={group.label}
					>
						<h2 className={styles.heading}>{group.label}</h2>
						{group.links.map(([slug, label]) =>
							link(label, `/admin/collections/${slug}`),
						)}
					</section>
				))}
		</>
	);
}
