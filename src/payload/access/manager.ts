import type {
	Access,
	CollectionConfig,
	Field,
	FieldAccess,
	GlobalConfig,
} from "payload";
import {
	managerGroups,
	workSectionKeys,
} from "../../modules/manager-work/sections.ts";
import { isManager } from "./isAdmin.ts";
import { isSuperAdmin } from "./isSuperAdmin.ts";

const visible = new Set<string>([
	...workSectionKeys.filter((key) => key !== "chats"),
	...managerGroups.flatMap((group) => group.links.map(([slug]) => slug)),
]);
const edits: Record<string, string[]> = {
	orders: [
		"status",
		"payment.status",
		"payment.paidAt",
		"delivery.estimatedDelivery",
		"delivery.notes",
		"internalNotes",
	],
	"contact-requests": ["status"],
	feedbacks: ["status"],
	"product-reviews": ["status", "rejectionReason"],
};
const privateFields = new Set([
	"user",
	"userAgent",
	"ipAddress",
	"legacyId",
	"consentAcceptedAt",
	"consentDocument",
	"printCalculationId",
	"companyInfo.companyId",
	"statusHistory.changedBy",
	"promoCode.promoCodeId",
	"appliedDiscounts.discountId",
	"payment.invoiceFile",
	"payment.transactionId",
]);

// Сохраняем исходные ограничения поля, включая права покупателя на витрине.
function exceptManager(original?: FieldAccess): FieldAccess {
	return (args) =>
		!isManager(args.req.user) && (original ? original(args) : true);
}

function restrictFields(
	fields: Field[],
	writable: string[] | undefined,
	parent = "",
): Field[] {
	return fields.map((field) => {
		if (
			field.type === "join" ||
			field.type === "ui" ||
			!("name" in field) ||
			!field.name
		)
			return field;
		const path = parent + field.name;
		const access: {
			read?: FieldAccess;
			update?: FieldAccess;
			create?: FieldAccess;
		} = { ...field.access };
		if (privateFields.has(path)) access.read = exceptManager(access.read);
		if (
			writable &&
			!writable.some((key) => key === path || key.startsWith(path + "."))
		) {
			access.update = exceptManager(access.update);
		}
		if (field.type === "group" || field.type === "array") {
			return {
				...field,
				access,
				fields: restrictFields(field.fields, writable, path + "."),
			};
		}
		return { ...field, access };
	});
}

function restrict(original?: Access, allowed = false): Access {
	return (args) => {
		if (isManager(args.req.user) && !allowed) return false;
		return original ? original(args) : Boolean(args.req.user);
	};
}

// Применяется при регистрации, в том числе к новым коллекциям.
// Скрытие управляет навигацией Payload, access проверяет запросы независимо от UI.
export function managerCollection(
	collection: CollectionConfig,
): CollectionConfig {
	const { slug, access, admin } = collection;
	const listed = visible.has(slug);
	const profile = slug === "admins";
	const templates = slug === "support-canned-responses";
	const read = restrict(access?.read, listed || profile);
	const components = admin?.components;
	const views = components?.views;
	return {
		...collection,
		admin: {
			...admin,
			...(listed &&
				!views?.edit && {
					components: {
						...components,
						views: {
							...views,
							edit: {
								api: {
									tab: {
										condition: ({ req }) =>
											!isManager(req.user) && !admin?.hideAPIURL,
									},
								},
							},
						},
					},
				}),
			hidden: (args) => {
				if (isManager(args.user) && !listed) return true;
				return typeof admin?.hidden === "function"
					? admin.hidden(args)
					: Boolean(admin?.hidden);
			},
		},
		access: {
			...access,
			read: (args) => {
				// Ссылки на публичные документы из чата работают без доступа к медиатеке.
				if (
					slug === "media" &&
					args.isReadingStaticFile &&
					isManager(args.req.user)
				) {
					return { isPublic: { equals: true } };
				}
				return read(args);
			},
			create: restrict(access?.create, templates),
			update: restrict(
				access?.update,
				profile || templates || Object.hasOwn(edits, slug),
			),
			delete: restrict(access?.delete, templates),
			...(collection.versions && {
				readVersions: restrict(access?.readVersions),
			}),
			...(collection.auth && { unlock: access?.unlock ?? isSuperAdmin }),
		},
		fields:
			listed && !templates
				? restrictFields(collection.fields, edits[slug])
				: collection.fields,
	};
}

export function managerGlobal(global: GlobalConfig): GlobalConfig {
	const hidden = global.admin?.hidden;
	return {
		...global,
		admin: {
			...global.admin,
			hidden: (args) =>
				isManager(args.user) ||
				(typeof hidden === "function" ? hidden(args) : Boolean(hidden)),
		},
		access: {
			read: restrict(global.access?.read),
			update: restrict(global.access?.update),
			...(global.versions && {
				readVersions: restrict(global.access?.readVersions),
			}),
		},
	};
}
