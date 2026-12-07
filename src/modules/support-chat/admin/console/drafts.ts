import { createStore } from "zustand/vanilla";
import type { SupportAttachmentDTO } from "../../lib/events";

export const EMPTY_DRAFT: StaffDraft = {
	text: "",
	kind: "text",
	attachments: [],
	documents: [],
	cannedResponseId: null,
	missing: [],
	uploading: 0,
};

export type StaffDraft = {
	text: string;
	kind: "text" | "note";
	attachments: SupportAttachmentDTO[];
	documents: { id: number; title: string }[];
	cannedResponseId: number | null;
	missing: string[];
	uploading: number;
};

function readDraft(key: string, legacyKey: string): StaffDraft {
	try {
		const raw = window.localStorage.getItem(key);
		if (raw !== null) {
			const data = JSON.parse(raw);
			if (typeof data?.text === "string") {
				return {
					...EMPTY_DRAFT,
					text: data.text,
					kind: data.kind === "text" ? "text" : "note",
				};
			}
		}
		const legacyText = window.localStorage.getItem(legacyKey);
		// У старого черновика неизвестна видимость. Отправка покупателю
		// требует явного переключения режима.
		if (legacyText) return { ...EMPTY_DRAFT, text: legacyText, kind: "note" };
	} catch {
		// Хранилище браузера может быть недоступно.
	}
	return EMPTY_DRAFT;
}

export function createStaffDraftStore(adminId: number) {
	const key = (id: number) => `support-draft:v2:${adminId}:${id}`;
	const legacyKey = (id: number) => `support-draft:${id}`;

	return createStore<{
		drafts: Record<number, StaffDraft>;
		load(id: number): void;
		update(
			id: number,
			patch: (current: StaffDraft) => Partial<StaffDraft>,
		): void;
	}>((set, get) => ({
		drafts: {},
		load(id) {
			const { drafts } = get();
			if (!drafts[id])
				set({ drafts: { ...drafts, [id]: readDraft(key(id), legacyKey(id)) } });
		},
		update(id, patch) {
			const { drafts } = get();
			const previous = drafts[id] ?? readDraft(key(id), legacyKey(id));
			const next = { ...previous, ...patch(previous) };
			set({ drafts: { ...drafts, [id]: next } });
			if (next.text === previous.text && next.kind === previous.kind) return;
			try {
				if (next.text)
					window.localStorage.setItem(
						key(id),
						JSON.stringify({ text: next.text, kind: next.kind }),
					);
				else window.localStorage.removeItem(key(id));
				window.localStorage.removeItem(legacyKey(id));
			} catch {
				// Черновик остаётся доступен при навигации по открытой консоли.
			}
		},
	}));
}

export type StaffDraftStore = ReturnType<typeof createStaffDraftStore>;
