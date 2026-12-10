import { createHash } from "node:crypto";
import { find, read } from "cfb";
import { fromBufferPromise } from "yauzl";
import { INVOICE_MAX_BYTES, INVOICE_TYPES } from "../constants.ts";
import { InvoiceError } from "./errors.ts";

type Extension = keyof typeof INVOICE_TYPES;
const OPEN_XML_LIMIT = 48 * 1024 * 1024;
const OLE_HEADER = Buffer.from("d0cf11e0a1b11ae1", "hex");

function isPdf(bytes: Buffer): boolean {
	if (!/^%PDF-(?:1\.[0-7]|2\.0)(?:\r|\n)/.test(bytes.toString("latin1", 0, 12)))
		return false;
	const end = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(
		bytes.subarray(-2048).toString("latin1"),
	);
	if (!end) return false;
	const offset = Number(end[1]);
	return (
		Number.isSafeInteger(offset) &&
		offset > 0 &&
		offset < bytes.length &&
		/^(?:xref\b|\d+\s+\d+\s+obj\b)/.test(
			bytes.toString("latin1", offset, offset + 64),
		)
	);
}

function isXls(bytes: Buffer): boolean {
	if (!bytes.subarray(0, 8).equals(OLE_HEADER)) return false;
	const workbook = read(bytes, { type: "buffer" });
	const stream = find(workbook, "/Workbook") ?? find(workbook, "/Book");
	if (!stream?.content || stream.content.length < 8) return false;
	const header = Buffer.from(stream.content.slice(0, 8));
	return (
		header.readUInt16LE(0) === 0x0809 &&
		header.readUInt16LE(2) >= 4 &&
		header.readUInt16LE(4) >= 0x0500 &&
		header.readUInt16LE(6) === 0x0005
	);
}

async function isOffice(bytes: Buffer, ext: "docx" | "xlsx"): Promise<boolean> {
	if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) return false;
	const archive = await fromBufferPromise(bytes, { lazyEntries: true });
	const contentType = `${INVOICE_TYPES[ext]}.main+xml`;
	const mainPath = ext === "docx" ? "word/document.xml" : "xl/workbook.xml";
	const mainTag = ext === "docx" ? "document" : "workbook";
	const mainRoot = new RegExp(`<(?:[\\w.-]+:)?${mainTag}(?:\\s|>)`);
	let total = 0;
	let hasMain = false;
	let hasTypes = false;
	let hasRelationships = false;
	const paths = new Set<string>();
	try {
		if (archive.entryCount > 3000) return false;
		for await (const entry of archive.eachEntry()) {
			total += entry.uncompressedSize;
			if (
				total > OPEN_XML_LIMIT ||
				paths.has(entry.fileName) ||
				/\bvbaProject\.bin$/i.test(entry.fileName) ||
				(entry.generalPurposeBitFlag & 1) !== 0
			)
				return false;
			paths.add(entry.fileName);
			const important = [
				"[Content_Types].xml",
				"_rels/.rels",
				mainPath,
			].includes(entry.fileName);
			const stream = await archive.openReadStreamPromise(entry);
			const head: Buffer[] = [];
			let remaining = important ? 128 * 1024 : 0;
			for await (const chunk of stream) {
				if (remaining > 0) {
					const prefix = (chunk as Buffer).subarray(0, remaining);
					head.push(prefix);
					remaining -= prefix.length;
				}
			}
			if (!important) continue;
			const xml = Buffer.concat(head).toString("utf8");
			if (entry.fileName === mainPath) hasMain = mainRoot.test(xml);
			if (entry.fileName === "[Content_Types].xml")
				hasTypes = xml.includes(contentType);
			if (entry.fileName === "_rels/.rels")
				hasRelationships = xml.includes("/officeDocument");
		}
		return hasTypes && hasMain && hasRelationships;
	} finally {
		archive.close();
	}
}

export function digestFile(content: Buffer): string {
	return createHash("sha256").update(content).digest("hex");
}

export async function validateInvoice(file: unknown) {
	if (!(file instanceof File) || file.size < 1)
		throw new InvoiceError("Выберите файл счёта.");
	if (file.size > INVOICE_MAX_BYTES)
		throw new InvoiceError("Размер файла превышает 10 МБ.");
	const name = file.name.normalize("NFC").trim();
	const extension = name.split(".").pop()?.toLowerCase() as Extension;
	if (
		!Object.hasOwn(INVOICE_TYPES, extension) ||
		!name.includes(".") ||
		name.length > 180 ||
		name.startsWith(".") ||
		/[\p{Cc}\p{Cf}<>:"/\\|?*]/u.test(name)
	)
		throw new InvoiceError(
			"Проверьте имя и расширение файла. Допустимы PDF, XLS, XLSX и DOCX.",
		);

	const mime = INVOICE_TYPES[extension];
	const suppliedMime = file.type.toLowerCase();
	const genericType =
		suppliedMime === "" || suppliedMime === "application/octet-stream";
	if (suppliedMime !== mime && !genericType)
		throw new InvoiceError("Тип файла не соответствует его расширению.");

	const content = Buffer.from(await file.arrayBuffer());
	const valid = await (async () => {
		try {
			if (extension === "pdf") return isPdf(content);
			if (extension === "xls") return isXls(content);
			return await isOffice(content, extension);
		} catch {
			return false;
		}
	})();
	if (!valid)
		throw new InvoiceError(
			"Файл повреждён или его содержимое не соответствует формату счёта.",
		);
	return {
		name,
		mime,
		content,
		size: content.length,
		digest: digestFile(content),
	};
}
