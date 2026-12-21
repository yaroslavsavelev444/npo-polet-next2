import { renderMailboxTest } from "../../../services/email/templates/orders/mailbox-test.template.ts";
import { renderOrderInvoice } from "../../../services/email/templates/orders/order-invoice.template.ts";
import { buildMessage } from "./transport.ts";

export function buildMailboxTest(email: string) {
	return buildMessage({ from: email, to: email, ...renderMailboxTest() });
}

export async function buildInvoiceMessage(input: {
	orderNumber: string;
	senderName: string;
	senderEmail: string;
	comment: string;
	recipient: string;
	messageId: string;
	file: { name: string; content: Buffer; mime: string };
}) {
	const { file, recipient, messageId, ...fields } = input;
	const content = renderOrderInvoice({ ...fields, fileName: file.name });
	const raw = await buildMessage({
		...content,
		from: { name: fields.senderName, address: fields.senderEmail },
		to: recipient,
		messageId,
		attachments: [
			{ filename: file.name, content: file.content, contentType: file.mime },
		],
	});
	return { raw, subject: content.subject };
}
