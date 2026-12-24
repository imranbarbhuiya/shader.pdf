// The page is a grid of dots. Every row of dots is one line of text in a form field.

export const PAGE_WIDTH = 595;
export const PAGE_HEIGHT = 842;
export const CELL = 4.25;
export const COLS = 140;
export const ROWS = 198;

/** Dot sizes, stored in the font as the letters from "A" up. */
export const LEVELS = 24;
export const FIRST_CODE = 65;

/** Radius of a dot in cells. The largest covers its cell corner to corner. */
export const dotRadius = (level: number) => 0.72 * (level / LEVELS) ** 0.8;

export const INKS = [
	{ name: 'cyan', rgb: [0, 0.68, 0.94] },
	{ name: 'magenta', rgb: [0.96, 0.1, 0.5] },
	{ name: 'yellow', rgb: [1, 0.82, 0.05] },
	{ name: 'white', rgb: [1, 0.98, 0.93] },
] as const;

export const PAPER_BLACK = [0.027, 0.027, 0.039] as const;

/** The live picture on the closed resume, in cells. */
export const HERO = { col: 64, row: 0, cols: 76, rows: 64, centerCol: 104, centerRow: 32, radius: 20 } as const;
/** The picture once it has taken over the page. */
export const STAGE = { col: 0, row: 0, cols: COLS, rows: 166, centerCol: 70, centerRow: 86, radius: 44 } as const;

/** Invisible buttons that report where the pointer is: columns and rows on the stage and on the closed resume. */
export const STAGE_POINTERS = { prefix: 'p', cols: 17, rows: 18 } as const;
export const HERO_POINTERS = { prefix: 'h', cols: 9, rows: 6 } as const;

export type View = {
	col: number;
	row: number;
	cols: number;
	rows: number;
	centerCol: number;
	centerRow: number;
	radius: number;
};
