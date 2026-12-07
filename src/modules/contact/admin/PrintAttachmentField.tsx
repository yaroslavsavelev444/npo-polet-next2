import type { TextFieldServerProps } from "payload";

export function PrintAttachmentField({
	data,
	id,
	payload,
	value,
}: TextFieldServerProps) {
	const filename = typeof value === "string" ? value : data.printAttachmentName;

	return (
		<div className="field-type">
			<p className="field-label">Модель или эскиз</p>
			{id != null && typeof filename === "string" && filename ? (
				<a
					href={`${payload.config.routes.api}/contact-requests/${encodeURIComponent(id)}/print-attachment`}
					download
					style={{ overflowWrap: "anywhere" }}
				>
					Скачать {filename}
				</a>
			) : (
				<p>Файл не прикреплён</p>
			)}
		</div>
	);
}
