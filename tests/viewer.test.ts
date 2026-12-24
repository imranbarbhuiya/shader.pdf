import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';
import resume from '../resume.json';
import { buildPdf, bundleViewer } from '../src/bundle.ts';

const HIDDEN = 1;
const VISIBLE = 0;

const pdf = (await buildPdf(resume)).toString('latin1');
const script = await bundleViewer();

/** Runs the real viewer script against the fields that are really in the PDF. */
function open(viewerType: string) {
	const fields = new Map<string, { value: string; display: number }>();
	for (const match of pdf.matchAll(/\/Subtype \/Widget .*?\/T \((.*?)\)/g)) fields.set(match[1]!, { value: '', display: HIDDEN });

	let now = 0;
	const timers: string[] = [];
	const context: Record<string, unknown> = {
		app: { viewerType, setInterval: (code: string) => timers.push(code) },
		display: { visible: VISIBLE, hidden: HIDDEN },
		getField: (name: string) => fields.get(name) ?? null,
		Date: { now: () => (now += 5) },
	};
	runInNewContext(script, context);
	const run = (code: string) => runInNewContext(code, context);
	return {
		fields,
		run,
		timers,
		visible: (name: string) => fields.get(name)?.display === VISIBLE,
		printed: (prefix: string) => [...fields].filter(([name, f]) => name.startsWith(`${prefix}.`) && f.value.trim() !== '').length,
		play(ticks: number) {
			for (let i = 0; i < ticks; i++) {
				now += 40;
				for (const timer of timers) run(timer);
			}
		},
		type(value: string) {
			context.event = { value: '', change: value, selStart: 0, selEnd: 0, willCommit: false };
			run('shader.type()');
		},
	};
}

test('hidden fields carry no artwork, because macOS would draw it', () => {
	expect(pdf).not.toContain('/AP');
});

test('every field starts as both Hidden and NoView, because Preview ignores Hidden alone', () => {
	const flags = [...pdf.matchAll(/\/Subtype \/Widget .*?\/F (\d+)/g)].map((match) => Number(match[1]));
	expect(flags.length).toBeGreaterThan(1000);
	expect(flags.every((flag) => flag === 34)).toBe(true);
});

test('stays a plain resume outside Chrome', () => {
	const doc = open('PDF.js');
	expect(doc.timers).toHaveLength(0);
	expect([...doc.fields.values()].every((f) => f.display === HIDDEN)).toBe(true);
});

test('opens the playground and comes back', () => {
	const doc = open('pdfium');
	doc.play(3);
	expect(doc.visible('open')).toBe(true);
	expect(doc.visible('code')).toBe(false);
	expect(doc.printed('magenta')).toBeGreaterThan(20);
	expect(doc.printed('flood')).toBe(0);

	doc.run('shader.press()');
	doc.play(10);
	expect(doc.printed('flood')).toBeGreaterThan(20);
	doc.play(40);
	expect(doc.visible('code')).toBe(true);
	expect(doc.visible('open')).toBe(false);

	doc.run('shader.close()');
	doc.play(50);
	expect(doc.visible('open')).toBe(true);
	expect(doc.visible('black')).toBe(false);
	expect(doc.printed('flood')).toBe(0);
}, 30_000);

test('draws what is typed, and keeps drawing when it is not valid', () => {
	const doc = open('pdfium');
	doc.run('shader.press()');
	doc.play(50);

	doc.type('ball(x, y, z, 0.1)');
	doc.play(20);
	const small = doc.printed('magenta');
	expect(small).toBeGreaterThan(0);
	expect(small).toBeLessThan(20);

	doc.type('ball(x, y,');
	doc.play(20);
	expect(doc.printed('magenta')).toBe(small);
	expect(doc.fields.get('stats')!.value).toContain('Not a valid expression');
}, 30_000);
