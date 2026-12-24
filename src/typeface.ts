import { readFileSync } from 'node:fs';
import { type PdfWriter, ref } from './pdf.ts';

// The characters outside ASCII that the bundled fonts carry, with their WinAnsi codes.
const WIN_ANSI: Record<string, number> = { '–': 0x96, '—': 0x97, '’': 0x92, '•': 0x95, '·': 0xb7, é: 0xe9 };

function charCode(char: string) {
	const code = char.charCodeAt(0);
	if (code >= 32 && code < 127) return code;
	const mapped = WIN_ANSI[char];
	if (mapped === undefined) throw new Error(`"${char}" is not in the bundled fonts`);
	return mapped;
}

/** Text as a PDF hex string in WinAnsi. */
export const encode = (value: string) => `<${[...value].map((c) => charCode(c).toString(16).padStart(2, '0')).join('')}>`;

/** A TrueType file, read just far enough to embed it and measure text. */
export class Typeface {
	readonly bytes: Buffer;
	private readonly tables = new Map<string, number>();
	private readonly glyphs = new Map<number, number>();
	private readonly unitsPerEm: number;
	private readonly metricCount: number;

	constructor(path: string) {
		this.bytes = readFileSync(path);
		const b = this.bytes;
		for (let i = 0; i < b.readUInt16BE(4); i++) {
			const at = 12 + i * 16;
			this.tables.set(b.toString('latin1', at, at + 4), b.readUInt32BE(at + 8));
		}
		this.unitsPerEm = b.readUInt16BE(this.table('head') + 18);
		this.metricCount = b.readUInt16BE(this.table('hhea') + 34);
		this.readCharacters();
	}

	private table(name: string) {
		const offset = this.tables.get(name);
		if (offset === undefined) throw new Error(`Font has no ${name} table`);
		return offset;
	}

	private readCharacters() {
		const b = this.bytes;
		const cmap = this.table('cmap');
		for (let i = 0; i < b.readUInt16BE(cmap + 2); i++) {
			const sub = cmap + b.readUInt32BE(cmap + 4 + i * 8 + 4);
			if (b.readUInt16BE(sub) !== 4) continue;
			const size = b.readUInt16BE(sub + 6);
			for (let s = 0; s < size; s += 2) {
				const end = b.readUInt16BE(sub + 14 + s);
				const start = b.readUInt16BE(sub + 16 + size + s);
				const delta = b.readUInt16BE(sub + 16 + size * 2 + s);
				const rangeAt = sub + 16 + size * 3 + s;
				const range = b.readUInt16BE(rangeAt);
				for (let c = start; c <= end && c !== 0xffff; c++) {
					const glyph = range === 0 ? c : b.readUInt16BE(rangeAt + range + (c - start) * 2);
					if (glyph !== 0) this.glyphs.set(c, (glyph + delta) & 0xffff);
				}
			}
			return;
		}
		throw new Error('Font has no format 4 character map');
	}

	/** Width of one character in thousandths of the font size. */
	private advance(char: string) {
		const glyph = this.glyphs.get(char.charCodeAt(0)) ?? 0;
		const at = this.table('hmtx') + Math.min(glyph, this.metricCount - 1) * 4;
		return (this.bytes.readUInt16BE(at) * 1000) / this.unitsPerEm;
	}

	width(value: string, size: number) {
		return ([...value].reduce((sum, char) => sum + this.advance(char), 0) * size) / 1000;
	}

	wrap(value: string, size: number, width: number) {
		const lines: string[] = [];
		let line = '';
		for (const word of value.split(' ')) {
			const next = line ? `${line} ${word}` : word;
			if (line && this.width(next, size) > width) {
				lines.push(line);
				line = word;
			} else line = next;
		}
		return [...lines, line];
	}

	embed(pdf: PdfWriter, name: string) {
		const b = this.bytes;
		const byCode = new Map(Object.entries(WIN_ANSI).map(([char, code]) => [code, char]));
		const widths = Array.from({ length: 224 }, (_, i) => {
			const char = i < 95 ? String.fromCharCode(i + 32) : byCode.get(i + 32);
			return char ? Math.round(this.advance(char)) : 0;
		});
		const scale = (table: string, at: number) => Math.round((b.readInt16BE(this.table(table) + at) * 1000) / this.unitsPerEm);
		const file = pdf.stream(b, `/Length1 ${b.length}`);
		const box = [36, 38, 40, 42].map((at) => scale('head', at)).join(' ');
		const descriptor = pdf.add(
			`<< /Type /FontDescriptor /FontName /${name} /Flags 32 /FontBBox [${box}] /ItalicAngle 0 /Ascent ${scale('hhea', 4)} /Descent ${scale('hhea', 6)} /CapHeight 700 /StemV 80 /FontFile2 ${ref(file)} >>`,
		);
		return pdf.add(
			`<< /Type /Font /Subtype /TrueType /BaseFont /${name} /FirstChar 32 /LastChar 255 /Widths [${widths.join(' ')}] /Encoding /WinAnsiEncoding /FontDescriptor ${ref(descriptor)} >>`,
		);
	}
}
