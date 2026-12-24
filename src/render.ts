import { COLS, FIRST_CODE, LEVELS, ROWS, type View } from './grid.ts';
import type { Distance } from './scenes.ts';

// Chrome runs PDF scripts without V8's optimizing compiler, so calls and repeated work are expensive here.
// That is why the camera maths below is written out in full instead of living in small helpers.

const CAMERA = 4.2;
const BOUND = 1.75;
const HIT = 0.005;
const BLOCK = 4;

/** From best to fastest: how many cells wide one ray is, and how many share one lighting calculation. */
export const QUALITY = [
	{ ray: 1, light: 1 },
	{ ray: 1, light: 2 },
	{ ray: 2, light: 2 },
	{ ray: 2, light: 4 },
	{ ray: 4, light: 4 },
] as const;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const DOTS = Array.from({ length: LEVELS + 1 }, (_, i) => (i === 0 ? ' ' : String.fromCharCode(FIRST_CODE + i - 1)));
const BLANK = Array.from({ length: COLS + 1 }, (_, n) => ' '.repeat(n));
const SOLID = Array.from({ length: COLS + 1 }, (_, n) => DOTS[LEVELS]!.repeat(n));

/** Ink covers area, so a dot's size follows the root of its brightness. */
const levelFor = (light: number) => Math.min(LEVELS, Math.round((1 - Math.exp(-light * 1.7)) ** 0.62 * (LEVELS + 0.5)));
const LEVEL_STEPS = 256;
const LEVEL_FOR = Uint8Array.from({ length: LEVEL_STEPS + 1 }, (_, i) => levelFor((i / LEVEL_STEPS) * 4));

export type Pose = { yaw: number; pitch: number; time: number; flash: number };

/** One byte per cell: the ink times 32, plus the dot size. Zero is bare paper. */
export const createDots = () => new Uint8Array(COLS * ROWS);

/** Ray marches the shape into `dots`, which covers the whole page. */
export function render(dots: Uint8Array, view: View, pose: Pose, map: Distance, quality: number) {
	const { ray, light } = QUALITY[quality]!;
	const { col, row, centerCol, centerRow } = view;
	const right = col + view.cols;
	const bottom = row + view.rows;
	const focal = view.radius * CAMERA;
	const flash = pose.flash;
	const t = pose.time;
	const { sqrt, max } = Math;

	const cy = Math.cos(pose.yaw);
	const sy = Math.sin(pose.yaw);
	const cx = Math.cos(pose.pitch);
	const sx = Math.sin(pose.pitch);
	// Camera axes in object space, so the shape turns while the lights stay put.
	const rx = cy, rz = -sy;
	const ux = sx * sy, uy = cx, uz = sx * cy;
	const fx = cx * sy, fy = -sx, fz = cx * cy;
	const ox = -CAMERA * fx, oy = -CAMERA * fy, oz = -CAMERA * fz;
	const keyX = 0.52 * rx + 0.66 * ux - 0.54 * fx, keyY = 0.66 * uy - 0.54 * fy, keyZ = 0.52 * rz + 0.66 * uz - 0.54 * fz;
	const fillX = -0.8 * rx - 0.15 * ux - 0.58 * fx, fillY = -0.15 * uy - 0.58 * fy, fillZ = -0.8 * rz - 0.15 * uz - 0.58 * fz;
	const rimX = 0.1 * rx - 0.86 * ux + 0.5 * fx, rimY = -0.86 * uy + 0.5 * fy, rimZ = 0.1 * rz - 0.86 * uz + 0.5 * fz;

	const spread = (BLOCK * Math.SQRT1_2) / focal;
	const reach = BOUND * view.radius * 1.12;
	const firstRow = max(row, Math.floor(centerRow - reach));
	const firstCol = max(col, Math.floor(centerCol - reach));
	const lastRow = Math.min(bottom, Math.ceil(centerRow + reach));
	const lastCol = Math.min(right, Math.ceil(centerCol + reach));

	for (let blockRow = firstRow; blockRow < lastRow; blockRow += BLOCK) {
		for (let blockCol = firstCol; blockCol < lastCol; blockCol += BLOCK) {
			// One wide ray per block finds where its cells can start, and usually that there is nothing to hit.
			let u = (blockCol + BLOCK / 2 - centerCol) / focal;
			let v = (centerRow - blockRow - BLOCK / 2) / focal;
			let scale = 1 / sqrt(u * u + v * v + 1);
			let dx = (u * rx + v * ux + fx) * scale;
			let dy = (v * uy + fy) * scale;
			let dz = (u * rz + v * uz + fz) * scale;
			const near = CAMERA * scale;
			const chord = BOUND * BOUND - CAMERA * CAMERA + near * near;
			if (chord <= 0) continue;
			const half = sqrt(chord);
			const end = near + half;
			let start = near - half;
			for (;;) {
				const d = map(ox + dx * start, oy + dy * start, oz + dz * start, t);
				const wide = spread * start;
				if (d < wide * 1.3 + HIT) break;
				start += d - wide;
				if (start > end) break;
			}
			if (start > end) continue;
			start -= spread * start;

			const stopRow = Math.min(blockRow + BLOCK, bottom);
			const stopCol = Math.min(blockCol + BLOCK, right);
			for (let quadRow = blockRow; quadRow < stopRow; quadRow += light) {
				for (let quadCol = blockCol; quadCol < stopCol; quadCol += light) {
					let lit = false;
					let cyan = 0;
					let magenta = 0;
					let yellow = 0;
					let total = 0;
					let level = 0;
					for (let r = quadRow; r < quadRow + light && r < stopRow; r += ray) {
						for (let c = quadCol; c < quadCol + light && c < stopCol; c += ray) {
							u = (c + ray / 2 - centerCol) / focal;
							v = (centerRow - r - ray / 2) / focal;
							scale = 1 / sqrt(u * u + v * v + 1);
							dx = (u * rx + v * ux + fx) * scale;
							dy = (v * uy + fy) * scale;
							dz = (u * rz + v * uz + fz) * scale;
							let s = start;
							let d = 1;
							let x = 0;
							let y = 0;
							let z = 0;
							for (let n = 0; n < 40 && s < end; n++) {
								x = ox + dx * s;
								y = oy + dy * s;
								z = oz + dz * s;
								d = map(x, y, z, t);
								if (d < HIT) break;
								s += d;
							}
							if (d >= HIT) continue;

							if (!lit) {
								lit = true;
								let nx = map(x + 0.012, y, z, t) - d;
								let ny = map(x, y + 0.012, z, t) - d;
								let nz = map(x, y, z + 0.012, t) - d;
								scale = 1 / (sqrt(nx * nx + ny * ny + nz * nz) || 1);
								nx *= scale;
								ny *= scale;
								nz *= scale;
								let open = map(x + nx * 0.22, y + ny * 0.22, z + nz * 0.22, t) * 6;
								open = open > 1 ? 1 : open < 0.12 ? 0.12 : open;
								const key = max(0, nx * keyX + ny * keyY + nz * keyZ);
								const fill = max(0, nx * fillX + ny * fillY + nz * fillZ);
								const rim = max(0, nx * rimX + ny * rimY + nz * rimZ);
								const edge = (1 - max(0, -(nx * dx + ny * dy + nz * dz))) ** 2;
								yellow = key * key * 0.95 * open;
								magenta = (fill * 0.72 + key * 0.14) * open;
								cyan = (rim * 0.75 + edge * 0.45 + 0.06) * open;
								total = yellow + magenta + cyan + key ** 24 * 1.4 + edge * edge * 0.2 + flash * edge * 1.5;
								level = LEVEL_FOR[total > 4 ? LEVEL_STEPS : (total * (LEVEL_STEPS / 4)) | 0]!;
							}
							for (let j = r; j < r + ray && j < stopRow; j++) {
								for (let i = c; i < c + ray && i < stopCol; i++) {
									// Each dot has one ink. An ordered pattern mixes them in proportion.
									const pick = BAYER[(j & 3) * 4 + (i & 3)]! * total;
									const ink = pick < cyan ? 0 : pick < cyan + magenta ? 32 : pick < cyan + magenta + yellow ? 64 : 96;
									dots[j * COLS + i] = ink + level;
								}
							}
						}
					}
				}
			}
		}
	}
}

/** Writes one row of dots as four lines of text, one per ink. */
export function printRow(dots: Uint8Array, row: number, out: string[]) {
	let a = '', b = '', c = '', d = '';
	let endA = 0, endB = 0, endC = 0, endD = 0;
	const from = row * COLS;
	for (let i = 0; i < COLS; i++) {
		const dot = dots[from + i]!;
		if (dot === 0) continue;
		const mark = DOTS[dot & 31]!;
		if (dot < 32) {
			a += i > endA ? BLANK[i - endA]! + mark : mark;
			endA = i + 1;
		} else if (dot < 64) {
			b += i > endB ? BLANK[i - endB]! + mark : mark;
			endB = i + 1;
		} else if (dot < 96) {
			c += i > endC ? BLANK[i - endC]! + mark : mark;
			endC = i + 1;
		} else {
			d += i > endD ? BLANK[i - endD]! + mark : mark;
			endD = i + 1;
		}
	}
	out[0] = a;
	out[1] = b;
	out[2] = c;
	out[3] = d;
}

/** The glow behind the shape. It never changes, so it is only drawn once. */
export function printGlow(row: number, view: View) {
	let line = '';
	let end = 0;
	const dy = (row + 0.5 - view.centerRow) / view.radius;
	for (let c = view.col; c < view.col + view.cols; c++) {
		const dx = (c + 0.5 - view.centerCol) / view.radius;
		const glow = 0.07 * Math.exp(-2.6 * Math.max(0, Math.sqrt(dx * dx + dy * dy) - 1)) - 0.008;
		if (glow <= 0) continue;
		line += BLANK[c - end]! + DOTS[levelFor(glow)]!;
		end = c + 1;
	}
	return line;
}

/** Cuts a printed row down to a circle, so it can open up with the flood. */
export function clipRow(line: string, row: number, view: View, radius: number) {
	const dy = row - view.centerRow;
	if (radius <= Math.abs(dy)) return '';
	const half = Math.sqrt(radius * radius - dy * dy);
	const from = Math.max(0, Math.ceil(view.centerCol - half));
	return BLANK[Math.min(COLS, from)]! + line.slice(from, Math.max(from, Math.floor(view.centerCol + half)));
}

/** A row of the black that floods the page: solid in the middle, dots shrinking towards the edge. */
export function printFlood(row: number, view: View, radius: number) {
	const dy = row - view.centerRow;
	if (radius <= Math.abs(dy)) return '';
	const soft = LEVELS / 0.9;
	const outer = Math.sqrt(radius * radius - dy * dy);
	const inner = radius - soft > Math.abs(dy) ? Math.sqrt((radius - soft) ** 2 - dy * dy) : 0;
	const from = Math.max(0, Math.ceil(view.centerCol - outer));
	const to = Math.min(COLS, Math.floor(view.centerCol + outer) + 1);
	const solidFrom = Math.max(0, Math.min(COLS, Math.ceil(view.centerCol - inner)));
	const solidTo = Math.max(solidFrom, Math.min(COLS, Math.floor(view.centerCol + inner)));
	const edge = (start: number, stop: number) => {
		let part = '';
		for (let c = start; c < stop; c++) {
			const dx = c - view.centerCol;
			part += DOTS[Math.max(0, Math.min(LEVELS, Math.round((radius - Math.sqrt(dx * dx + dy * dy)) * 0.9)))]!;
		}
		return part;
	};
	return BLANK[from]! + edge(from, solidFrom) + SOLID[solidTo - solidFrom]! + edge(solidTo, to);
}
