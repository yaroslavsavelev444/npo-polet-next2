import * as THREE from "three";
import type { ShowcaseProduct } from "../../content/showcase-content";
import type { ShowcaseScene } from "../engine";
import { lerp, Net, seg, smooth, solveNet, track, v3, windowed } from "../kit";
import { makeTargetDrone } from "../models";
import { makeVooltoor } from "../vooltoor-model";
import { bagRadii, makeFall } from "./common";
import { makeTerminal } from "./terminal";

/** Ночной терминал. От общего плана через объектив к виду с борта,
 * затем камера облетает раскрытую сеть в замедленном времени. */
export function vooltoorScene(product: ShowcaseProduct): ShowcaseScene {
	const [frame, lift, video, launch, capture] = product.steps;
	const fire = launch.start + launch.hold;
	const contact = capture.start + capture.hold;
	const end = product.finale.start;
	const { scene, ground } = makeTerminal();
	const drone = makeVooltoor();
	const other = makeTargetDrone();
	other.group.scale.setScalar(1.6);
	scene.add(drone.group, other.group);

	const startY = 0.101;
	const airborne = v3(0, 5.6, 23);
	const crossing = v3(0, 6.36, 27.7);
	drone.group.position.copy(airborne);
	const muzzle = drone.mouth.getWorldPosition(v3());
	const flight = 1.2;
	// Вблизи объектива показываем только раскрытие полотна.
	const shot = { muzzle, target: crossing, flight, half: 1.2 };
	const net = new Net(16);
	scene.add(net.group);
	const tumble = makeFall(crossing, v3(-1, 0, 0.2), { push: 0.85, rest: 0.18 });
	const radii = bagRadii(0.42 * other.group.scale.x);
	const origin = v3();
	const eye = v3();
	const focus = v3();

	// Смещения от корпуса. Последняя точка — крупный план линзы.
	const closeup = track([
		[0, v3(0.56, 0.33, 0.78)],
		[frame.start, v3(0.45, 0.36, 0.76)],
		[frame.start + frame.hold, v3(0.01, 1.21, 0.17)],
		[lift.start, v3(-0.65, 0.28, 0.48)],
		[lift.start + lift.hold, v3(-0.56, 0.16, 0.47)],
		[video.start - 1, v3(-0.13, 0.072, 0.43)],
		[video.start, v3(0, 0.017, 0.18)],
	]);

	const orbit = track([
		[fire, v3(-0.64, 0.18, -1.12)],
		[fire + 1, v3(-2.1, 0.46, -1.86)],
		[capture.start, v3(-4.12, 1.08, -0.08)],
		[contact, v3(-4.4, 1.36, 2.5)],
		[contact + 1, v3(-2.33, 1.3, 4.4)],
		[end, v3(-3.4, 3.15, 4.3)],
	]);
	return {
		scene,
		zero: fire,
		update(ctx) {
			const { t, time } = ctx;
			const portrait = ctx.camera.aspect < 1;
			const wide = smooth(0.9, 1.7, ctx.camera.aspect);
			const rise = smooth(lift.start + 0.55, video.start, t);
			const cruise = smooth(video.start, launch.start, t);
			const after = t - contact;

			const rpm = smooth(lift.start - 0.66, lift.start + 0.65, t);
			const p = drone.group.position;
			p.set(0, lerp(startY, airborne.y, rise), airborne.z * cruise);
			drone.group.rotation.x = 0.08 * Math.sin(cruise * Math.PI);
			drone.spin(time * 36 * rpm, rpm);
			drone.cover.visible = t < fire;
			drone.lens.scale.setScalar(
				0.028 - 0.021 * windowed(t, video.start - 0.6, video.start + 0.3, 0.3),
			);
			ground.material.uniforms.uScale.value = lerp(0.2, 1, rise);
			if (scene.fog instanceof THREE.Fog) scene.fog.far = lerp(6, 54, rise);

			// Время почти останавливается на раскрытии, пока камера движется.
			// Общая шкала у сети и цели, в том числе при прокрутке назад.
			const elapsed = t - fire;
			const shotTime =
				after >= 0
					? flight + after
					: elapsed < 0
						? elapsed
						: flight *
							(0.6 * seg(elapsed, 0, 1.35) +
								0.4 * seg(t, fire + 1.35, contact));
			const fall = tumble.state(after);
			const target = other.group.position;
			if (after < 0) {
				const pass = smooth(video.start, launch.start, t);
				target.copy(crossing);
				target.x =
					4.4 * (1 - pass) + 0.22 * (1 - Math.max(0, shotTime) / flight);
				target.y += 0.75 * (1 - pass);
				other.group.rotation.set(0, 0, 0.14 * (1 - pass));
			} else {
				target.copy(fall.pos);
				other.group.quaternion.copy(fall.turn);
			}
			other.spin(time * 39, 1 - smooth(0, 0.4, after));
			if (elapsed < 0) {
				net.hide();
			} else {
				solveNet(
					net.nodes,
					net.n,
					shot,
					shotTime,
					after >= 0 ? { center: target, turn: fall.turn, radii } : null,
				);
				net.commit(
					smooth(0, 0.12, elapsed) * (1 - 0.48 * smooth(0, 0.6, after)),
				);
			}

			if (t < video.start) {
				const zoom = smooth(video.start - 1.3, video.start, t);
				eye.copy(p).add(closeup(t));
				focus
					.copy(p)
					.add(v3(0, 0.015 + 0.09 * (1 - smooth(0, frame.start, t)), 0));
				focus.lerp(drone.lens.getWorldPosition(origin), zoom);
				ctx.look(eye, focus, 38);
				ctx.label(
					"brace",
					"Карбон",
					drone.group.localToWorld(v3(-0.128, 0, 0)),
					windowed(t, frame.start + 0.6, lift.start - 0.6),
					{ sub: "распорка", left: false },
				);
				ctx.label(
					"lens",
					"Камера",
					origin,
					windowed(t, lift.start + 1, video.start - 0.55),
					{ sub: "цифровая", left: true },
				);
				return;
			}

			if (t < launch.start) {
				// Короткий вектор взгляда сохраняет положение камеры при
				// автоматическом отъезде на вертикальном экране.
				eye.copy(p).add(origin.set(0, 0.017, 0.22));
				focus.copy(eye).add(origin.set(0, 0.0015, 0.025));
				ctx.look(eye, focus, 43);
				ctx.label(
					"crossing",
					"БПЛА",
					target,
					windowed(t, video.start + 0.8, launch.start),
					{ accent: true },
				);
				return;
			}

			// После приземления — склейка на крупный план перехватчика.
			if (t >= end) {
				const azimuth = lerp(-0.88, 0.28, smooth(end, product.duration, t));
				eye
					.set(0.98 * Math.sin(azimuth), 0.22, 0.98 * Math.cos(azimuth))
					.add(p);
				focus.copy(p);
				focus.y += portrait ? 0.34 : 0.11;
				ctx.look(eye, focus, 41);
				return;
			}

			// Смена плана с бортовой камеры на внешнюю.
			const open = smooth(fire, fire + 1.45, t);
			eye.copy(p).add(orbit(t));
			focus
				.copy(p)
				.lerp(
					target,
					lerp(0.085, 0.76, open) + 0.24 * smooth(capture.start, contact, t),
				);
			focus.y -= 0.04 * (1 - open);
			if (portrait)
				eye.lerp(focus, 0.24 * open * (1 - smooth(contact, contact + 0.9, t)));
			const unfurl =
				smooth(fire - 0.08, fire + 0.5, t) *
				(1 - smooth(contact, contact + 0.85, t));
			ctx.look(eye, focus, 41 + 17 * wide * unfurl);
			ctx.label(
				"area",
				"2,4 × 2,4 м",
				net.nodes[portrait ? net.nodes.length - 1 : net.n - 1],
				windowed(t, fire + 1, contact, 0.38),
				{ accent: true, sub: "сеть", left: false },
			);
		},
	};
}
