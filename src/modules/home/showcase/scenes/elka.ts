import type { ShowcaseProduct } from "../../content/showcase-content";
import { makeElka } from "../elka-model";
import type { ShowcaseScene } from "../engine";
import { lerp, seg, smooth, track, v3 } from "../kit";
import { makeEclipse, makeGate, makePad, makeRibbon } from "./eclipse";

const turn = Math.PI * 2;
const deck = 1.5 + 0.45 + 0.006;

export function elkaScene(product: ShowcaseProduct): ShowcaseScene {
	const acro = product.id === "fpv-drone-acro";
	const world = makeEclipse();
	const { scene } = world;
	const drone = makeElka();
	const trailLength = acro ? 2.45 : 1.1;
	const left = makeRibbon(trailLength);
	const right = makeRibbon(trailLength);
	let rotorTime = 0;
	scene.add(drone.group, left.ribbon, right.ribbon);
	const [first, second, third, fourth] = product.steps;
	const lift = first.start + first.hold;
	const end = product.finale.start;

	// Одна шкала для корпуса, светового следа и декораций. Положение
	// вычисляется заново при каждом запросе, в том числе при прокрутке назад.
	const pose = drone.group.clone(false);
	const heading = (t: number) =>
		acro ? -Math.atan(0.58 * Math.cos((t - 4) * 0.58)) : 0;
	function sample(t: number) {
		if (acro) {
			const phase = (t - 4) * 0.58;
			const rise = (t - 3) * 0.73;
			const roll = smooth(third.start + third.hold, third.end - 0.45, t);
			pose.position.set(5 * Math.sin(phase), 6 + 1.24 * Math.sin(rise), -5 * t);
			pose.rotation.set(
				-Math.PI / 2 + Math.atan(0.18 * Math.cos(rise)),
				heading(t),
				0,
				"YXZ",
			);
			pose.rotateY(-0.77 * Math.sin(phase) - turn * roll);
		} else {
			const level =
				smooth(second.start + second.hold, third.start, t) -
				smooth(fourth.start - 0.9, fourth.start + 1.2, t);
			// Разгон и торможение с постоянной скоростью в середине пролёта.
			const travel = seg(t, second.start + second.hold, fourth.start + 1.2);
			const ramp = Math.min(travel, 1 - travel);
			const distance = (ramp < 0.25 ? 2 * ramp * ramp : ramp - 0.125) / 0.75;
			const altitude =
				smooth(lift, first.end, t) - smooth(fourth.start + fourth.hold, end, t);
			pose.position.set(
				0,
				lerp(deck, 5.6, altitude),
				-66 * (travel < 0.5 ? distance : 1 - distance),
			);
			pose.rotation.set(-Math.PI * 0.5 * level, 0, 0, "YXZ");
		}
		return pose;
	}

	const pads = acro ? [] : [makePad(), makePad()];
	pads.forEach(({ pad }, i) => {
		pad.position.set(0, 0.45, -66 * i);
		scene.add(pad);
	});
	const crossings = acro
		? [5.6, 8.5, 12, 14.4, 17.6, 20.2]
		: [11.7, 13.4, 15.1];
	const gates = crossings.map((t, i) => {
		const { gate, update } = makeGate();
		const path = sample(t);
		gate.position.copy(path.position);
		gate.rotation.set(0, heading(t), 0.38 + i * 0.74);
		scene.add(gate);
		return (time: number) => update(time - t);
	});

	// Азимут, угол возвышения, удаление. Орбита непрерывна при переходе
	// от полного профиля к ракурсу сзади, даже при резкой прокрутке.
	const orbit = track(
		acro
			? [
					[0, v3(2.48, 0.29, 7.3)],
					[first.start, v3(1.48, 0.29, 5.8)],
					[lift, v3(0.42, 0.28, 6.4)],
					[first.end, v3(0.06, 0.05, 9.5)],
					[second.end, v3(-0.84, 0.56, 7.3)],
					[third.start + third.hold, v3(-0.45, 0.2, 9.6)],
					[third.end, v3(1.13, 0.14, 9.2)],
					[fourth.start + fourth.hold, v3(0.61, 0.33, 6.9)],
					[end, v3(1.66, 0.25, 7.3)],
					[product.duration, v3(2.14, 0.24, 7.7)],
				]
			: [
					[0, v3(0.37, 0.064, 6.85)],
					[first.start, v3(0.09, 0.2, 6)],
					[lift, v3(-0.48, 0.54, 6.4)],
					[first.end, v3(-0.93, 0.11, 7.3)],
					[second.start + second.hold, v3(-1.27, 0.1, 6.1)],
					[third.start, v3(-1.32, 0.27, 6.4)],
					[third.start + third.hold, v3(-0.18, 0.052, 8.7)],
					[third.end, v3(0.3, 0.38, 8.6)],
					[fourth.start + fourth.hold, v3(1.12, 0.32, 7.6)],
					[end, v3(0.5, 0.2, 7.6)],
					[product.duration, v3(-0.46, 0.13, 8.8)],
				],
	);
	const eye = v3(),
		focus = v3(),
		across = v3(),
		up = v3();
	return {
		scene,
		zero: acro ? crossings[0] : lift,
		dispose() {
			world.dispose();
			for (const pad of pads) pad.dispose();
		},
		update(ctx) {
			const { t, time, reducedMotion } = ctx;
			world.time.value = reducedMotion ? 0 : time;
			const frame = sample(t);
			const { group } = drone;
			group.position.copy(frame.position);
			group.quaternion.copy(frame.quaternion);
			const spin = acro
				? 1
				: smooth(first.start - 0.6, lift, t) - smooth(end, end + 1, t);
			if (!reducedMotion) rotorTime += ctx.dt * spin;
			drone.spin(rotorTime, spin);
			for (const updateGate of gates) updateGate(t);
			left.ribbon.visible = right.ribbon.visible =
				acro || (t > second.start + second.hold && t < fourth.start + 1.2);
			if (left.ribbon.visible) {
				left.update(t, -1, sample);
				right.update(t, 1, sample);
			}

			const { x: azimuth, y: elevation, z: radius } = orbit(t);
			const horizontal = radius * Math.cos(elevation);
			eye.set(
				horizontal * Math.sin(azimuth),
				radius * Math.sin(elevation),
				horizontal * Math.cos(azimuth),
			);
			const intro = 1 - smooth(0, first.start + 0.65, t);
			const finale = smooth(end - 0.6, end + 1.3, t);
			const wide = smooth(0.82, 1.56, ctx.camera.aspect);
			across.set(Math.cos(azimuth), 0, -Math.sin(azimuth));
			up.crossVectors(eye, across).normalize();
			focus
				.copy(group.position)
				.addScaledVector(across, -radius * 0.281 * wide * intro)
				.addScaledVector(
					up,
					radius *
						((0.109 + 0.085 * (1 - wide)) * finale +
							0.226 * intro * (1 - wide) -
							0.061 * (1 - intro) * (1 - finale)),
				);
			eye.add(focus);
			ctx.look(eye, focus, 40);
		},
	};
}
