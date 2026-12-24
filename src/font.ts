// A tiny TrueType writer: just enough to embed a font whose glyphs are pictures, not letters.

export type Point = { x: number; y: number; on: boolean };
export type Contour = Point[];
export type Glyph = { code: number; contours: Contour[] };

export const UNITS_PER_EM = 1000;

const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const pad4 = (bytes: number[]) => [...bytes, ...Array<number>((4 - (bytes.length % 4)) % 4).fill(0)];

function bounds(contours: Contour[]) {
	const points = contours.flat();
	const xs = points.map((p) => p.x);
	const ys = points.map((p) => p.y);
	return { xMin: Math.min(...xs), yMin: Math.min(...ys), xMax: Math.max(...xs), yMax: Math.max(...ys) };
}

function encodeGlyph(contours: Contour[]) {
	if (contours.length === 0) return [];
	const box = bounds(contours);
	const out = [...u16(contours.length), ...u16(box.xMin), ...u16(box.yMin), ...u16(box.xMax), ...u16(box.yMax)];
	let last = -1;
	for (const contour of contours) out.push(...u16((last += contour.length)));
	out.push(...u16(0));
	const points = contours.flat();
	for (const p of points) out.push(p.on ? 1 : 0);
	for (const axis of ['x', 'y'] as const) {
		let previous = 0;
		for (const p of points) {
			out.push(...u16(p[axis] - previous));
			previous = p[axis];
		}
	}
	return pad4(out);
}

/** Every glyph is one em wide, so rows of text line up as a pixel grid. */
export function buildFont(glyphs: Glyph[]): Uint8Array {
	const sorted = [...glyphs].sort((a, b) => a.code - b.code);
	const all: Contour[][] = [[], ...sorted.map((g) => g.contours)];
	const count = all.length;

	const glyf: number[] = [];
	const loca: number[] = [];
	for (const contours of all) {
		loca.push(...u32(glyf.length));
		for (const byte of encodeGlyph(contours)) glyf.push(byte);
	}
	loca.push(...u32(glyf.length));

	const box = bounds(all.filter((c) => c.length > 0).flat());
	const maxPoints = Math.max(...all.map((c) => c.flat().length));
	const maxContours = Math.max(...all.map((c) => c.length));

	// cmap format 4 with one segment per glyph.
	const segments = sorted.length + 1;
	const power = 2 ** Math.floor(Math.log2(segments));
	const cmap4 = [
		...u16(segments * 2),
		...u16(power * 2),
		...u16(Math.log2(power)),
		...u16((segments - power) * 2),
		...sorted.flatMap((g) => u16(g.code)),
		...u16(0xffff),
		...u16(0),
		...sorted.flatMap((g) => u16(g.code)),
		...u16(0xffff),
		...sorted.flatMap((g, i) => u16(i + 1 - g.code)),
		...u16(1),
		...Array<number>(segments * 2).fill(0),
	];
	const subtable = [...u16(4), ...u16(cmap4.length + 6), ...u16(0), ...cmap4];
	const cmap = [...u16(0), ...u16(1), ...u16(3), ...u16(1), ...u32(12), ...subtable];

	const tables: Record<string, number[]> = {
		cmap,
		glyf,
		head: [
			...u32(0x00010000), ...u32(0x00010000), ...u32(0), ...u32(0x5f0f3cf5), ...u16(3), ...u16(UNITS_PER_EM),
			...Array<number>(16).fill(0),
			...u16(box.xMin), ...u16(box.yMin), ...u16(box.xMax), ...u16(box.yMax),
			...u16(0), ...u16(8), ...u16(2), ...u16(1), ...u16(0),
		],
		hhea: [
			...u32(0x00010000), ...u16(UNITS_PER_EM), ...u16(0), ...u16(0), ...u16(UNITS_PER_EM),
			...Array<number>(22).fill(0), ...u16(count),
		],
		hmtx: all.flatMap((c) => [...u16(UNITS_PER_EM), ...u16(c.length > 0 ? bounds(c).xMin : 0)]),
		loca,
		maxp: [
			...u32(0x00010000), ...u16(count), ...u16(maxPoints), ...u16(maxContours), ...u16(0), ...u16(0), ...u16(1),
			...Array<number>(16).fill(0),
		],
	};

	const names = Object.keys(tables).sort();
	const tablePower = 2 ** Math.floor(Math.log2(names.length));
	const header = [
		...u32(0x00010000), ...u16(names.length), ...u16(tablePower * 16), ...u16(Math.log2(tablePower)),
		...u16((names.length - tablePower) * 16),
	];
	let offset = header.length + names.length * 16;
	const body: number[] = [];
	for (const name of names) {
		const data = pad4(tables[name]!);
		let sum = 0;
		for (let i = 0; i < data.length; i += 4) {
			sum = (sum + ((data[i]! << 24) | (data[i + 1]! << 16) | (data[i + 2]! << 8) | data[i + 3]!)) >>> 0;
		}
		header.push(...[...name].map((c) => c.charCodeAt(0)), ...u32(sum), ...u32(offset), ...u32(tables[name]!.length));
		for (const byte of data) body.push(byte);
		offset += data.length;
	}
	return Uint8Array.from([...header, ...body]);
}

/** A circle as eight quadratic curves. */
export function circle(cx: number, cy: number, radius: number): Contour {
	const points: Contour = [];
	const control = radius / Math.cos(Math.PI / 8);
	for (let i = 0; i < 16; i++) {
		const angle = (-i * Math.PI) / 8;
		const r = i % 2 === 0 ? radius : control;
		points.push({ x: Math.round(cx + r * Math.cos(angle)), y: Math.round(cy + r * Math.sin(angle)), on: i % 2 === 0 });
	}
	return points;
}
