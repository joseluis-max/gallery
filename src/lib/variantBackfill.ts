import type { Db } from 'mongodb';
import { buildVariants } from './images';
import { putPhotoVariants, type PhotoDoc } from './photos';
import type { StorageAdapter } from './storage';

/** What the backfill needs from a photograph — a projection, not the whole document. */
export type BackfillCandidate = Pick<PhotoDoc, '_id' | 'slug' | 'storage'>;

export interface BackfillResult {
  /** Slugs whose renditions were written (or would have been, on a dry run). */
  updated: string[];
  failed: { slug: string; error: string }[];
}

export interface BackfillOptions {
  /** Work out the renditions and report them, but write nothing to storage or Mongo. */
  dryRun?: boolean;
  /** Photographs processed at once. Each holds a decoded 2000px image, so keep it small. */
  concurrency?: number;
  onProgress?: (line: string) => void;
}

/**
 * Photographs that predate renditions: no `storage.variants` at all. A photograph too small
 * to have any gets `[]` written, which *does* exist, so it is not picked up again next run —
 * that is what makes the whole thing safe to re-run.
 */
export async function findPhotosNeedingVariants(db: Db, limit?: number): Promise<BackfillCandidate[]> {
  const cursor = db
    .collection<PhotoDoc>('photos')
    .find({ 'storage.variants': { $exists: false } }, { projection: { slug: 1, storage: 1 } })
    .sort({ _id: 1 });
  if (limit && limit > 0) cursor.limit(limit);
  return cursor.toArray();
}

/**
 * Builds and stores the renditions for one photograph from the public derivative already
 * sitting in storage — the JPEG twin rather than the WebP, since it is the higher-quality
 * encoding and is what `processOriginal` itself builds renditions from, so a backfilled
 * photograph matches a freshly ingested one.
 */
async function backfillOne(db: Db, storage: StorageAdapter, photo: BackfillCandidate, dryRun: boolean): Promise<number[]> {
  const sourceKey = photo.storage.publicKey.replace(/\.webp$/i, '.jpg');
  const source = await storage.getObject({ bucket: 'public', key: sourceKey });
  const variants = await buildVariants(source);
  if (dryRun) return variants.map((variant) => variant.width);

  const widths = await putPhotoVariants(storage, photo.storage.publicKey, variants);
  // Deliberately no `updatedAt` bump: nothing about the photograph itself changed.
  await db.collection('photos').updateOne({ _id: photo._id }, { $set: { 'storage.variants': widths } });
  return widths;
}

/**
 * Runs `backfillOne` over `photos`. A photograph that fails — its derivative is missing, say,
 * as with a seeded photo whose files live elsewhere — is recorded and skipped; it never
 * aborts the run, because one broken photograph out of hundreds must not strand the rest.
 * It also stays unmarked, so the next run retries it.
 */
export async function backfillVariants(
  db: Db,
  storage: StorageAdapter,
  photos: readonly BackfillCandidate[],
  { dryRun = false, concurrency = 3, onProgress }: BackfillOptions = {},
): Promise<BackfillResult> {
  const result: BackfillResult = { updated: [], failed: [] };
  let next = 0;

  async function worker(): Promise<void> {
    while (next < photos.length) {
      const photo = photos[next++];
      try {
        const widths = await backfillOne(db, storage, photo, dryRun);
        result.updated.push(photo.slug);
        onProgress?.(`${dryRun ? '[dry-run] ' : ''}${photo.slug}: ${widths.length ? widths.join(', ') + 'w' : 'no renditions needed'}`);
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        result.failed.push({ slug: photo.slug, error });
        onProgress?.(`FAILED ${photo.slug}: ${error}`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, photos.length || 1)) }, worker));
  return result;
}
