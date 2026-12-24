import * as THREE from "three";
import { hash, smooth, v3 } from "../kit";

// Небо и отражение в озере рисуются за один проход. Горные хребты
// смещаются с глубиной, рябь привязана к плоскости воды в мировых координатах.
const panorama = /* glsl */ `
varying vec3 ray;
uniform float time;
float rand(vec2 p) {
	vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
	q += dot(q,q.yzx+33.33);
	return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
	vec2 i=floor(p),f=fract(p);
	f=f*f*(3.-2.*f);
	return mix(mix(rand(i),rand(i+vec2(1,0)),f.x),
	           mix(rand(i+vec2(0,1)),rand(i+1.),f.x),f.y);
}
float ridge(vec2 p) {
	return noise(p)*.64+noise(p*2.7)*.21+noise(p*6.3)*.10+noise(p*17.)*.05;
}
void main() {
	vec3 d=normalize(ray);
	float y=abs(d.y);
	float lake=step(d.y,0.);
	vec2 point=cameraPosition.xz+d.xz*cameraPosition.y/max(.002,y);
	vec2 wave=point*vec2(.65,5.);
	float ripple=noise(wave+time*.65)+.5*noise(wave*2.7-time*.9)-.75;
	ripple*=smoothstep(.0,.09,y);
	y+=lake*ripple*min(.11,y*.38);
	vec3 dir=normalize(vec3(d.x,y,d.z));
	vec3 sun=normalize(vec3(-.32,.165,-1.));
	float dist=length(dir-sun);
	float glow=exp(-dist*4.);
	vec3 col=mix(vec3(.094,.221,.398),vec3(.004,.009,.033),smoothstep(.0,.54,y));
	float haze=ridge(dir.xz*5.+y*vec2(1.,27.));
	col+=vec3(.11,.145,.2)*haze*haze*exp(-y*4.);
	col+=vec3(.71,.158,.024)*glow;
	vec2 sky=dir.xz/(1.+dir.y)*370.;
	float star=rand(floor(sky));
	col+=step(.995,star)*(1.-smoothstep(.0,.22,length(fract(sky)-.5)))*smoothstep(.12,.45,y);
	float rim=dist-.097;
	col=mix(vec3(.015,.017,.041)+vec3(.12,.03,.01)*pow(min(1.,dist/.097),5.),col,smoothstep(-.003,0.,rim));
	col+=vec3(1.,.235,.035)*(.38*exp(-abs(rim)*72.)+5.2*exp(-abs(rim)*530.));
	for(int i=0;i<3;i++){
		float k=float(i);
		vec2 uv=normalize(d.xz+vec2(.0001))*(4.+k*3.)+cameraPosition.xz*.003+23.*k;
		float h=(.032+.29*ridge(uv))*(1.-k*.26)*(.32+.68*smoothstep(.04,.78,abs(d.x)));
		float slope=smoothstep(h-.002,h,y);
		vec3 rock=mix(vec3(.007,.018,.037),vec3(.07,.125,.203),1.-k*.46);
		rock+=smoothstep(.64,1.,y/max(.01,h))*vec3(.08,.106,.13)*ridge(uv*8.+y*14.);
		rock+=vec3(.32,.08,.019)*glow*(1.-.4*k);
		col=mix(rock,col,slope);
	}
	if(lake>.5){
		col*=vec3(.55,.65,.72)*exp(-y*2.4);
		col+=vec3(.016,.052,.095)*(.67+ripple)*(.4+y);
		col+=vec3(.35,.225,.113)*smoothstep(.41,.69,ripple)*glow;
	}
	gl_FragColor=vec4(col*.214,1.);
}`;

export function makeEclipse() {
	const scene = new THREE.Scene();
	const time = { value: 0 };
	const sky = new THREE.Mesh(
		new THREE.SphereGeometry(550, 32, 20),
		new THREE.ShaderMaterial({
			side: THREE.BackSide,
			depthWrite: false,
			uniforms: { time },
			vertexShader: `varying vec3 ray;
		void main(){ ray=position; gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*ray,1.); }`,
			fragmentShader: panorama,
		}),
	);
	sky.renderOrder = -2;
	scene.add(sky);
	const key = new THREE.DirectionalLight(0xffe6d9, 1.96);
	key.position.set(6, 7, 3);
	const edge = new THREE.DirectionalLight(0xff8844, 3);
	edge.position.set(-4, 2, -6);
	const cool = new THREE.DirectionalLight(0x84cdff, 1.65);
	cool.position.set(-4, 1, 3);
	scene.add(
		new THREE.HemisphereLight(0xcfe8ff, 0x697ab9, 1.25),
		key,
		edge,
		cool,
	);

	// Берег в ближнем плане даёт параллакс при пролёте над озером.
	const rock = new THREE.ShaderMaterial({
		vertexShader: `varying vec3 world;
			void main(){
				world=(instanceMatrix*vec4(position,1.)).xyz;
				world.y=max(0.,world.y);
				gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
			}`,
		fragmentShader: `varying vec3 world;
			void main(){
				vec3 n=normalize(cross(dFdx(world),dFdy(world)));
				float light=max(0.,dot(n,normalize(vec3(-.6,.6,-1.))));
				vec3 col=vec3(.003,.008,.019)+vec3(.03,.036,.049)*light;
				col+=vec3(.015,.056,.075)*exp(-world.y*6.);
				gl_FragColor=vec4(mix(col,vec3(.015,.032,.054),smoothstep(20.,100.,distance(world,cameraPosition))),1.);
			}`,
	});
	const islands = new THREE.InstancedMesh(
		new THREE.IcosahedronGeometry(1, 1),
		rock,
		180,
	);
	const transform = new THREE.Object3D();
	for (let i = 0; i < islands.count; i++) {
		const size = 2 + hash(i + 81) * 8;
		transform.scale.set(size, size * (0.3 + hash(i + 211) * 1.1), size * 1.6);
		transform.rotation.y = hash(i) * Math.PI;
		transform.position.set(
			(i % 2 ? 1 : -1) * (32 + hash(i + 436) * 48),
			-0.53,
			34 - hash(i + 9) * 203,
		);
		transform.updateMatrix();
		islands.setMatrixAt(i, transform.matrix);
	}
	scene.add(islands);
	const positions = [];
	for (let i = 0; i < 1700; i++)
		positions.push(
			hash(i + 500) * 36 - 18,
			hash(i * 15) * 11,
			10 - hash(i + 405) * 123,
		);
	const mist = new THREE.BufferGeometry();
	mist.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
	scene.add(
		new THREE.Points(
			mist,
			new THREE.PointsMaterial({
				color: 0xffbf89,
				size: 0.023,
				transparent: true,
				opacity: 0.6,
				depthWrite: false,
			}),
		),
	);
	return { scene, time, dispose: () => islands.dispose() };
}

const amber = new THREE.Color(1.25, 0.182, 0.027);
export function makePad() {
	const pad = new THREE.Group();
	const plate = new THREE.MeshPhongMaterial({
		color: 0x172638,
		specular: 0x35485f,
		shininess: 18,
	});
	const glow = new THREE.MeshBasicMaterial({ color: amber });
	const steel = new THREE.MeshBasicMaterial({ color: 0x637c91 });
	const base = new THREE.Mesh(
		new THREE.CylinderGeometry(3.2, 3.3, 0.52, 64),
		plate,
	);
	base.position.y = -0.26;
	pad.add(base);
	for (const r of [1.32, 1.39, 2.87, 3.13]) {
		const circle = new THREE.Mesh(
			new THREE.RingGeometry(r, r + (r === 2.87 ? 0.048 : 0.014), 128),
			r === 2.87 ? glow : steel,
		);
		circle.rotation.x = -Math.PI / 2;
		circle.position.y = 0.008;
		pad.add(circle);
	}
	const ticks = new THREE.InstancedMesh(
		new THREE.BoxGeometry(0.036, 0.012, 1),
		glow,
		80,
	);
	const mark = new THREE.Object3D();
	for (let i = 0; i < ticks.count; i++) {
		const angle = (2 * Math.PI * i) / ticks.count;
		mark.scale.z = i % 10 === 0 ? 0.68 : 0.098;
		mark.position.set(2.34 * Math.sin(angle), 0.01, 2.34 * Math.cos(angle));
		mark.rotation.y = angle;
		mark.updateMatrix();
		ticks.setMatrixAt(i, mark.matrix);
	}
	pad.add(ticks);
	return { pad, dispose: () => ticks.dispose() };
}

export function makeGate() {
	const gate = new THREE.Group();
	const shell = new THREE.MeshPhongMaterial({ color: 0x283b53, shininess: 50 });
	const light = new THREE.MeshBasicMaterial({ color: amber });
	for (const side of [0, Math.PI]) {
		for (const [radius, width, material] of [
			[4.28, 0.15, shell],
			[4.09, 0.044, light],
			[4.52, 0.012, light],
		] as const) {
			const hoop = new THREE.Mesh(
				new THREE.TorusGeometry(radius, width, 8, 90, Math.PI - 0.24),
				material,
			);
			hoop.rotation.z = side + 0.12;
			gate.add(hoop);
		}
	}
	// Кольцо расходится после пролёта, освобождая обзор для камеры.
	shell.transparent = light.transparent = true;
	return {
		gate,
		update(elapsed: number) {
			const open = smooth(0, 0.82, elapsed);
			gate.visible = open < 1;
			gate.scale.setScalar(1 + open * 0.52);
			shell.opacity = light.opacity = 1 - open;
			light.color
				.copy(amber)
				.multiplyScalar(1 + 1.4 * Math.exp(-elapsed * elapsed * 16));
		},
	};
}

// Два световых следа повторяют движение концов крыла, включая крен.
export function makeRibbon(length: number) {
	const count = 80;
	const geometry = new THREE.BufferGeometry();
	const position = new THREE.BufferAttribute(new Float32Array(count * 6), 3);
	position.setUsage(THREE.DynamicDrawUsage);
	geometry.setAttribute("position", position);
	const colors = [];
	const indices = [];
	for (let i = 0; i < count; i++) {
		const a = (1 - i / (count - 1)) ** 1.4;
		for (let j = 0; j < 2; j++) colors.push(1.4 * a, 0.241 * a, 0.035 * a);
		const n = i * 2;
		if (i > 0) indices.push(n - 2, n - 1, n, n, n - 1, n + 1);
	}
	geometry.setIndex(indices);
	geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
	const ribbon = new THREE.Mesh(
		geometry,
		new THREE.MeshBasicMaterial({
			vertexColors: true,
			transparent: true,
			depthWrite: false,
			side: THREE.DoubleSide,
			blending: THREE.AdditiveBlending,
		}),
	);
	ribbon.frustumCulled = false;
	const p = v3();
	function update(
		t: number,
		side: number,
		sample: (t: number) => THREE.Object3D,
	) {
		for (let i = 0; i < count; i++) {
			const pose = sample(t - (i * length) / (count - 1));
			for (let j = 0; j < 2; j++) {
				p.set(side * (0.955 + j * 0.048), -0.69, 0.955)
					.applyQuaternion(pose.quaternion)
					.add(pose.position);
				position.setXYZ(i * 2 + j, p.x, p.y, p.z);
			}
		}
		position.needsUpdate = true;
	}
	return { ribbon, update };
}
