import type { Db, ObjectId } from 'mongodb';
import type { ImageVariant } from './images';
import type { StorageAdapter } from './storage';

export interface PhotoCapture {
  camera?: string;
  lens?: string;
  iso?: number;
  aperture?: string;
  shutter?: string;
  location?: string;
  takenAt?: Date;
}

export interface PhotoPricingOverride {
  digitalPriceCents?: number;
}

export interface PhotoDoc {
  _id: ObjectId;
  slug: string;
  title: { es: string; en: string };
  description: { es: string; en: string };
  capture: PhotoCapture;
  width: number;
  height: number;
  aspectRatio: number;
  storage: {
    originalKey: string;
    publicKey: string;
    /** Pixel widths of the smaller WebP renditions that exist in the public bucket (see
     *  `variantKey`). Absent on photographs ingested before renditions existed — and that
     *  is a supported state, not a bug: `getPhotoSrcset` returns `undefined` for them and
     *  every caller falls back to the full derivative until the backfill has run. */
    variants?: number[];
  };
  lqip: string;
  tags: string[];
  /** The competition this was shot at, or `null` for portfolio work (landscape,
   *  wildlife). A single reference rather than an array: a photograph was taken at one
   *  event, and moving it between competitions is then one `$set`. */
  competitionId: ObjectId | null;
  featured: boolean;
  status: 'draft' | 'published';
  pricing?: PhotoPricingOverride;
  order?: number;
  watermarkOverride?: { widthPct?: number; insetPct?: number; opacity?: number };
  createdAt: Date;
  updatedAt: Date;
}

export interface PhotoImageUrls {
  webp: string;
  jpeg: string;
}

/** The part of a photograph that the public-image helpers read. Deliberately narrower than
 *  `PhotoDoc` so a projected document (see `getGridPhotos`, which leaves `originalKey`
 *  behind) can use them without a cast. */
type PhotoWithPublicKey = { storage: { publicKey: string; originalKey?: string } };

/** The public derivative's JPEG fallback shares the WebP key's basename — ingest.ts
 *  always writes both to the same slug. */
export function getPhotoImageUrls(photo: PhotoWithPublicKey, storage: StorageAdapter): PhotoImageUrls {
  const webpKey = photo.storage.publicKey;
  const jpegKey = webpKey.replace(/\.webp$/i, '.jpg');
  return { webp: storage.publicUrl(webpKey), jpeg: storage.publicUrl(jpegKey) };
}

/**
 * Object key of the `width`-px-wide WebP rendition of a photograph.
 *
 * Under a `variants/` prefix, not beside the derivative: slugs are `[a-z0-9-]` only, so no
 * photograph's own key can ever contain a `/` — which means a slug like `dsc1-640w` can
 * never collide with the rendition of `dsc1`. The width is the real pixel width, so the
 * same number is the key's identity and the `srcset` descriptor.
 */
export function variantKey(publicKey: string, width: number): string {
  const base = publicKey.replace(/\.webp$/i, '');
  return `variants/${base}-${width}w.webp`;
}

/** Stores each rendition under its `variantKey` and returns the widths that were written —
 *  exactly what belongs in `storage.variants`. Shared by the admin upload, the CLI ingest,
 *  the seed script and the backfill, so the key convention exists in one place. */
export async function putPhotoVariants(
  storage: StorageAdapter,
  publicKey: string,
  variants: readonly ImageVariant[],
): Promise<number[]> {
  await Promise.all(
    variants.map((variant) =>
      storage.putObject({
        bucket: 'public',
        key: variantKey(publicKey, variant.width),
        body: variant.webp,
        contentType: 'image/webp',
      }),
    ),
  );
  return variants.map((variant) => variant.width);
}

/** Every object a photograph owns in the *public* bucket: the WebP derivative, its JPEG
 *  twin, and each rendition. What deleting a photograph has to remove — missing one leaves
 *  an orphan that is still publicly readable. */
export function publicObjectKeys(photo: Pick<PhotoDoc, 'storage'>): string[] {
  const { publicKey, variants = [] } = photo.storage;
  return [
    publicKey,
    publicKey.replace(/\.webp$/i, '.jpg'),
    ...variants.map((width) => variantKey(publicKey, width)),
  ];
}

/**
 * A `srcset` for the WebP `<source>`, or `undefined` when the photograph has no smaller
 * renditions (not yet backfilled) — callers then render exactly what they did before, so
 * deploying code ahead of the backfill breaks nothing.
 *
 * The full derivative is the last, widest candidate (`photo.width` is its authoritative
 * post-rotation width), so a large or high-density screen still gets the sharp file.
 * Whoever uses this must also supply `sizes`; without it the browser assumes 100vw and
 * picks the largest file for every tile.
 */
export function getPhotoSrcset(
  photo: { width: number; storage: { publicKey: string; variants?: number[]; originalKey?: string } },
  storage: StorageAdapter,
): string | undefined {
  const widths = [...new Set(photo.storage.variants ?? [])]
    .filter((w) => Number.isFinite(w) && w > 0 && w < photo.width)
    .sort((a, b) => a - b);
  if (widths.length === 0) return undefined;

  const candidates = widths.map((w) => `${storage.publicUrl(variantKey(photo.storage.publicKey, w))} ${w}w`);
  candidates.push(`${storage.publicUrl(photo.storage.publicKey)} ${photo.width}w`);
  return candidates.join(', ');
}

/**
 * The order every listing uses — hand-set `order` first, then newest, then `_id`.
 *
 * The `_id` is a tie-break and is load-bearing: photographs uploaded through the admin carry
 * no `order` and, from one batch, often the same `createdAt`. Without a total order MongoDB
 * is free to return tied photographs differently from one query to the next, so the grid and
 * the previous/next links (see `getAdjacentPhotos`) could disagree about what follows what.
 */
const PUBLISHED_SORT = { order: 1, createdAt: -1, _id: 1 } as const;

export async function getFeaturedPhotos(db: Db, limit = 6): Promise<PhotoDoc[]> {
  return db
    .collection<PhotoDoc>('photos')
    .find({ status: 'published', featured: true })
    .sort(PUBLISHED_SORT)
    .limit(limit)
    .toArray();
}

export interface PublishedPhotosFilter {
  /** `null` selects portfolio work (photographs not tied to any competition), which is a
   *  meaningful query — hence the `in` check below rather than a truthiness test. */
  competitionId?: ObjectId | null;
  tag?: string;
}

function publishedQuery(filter: PublishedPhotosFilter): Record<string, unknown> {
  const query: Record<string, unknown> = { status: 'published' };
  // `'competitionId' in filter`, NOT `if (filter.competitionId)` — null is a real value
  // here and truthiness would silently drop the portfolio query, returning every photo.
  if ('competitionId' in filter) query.competitionId = filter.competitionId;
  if (filter.tag) query.tags = filter.tag;
  return query;
}

export async function getPublishedPhotos(db: Db, filter: PublishedPhotosFilter = {}): Promise<PhotoDoc[]> {
  return db.collection<PhotoDoc>('photos').find(publishedQuery(filter)).sort(PUBLISHED_SORT).toArray();
}

/** What a tile in a photograph grid reads, and nothing else. */
export type GridPhoto = Pick<PhotoDoc, '_id' | 'slug' | 'title' | 'aspectRatio' | 'lqip' | 'width'> & {
  storage: Pick<PhotoDoc['storage'], 'publicKey' | 'variants'>;
};

const GRID_PROJECTION = {
  slug: 1,
  title: 1,
  aspectRatio: 1,
  lqip: 1,
  width: 1,
  'storage.publicKey': 1,
  'storage.variants': 1,
} as const;

/**
 * The same photographs, in the same order, as `getPublishedPhotos` — but only the fields a
 * grid tile renders. The gallery lists every published photograph in one document, so
 * leaving behind the description, capture metadata, tags and the private `originalKey`
 * means the database ships (and the driver decodes) a fraction of what the full documents
 * weigh, on a page that is already the slowest on the site.
 */
export async function getGridPhotos(db: Db, filter: PublishedPhotosFilter = {}): Promise<GridPhoto[]> {
  return db
    .collection<PhotoDoc>('photos')
    .find(publishedQuery(filter))
    .project<GridPhoto>(GRID_PROJECTION)
    .sort(PUBLISHED_SORT)
    .toArray();
}


/** The two things a previous/next link needs from the photograph it points at. */
export type PhotoNeighbour = Pick<PhotoDoc, 'slug' | 'title'>;

/**
 * The entries either side of `slug` in `list`, or `null` at an end — no wrap-around, so the
 * first photograph has no "previous" rather than silently linking to the last. An unknown
 * slug has neither.
 */
export function pickNeighbours<T extends { slug: string }>(
  list: readonly T[],
  slug: string,
): { prev: T | null; next: T | null } {
  const index = list.findIndex((entry) => entry.slug === slug);
  if (index === -1) return { prev: null, next: null };
  return { prev: list[index - 1] ?? null, next: list[index + 1] ?? null };
}

/**
 * The photographs before and after `photo` within the set it is browsed in: its competition,
 * or the portfolio when it has none (`competitionId: null`). Same filter and same order as
 * the grids, so "next" is the tile that follows it there.
 *
 * Fetches the whole (slug, title) list and indexes into it rather than querying `$lt`/`$gt`
 * around the photograph: the sort mixes ascending and descending keys, and a photograph with
 * no `order` sorts as null, so there is no single comparison that means "comes after". The
 * list is a couple of hundred short rows at most and is fetched alongside the page's other
 * queries.
 */
export async function getAdjacentPhotos(
  db: Db,
  photo: Pick<PhotoDoc, 'slug' | 'competitionId'>,
): Promise<{ prev: PhotoNeighbour | null; next: PhotoNeighbour | null }> {
  const siblings = await db
    .collection<PhotoDoc>('photos')
    .find(publishedQuery({ competitionId: photo.competitionId }))
    .project<PhotoNeighbour>({ _id: 0, slug: 1, title: 1 })
    .sort(PUBLISHED_SORT)
    .toArray();
  return pickNeighbours(siblings, photo.slug);
}

export async function getPhotoBySlug(db: Db, slug: string): Promise<PhotoDoc | null> {
  return db.collection<PhotoDoc>('photos').findOne({ slug, status: 'published' });
}

export async function getAllTags(db: Db): Promise<string[]> {
  const tags = await db.collection<PhotoDoc>('photos').distinct('tags', { status: 'published' });
  return tags.sort();
}

/** Tags on portfolio photographs only — the portfolio page's filter chips. Competition
 *  photographs are browsed by event, not by tag, so their tags would only add noise. */
export async function getPortfolioTags(db: Db): Promise<string[]> {
  const tags = await db.collection<PhotoDoc>('photos').distinct('tags', { status: 'published', competitionId: null });
  return tags.filter(Boolean).sort();
}
