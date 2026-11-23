import { describe, expect, it, vi } from 'vitest';
import { ObjectId, type Db } from 'mongodb';
import {
  getAdjacentPhotos,
  getGridPhotos,
  getPhotoImageUrls,
  getPhotoSrcset,
  getPublishedPhotos,
  pickNeighbours,
  publicObjectKeys,
  putPhotoVariants,
  variantKey,
} from '../../src/lib/photos.ts';
import { LocalFsStorageAdapter, type StorageAdapter } from '../../src/lib/storage.ts';

describe('getPhotoImageUrls', () => {
  const storage = new LocalFsStorageAdapter('/tmp/unused');

  it('derives the JPEG fallback key from the WebP key stored on the photo', () => {
    const urls = getPhotoImageUrls({ storage: { originalKey: 'x.jpg', publicKey: 'sea-lions-dock.webp' } }, storage);
    expect(urls.webp).toBe('/local-public/sea-lions-dock.webp');
    expect(urls.jpeg).toBe('/local-public/sea-lions-dock.jpg');
  });

  it('is case-insensitive on the .webp extension', () => {
    const urls = getPhotoImageUrls({ storage: { originalKey: 'x.jpg', publicKey: 'photo.WEBP' } }, storage);
    expect(urls.jpeg).toBe('/local-public/photo.jpg');
  });

  it('only replaces a trailing .webp, not one appearing mid-slug', () => {
    const urls = getPhotoImageUrls({ storage: { originalKey: 'x.jpg', publicKey: 'webp-launch-day.webp' } }, storage);
    expect(urls.jpeg).toBe('/local-public/webp-launch-day.jpg');
  });
});

describe('variantKey', () => {
  it('puts the rendition under variants/ with the real pixel width in the name', () => {
    expect(variantKey('sea-lions-dock.webp', 640)).toBe('variants/sea-lions-dock-640w.webp');
    expect(variantKey('photo.WEBP', 1280)).toBe('variants/photo-1280w.webp');
  });

  it('can never collide with another photograph\'s own key', () => {
    // A photograph slugged `dsc1-640w` has the key `dsc1-640w.webp`. The rendition of `dsc1`
    // lives under variants/, and slugs are [a-z0-9-] so no photograph key can contain a `/`.
    expect(variantKey('dsc1.webp', 640)).not.toBe('dsc1-640w.webp');
    expect(variantKey('dsc1.webp', 640).includes('/')).toBe(true);
  });
});

describe('getPhotoSrcset', () => {
  const storage = new LocalFsStorageAdapter('/tmp/unused');
  const photo = (variants?: number[], width = 2000) => ({
    width,
    storage: { originalKey: 'x.jpg', publicKey: 'dsc7328-2.webp', variants },
  });

  it('lists the renditions smallest first, then the full derivative at its own width', () => {
    expect(getPhotoSrcset(photo([1280, 640]), storage)).toBe(
      '/local-public/variants/dsc7328-2-640w.webp 640w, ' +
        '/local-public/variants/dsc7328-2-1280w.webp 1280w, ' +
        '/local-public/dsc7328-2.webp 2000w',
    );
  });

  it('uses the derivative\'s real width for a portrait photograph', () => {
    const srcset = getPhotoSrcset(photo([427, 853], 1333), storage)!;
    expect(srcset.endsWith('/local-public/dsc7328-2.webp 1333w')).toBe(true);
  });

  it('returns undefined for a photograph with no renditions, so callers fall back to today\'s markup', () => {
    expect(getPhotoSrcset(photo(undefined), storage)).toBeUndefined();
    expect(getPhotoSrcset(photo([]), storage)).toBeUndefined();
  });

  it('ignores widths that are not smaller than the derivative, duplicates, and junk', () => {
    expect(getPhotoSrcset(photo([2000, 2400, 0, -5, Number.NaN]), storage)).toBeUndefined();
    // One 640w candidate plus the full derivative — counted as candidates, since each URL
    // also contains "640w" in its key.
    const candidates = getPhotoSrcset(photo([640, 640]), storage)!.split(', ');
    expect(candidates).toHaveLength(2);
    expect(candidates[0].endsWith(' 640w')).toBe(true);
  });
});

describe('publicObjectKeys', () => {
  it('names the derivative, its JPEG twin and every rendition — what a delete must remove', () => {
    expect(
      publicObjectKeys({ storage: { originalKey: 'o.jpg', publicKey: 'a.webp', variants: [640, 1280] } }),
    ).toEqual(['a.webp', 'a.jpg', 'variants/a-640w.webp', 'variants/a-1280w.webp']);
  });

  it('still names the two original keys for a photograph with no renditions', () => {
    expect(publicObjectKeys({ storage: { originalKey: 'o.jpg', publicKey: 'a.webp' } })).toEqual(['a.webp', 'a.jpg']);
  });
});

describe('putPhotoVariants', () => {
  it('writes each rendition under its key and returns the widths for storage.variants', async () => {
    const putObject = vi.fn().mockResolvedValue(undefined);
    const stub = { putObject } as unknown as StorageAdapter;
    const bytes = Buffer.from('webp');

    const widths = await putPhotoVariants(stub, 'a.webp', [
      { width: 640, webp: bytes },
      { width: 1280, webp: bytes },
    ]);

    expect(widths).toEqual([640, 1280]);
    expect(putObject).toHaveBeenCalledWith({
      bucket: 'public',
      key: 'variants/a-640w.webp',
      body: bytes,
      contentType: 'image/webp',
    });
    expect(putObject).toHaveBeenCalledWith({
      bucket: 'public',
      key: 'variants/a-1280w.webp',
      body: bytes,
      contentType: 'image/webp',
    });
  });

  it('writes nothing and returns no widths when there are no renditions', async () => {
    const putObject = vi.fn();
    expect(await putPhotoVariants({ putObject } as unknown as StorageAdapter, 'a.webp', [])).toEqual([]);
    expect(putObject).not.toHaveBeenCalled();
  });
});

/** A just-enough `Db` that records how the photos collection was queried. */
function mockPhotosDb(rows: unknown[] = []) {
  const calls: { query?: unknown; projection?: unknown; sort?: unknown } = {};
  const cursor = {
    project(projection: unknown) {
      calls.projection = projection;
      return cursor;
    },
    sort(sort: unknown) {
      calls.sort = sort;
      return cursor;
    },
    toArray: async () => rows,
  };
  const db = {
    collection: () => ({
      find(query: unknown) {
        calls.query = query;
        return cursor;
      },
    }),
  } as unknown as Db;
  return { db, calls };
}

describe('getGridPhotos', () => {
  it('asks for exactly what a tile renders, and never the private original key', async () => {
    const { db, calls } = mockPhotosDb();
    await getGridPhotos(db);

    expect(calls.projection).toEqual({
      slug: 1,
      title: 1,
      aspectRatio: 1,
      lqip: 1,
      width: 1,
      'storage.publicKey': 1,
      'storage.variants': 1,
    });
    expect(JSON.stringify(calls.projection)).not.toContain('originalKey');
  });

  it('selects and orders exactly like the full-document listing', async () => {
    const grid = mockPhotosDb();
    const full = mockPhotosDb();
    const filter = { competitionId: null, tag: 'wildlife' };

    await getGridPhotos(grid.db, filter);
    await getPublishedPhotos(full.db, filter);

    expect(grid.calls.query).toEqual({ status: 'published', competitionId: null, tags: 'wildlife' });
    expect(grid.calls.query).toEqual(full.calls.query);
    expect(grid.calls.sort).toEqual(full.calls.sort);
  });

  it('treats a null competition as a real filter (portfolio), not as "no filter"', async () => {
    const withNull = mockPhotosDb();
    const without = mockPhotosDb();

    await getGridPhotos(withNull.db, { competitionId: null });
    await getGridPhotos(without.db);

    expect(withNull.calls.query).toEqual({ status: 'published', competitionId: null });
    expect(without.calls.query).toEqual({ status: 'published' });
  });
});

describe('pickNeighbours', () => {
  const list = [{ slug: 'a' }, { slug: 'b' }, { slug: 'c' }];

  it('returns both sides for a photograph in the middle', () => {
    expect(pickNeighbours(list, 'b')).toEqual({ prev: { slug: 'a' }, next: { slug: 'c' } });
  });

  it('has no previous at the start and no next at the end — it does not wrap', () => {
    expect(pickNeighbours(list, 'a')).toEqual({ prev: null, next: { slug: 'b' } });
    expect(pickNeighbours(list, 'c')).toEqual({ prev: { slug: 'b' }, next: null });
  });

  it('has neither for a set of one', () => {
    expect(pickNeighbours([{ slug: 'only' }], 'only')).toEqual({ prev: null, next: null });
  });

  it('has neither for a slug that is not in the set, or an empty set', () => {
    expect(pickNeighbours(list, 'zzz')).toEqual({ prev: null, next: null });
    expect(pickNeighbours([], 'a')).toEqual({ prev: null, next: null });
  });
});

describe('getAdjacentPhotos', () => {
  const title = (slug: string) => ({ es: slug, en: slug });
  const rows = [
    { slug: 'one', title: title('one') },
    { slug: 'two', title: title('two') },
    { slug: 'three', title: title('three') },
  ];

  it('finds the photographs either side, in the listing order', async () => {
    const { db } = mockPhotosDb(rows);
    const { prev, next } = await getAdjacentPhotos(db, { slug: 'two', competitionId: new ObjectId() });
    expect(prev?.slug).toBe('one');
    expect(next?.slug).toBe('three');
  });

  it("browses within the photograph's own competition, published only", async () => {
    const competitionId = new ObjectId();
    const { db, calls } = mockPhotosDb(rows);
    await getAdjacentPhotos(db, { slug: 'two', competitionId });
    expect(calls.query).toEqual({ status: 'published', competitionId });
  });

  it('browses the portfolio when the photograph has no competition', async () => {
    const { db, calls } = mockPhotosDb(rows);
    await getAdjacentPhotos(db, { slug: 'two', competitionId: null });
    // `competitionId: null` must reach the query — dropping it would mix every event in.
    expect(calls.query).toEqual({ status: 'published', competitionId: null });
  });

  it('uses the same total order as the grids, and only fetches what a link needs', async () => {
    const adjacent = mockPhotosDb(rows);
    const grid = mockPhotosDb();
    await getAdjacentPhotos(adjacent.db, { slug: 'two', competitionId: null });
    await getGridPhotos(grid.db, { competitionId: null });

    expect(adjacent.calls.sort).toEqual(grid.calls.sort);
    // The _id tie-break is what keeps photographs with identical `order`/`createdAt` in one
    // agreed sequence between the grid and these links.
    expect(adjacent.calls.sort).toEqual({ order: 1, createdAt: -1, _id: 1 });
    expect(adjacent.calls.projection).toEqual({ _id: 0, slug: 1, title: 1 });
  });
});
