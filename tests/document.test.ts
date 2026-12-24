import { expect, test } from 'bun:test';
import resume from '../resume.json';
import { createDocument } from '../src/document.ts';
import { HERO } from '../src/grid.ts';
import { createDots, printRow, QUALITY, render } from '../src/render.ts';
import { compile, SCENES } from '../src/scenes.ts';

test('every cross-reference entry points at its object', () => {
	const pdf = createDocument(resume, '').toString('latin1');
	const table = pdf.slice(Number(pdf.match(/startxref\n(\d+)/)![1]));
	const offsets = [...table.matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]));
	expect(offsets.length).toBeGreaterThan(100);
	offsets.forEach((offset, i) => expect(pdf.startsWith(`${i + 1} 0 obj`, offset)).toBe(true));
});

test('no pointer zone lies under a button, because Chrome would send it the click', () => {
	const pdf = createDocument(resume, '').toString('latin1');
	const widgets = [...pdf.matchAll(/\/T \((.*?)\) .*?\/Rect \[(.*?)\]/g)].map((m) => ({ name: m[1]!, rect: m[2]!.split(' ').map(Number) }));
	const under = (zones: RegExp, buttons: RegExp) =>
		widgets.filter(({ name, rect: a }) => zones.test(name) && widgets.some(({ name: other, rect: b }) =>
			buttons.test(other) && a[0]! < b[2]! && b[0]! < a[2]! && a[1]! < b[3]! && b[1]! < a[3]!));
	expect(under(/^h\./, /^open$/)).toEqual([]);
	expect(under(/^p\./, /^(close|code|scene\..*)$/)).toEqual([]);
	expect(under(/^h\./, /^hero$/).length).toBeGreaterThan(0);
});

test('refuses a resume that does not fit on the page', () => {
	expect(() => createDocument({ ...resume, work: [...resume.work, ...resume.work] }, '')).toThrow('too tall');
});

test('refuses characters the bundled fonts cannot draw', () => {
	expect(() => createDocument({ ...resume, role: 'Grafiker №1' }, '')).toThrow('№');
});

test.each(SCENES.map((scene) => [scene.name, scene.code]))('%s covers a similar area at every quality', (_, code) => {
	const covered = QUALITY.map((_, quality) => {
		const dots = createDots();
		render(dots, HERO, { yaw: 0.5, pitch: 0.35, time: 1, flash: 0 }, compile(code)!, quality);
		return dots.filter((dot) => dot > 0).length;
	});
	expect(covered[0]).toBeGreaterThan(300);
	for (const count of covered) expect(Math.abs(count / covered[0]! - 1)).toBeLessThan(0.2);
});

test('a printed row puts each dot in its own column', () => {
	const dots = createDots();
	dots[3] = 24;
	dots[5] = 32 + 1;
	dots[7] = 24;
	const lines: string[] = [];
	printRow(dots, 0, lines);
	expect(lines).toEqual(['   X   X', '     A', '', '']);
});

test.each(['', 'x +', 'nope(x)', '"text"', '1/0', 'x; y'])('does not compile %p', (code) => {
	expect(compile(code)).toBeUndefined();
});
