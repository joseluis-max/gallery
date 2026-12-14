// Applies José's 2026-12-14 home page changes to a home page that is already saved in
// Mongo, where the code defaults no longer reach:
//   - adds Canon EOS Rebel T5i, Canon EOS Rebel T6, DJI Mini 3 and DJI Avata 360 to the
//     equipment section (skipping any already listed by name),
//   - points the Sony α7 III at the product photo he supplied,
//   - replaces Cristian's portrait with public/home/cristian-torres.webp.
//
//   pnpm update-home-gear            # dry run: prints what would change
//   pnpm update-home-gear --apply    # writes it
//
// Idempotent. Run it after the deploy that ships the new files in public/home/.
import { getDb } from '../src/lib/db.ts';
import { getHomeContent, NEW_GEAR_2026_12, saveHomeContent } from '../src/lib/homeContent.ts';
import { getDbConfig } from './config.ts';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

async function main() {
  const apply = process.argv.includes('--apply');
  const db = await getDb(getDbConfig());
  const stored = await db.collection('homeContent').findOne({ _id: 'singleton' as never });
  if (!stored) {
    console.log('No saved home page: the code defaults already include every change. Nothing to do.');
    process.exit(0);
  }

  const content = await getHomeContent(db);
  const changes: string[] = [];

  const gear = content.equipment.items;
  const a7 = gear.find((g) => /a7\s*iii|α7\s*iii|a7iii|α7iii/i.test(g.name));
  if (a7 && a7.image.assetKey !== '/home/gear-sony-a7iii.webp') {
    a7.image = { photoId: null, assetKey: '/home/gear-sony-a7iii.webp', treatment: a7.image.treatment };
    a7.credit = '';
    changes.push(`equipment: new photo for "${a7.name}"`);
  } else if (a7 && a7.credit) {
    a7.credit = '';
    changes.push(`equipment: cleared Wikimedia credit on "${a7.name}"`);
  }
  for (const item of NEW_GEAR_2026_12) {
    if (gear.some((g) => norm(g.name).includes(norm(item.name).replace(/^canoneos/, '')))) continue;
    gear.push(structuredClone(item));
    changes.push(`equipment: added "${item.name}"`);
  }
  if (gear.length > 16) throw new Error(`Equipment would have ${gear.length} items; the limit is 16.`);

  const cristian = content.photographers.items.filter((p) => /cristian/i.test(p.name));
  if (cristian.length === 0) console.warn('No photographer named Cristian found; portrait left alone.');
  for (const p of cristian) {
    if (p.portrait.assetKey === '/home/cristian-torres.webp') continue;
    p.portrait = { photoId: null, assetKey: '/home/cristian-torres.webp', treatment: p.portrait.treatment };
    changes.push(`photographers: new portrait for "${p.name}"`);
  }

  if (changes.length === 0) {
    console.log('Already up to date.');
  } else {
    changes.forEach((c) => console.log(`- ${c}`));
    if (apply) {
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
