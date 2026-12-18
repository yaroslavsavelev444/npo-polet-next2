import * as THREE from "three";
import { COLORS, hash, holo, makeEdgeMaterial, makeWorld, v3 } from "../kit";
import { box, cylY, glowMesh, merge } from "../models";

/** Сборные декорации. Число отрисовок не зависит от числа контейнеров. */
export function makeTerminal() {
	const { scene, ground } = makeWorld({ fogNear: 2, fogFar: 42 });
	const pad = cylY(0.59, 0.04, 0, 0, 0, 80);
	const ticks = [];
	for (let i = 0; i < 60; i++)
		ticks.push(
			box(
				i % 5 === 0 ? 0.008 : 0.003,
				0.001,
				i % 5 === 0 ? 0.038 : 0.012,
				0,
				0.041,
				0.52,
			).rotateY((i * Math.PI) / 30),
		);
	scene.add(
		new THREE.Mesh(pad, new THREE.MeshBasicMaterial({ color: 0x0b1629 })),
		glowMesh(merge(ticks), COLORS.blue, 0.56),
		glowMesh(
			new THREE.RingGeometry(0.449, 0.452, 96)
				.rotateX(-Math.PI / 2)
				.translate(0, 0.041, 0),
			COLORS.cyan,
			0.48,
		),
	);
	const steel: THREE.BufferGeometry[] = [];
	const lamps: THREE.BufferGeometry[] = [];
	const lights: THREE.BufferGeometry[] = [];
	const ribs: THREE.Vector3[] = [];
	const cargo: THREE.BufferGeometry[] = [];
	for (const side of [-1, 1]) {
		for (let row = 0; row < 3; row++) {
			const x = side * (8.5 + row * 3.1);
			for (let bay = -2; bay < 13; bay++) {
				const z = bay * 6.4;
				const levels =
					1 + Math.floor(hash(50 + side * bay * 19 + row * 31) * 3);
				for (let level = 0; level < levels; level++) {
					const y = 1.2 + level * 2.47;
					cargo.push(box(2.5, 2.4, 6.12, x, y, z));
					if (row === 0) {
						const face = x - side * 1.26;
						for (let j = -9; j <= 9; j++)
							ribs.push(
								v3(face, y - 1.08, z + j * 0.31),
								v3(face, y + 1.08, z + j * 0.31),
							);
						lamps.push(box(0.04, 0.09, 0.45, face, y + 0.98, z - 2.6));
					}
				}
			}
		}
		for (let z = -8; z < 80; z += 2)
			lights.push(box(0.09, 0.02, 0.84, side * 4, 0.01, z));
		// Козловые краны на дальних рельсах.
		for (const z of [11, 33, 58]) {
			const x = side * 6.4;
			for (const d of [-1, 1]) {
				steel.push(
					box(0.32, 12.4, 0.32, x, 6.2, z + d * 1.9),
					box(0.18, 13, 0.18)
						.rotateX(d * 0.3)
						.translate(x, 6.2, z),
				);
			}
			steel.push(
				box(0.6, 0.65, 4.6, x, 12.4, z),
				box(1.3, 1.3, 1.5, x - side, 11.4, z),
			);
			lamps.push(box(0.18, 0.24, 0.18, x, 13, z));
			lights.push(box(1.34, 0.37, 1.54, x - side, 11.6, z));
		}
	}
	for (const z of [11, 33, 58]) {
		for (const d of [-1, 1]) {
			steel.push(box(15, 0.45, 0.42, 0, 12.35, z + d * 1.8));
			lights.push(box(10, 0.046, 0.06, 0, 12.11, z + d * 1.8));
		}
		for (let i = -6; i <= 6; i++) steel.push(box(0.1, 0.14, 3.55, i, 12.35, z));
	}
	scene.add(
		holo(merge(steel), {
			base: COLORS.deep,
			rim: COLORS.blue,
			rimStrength: 0.13,
			edgeOpacity: 0.45,
		}).group,
		holo(merge(cargo), {
			base: COLORS.body,
			rim: COLORS.blue,
			rimStrength: 0.034,
			edgeOpacity: 0.28,
		}).group,
		new THREE.LineSegments(
			new THREE.BufferGeometry().setFromPoints(ribs),
			makeEdgeMaterial(COLORS.blue, 0.15),
		),
		glowMesh(merge(lamps), COLORS.hot, 0.84),
		glowMesh(merge(lights), COLORS.cyan, 0.56),
	);
	return { scene, ground };
}
