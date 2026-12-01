// pnpm backfill-variants [--dry-run] [--limit=<n>]
//
// Creates the smaller WebP renditions (640 / 1280px) for photographs ingested before they
// existed, from the public derivative already in storage, and records them in
// `storage.variants`. Until a photograph has them the site simply keeps serving it the
// full 2000px derivative everywhere, so this is safe to run at any time after deploying —
// and safe to re-run: photographs that already have renditions are skipped, and one that
// fails is reported and left for the next run.
//
// Run it locally, like `pnpm ingest`: it downloads each derivative, so it wants a decent
// connection and the same STORAGE_DRIVER / credentials the app uses.
//
//   --dry-run    work out the renditions and report them; write nothing
//   --limit=N    only the first N photographs that need it (try a handful first)
import { getDb } from '../src/lib/db.ts';
import { backfillVariants, findPhotosNeedingVariants } from '../src/lib/variantBackfill.ts';
import { getDbConfig, getStorageAdapter } from './config.ts';

function parseArgs(argv: string[]) {
  const limitArg = argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Number.parseInt(limitArg.split('=')[1] ?? '', 10) : undefined;
  if (limitArg && (!limit || limit < 1)) {
    console.error('--limit must be a positive integer.');
    process.exit(1);
  }
  return { dryRun: argv.includes('--dry-run'), limit };
}

async function main() {
  const { dryRun, limit } = parseArgs(process.argv.slice(2));

  const db = await getDb(getDbConfig());
  const storage = getStorageAdapter();

  const photos = await findPhotosNeedingVariants(db, limit);
  if (photos.length === 0) {
    console.log('Nothing to do: every photograph already has its renditions.');
    process.exit(0);
  }
  console.log(`${dryRun ? '[dry-run] ' : ''}Building renditions for ${photos.length} photograph(s)…`);

  const result = await backfillVariants(db, storage, photos, { dryRun, onProgress: (line) => console.log(line) });

  console.log(`\nDone: ${result.updated.length} ${dryRun ? 'would be ' : ''}updated, ${result.failed.length} failed.`);
  if (result.failed.length > 0) {
    console.log('Failed photographs (re-run to retry them):');
    for (const { slug, error } of result.failed) console.log(`  - ${slug}: ${error}`);
  }
  process.exit(result.failed.length > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
