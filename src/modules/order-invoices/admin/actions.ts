"use server";

import { headers } from "next/headers";
import {
	changeDocumentPublication,
	listStaffDocuments,
	uploadClosingDocument,
} from "@/modules/order-documents/server/staff-documents";
import { drizzleOf } from "@/modules/support-chat/server/db";
import { isStaffRole } from "@/payload/access/isAdminOrSuperAdmin";
import { getPayloadInstance } from "@/payload/services/getPayload";
import { invoiceId, recordId } from "../constants";
import { InvoiceError, invoiceAction } from "../server/errors";
import {
	archiveInvoice,
	deleteInvoice,
	listInvoices,
	sendInvoice,
	uploadInvoice,
} from "../server/invoices";
import {
	changeMailboxState,
	checkMailbox,
	liveStaff,
	mailboxStatus,
	onlySuperadmin,
	saveMailbox,
} from "../server/staff";
import { buildOrderOverview } from "./overview";

async function staffSession() {
	const payload = await getPayloadInstance();
	const { user } = await payload.auth({ headers: await headers() });
	if (user?.collection !== "admins" || !isStaffRole(user.role))
		throw new InvoiceError("Сессия сотрудника недоступна.");
	const db = drizzleOf(payload);
	return { payload, db, actor: await liveStaff(db, recordId(user.id)) };
}

async function mailboxSession() {
	const session = await staffSession();
	onlySuperadmin(session.actor);
	return session;
}

export async function loadOrderOverview(id: number) {
	return invoiceAction("overview", async () => {
		const { payload, actor } = await staffSession();
		const order = await payload.findByID({
			collection: "orders",
			id: recordId(id),
			depth: 1,
			disableErrors: true,
		});
		if (!order) throw new InvoiceError("Заказ не найден.");
		if (actor.role === "admin") delete order.payment.transactionId;
		return buildOrderOverview(order);
	});
}

export async function loadOrderInvoices(id: number) {
	return invoiceAction("list", async () => {
		const { db, actor } = await staffSession();
		const orderId = recordId(id);
		const [invoiceData, documents] = await Promise.all([
			listInvoices(db, orderId, actor),
			listStaffDocuments(db, orderId),
		]);
		return { ...invoiceData, documents };
	});
}

export async function attachOrderInvoice(id: number, form: FormData) {
	return invoiceAction("upload", async () => {
		const { payload, actor } = await staffSession();
		return uploadInvoice(
			payload,
			actor.id,
			recordId(id),
			form.get("file"),
			invoiceId(form.get("uploadId")),
		);
	});
}

export async function removeOrderInvoice(id: number, fileId: string) {
	return invoiceAction("delete", async () => {
		const { payload, actor } = await staffSession();
		return deleteInvoice(payload, actor.id, recordId(id), invoiceId(fileId));
	});
}

export async function dispatchOrderInvoice(id: number, confirmation: unknown) {
	return invoiceAction("send", async () => {
		const { payload, actor } = await staffSession();
		const orderId = recordId(id);
		return sendInvoice(payload, actor.id, orderId, confirmation);
	});
}

export async function archiveOrderInvoice(
	id: number,
	attemptId: string,
	recover: boolean,
) {
	return invoiceAction("archive", async () => {
		const { payload, actor } = await staffSession();
		return archiveInvoice(
			payload,
			actor.id,
			recordId(id),
			invoiceId(attemptId),
			recover === true,
		);
	});
}

export async function loadStaffMailbox(id: number) {
	return invoiceAction("mailbox-status", async () => {
		const { db, actor } = await staffSession();
		const target = recordId(id);
		if (target !== actor.id) onlySuperadmin(actor);
		return mailboxStatus(db, target);
	});
}

export async function saveStaffMailbox(id: number, form: FormData) {
	return invoiceAction("mailbox-save", async () => {
		const { payload, actor } = await mailboxSession();
		await saveMailbox(
			payload,
			actor.id,
			recordId(id),
			form.get("email"),
			form.get("password"),
		);
		return "Настройки сохранены. Выполните проверку подключения.";
	});
}

export async function changeStaffMailbox(
	id: number,
	mode: "disable" | "delete",
) {
	return invoiceAction("mailbox-state", async () => {
		const { payload, actor } = await mailboxSession();
		if (mode !== "disable" && mode !== "delete")
			throw new InvoiceError("Неизвестная операция.");
		await changeMailboxState(payload, actor.id, recordId(id), mode);
		return mode === "disable"
			? "Почта отключена."
			: "Настройки и пароль приложения удалены.";
	});
}

export async function checkStaffMailbox(id: number, test: boolean) {
	return invoiceAction("mailbox-check", async () => {
		const { payload, actor } = await mailboxSession();
		return checkMailbox(payload, actor.id, recordId(id), test === true);
	});
}

export async function attachClosingDocument(id: number, form: FormData) {
	return invoiceAction("document-upload", async () => {
		const { payload, actor } = await staffSession();
		return uploadClosingDocument(payload, actor.id, recordId(id), form);
	});
}

export async function updateDocumentPublication(
	id: number,
	documentId: string,
	operation: string,
) {
	return invoiceAction("document-publication", async () => {
		const { payload, actor } = await staffSession();
		if (
			operation !== "publish" &&
			operation !== "revoke" &&
			operation !== "delete"
		)
			throw new InvoiceError("Неизвестная операция.");
		return changeDocumentPublication(
			payload,
			actor.id,
			recordId(id),
			invoiceId(documentId),
			operation,
		);
	});
}
