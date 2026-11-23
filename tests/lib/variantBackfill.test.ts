import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Db, ObjectId } from 'mongodb';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalFsStorageAdapter } from '../../src/lib/storage.ts';
import { backfillVariants, findPhotosNeedingVariants, type BackfillCandidate } from '../../src/lib/variantBackfill.ts';

let dir: string;
let storage: LocalFsStorageAdapter;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'backfill-'));
  storage = new LocalFsStorageAdapter(dir);
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function putDerivative(slug: string, width = 2000, height = 1500) {
  const jpeg = await sharp({ create: { width, height, channels: 3, background: '#996633' } }).jpeg().toBuffer();
  await mkdir(join(dir, 'public'), { recursive: true });
  await writeFile(join(dir, 'public', `${slug}.jpg`), jpeg);
}

const photo = (slug: string): BackfillCandidate => ({
  _id: `id-${slug}` as unknown as ObjectId,
  slug,
  storage: { originalKey: `${slug}.jpg`, publicKey: `${slug}.webp` },
});

function mockDb() {
  const updateOne = vi.fn().mockResolvedValue({ matchedCount: 1 });
  return { db: { collection: () => ({ updateOne }) } as unknown as Db, updateOne };
}

describe('backfillVariants', () => {
  it('writes the renditions from the stored JPEG derivative and records their widths', async () => {
    await putDerivative('a');
    const { db, updateOne } = mockDb();

    const result = await backfillVariants(db, storage, [photo('a')]);

    expect(result).toEqual({ updated: ['a'], failed: [] });
    expect((await readdir(join(dir, 'public', 'variants'))).sort()).toEqual(['a-1280w.webp', 'a-640w.webp']);
    expect(updateOne).toHaveBeenCalledWith({ _id: 'id-a' }, { $set: { 'storage.variants': [640, 1280] } });
  });

  it('logs a photograph whose derivative is missing and carries on with the rest', async () => {
    await putDerivative('good-1');
    await putDerivative('good-2');
    // `broken` has no derivative in storage at all — as a seeded photograph wouldn't, locally.
    const { db, updateOne } = mockDb();
    const lines: string[] = [];

    const result = await backfillVariants(db, storage, [photo('good-1'), photo('broken'), photo('good-2')], {
      onProgress: (line) => lines.push(line),
    });

    expect(result.updated.sort()).toEqual(['good-1', 'good-2']);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].slug).toBe('broken');
    expect(lines.some((l) => l.startsWith('FAILED broken'))).toBe(true);
    // The failed one is left unmarked, so the next run retries it.
    expect(updateOne).toHaveBeenCalledTimes(2);
    expect(updateOne.mock.calls.map((c) => (c[0] as { _id: string })._id).sort()).toEqual(['id-good-1', 'id-good-2']);
  });

  it('records an empty list for a photograph too small to need renditions, so it is not retried', async () => {
    await putDerivative('tiny', 500, 400);
    const { db, updateOne } = mockDb();

    const result = await backfillVariants(db, storage, [photo('tiny')]);

    expect(result.updated).toEqual(['tiny']);
    expect(updateOne).toHaveBeenCalledWith({ _id: 'id-tiny' }, { $set: { 'storage.variants': [] } });
  });

  it('writes nothing to storage or Mongo on a dry run, but still reports the widths', async () => {
    await putDerivative('a');
    const { db, updateOne } = mockDb();
    const lines: string[] = [];

    const result = await backfillVariants(db, storage, [photo('a')], {
      dryRun: true,
      onProgress: (l) => lines.push(l),
    });

    expect(result.updated).toEqual(['a']);
    expect(updateOne).not.toHaveBeenCalled();
    await expect(readdir(join(dir, 'public', 'variants'))).rejects.toThrow();
    expect(lines[0]).toContain('640, 1280w');
  });

  it('copes with an empty list', async () => {
    const { db } = mockDb();
    expect(await backfillVariants(db, storage, [])).toEqual({ updated: [], failed: [] });
  });
});

describe('findPhotosNeedingVariants', () => {
  it('asks only for photographs with no storage.variants, projecting what the backfill needs', async () => {
    const toArray = vi.fn().mockResolvedValue([]);
    const limit = vi.fn();
    const cursor = { sort: vi.fn(), limit, toArray };
    cursor.sort.mockReturnValue(cursor);
    const find = vi.fn().mockReturnValue(cursor);
    const db = { collection: () => ({ find }) } as unknown as Db;

    await findPhotosNeedingVariants(db, 5);

    expect(find).toHaveBeenCalledWith(
      { 'storage.variants': { $exists: false } },
      { projection: { slug: 1, storage: 1 } },
    );
    expect(limit).toHaveBeenCalledWith(5);
  });
});
