// A shader here is one expression: the distance from (x, y, z) to the nearest surface at time t.

export type Distance = (x: number, y: number, z: number, t: number) => number;

export const SCENES = [
	{ name: 'Knot', code: 'knot(x, y, z, t) - 0.03*sin(t)' },
	{ name: 'Gyroid', code: 'max(length(x,y,z) - 1.25, abs(gyroid(x*4.2, y*4.2, z*4.2 + t)) / 6 - 0.05)' },
	{ name: 'Liquid', code: 'blend(blend(drop(x,y,z,t), drop(y,z,x,t+2), 0.5), drop(z,x,y,t*0.7+4), 0.5)' },
	{ name: 'Sponge', code: 'sponge(x, y, z)' },
	{ name: 'Urchin', code: '(length(x,y,z) - 0.95 - 0.22*sin(7*x + t)*sin(7*y)*sin(7*z - t)) * 0.6' },
] as const;

const { abs, atan2, cos, hypot, max, min, sin, sqrt } = Math;

export const helpers = {
	length: (x: number, y: number, z = 0) => sqrt(x * x + y * y + z * z),
	ball: (x: number, y: number, z: number, radius: number) => sqrt(x * x + y * y + z * z) - radius,
	box: (x: number, y: number, z: number, size: number) => {
		const dx = abs(x) - size;
		const dy = abs(y) - size;
		const dz = abs(z) - size;
		return hypot(max(dx, 0), max(dy, 0), max(dz, 0)) + min(max(dx, dy, dz), 0);
	},
	torus: (x: number, y: number, z: number, radius: number, tube: number) => {
		const q = sqrt(x * x + y * y) - radius;
		return sqrt(q * q + z * z) - tube;
	},
	gyroid: (x: number, y: number, z: number) => sin(x) * cos(y) + sin(y) * cos(z) + sin(z) * cos(x),
	/** Smooth union: two shapes that melt together over a distance k. */
	blend: (a: number, b: number, k: number) => {
		const h = max(k - abs(a - b), 0) / k;
		return min(a, b) - h * h * k * 0.25;
	},
	/** A ball swinging through the middle and back. */
	drop: (x: number, y: number, z: number, t: number) => helpers.ball(x + sin(t) * 0.85, y + sin(t * 1.7) * 0.3, z, 0.52),
	/** A trefoil: a two-strand rope that turns one and a half times on its way around a ring. */
	knot: (x: number, y: number, z: number, t = 0) => {
		const q = sqrt(x * x + y * y) - 0.88;
		const turn = atan2(y, x) * 1.5 + t * 0.4;
		const c = cos(turn);
		const s = sin(turn);
		const u = abs(q * c + z * s) - 0.31;
		const v = z * c - q * s;
		return (sqrt(u * u + v * v) - 0.2) * 0.72;
	},
	sponge: (x: number, y: number, z: number) => {
		let d = helpers.box(x, y, z, 0.92);
		let scale = 1 / 0.92;
		for (let i = 0; i < 3; i++) {
			const ax = abs(1 - 3 * abs(wrap(x * scale)));
			const ay = abs(1 - 3 * abs(wrap(y * scale)));
			const az = abs(1 - 3 * abs(wrap(z * scale)));
			scale *= 3;
			d = max(d, (min(max(ax, ay), max(ay, az), max(az, ax)) - 1) / scale);
		}
		return d;
	},
};

/** Folds space into the repeating cell from -1 to 1. */
function wrap(v: number) {
	return v - 2 * Math.floor(v / 2) - 1;
}

const names = [
	...Object.keys(helpers),
	...['abs', 'atan2', 'ceil', 'cos', 'exp', 'floor', 'hypot', 'max', 'min', 'pow', 'round', 'sign', 'sin', 'sqrt', 'tan', 'PI'],
];
const values = names.map((name) => (name in helpers ? helpers[name as keyof typeof helpers] : Math[name as keyof Math]));

/** Turns typed text into a distance function, or returns undefined while it is not valid yet. */
export function compile(code: string): Distance | undefined {
	try {
		const shader = new Function(...names, `"use strict"; return function (x, y, z, t) { return (${code}\n); };`)(...values) as Distance;
		const probes = [shader(0.31, 0.17, -0.42, 0.5), shader(1.4, -0.9, 0.6, 2)];
		return probes.every((d) => typeof d === 'number' && Number.isFinite(d)) ? shader : undefined;
	} catch {
		return undefined;
	}
}
