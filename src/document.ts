import { buildFont, circle } from './font.ts';
import {
	CELL, dotRadius, FIRST_CODE, HERO, HERO_POINTERS, INKS, LEVELS, PAGE_HEIGHT, PAGE_WIDTH, PAPER_BLACK, ROWS, STAGE, STAGE_POINTERS,
} from './grid.ts';
import { PdfWriter, ref, refs, text } from './pdf.ts';
import { createDots, printGlow, printRow, render } from './render.ts';
import { compile, SCENES } from './scenes.ts';
import { encode, Typeface } from './typeface.ts';

export type Resume = {
	name: string[];
	role: string;
	summary: string;
	contact: string[];
	work: { title: string; subtitle: string; aside: string; points: string[] }[];
	sidebar: { heading: string; lines: string[] }[];
};

type Rgb = readonly [number, number, number];
type Rect = [left: number, bottom: number, right: number, top: number];

const WHITE: Rgb = [1, 1, 1];
const TEXT: Rgb = [0.1, 0.1, 0.13];
const QUIET: Rgb = [0.4, 0.4, 0.46];
const ACCENT: Rgb = [0.8, 0.04, 0.4];
const YELLOW = INKS[2].rgb;
const PANEL: Rgb = [0.11, 0.11, 0.15];

const MARGIN = 40;
const HEADER_BOTTOM = PAGE_HEIGHT - HERO.rows * CELL;
const BODY = 10.5;
const LEADING = 15;
// Hidden and NoView. Preview on macOS ignores Hidden alone, and showing a field in Chrome clears both.
const HIDDEN = 2 | 32;
const READ_ONLY = 1;
const PUSH_BUTTON = 65536;

const n = (value: number) => String(Number(value.toFixed(3)));
const color = (rgb: Rgb) => rgb.map(n).join(' ');
const action = (code: string) => `<< /S /JavaScript /JS ${text(code)} >>`;

const fonts = {
	black: new Typeface(`${import.meta.dirname}/../fonts/Archivo-Black.ttf`),
	bold: new Typeface(`${import.meta.dirname}/../fonts/Archivo-Bold.ttf`),
	regular: new Typeface(`${import.meta.dirname}/../fonts/Archivo-Regular.ttf`),
	mono: new Typeface(`${import.meta.dirname}/../fonts/JetBrainsMono-Medium.ttf`),
};
type FontName = keyof typeof fonts;

function drawResume(resume: Resume) {
	const out: string[] = [];
	const write = (value: string, x: number, y: number, font: FontName, size: number, rgb: Rgb) =>
		out.push(`BT /${font} ${size} Tf ${color(rgb)} rg ${n(x)} ${n(y)} Td ${encode(value)} Tj ET`);
	const paragraph = (value: string, x: number, y: number, width: number, size: number, rgb: Rgb, leading: number) => {
		const lines = fonts.regular.wrap(value, size, width);
		lines.forEach((line, i) => write(line, x, y - i * leading, 'regular', size, rgb));
		return y - lines.length * leading;
	};

	out.push(`${color(PAPER_BLACK)} rg 0 ${n(HEADER_BOTTOM)} ${PAGE_WIDTH} ${n(PAGE_HEIGHT - HEADER_BOTTOM)} re f`);
	out.push('/Artifact BMC', drawHero(), 'EMC');

	const nameWidth = HERO.col * CELL - MARGIN;
	const nameSize = Math.min(46, ...resume.name.map((line) => (nameWidth / fonts.black.width(line, 1)) * 1));
	let y = PAGE_HEIGHT - MARGIN - nameSize * 0.72;
	for (const line of resume.name) {
		write(line, MARGIN - 2, y, 'black', Number(nameSize.toFixed(2)), WHITE);
		y -= nameSize * 0.95;
	}
	write(resume.role, MARGIN, y + nameSize * 0.95 - 26, 'bold', 13, YELLOW);
	paragraph(resume.summary, MARGIN, y + nameSize * 0.95 - 46, 205, 9.5, [0.78, 0.78, 0.82], 13.5);
	resume.contact.forEach((line, i) =>
		write(line, MARGIN, HEADER_BOTTOM + 26 + (resume.contact.length - 1 - i) * 13.5, 'regular', 9.5, WHITE),
	);

	// Two columns. Whatever height is left over goes between the work items and between the side sections.
	const top = HEADER_BOTTOM - 46;
	const mainWidth = 326;
	const side = 414;
	const sideWidth = PAGE_WIDTH - MARGIN - side;
	const body = (value: string, width: number) => fonts.regular.wrap(value, BODY, width).length * LEADING;
	const workHeight = (item: Resume['work'][number]) => 36 + item.points.reduce((sum, point) => sum + body(point, mainWidth) + 5, 0);
	const sectionHeight = (section: Resume['sidebar'][number]) =>
		19 + section.lines.reduce((sum, line) => sum + body(line, sideWidth) + 2, 0);
	const gapFor = (heights: number[]) => {
		const free = top - MARGIN + 4 - heights.reduce((sum, h) => sum + h, 0);
		const gap = free / Math.max(1, heights.length - 1);
		if (gap < 8) throw new Error(`The resume is about ${Math.ceil((8 - gap) * heights.length)} points too tall for one page`);
		return Math.min(gap, 44);
	};

	const workGap = gapFor(resume.work.map(workHeight));
	y = top;
	for (const item of resume.work) {
		write(item.title, MARGIN, y, 'bold', 14, TEXT);
		write(item.aside, MARGIN + mainWidth - fonts.regular.width(item.aside, 9.5), y, 'regular', 9.5, QUIET);
		write(item.subtitle, MARGIN, y - 16, 'bold', BODY, ACCENT);
		y -= 36;
		for (const point of item.points) y = paragraph(point, MARGIN, y, mainWidth, BODY, TEXT, LEADING) - 5;
		y -= workGap;
	}

	const sectionGap = gapFor(resume.sidebar.map(sectionHeight));
	y = top;
	for (const section of resume.sidebar) {
		write(section.heading, side, y, 'bold', 11.5, ACCENT);
		y -= 19;
		for (const line of section.lines) y = paragraph(line, side, y, sideWidth, BODY, TEXT, LEADING) - 2;
		y -= sectionGap;
	}
	return out.join('\n');
}

/** Lines of dots as drawing commands. A very short line with round ends is a circle. Preview drops lines of no length. */
function drawDots(lines: string[], rgb: Rgb) {
	const bySize = new Map<number, string[]>();
	lines.forEach((line, r) => {
		[...line].forEach((char, c) => {
			if (char === ' ') return;
			const level = char.charCodeAt(0) - FIRST_CODE + 1;
			const x = (c + 0.5) * CELL;
			const y = n(PAGE_HEIGHT - (r + 0.5) * CELL);
			bySize.set(level, [...(bySize.get(level) ?? []), `${n(x)} ${y} m ${n(x + 0.01)} ${y} l`]);
		});
	});
	const paths = [...bySize].flatMap(([level, dots]) => [`${n(dotRadius(level) * 2 * CELL)} w`, ...dots, 'S']);
	return `1 J ${color(rgb)} RG\n${paths.join('\n')}`;
}

/** The first frame, printed into the page itself so viewers without scripting still show it. */
function drawHero() {
	const dots = createDots();
	render(dots, HERO, { yaw: 0.5, pitch: 0.35, time: 0, flash: 0 }, compile(SCENES[0].code)!, 0);
	const rows = Array.from({ length: HERO.rows }, (_, r) => {
		const lines: string[] = [];
		printRow(dots, r, lines);
		return lines;
	});
	const glow = Array.from({ length: HERO.rows }, (_, r) => printGlow(r, HERO));
	return ['q', drawDots(glow, INKS[0].rgb), ...INKS.map((ink, k) => drawDots(rows.map((lines) => lines[k]!), ink.rgb)), 'Q'].join('\n');
}

function embedDots(pdf: PdfWriter) {
	const ttf = buildFont([
		{ code: 32, contours: [] },
		...Array.from({ length: LEVELS }, (_, i) => ({
			code: FIRST_CODE + i,
			contours: [circle(500, 500, Math.round(dotRadius(i + 1) * 1000))],
		})),
	]);
	const file = pdf.stream(ttf, `/Length1 ${ttf.length}`);
	const descriptor = pdf.add(
		`<< /Type /FontDescriptor /FontName /Dots /Flags 32 /FontBBox [-220 -220 1220 1220] /ItalicAngle 0 /Ascent 1000 /Descent 0 /CapHeight 1000 /StemV 80 /FontFile2 ${ref(file)} >>`,
	);
	const widths = Array<number>(LEVELS + FIRST_CODE - 32).fill(1000).join(' ');
	return pdf.add(
		`<< /Type /Font /Subtype /TrueType /BaseFont /Dots /FirstChar 32 /LastChar ${FIRST_CODE + LEVELS - 1} /Widths [${widths}] /Encoding /WinAnsiEncoding /FontDescriptor ${ref(descriptor)} >>`,
	);
}

export function createDocument(resume: Resume, viewer: string): Buffer {
	const pdf = new PdfWriter();
	const pages = pdf.reserve();
	const page = pdf.reserve();
	const names = Object.keys(fonts) as FontName[];
	const fontDict = `<< /dots ${ref(embedDots(pdf))} ${names.map((name) => `/${name} ${ref(fonts[name].embed(pdf, `Embedded-${name}`))}`).join(' ')} >>`;

	const fields: number[] = [];
	const add = (name: string, [l, b, r, t]: Rect, type: 'Tx' | 'Btn', flags: number, rest: string) =>
		fields.push(
			pdf.add(
				`<< /Type /Annot /Subtype /Widget /FT /${type} /T ${text(name)} /F ${HIDDEN} /Ff ${flags} /Rect [${[l, b, r, t].map(n).join(' ')}] /P ${ref(page)} ${rest} >>`,
			),
		);
	// These have no ready-made appearance on purpose. macOS ignores the hidden flag and would draw it,
	// while Chrome makes its own once the script shows the field.
	const button = (name: string, rect: Rect, caption: string, fill: Rgb, ink: Rgb, click: string) =>
		add(
			name, rect, 'Btn', PUSH_BUTTON,
			`/DA (${color(ink)} rg /bold 9.5 Tf) /MK << /BG [${color(fill)}] /CA ${text(caption)} >> /AA << /D ${action(click)} >>`,
		);
	const sheet = (name: string, rect: Rect) => add(name, rect, 'Tx', READ_ONLY, `/DA (0 g /bold 9 Tf) /MK << /BG [${color(PAPER_BLACK)}] >>`);
	const label = (name: string, rect: Rect, value: string, font: FontName, size: number, rgb: Rgb) =>
		add(name, rect, 'Tx', READ_ONLY, `/V ${text(value)} /DA (${color(rgb)} rg /${font} ${size} Tf)`);
	const row = (name: string, r: number, rgb: Rgb) => {
		const bottom = PAGE_HEIGHT - (r + 1) * CELL;
		add(`${name}.${r}`, [0, bottom - 3, PAGE_WIDTH + 8, bottom + CELL + 3], 'Tx', READ_ONLY, `/DA (${color(rgb)} rg /dots ${CELL} Tf)`);
	};
	// Clicks act on mouse down: where fields overlap, Chrome sends the mouse up to the previously focused one.
	const pointer = (name: string, rect: Rect, x: number, y: number) =>
		add(name, rect, 'Btn', PUSH_BUTTON, `/AA << /E ${action(`shader.aim(${n(x)},${n(y)})`)} /D ${action('shader.press()')} >>`);

	// Later fields sit on top of earlier ones.
	sheet('hero', [HERO.col * CELL, HEADER_BOTTOM, PAGE_WIDTH, PAGE_HEIGHT]);
	for (let r = 0; r < ROWS; r++) row('flood', r, PAPER_BLACK);
	sheet('black', [0, 0, PAGE_WIDTH, PAGE_HEIGHT]);
	for (let r = 0; r < STAGE.rows; r++) row('glow', r, INKS[0].rgb);
	for (const ink of INKS) for (let r = 0; r < STAGE.rows; r++) row(ink.name, r, ink.rgb);

	const grid = ({ prefix, cols, rows }: { prefix: string; cols: number; rows: number }, [l, b, r, t]: Rect) => {
		const w = (r - l) / cols;
		const h = (t - b) / rows;
		for (let j = 0; j < rows; j++) {
			for (let i = 0; i < cols; i++) {
				pointer(`${prefix}.${i}.${j}`, [l + i * w, t - (j + 1) * h, l + (i + 1) * w, t - j * h], (i + 0.5) / cols, (j + 0.5) / rows);
			}
		}
	};
	// These must not overlap a visible button: Chrome gives the click to whichever field it finds first.
	grid(STAGE_POINTERS, [0, PAGE_HEIGHT - STAGE.rows * CELL, PAGE_WIDTH, 788]);
	grid(HERO_POINTERS, [HERO.col * CELL, HEADER_BOTTOM + 46, PAGE_WIDTH, PAGE_HEIGHT]);

	const right = PAGE_WIDTH - MARGIN;
	button('open', [right - 118, HEADER_BOTTOM + 18, right, HEADER_BOTTOM + 42], 'Open playground', YELLOW, PAPER_BLACK, 'shader.press()');
	label('title', [MARGIN - 2, 794, 250, 814], 'shader.pdf', 'black', 14, WHITE);
	button('close', [right - 108, 792, right, 816], 'Back to resume', PANEL, WHITE, 'shader.close()');

	const gap = 8;
	const width = (right - MARGIN - gap * (SCENES.length - 1)) / SCENES.length;
	SCENES.forEach((scene, i) => {
		const left = MARGIN + i * (width + gap);
		const rect: Rect = [left, 106, left + width, 130];
		button(`scene.${i}`, rect, scene.name, PANEL, WHITE, `shader.pick(${i})`);
		button(`scene.${i}.on`, rect, scene.name, YELLOW, PAPER_BLACK, 'shader.press()');
	});
	label('label', [MARGIN - 2, 82, right, 98], 'Edit the shader. Distance from (x, y, z) to the surface at time t:', 'regular', 9.5, [0.7, 0.7, 0.76]);
	add('code', [MARGIN, 54, right, 80], 'Tx', 0, `/V ${text(SCENES[0].code)} /DA (1 g /mono 8.5 Tf) /MK << /BG [0.13 0.13 0.13] >> /AA << /K ${action('shader.type()')} >>`);
	label('stats', [MARGIN - 2, 28, right, 44], '', 'mono', 7.5, [0.6, 0.6, 0.66]);

	const content = pdf.stream(drawResume(resume));
	pdf.set(
		page,
		`<< /Type /Page /Parent ${ref(pages)} /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font ${fontDict} >> /Contents ${ref(content)} /Annots ${refs(fields)} >>`,
	);
	pdf.set(pages, `<< /Type /Pages /Count 1 /Kids [${ref(page)}] >>`);
	const script = pdf.stream(viewer);
	const catalog = pdf.add(
		`<< /Type /Catalog /Pages ${ref(pages)} /Lang (en) /ViewerPreferences << /DisplayDocTitle true >> /OpenAction << /S /JavaScript /JS ${ref(script)} >> /AcroForm << /Fields ${refs(fields)} /DR << /Font ${fontDict} >> >> >>`,
	);
	return pdf.build(catalog, pdf.add(`<< /Title ${text(`${resume.name.join(' ')}, ${resume.role}`)} /Creator (shader.pdf) >>`));
}
