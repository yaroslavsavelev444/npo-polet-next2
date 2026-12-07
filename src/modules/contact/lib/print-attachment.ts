export const PRINT_ATTACHMENT_MAX_MB = 10;
export const PRINT_ATTACHMENT_MAX_BYTES = PRINT_ATTACHMENT_MAX_MB * 1024 * 1024;
const extensions = ["stl", "step", "stp", "pdf", "png", "jpg", "jpeg"] as const;

export const PRINT_ATTACHMENT_ACCEPT = extensions
	.map((ext) => `.${ext}`)
	.join(",");

export function getPrintAttachmentFormat(name: string) {
	const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
	return extensions.find((allowed) => allowed === ext);
}

export function validatePrintAttachment(file: Pick<File, "name" | "size">) {
	if (file.size === 0) return "Файл пуст. Выберите другой файл.";
	if (file.size > PRINT_ATTACHMENT_MAX_BYTES) {
		return `Файл больше ${PRINT_ATTACHMENT_MAX_MB} МБ. Уменьшите его размер или выберите другой файл.`;
	}
	if (file.name.length > 200 || /[/\\<>:"|?*\p{Cc}\p{Cf}]/u.test(file.name)) {
		return "Переименуйте файл и выберите его снова.";
	}
	if (file.name.lastIndexOf(".") < 1 || !getPrintAttachmentFormat(file.name)) {
		return "Выберите файл STL, STEP, STP, PDF, PNG или JPEG.";
	}
}
