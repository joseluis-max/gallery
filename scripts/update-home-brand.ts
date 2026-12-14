// Applies the 2026-12-14 rebrand to a home page that is already saved in Mongo, where the
// code defaults no longer reach:
//   - hero title "José Valdiviezo" -> "C&C Photography" (only if it still says José's name),
//   - hero cutout -> public/home/team-cutout.webp (both photographers together),
//   - contact copy "Escríbeme" / "Write to me" -> plural, if it is still the default text.
//
//   pnpm update-home-brand            # dry run: prints what would change
//   pnpm update-home-brand --apply    # writes it, after saving the current document to home-backup-<time>.json
//
// Idempotent. Run it after the deploy that ships public/home/team-cutout.webp.
import { writeFileSync } from 'node:fs';
import { getDb } from '../src/lib/db.ts';
import { getHomeContent, HERO_GROUP_CUTOUT, saveHomeContent } from '../src/lib/homeContent.ts';
import { SITE_NAME } from '../src/lib/brand.ts';
import { getDbConfig } from './config.ts';

async function main() {
  const apply = process.argv.includes('--apply');
  const db = await getDb(getDbConfig());
  const stored = await db.collection('homeContent').findOne({ _id: 'singleton' as never });
  if (!stored) {
    console.log('No saved home page: the code defaults already carry the new brand. Nothing to do.');
    process.exit(0);
  }

  const content = await getHomeContent(db);
  const changes: string[] = [];

  for (const lang of ['es', 'en'] as const) {
    const t = content.hero.title[lang];
    if (!t || /valdiviezo/i.test(t)) {
      content.hero.title[lang] = SITE_NAME;
      changes.push(`hero.title.${lang}: "${t}" -> "${SITE_NAME}"`);
    }
  }
  if (content.hero.cutout.assetKey !== HERO_GROUP_CUTOUT) {
    changes.push(`hero.cutout: ${content.hero.cutout.assetKey ?? content.hero.cutout.photoId ?? 'none'} -> ${HERO_GROUP_CUTOUT}`);
    content.hero.cutout = { photoId: null, assetKey: HERO_GROUP_CUTOUT, treatment: content.hero.cutout.treatment };
  }
  const body = content.contact.body;
  if (body.es.includes('Escríbeme')) {
    body.es = body.es.replace('Escríbeme', 'Escríbenos');
    changes.push('contact.body.es: Escríbeme -> Escríbenos');
  }
  if (body.en.includes('Write to me')) {
    body.en = body.en.replace('Write to me', 'Write to us');
    changes.push('contact.body.en: Write to me -> Write to us');
  }

  if (changes.length === 0) {
    console.log('Already up to date.');
  } else {
    changes.forEach((c) => console.log(`- ${c}`));
    if (apply) {
      const backup = `home-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      writeFileSync(backup, JSON.stringify(stored, null, 2));
      console.log(`Backed up the saved home page to ${backup}`);
      await saveHomeContent(db, content);
      console.log('Saved.');
    } else {
      console.log('Dry run. Re-run with --apply to save.');
    }
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
