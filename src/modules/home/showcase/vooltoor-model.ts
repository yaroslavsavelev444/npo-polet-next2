import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { COLORS, glowSprite, holo, v3 } from "./kit";
import {
	box,
	cylY,
	cylZ,
	glowMesh,
	makeRotors,
	merge,
	ringZ,
	spinner,
} from "./models";

// Силуэт по фотографиям анфас, в профиль и сверху. Масштаб задаёт винт 10″.
// Все размеры, кроме диаметра винта, приблизительные.
const radius = 0.127;
const carbon = {
	base: new THREE.Color(0x10213a),
	rim: COLORS.blue,
	edge: new THREE.Color(0x478aff),
	edgeOpacity: 0.56,
	rimStrength: 0.8,
};

function propeller() {
	const blade = new THREE.Shape();
	blade.moveTo(0, -0.004);
	blade.bezierCurveTo(0.048, -0.017, 0.083, -0.001, radius, 0.006);
	blade.quadraticCurveTo(radius, 0.014, 0.115, 0.014);
	blade.bezierCurveTo(0.076, 0.014, 0.032, 0.016, 0.008, 0.005);
	blade.lineTo(0, 0.004);
	const foil = new THREE.ExtrudeGeometry(blade, {
		depth: 0.0016,
		bevelEnabled: false,
	}).rotateX(-Math.PI / 2 + 0.16);
	return merge(
		[0, 1, 2].map((i) => foil.clone().rotateY((i * Math.PI * 2) / 3)),
	);
}

function deck() {
	const outline = new THREE.Shape();
	outline.moveTo(-0.035, -0.144);
	outline.lineTo(0.035, -0.144);
	outline.lineTo(0.039, -0.14);
	outline.bezierCurveTo(0.036, -0.045, 0.059, -0.043, 0.046, 0.012);
	outline.lineTo(0.038, 0.112);
	outline.lineTo(-0.038, 0.112);
	outline.lineTo(-0.046, 0.012);
	outline.bezierCurveTo(-0.059, -0.043, -0.036, -0.045, -0.039, -0.14);
	const hole = new THREE.Path();
	hole.absarc(0, -0.069, 0.006, 0, Math.PI * 2);
	outline.holes.push(hole);
	return new THREE.ExtrudeGeometry(outline, {
		depth: 0.004,
		bevelEnabled: false,
	})
		.rotateX(Math.PI / 2)
		.translate(0, 0.048, 0);
}

export function makeVooltoor() {
	const group = new THREE.Group();
	const motors: THREE.Vector3[] = [];
	const body = [
		deck(),
		new RoundedBoxGeometry(0.085, 0.052, 0.25, 2, 0.011).translate(
			0,
			0.018,
			-0.013,
		),
		box(0.093, 0.006, 0.195, 0, -0.01, -0.012),
		new RoundedBoxGeometry(0.068, 0.045, 0.137, 2, 0.006).translate(
			0,
			-0.036,
			-0.013,
		),
		// Камера и поперечная хвостовая антенна.
		cylZ(0.015, 0.034, 0.105, 0, 0.017),
		cylZ(0.011, 0.008, 0.139, 0, 0.017),
		box(0.15, 0.0018, 0.0018, 0, -0.017, -0.14),
		box(0.017, 0.018, 0.008, 0, -0.01, -0.14),
	];
	const silver: THREE.BufferGeometry[] = [ringZ(0.009, 0.001, 0.147, 0.017)];
	const recesses = [];
	for (let i = -3; i <= 3; i++)
		recesses.push(box(0.004, 0.019, 0.002, i * 0.008, 0.01, -0.138));
	for (const z of [-0.037, 0.01])
		body.push(box(0.072, 0.05, 0.012, 0, -0.036, z));
	for (const side of [-1, 1]) {
		body.push(
			box(0.014, 0.005, 0.205, side * 0.128, -0.004, 0),
			cylY(0.003, 0.032, 0, 0, 0, 8)
				.rotateZ(-side * 0.86)
				.translate(0.039 * side, 0.021, 0.075),
			cylY(0.008, 0.012, 0.064 * side, 0.04, 0.075),
		);
		for (const z of [-0.137, -0.041, 0.025, 0.103])
			silver.push(
				cylY(
					0.003,
					0.002,
					side * (Math.abs(z) > 0.1 ? 0.032 : 0.041),
					0.048,
					z,
					8,
				),
			);
		recesses.push(
			new THREE.SphereGeometry(1, 16, 8)
				.scale(0.002, 0.008, 0.021)
				.translate(side * 0.042, 0.025, 0.039),
		);
	}
	for (const [sx, sz] of [
		[1, 1],
		[-1, 1],
		[-1, -1],
		[1, -1],
	]) {
		const x = 0.186 * sx,
			z = 0.161 * sz;
		const angle = -Math.atan2(z - 0.034 * sz, x - 0.032 * sx);
		const arm = (height: number, width: number, y: number) =>
			box(0.202, height, width, 0.101, 0, 0)
				.rotateY(angle)
				.translate(0.032 * sx, y, 0.034 * sz);
		body.push(
			arm(0.007, 0.014, -0.01),
			arm(0.003, 0.005, -0.005),
			cylY(0.02, 0.022, x, -0.008, z),
			cylY(0.014, 0.006, x, 0.014, z),
		);
		silver.push(
			cylY(0.005, 0.007, x, 0.023, z, 6),
			cylY(0.003, 0.003, 0.128 * sx, -0.001, 0.113 * sz, 8),
		);
		motors.push(v3(x, 0.022, z));
	}
	group.add(
		holo(merge(body), carbon).group,
		holo(merge(silver), {
			rim: COLORS.silver,
			base: new THREE.Color(0x586579),
			edgeOpacity: 0.25,
		}).group,
		new THREE.Mesh(
			merge(recesses),
			new THREE.MeshBasicMaterial({ color: 0x01050c }),
		),
	);
	const rotors = makeRotors(
		group,
		motors,
		radius,
		COLORS.blue,
		new THREE.Color(0x4569a2),
		propeller(),
	);
	// Поворот у винтов попарно встречный, как и профиль лопастей.
	for (const r of rotors) r.blades.scale.z = r.dir;
	const lens = glowSprite(COLORS.cyan, 0.035);
	lens.position.set(0, 0.017, 0.149);
	group.add(lens, glowMesh(ringZ(0.006, 0.0007, 0.148, 0.017), COLORS.cyan));

	// Верхний модуль с серебристым переходом и четырьмя секторами кожуха.
	const module = new THREE.Group();
	module.position.set(0, 0.078, 0.007);
	module.rotation.x = -0.16;
	group.add(module);
	group.add(
		holo(
			merge([
				box(0.064, 0.006, 0.08, 0, 0.051, 0),
				new RoundedBoxGeometry(0.044, 0.036, 0.054, 3, 0.008).translate(
					0,
					0.069,
					-0.004,
				),
			]),
			carbon,
		).group,
	);
	module.add(
		holo(
			merge([
				cylZ(0.017, 0.03, 0.015, 0, 0, 32, 0.024),
				cylZ(0.024, 0.012, 0.045),
			]),
			{
				base: new THREE.Color(0x475974),
				rim: COLORS.silver,
				rimStrength: 0.18,
				edgeOpacity: 0.23,
			},
		).group,
	);
	const shell = [
		cylZ(0.023, 0.016, 0.056, 0, 0, 28, 0.035),
		cylZ(0.034, 0.055, 0.072),
	];
	for (let i = 0; i < 4; i++)
		shell.push(
			new THREE.CylinderGeometry(
				0.039,
				0.039,
				0.055,
				14,
				1,
				true,
				0.12,
				Math.PI / 2 - 0.24,
			)
				.rotateX(Math.PI / 2)
				.rotateZ(Math.PI / 4 + (i * Math.PI) / 2)
				.translate(0, 0, 0.1),
		);
	const cover = holo(merge(shell), {
		...carbon,
		edge: COLORS.cyan,
		edgeOpacity: 0.48,
	}).group;
	module.add(cover);
	// Светлые петли в пазах кожуха видны при облёте носовой части.
	const loops = [];
	for (let i = 0; i < 4; i++) {
		const arc = new THREE.CatmullRomCurve3([
			v3(0, 0.027, 0.093),
			v3(0, 0.041, 0.084),
			v3(0, 0.04, 0.068),
			v3(0, 0.024, 0.062),
		]);
		loops.push(
			new THREE.TubeGeometry(arc, 14, 0.0007, 5, false).rotateZ(
				Math.PI / 4 + (i * Math.PI) / 2,
			),
		);
	}
	cover.add(
		new THREE.Mesh(
			merge(loops),
			new THREE.MeshBasicMaterial({ color: 0x9caeca }),
		),
	);
	const mouth = new THREE.Object3D();
	mouth.position.z = 0.128;
	module.add(mouth);
	return { group, cover, lens, mouth, spin: spinner(rotors) };
}
