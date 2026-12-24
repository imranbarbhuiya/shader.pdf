import { createDocument, type Resume } from './document.ts';

/** Builds the finished PDF, with the viewer script bundled into it. */
export async function buildPdf(resume: Resume) {
	const viewer = await bundleViewer();
	return createDocument(resume, viewer);
}

export async function bundleViewer() {
	const bundle = await Bun.build({ entrypoints: [`${import.meta.dir}/viewer.ts`], format: 'iife', minify: true });
	const [viewer] = bundle.outputs;
	if (!viewer) throw new Error('The viewer script produced no output');
	return viewer.text();
}
