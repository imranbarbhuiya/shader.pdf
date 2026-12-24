import { buildPdf } from './src/bundle.ts';
import type { Resume } from './src/document.ts';

const [input = 'resume.json', output = 'shader.pdf'] = process.argv.slice(2);

const pdf = await buildPdf((await Bun.file(input).json()) as Resume);
await Bun.write(output, pdf);
console.log(`${output}: ${Math.round(pdf.length / 1024)} KB`);
