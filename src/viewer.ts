// Runs inside the PDF. The document opens as a finished, static resume and only changes if this script does.

import { COLS, HERO, HERO_POINTERS, INKS, ROWS, STAGE, STAGE_POINTERS, type View } from './grid.ts';
import { clipRow, createDots, printFlood, printGlow, printRow, QUALITY, render, type Pose } from './render.ts';
import { compile, SCENES, type Distance } from './scenes.ts';

type Field = { value: string; display: number };
type KeyEvent = { value: string; change: string; selStart: number; selEnd: number; willCommit: boolean };

declare const app: { viewerType: string; setInterval(code: string, ms: number): unknown };
declare const display: { visible: number; hidden: number };
declare function getField(name: string): Field | null;
declare let event: KeyEvent;

const OPEN_MS = 1500;

function field(name: string): Field {
	const found = getField(name);
	if (!found) throw new Error(`Missing field ${name}`);
	return found;
}

function start() {
	const inks = INKS.map((ink) => Array.from({ length: STAGE.rows }, (_, r) => field(`${ink.name}.${r}`)));
	const flood = Array.from({ length: ROWS }, (_, r) => field(`flood.${r}`));
	const glow = Array.from({ length: STAGE.rows }, (_, r) => field(`glow.${r}`));
	const glowLines = glow.map((_, r) => printGlow(r, STAGE));
	const shown = new Map<Field, string>();
	const code = field('code');
	const stats = field('stats');
	const zones = ({ prefix, cols, rows }: { prefix: string; cols: number; rows: number }) =>
		Array.from({ length: cols * rows }, (_, n) => field(`${prefix}.${n % cols}.${Math.floor(n / cols)}`));
	const stagePointers = zones(STAGE_POINTERS);
	const heroPointers = zones(HERO_POINTERS);
	const playground = ['title', 'close', 'label', 'code', 'stats'].map(field);

	const dots = createDots();
	const lines: string[] = [];
	let map: Distance = compile(SCENES[0].code)!;
	let scene = 0;
	let valid = true;

	let mode: 'resume' | 'opening' | 'playground' | 'closing' = 'resume';
	let progress = 0;
	let yaw = 0;
	let pitch = 0;
	let aimX = 0;
	let aimY = 0;
	let flash = 0;
	let sinceKick = 9;
	let time = 0;
	let last = Date.now();
	let frame = 34;
	let quality = 2;
	let statsAt = 0;
	let spent = 8;
	let tunedAt = 0;
	let clicked: (() => void) | undefined;

	const show = (f: Field, on: boolean) => {
		f.display = on ? display.visible : display.hidden;
	};
	const put = (f: Field, value: string) => {
		if ((shown.get(f) ?? '') === value) return;
		shown.set(f, value);
		f.value = value;
	};
	const pose = (): Pose => ({
		yaw: 0.5 + time * 0.35 + yaw,
		pitch: 0.35 + pitch,
		time,
		flash,
	});

	// Benchmark: draw the small picture a few times. Too slow means the page simply stays a resume.
	const begin = Date.now();
	let rounds = 0;
	do {
		render(dots, HERO, pose(), map, 1);
		rounds++;
	} while (Date.now() - begin < 60);
	const roundMs = (Date.now() - begin) / rounds;
	if (roundMs > 80) return;
	quality = roundMs < 5 ? 1 : roundMs < 14 ? 2 : 3;

	const paintScenes = () => {
		SCENES.forEach((_, n) => {
			show(field(`scene.${n}`), mode === 'playground' && n !== scene);
			show(field(`scene.${n}.on`), mode === 'playground' && n === scene);
		});
	};

	const setMode = (next: typeof mode) => {
		mode = next;
		if (mode === 'resume') glow.forEach((f, r) => put(f, r < HERO.rows ? printGlow(r, HERO) : ''));
		const inside = mode === 'playground';
		for (const p of stagePointers) show(p, inside);
		for (const p of heroPointers) show(p, mode === 'resume');
		for (const f of playground) show(f, inside);
		show(field('open'), mode === 'resume');
		if (inside) show(field('black'), true);
		paintScenes();
	};

	const viewNow = (): View => {
		if (mode === 'resume') return HERO;
		if (mode === 'playground') return STAGE;
		const k = progress * progress * (3 - 2 * progress);
		const mix = (a: number, b: number) => a + (b - a) * k;
		return {
			...STAGE,
			centerCol: mix(HERO.centerCol, STAGE.centerCol),
			centerRow: mix(HERO.centerRow, STAGE.centerRow),
			radius: mix(HERO.radius, STAGE.radius),
		};
	};

	const tick = () => {
		clicked?.();
		clicked = undefined;
		const now = Date.now();
		const passed = Math.min(120, now - last);
		last = now;
		frame += (passed - frame) * 0.12;
		const dt = passed / 1000;
		time += dt;

		yaw += (aimX - yaw) * Math.min(1, dt * 5);
		pitch += (aimY - pitch) * Math.min(1, dt * 5);
		flash *= Math.exp(-dt * 4);
		sinceKick += dt;

		if (mode === 'opening' || mode === 'closing') {
			progress = Math.max(0, Math.min(1, progress + (mode === 'opening' ? passed : -passed) / OPEN_MS));
		}
		const moving = mode === 'opening' || mode === 'closing';
		const base = viewNow();
		const view = { ...base, radius: base.radius * (1 + 0.16 * Math.exp(-5 * sinceKick) * Math.sin(13 * sinceKick)) };

		dots.fill(0);
		if (moving) {
			// The black stays ahead of the shape, so the shape never lands on white paper.
			const radius = 30 * Math.min(1, progress * 8) + progress ** 1.6 * 190;
			for (let r = 0; r < ROWS; r++) {
				put(flood[r]!, printFlood(r, view, radius));
				if (r < STAGE.rows) put(glow[r]!, clipRow(glowLines[r]!, r, view, radius - 55));
			}
			render(dots, view, pose(), map, Math.max(quality, 2));
		} else {
			const before = Date.now();
			render(dots, view, pose(), map, quality);
			spent += (Date.now() - before - spent) * 0.2;
			// Text and painting cost the same at any quality, so ray marching only gets a share of what they take.
			// Going one level finer costs roughly twice as much.
			const budget = Math.max(10, Math.min(28, (frame - spent) * 0.8));
			if (now - tunedAt > 700 && (spent > budget * 1.25 || spent * 2.2 < budget)) {
				const next = quality + (spent > budget ? 1 : -1);
				if (QUALITY[next]) quality = next;
				tunedAt = now;
			}
		}

		for (let r = 0; r < STAGE.rows; r++) {
			printRow(dots, r, lines);
			for (let k = 0; k < inks.length; k++) put(inks[k]![r]!, lines[k]!);
		}

		if (mode === 'opening' && progress === 1) {
			setMode('playground');
			for (const f of flood) put(f, '');
		} else if (mode === 'closing' && progress === 0) {
			for (const f of flood) put(f, '');
			setMode('resume');
		}

		if (mode === 'playground' && now - statsAt > 400) {
			statsAt = now;
			put(
				stats,
				valid
					? `${Math.round(1000 / frame)} fps  /  ${COLS} x ${STAGE.rows} dots  /  ray marched in form fields. No WebGL, no canvas.`
					: 'Not a valid expression yet. Still drawing the last one that worked.',
			);
		}
	};

	const kick = () => {
		flash = 1;
		sinceKick = 0;
	};

	const open = () => {
		kick();
		setMode('opening');
	};
	const close = () => {
		for (let r = 0; r < ROWS; r++) put(flood[r]!, printFlood(r, STAGE, 999));
		show(field('black'), false);
		setMode('closing');
	};
	const pick = (n: number) => {
		scene = n;
		map = compile(SCENES[n]!.code)!;
		valid = true;
		code.value = SCENES[n]!.code;
		paintScenes();
		kick();
	};

	// Clicks wait for the next frame: hiding a button while Chrome is still handling its click is asking for trouble.
	const handlers = {
		tick,
		aim(x: number, y: number) {
			aimX = (x - 0.5) * 3;
			aimY = (y - 0.5) * 2;
		},
		press() {
			clicked = mode === 'resume' ? open : kick;
		},
		close() {
			if (mode === 'playground') clicked = close;
		},
		pick(n: number) {
			if (mode === 'playground') clicked = () => pick(n);
		},
		type() {
			const e = event;
			const next = e.willCommit ? e.value : e.value.slice(0, e.selStart) + e.change + e.value.slice(e.selEnd);
			const shader = compile(next);
			valid = shader !== undefined;
			if (shader) map = shader;
			statsAt = 0;
		},
	};
	Object.assign(globalThis, { shader: handlers });

	show(field('hero'), true);
	for (const row of inks) for (const f of row) show(f, true);
	for (const f of [...flood, ...glow]) show(f, true);
	setMode('resume');
	app.setInterval('shader.tick()', 16);
}

// Only Chrome's engine draws text fields fast enough. Everywhere else the resume stays a resume.
if (app.viewerType === 'pdfium') start();
