import { deflateSync } from 'node:zlib';

/** Collects PDF objects and writes them out with a cross-reference table. */
export class PdfWriter {
	private readonly objects: (Buffer | undefined)[] = [];

	reserve(): number {
		return this.objects.push(undefined);
	}

	set(id: number, body: string | Buffer) {
		this.objects[id - 1] = typeof body === 'string' ? Buffer.from(body, 'latin1') : body;
	}

	add(body: string | Buffer): number {
		const id = this.reserve();
		this.set(id, body);
		return id;
	}

	stream(data: string | Uint8Array, dict = ''): number {
		const packed = deflateSync(typeof data === 'string' ? Buffer.from(data, 'latin1') : data, { level: 9 });
		return this.add(
			Buffer.concat([
				Buffer.from(`<< ${dict} /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`, 'latin1'),
				packed,
				Buffer.from('\nendstream', 'latin1'),
			]),
		);
	}

	build(root: number, info: number): Buffer {
		const chunks = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
		let offset = chunks[0]!.length;
		const offsets: number[] = [];
		this.objects.forEach((body, i) => {
			if (!body) throw new Error(`PDF object ${i + 1} was reserved but never written`);
			const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]);
			offsets.push(offset);
			offset += chunk.length;
			chunks.push(chunk);
		});
		const size = this.objects.length + 1;
		const entries = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
		chunks.push(
			Buffer.from(
				`xref\n0 ${size}\n0000000000 65535 f \n${entries}trailer\n<< /Size ${size} /Root ${root} 0 R /Info ${info} 0 R >>\nstartxref\n${offset}\n%%EOF\n`,
			),
		);
		return Buffer.concat(chunks);
	}
}

export const ref = (id: number) => `${id} 0 R`;
export const refs = (ids: number[]) => `[${ids.map(ref).join(' ')}]`;
export const text = (value: string) => `(${value.replace(/[\\()]/g, '\\$&').replace(/\r?\n/g, '\\n')})`;
