import type { Block } from "payload";

export const ImageBlock: Block = {
	slug: "image",
	labels: { singular: "Изображение", plural: "Изображения" },

	fields: [
		{
			name: "image",
			type: "relationship",
			label: "Изображение",
			relationTo: "media",
			required: true,
		},

		{
			name: "caption",
			type: "text",
			label: "Подпись",
		},
	],
};
