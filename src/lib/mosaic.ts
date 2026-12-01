/**
 * The mosaic grid's tile shapes, and the `sizes` attribute each tile's image needs.
 *
 * Lives in a module (not in MosaicGrid.astro) so the geometry that decides how wide a
 * tile's image is drawn can be tested against the classes that lay the tile out. Tailwind
 * still sees every class name below: its scanner reads `.ts` files under `src/` as well
 * as `.astro`, and each one is written out whole, never assembled from numbers.
 */

export const TILE_CLASSES = {
  feature: 'col-span-2 row-span-2 md:col-span-3 md:row-span-2',
  wide: 'col-span-2 row-span-1',
  tall: 'col-span-1 row-span-2',
  small: 'col-span-1 row-span-1',
} as const;

export type TileType = keyof typeof TILE_CLASSES;

// Cycled by index for a rhythm that reads as curated rather than repetitive: an opening
// feature, small accents, a couple of wide beats, and tall slots that double as the
// natural home for any portrait-oriented photo (see tileTypeFor below).
export const PATTERN: TileType[] = ['feature', 'small', 'small', 'tall', 'small', 'wide', 'small', 'small', 'wide', 'tall', 'small'];

export function tileTypeFor(aspectRatio: number, index: number): TileType {
  const isPortrait = aspectRatio < 0.85;
  return isPortrait ? 'tall' : PATTERN[index % PATTERN.length];
}

/** Columns x rows each tile spans, below and from the `md` breakpoint. Mirrors
 *  `TILE_CLASSES`; tests/lib/mosaic.test.ts parses the classes to keep the two in step. */
export const TILE_SPANS: Record<TileType, { base: readonly [number, number]; md: readonly [number, number] }> = {
  feature: { base: [2, 2], md: [3, 2] },
  wide: { base: [2, 1], md: [2, 1] },
  tall: { base: [1, 2], md: [1, 2] },
  small: { base: [1, 1], md: [1, 1] },
};

/*
 * The grid itself (MosaicGrid.astro + the gallery pages' `px-2 md:px-6` wrapper):
 *   below md  2 columns, gap-1 (4px),  rows clamp(120px, 32vw, 220px),  8px side padding
 *   from md   6 columns, gap-2 (8px),  rows clamp(90px, 13vw, 170px),   24px side padding
 * Pages that give the grid more padding only make the real tiles narrower than computed
 * here, which rounds the right way: a slightly larger file costs bytes, a smaller one is
 * visibly soft.
 */
const MD_BREAKPOINT = 768;
const GRID = {
  base: { padding: 8, gap: 4, cols: 2, rowMin: 120, rowVw: 0.32, rowMax: 220 },
  md: { padding: 24, gap: 8, cols: 6, rowMin: 90, rowVw: 0.13, rowMax: 170 },
} as const;

const clamp = (min: number, value: number, max: number) => Math.min(max, Math.max(min, value));

function tileBox(type: TileType, viewport: number): { width: number; height: number } {
  const desktop = viewport >= MD_BREAKPOINT;
  const g = desktop ? GRID.md : GRID.base;
  const [cols, rows] = desktop ? TILE_SPANS[type].md : TILE_SPANS[type].base;

  const columnWidth = (viewport - g.padding * 2 - g.gap * (g.cols - 1)) / g.cols;
  const rowHeight = clamp(g.rowMin, viewport * g.rowVw, g.rowMax);
  return {
    width: cols * columnWidth + (cols - 1) * g.gap,
    height: rows * rowHeight + (rows - 1) * g.gap,
  };
}

/**
 * CSS px the tile's photo is drawn at, horizontally, at a given viewport width.
 *
 * Tiles are `object-cover`, so the image is scaled until it covers the whole box: it is as
 * wide as the box, or — when the box is taller than the photo's shape — as wide as the
 * box's height times the aspect ratio. That second case is not rare: landscape photographs
 * are routinely placed in `tall` slots (the pattern assigns by index), where the drawn
 * width is about twice the slot's.
 */
export function drawnWidth(type: TileType, aspectRatio: number, viewport: number): number {
  const ratio = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
  const { width, height } = tileBox(type, viewport);
  return Math.max(width, height * ratio);
}

/** Upper end of each viewport range, evaluated there because the drawn width only grows as
 *  the viewport does (columns widen; the row height clamps and then stops growing), so the
 *  widest point in a range is its last pixel. */
const SEGMENTS = [
  { from: 1920, at: 2560 },
  { from: 1440, at: 1919 },
  { from: 1024, at: 1439 },
  { from: MD_BREAKPOINT, at: 1023 },
  { from: 480, at: MD_BREAKPOINT - 1 },
] as const;
const SMALLEST_AT = 479;

/**
 * The `sizes` attribute for a tile's `srcset`.
 *
 * Plain media queries with `px` values, deliberately — not `calc()`/`min()`/`clamp()`. A
 * browser that rejects one `sizes` entry discards the attribute and falls back to `100vw`,
 * which would make every tile download the largest file and silently erase the whole point
 * of having smaller ones. Pixel breakpoints can't fail that way, and because the drawn
 * width is monotone in the viewport, taking each range's upper end loses nothing.
 */
export function tileSizes(type: TileType, aspectRatio: number): string {
  const px = (viewport: number) => `${Math.ceil(drawnWidth(type, aspectRatio, viewport))}px`;
  return [...SEGMENTS.map((s) => `(min-width: ${s.from}px) ${px(s.at)}`), px(SMALLEST_AT)].join(', ');
}
