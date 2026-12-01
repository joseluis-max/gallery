import { describe, expect, it } from 'vitest';
import {
  drawnWidth,
  PATTERN,
  TILE_CLASSES,
  TILE_SPANS,
  tileSizes,
  tileTypeFor,
  type TileType,
} from '../../src/lib/mosaic.ts';

const TYPES = Object.keys(TILE_CLASSES) as TileType[];

/** `sizes` is a list of `(min-width: Npx) Mpx` entries ending in a bare fallback. */
function parseSizes(sizes: string): { from: number; px: number }[] {
  return sizes.split(', ').map((entry) => {
    const media = entry.match(/^\(min-width: (\d+)px\) (\d+)px$/);
    if (media) return { from: Number(media[1]), px: Number(media[2]) };
    const bare = entry.match(/^(\d+)px$/);
    if (!bare) throw new Error(`unparseable sizes entry: ${entry}`);
    return { from: 0, px: Number(bare[1]) };
  });
}

describe('TILE_SPANS', () => {
  it('matches the grid classes that actually lay each tile out', () => {
    // The sizes below are computed from TILE_SPANS, the layout comes from TILE_CLASSES — two
    // descriptions of one grid. If one is edited without the other, every tile's image is
    // sized for a box it no longer occupies, and nothing fails visibly.
    for (const type of TYPES) {
      const classes = TILE_CLASSES[type];
      const base = [
        Number(classes.match(/(?<![:\w-])col-span-(\d)/)![1]),
        Number(classes.match(/(?<![:\w-])row-span-(\d)/)![1]),
      ];
      const md = [
        Number(classes.match(/md:col-span-(\d)/)?.[1] ?? base[0]),
        Number(classes.match(/md:row-span-(\d)/)?.[1] ?? base[1]),
      ];
      expect([...TILE_SPANS[type].base], type).toEqual(base);
      expect([...TILE_SPANS[type].md], type).toEqual(md);
    }
  });
});

describe('tileTypeFor', () => {
  it('puts portrait photographs in tall slots and cycles the pattern for the rest', () => {
    expect(tileTypeFor(0.67, 0)).toBe('tall');
    expect(tileTypeFor(0.84, 5)).toBe('tall');
    expect(tileTypeFor(1.5, 0)).toBe(PATTERN[0]);
    expect(tileTypeFor(1.5, PATTERN.length + 3)).toBe(PATTERN[3]);
  });
});

describe('drawnWidth', () => {
  it('grows with the photo\'s shape when the box is taller than the photo needs (object-cover)', () => {
    // A 3:1 panorama in a small tile: cover is limited by height, so the image is far wider
    // than the tile itself.
    expect(drawnWidth('small', 3, 1439)).toBeGreaterThan(drawnWidth('small', 1, 1439));
  });

  it('draws a landscape photo in a tall slot about twice as wide as the slot itself', () => {
    // 1439px wide: column ~225px, row 170px, so a tall slot is ~225 x 348. A 3:2 photo
    // covering it is 348 x 1.5 = 522px wide — NOT 225. Sizing this tile for its slot
    // would have the browser pick a 640w file for a 522px (1044 device px) image.
    const px = drawnWidth('tall', 1.5, 1439);
    expect(px).toBeGreaterThan(500);
    expect(px).toBeLessThan(540);
  });

  it('is much narrower for a portrait photograph, which already fits a tall slot sideways', () => {
    expect(drawnWidth('tall', 0.67, 1439)).toBeLessThan(drawnWidth('tall', 1.5, 1439));
  });

  it('treats a missing or invalid aspect ratio as square rather than producing NaN', () => {
    for (const bad of [Number.NaN, 0, -1, Number.POSITIVE_INFINITY]) {
      expect(Number.isFinite(drawnWidth('small', bad, 1200))).toBe(true);
    }
  });
});

describe('tileSizes', () => {
  it('emits plain px breakpoints, widest viewport first, ending in a bare fallback', () => {
    for (const type of TYPES) {
      const sizes = tileSizes(type, 1.5);
      // No CSS math functions: a browser that rejects one drops the whole attribute and
      // falls back to 100vw, selecting the largest file for every tile.
      expect(sizes, type).not.toMatch(/calc|clamp|min\(|max\(|vw/);

      const entries = parseSizes(sizes);
      expect(entries[entries.length - 1].from).toBe(0);
      const froms = entries.map((e) => e.from);
      expect(froms).toEqual([...froms].sort((a, b) => b - a));
    }
  });

  it('never shrinks as the viewport grows on desktop, for every tile shape and photo shape', () => {
    for (const type of TYPES) {
      for (const aspect of [0.67, 1, 1.5, 2]) {
        const desktop = parseSizes(tileSizes(type, aspect))
          .filter((e) => e.from >= 768)
          .reverse();
        for (let i = 1; i < desktop.length; i++) {
          expect(desktop[i].px, `${type} @${aspect}`).toBeGreaterThanOrEqual(desktop[i - 1].px);
        }
      }
    }
  });

  it('sizes a landscape tile in a tall slot for the covered image, not the slot', () => {
    const at1024 = parseSizes(tileSizes('tall', 1.5)).find((e) => e.from === 1024)!;
    // A slot-width guess at ~1439px is ~245px; the covered image is ~522px.
    expect(at1024.px).toBeGreaterThan(400);
  });

  it('rounds up to whole pixels', () => {
    for (const { px } of parseSizes(tileSizes('wide', 1.333))) expect(Number.isInteger(px)).toBe(true);
  });
});
