import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { v3 } from "./kit";

// Силуэт по фотографиям. Ось корпуса +Y, сторона с камерой +Z.
// Все размеры условны, модель предназначена только для визуализации.
export function makeElka() {
	const group = new THREE.Group();
	const graphite = new THREE.MeshPhongMaterial({
		color: 0x1e222b,
		specular: 0x535363,
		shininess: 38,
	});
	const wing = new THREE.MeshPhongMaterial({
		color: 0x943944,
		specular: 0x553540,
		shininess: 22,
		side: THREE.DoubleSide,
	});
	const silver = new THREE.MeshPhongMaterial({
		color: 0x707886,
		specular: 0x909aaa,
		shininess: 65,
	});
	const rubber = new THREE.MeshPhongMaterial({ color: 0x080a11 });
	const green = new THREE.MeshPhongMaterial({
		color: 0x218b7b,
		specular: 0x96ffd8,
	});
	const lens = new THREE.MeshBasicMaterial({ color: 0x76ecff });
	const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
	function add(
		material: THREE.Material,
		geo: THREE.BufferGeometry,
		x = 0,
		y = 0,
		z = 0,
	) {
		const batch = parts.get(material) ?? [];
		batch.push(geo.translate(x, y, z));
		parts.set(material, batch);
	}
	function lathe(profile: [number, number][], sides = 48) {
		return new THREE.LatheGeometry(
			profile.map(([r, y]) => new THREE.Vector2(r, y)),
			sides,
		);
	}
	function cable(points: THREE.Vector3[], r: number) {
		return new THREE.TubeGeometry(
			new THREE.CatmullRomCurve3(points),
			12,
			r,
			6,
			false,
		);
	}
	const cylinder = (r: number, h: number, n = 24) =>
		new THREE.CylinderGeometry(r, r, h, n);
	add(
		graphite,
		lathe([
			[0, -1.34],
			[0.13, -1.31],
			[0.22, -1.16],
			[0.27, -1],
			[0.284, -0.77],
			[0.284, 0.77],
			[0.28, 0.86],
			[0.266, 0.96],
			[0.239, 1.08],
			[0.197, 1.2],
			[0.145, 1.31],
			[0.047, 1.49],
			[0, 1.49],
		]),
	);
	add(wing, cylinder(0.287, 0.91, 64), 0, -0.305);
	for (const y of [-0.77, 0.16, 0.755])
		add(rubber, cylinder(0.286, 0.012, 64), 0, y);
	for (const side of [-1, 1]) {
		add(
			rubber,
			new THREE.BoxGeometry(0.006, 0.9, 0.008),
			0,
			-0.305,
			0.286 * side,
		);
		for (let i = 0; i < 7; i++)
			add(
				silver,
				new THREE.SphereGeometry(0.014, 10, 6),
				0.033,
				0.085 - i * 0.13,
				0.285 * side,
			);
		for (const x of [-0.094, 0.094]) {
			for (const y of [-0.54, -0.38, -0.22])
				add(
					rubber,
					new THREE.CapsuleGeometry(0.013, 0.066, 3, 8),
					x,
					y,
					0.263 * side,
				);
		}
	}
	// Оптика и характерный светлый выступ на профиле.
	for (const [r, z, mat] of [
		[0.06, 0.286, rubber],
		[0.039, 0.306, graphite],
		[0.023, 0.318, lens],
	] as const)
		add(mat, cylinder(r, 0.017).rotateX(Math.PI / 2), 0, 0.278, z);
	add(silver, new THREE.BoxGeometry(0.066, 0.028, 0.17), 0, 0.671, 0.36);
	add(
		silver,
		lathe(
			[
				[0, 0.615],
				[0.037, 0.615],
				[0.037, 0.87],
				[0.019, 0.91],
				[0.015, 1.23],
				[0, 1.27],
			],
			16,
		),
		0,
		0,
		0.442,
	);
	add(
		silver,
		cable([v3(0, 0.63, 0.442), v3(0, 0.461, 0.421), v3(0, 0.43, 0.28)], 0.009),
	);

	const propellers: THREE.Group[] = [];
	const bladeMaterial = new THREE.MeshPhongMaterial({
		color: 0x18202d,
		side: THREE.DoubleSide,
		transparent: true,
	});
	const blur = new THREE.ShaderMaterial({
		uniforms: { speed: { value: 0 } },
		vertexShader: `varying vec2 point;
			void main(){
				point=position.xz;
				gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
			}`,
		fragmentShader: `varying vec2 point;
			uniform float speed;
			void main(){
				float r=length(point)/.417;
				float angle=atan(point.y,point.x)+.45*r;
				float streak=pow(abs(cos(angle)),6.);
				float rim=smoothstep(.958,.99,r);
				gl_FragColor=vec4(.45,.64,.85,(.022+.14*streak+.1*rim)*speed);
			}`,
		transparent: true,
		side: THREE.DoubleSide,
		depthWrite: false,
	});
	const blade = new THREE.Shape();
	blade.moveTo(0, -0.018);
	blade.bezierCurveTo(0.14, -0.024, 0.29, -0.1, 0.42, -0.036);
	blade.bezierCurveTo(0.36, -0.011, 0.2, 0.08, 0, 0.018);
	const blades = mergeGeometries(
		[0, Math.PI].map((a) =>
			new THREE.ShapeGeometry(blade).rotateX(-1.32).rotateY(a),
		),
	);
	const disk = new THREE.RingGeometry(0.105, 0.417, 48).rotateX(-Math.PI / 2);
	for (let i = 0; i < 4; i++) {
		const angle = Math.PI / 4 + (i * Math.PI) / 2;
		const x = 1.38 * Math.cos(angle),
			z = -1.38 * Math.sin(angle);
		const fin = new THREE.Shape();
		fin.moveTo(0.06, -1.36);
		fin.lineTo(0.232, -0.87);
		fin.quadraticCurveTo(0.45, -1.08, 0.498, -1.5);
		fin.lineTo(0.085, -1.5);
		add(
			graphite,
			new THREE.ExtrudeGeometry(fin, {
				depth: 0.014,
				bevelThickness: 0.006,
				bevelSize: 0.006,
				bevelSegments: 2,
			})
				.translate(0, 0, -0.007)
				.rotateY((i * Math.PI) / 2),
		);

		// Скруглённая передняя кромка, сужение к краям.
		const panel = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
		const points = panel.attributes.position;
		for (let j = 0; j < points.count; j++) {
			const tip = points.getY(j) > 0;
			const chord = (points.getX(j) + 1) * 0.5;
			points.setXYZ(
				j,
				tip ? 1.38 : 0.218,
				-0.743 + chord * (tip ? 0.695 : 0.885),
				points.getZ(j) * (tip ? 0.05 : 0.112) * (0.5 + chord * 0.68),
			);
		}
		panel.computeVertexNormals();
		add(wing, panel.rotateY(angle));
		add(
			wing,
			lathe(
				[
					[0, -0.747],
					[0.032, -0.738],
					[0.071, -0.53],
					[0.098, -0.28],
					[0.1, -0.036],
					[0.09, -0.01],
					[0, -0.01],
				],
				20,
			),
			x,
			0,
			z,
		);
		add(rubber, cylinder(0.091, 0.109), x, 0.04, z);
		add(green, cylinder(0.093, 0.019), x, 0.091, z);
		add(graphite, cylinder(0.053, 0.038), x, 0.112, z);
		add(silver, cylinder(0.029, 0.039, 6), x, 0.153, z);
		for (const side of [-1, 1]) {
			add(
				rubber,
				cable(
					[
						v3(1.46, 0, 0.01 * side),
						v3(1.515, -0.036, 0.01 * side),
						v3(1.505, -0.187, 0.01 * side),
						v3(1.465, -0.24, 0.01 * side),
					],
					0.009,
				).rotateY(angle),
			);
			add(
				rubber,
				new THREE.SphereGeometry(1, 12, 8)
					.scale(0.021, 0.098, 0.014)
					.translate(1.42, -0.36, side * 0.075)
					.rotateY(angle),
			);
		}
		const rotor = new THREE.Group();
		rotor.position.set(x, 0.133, z);
		rotor.add(
			new THREE.Mesh(blades, bladeMaterial),
			new THREE.Mesh(disk, blur),
		);
		group.add(rotor);
		propellers.push(rotor);
	}
	for (const [material, batch] of parts) {
		group.add(
			new THREE.Mesh(
				mergeGeometries(
					batch.map((geo) => (geo.index ? geo.toNonIndexed() : geo)),
				),
				material,
			),
		);
	}
	return {
		group,
		spin(time: number, speed: number) {
			bladeMaterial.opacity = 1 - 0.86 * speed;
			blur.uniforms.speed.value = speed;
			blur.visible = speed > 0;
			for (const [i, rotor] of propellers.entries())
				rotor.rotation.y = i * 1.72 + 0.4 + (i % 2 ? 1 : -1) * time * 27;
		},
	};
}
