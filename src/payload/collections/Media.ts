import { sql } from "@payloadcms/db-postgres";
import type { CollectionConfig } from "payload";
import { rows } from "../../modules/order-invoices/server/staff.ts";
import { drizzleOf } from "../../modules/support-chat/server/db.ts";
import {
	isAdminOrSuperAdmin,
	isStaffRole,
} from "../access/isAdminOrSuperAdmin.ts";

export const Media: CollectionConfig = {
	slug: "media",
	labels: { singular: "Медиафайл", plural: "Медиафайлы" },
	upload: {
		staticDir: "media",
		focalPoint: true,
		imageSizes: [
			{ name: "thumbnail", width: 400, height: 300, crop: "center" },
			{ name: "card", width: 768, height: 576 },
			{ name: "full", width: 1920, height: 1080 },
		],
		// Белый список, а не чёрный: всё, чего здесь нет, загрузить нельзя.
		// Поэтому в нём нет и не должно быть ничего исполняемого — ни SVG (это
		// документ с активным содержимым: <script> внутри картинки выполняется
		// при открытии файла по прямой ссылке), ни архивов, ни html.
		//
		// Офисные форматы добавлены ради документов на главной (сертификаты,
		// декларации, прайсы, реквизиты): они не исполняются в браузере — он
		// отдаёт их на скачивание. Разрешены и старые бинарные (.doc/.xls), и
		// новые OOXML (.docx/.xlsx): у администратора на руках бывают оба.
		mimeTypes: [
			"image/jpeg",
			"image/png",
			"image/webp",
			"application/pdf",
			"video/mp4",
			"video/webm",
			"application/msword",
			"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
			"application/vnd.ms-excel",
			"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		],
	},
	access: {
		read: async ({ req, data, isReadingStaticFile }) => {
			const db = drizzleOf(req.payload);
			if (isReadingStaticFile && typeof data?.filename === "string") {
				const [reserved] = await rows(
					db,
					sql`
					SELECT 1 FROM order_private_media WHERE filenames @> ARRAY[${data.filename}]::text[] LIMIT 1
				`,
				);
				return !reserved;
			}
			if (req.user?.collection === "admins" && isStaffRole(req.user.role))
				return true;
			const reserved = await rows<{ media_id: number }>(
				db,
				sql`SELECT media_id FROM order_private_media`,
			);
			return reserved.length
				? { id: { not_in: reserved.map((file) => file.media_id) } }
				: true;
		},
		create: isAdminOrSuperAdmin,
		update: isAdminOrSuperAdmin,
		delete: isAdminOrSuperAdmin,
	},
	fields: [
		{
			name: "alt",
			type: "text",
			label: "Описание изображения (SEO)",
		},
		{
			name: "caption",
			type: "text",
			label: "Подпись к файлу",
		},
		{
			name: "isPublic",
			type: "checkbox",
			defaultValue: true,
			label: "Доступен публично",
		},
		{
			name: "type",
			type: "select",
			label: "Тип",
			options: [
				{ label: "Сертификат", value: "certificate" },
				{ label: "Инструкция", value: "instruction" },
				{ label: "Лицензия", value: "license" },
				{ label: "Паспорт", value: "passport" },
				{ label: "Изображение товара", value: "product" },
				{ label: "Фон первого экрана", value: "hero" },
				{ label: "Другое", value: "other" },
			],
			defaultValue: "product",
		},
	],
};
