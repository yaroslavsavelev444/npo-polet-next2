import { getPrintAttachmentFormat } from "./print-attachment.ts";

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const PNG_END = Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);

/** Быстрая проверка формата без открытия или преобразования исходника. */
export function matchesPrintAttachmentFormat(
	name: string,
	data: Buffer,
): boolean {
	const start = data.subarray(0, 1024).toString("utf8").trimStart();
	const end = data.subarray(-1024).toString("utf8").trimEnd();

	switch (getPrintAttachmentFormat(name)) {
		case "stl":
			// Заголовок бинарного STL может тоже начинаться с `solid`.
			return (
				(data.length >= 134 &&
					data.length === 84 + 50 * data.readUInt32LE(80)) ||
				(/^solid[^\r\n]*\r?\n\s*facet\s+normal\s/i.test(start) &&
					/\bendsolid[^\r\n]*$/i.test(end))
			);
		case "step":
		case "stp":
			return (
				/^ISO-10303-21;\s*HEADER\s*;/i.test(start) &&
				/END-ISO-10303-21;$/i.test(end)
			);
		case "pdf":
			return /^%PDF-\d\.\d/.test(start) && end.endsWith("%%EOF");
		case "png":
			return (
				data.length >= 45 &&
				data.subarray(0, 8).equals(PNG_SIGNATURE) &&
				data.readUInt32BE(8) === 13 &&
				data.subarray(12, 16).toString() === "IHDR" &&
				data.subarray(-12).equals(PNG_END)
			);
		case "jpg":
		case "jpeg":
			return (
				data.length >= 5 &&
				data[0] === 255 &&
				data[1] === 216 &&
				data[2] === 255 &&
				data.at(-2) === 255 &&
				data.at(-1) === 217
			);
		default:
			return false;
	}
}
