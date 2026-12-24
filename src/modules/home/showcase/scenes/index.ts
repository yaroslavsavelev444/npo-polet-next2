/**
 * Фабрики сцен по изделиям. Сцена строится при первом показе изделия.
 */

import type { ShowcaseProductId } from "../../content/showcase-content";
import type { SceneFactory } from "../engine";
import { elkaScene } from "./elka";
import { fpvScene } from "./fpv";
import { handheldScene } from "./handheld";
import { mavicScene } from "./mavic";
import { tripleScene } from "./triple";
import { vooltoorScene } from "./vooltoor";
import { vulturScene } from "./vultur";

export const sceneFactories: Record<ShowcaseProductId, SceneFactory> = {
	"pauk-30bn": (p) => handheldScene(p, "single"),
	"pauk-duplet": (p) => handheldScene(p, "duplet"),
	"setkomet-fpv": fpvScene,
	"setkomet-mavic": mavicScene,
	"vultur-r10": vulturScene,
	"vooltoor-10d-v2": vooltoorScene,
	"fpv-drone-vtol": elkaScene,
	"fpv-drone-acro": elkaScene,
	triple: tripleScene,
};
