import { DefaultNav } from "@payloadcms/next/rsc";
import type { ComponentProps } from "react";
import { isManager } from "@/payload/access/isAdmin";

// Менеджеру все группы выводит ManagerNavigation через beforeNavLinks.
// Сохраняем оболочку Payload с кнопками профиля, выхода и мобильным меню.
export function StaffNav(props: ComponentProps<typeof DefaultNav>) {
	return (
		<DefaultNav
			{...props}
			visibleEntities={
				isManager(props.user)
					? { collections: [], globals: [] }
					: props.visibleEntities
			}
		/>
	);
}
