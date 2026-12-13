import type { PhotoDoc } from './photos';
import { getDbConfig } from './config';
import { getDb } from './db';

/**
 * Whether the portfolio (published photographs with no competition) has anything in it.
 *
 * The site is sport-first and the portfolio can sit empty for a while; an empty page
 * behind a nav link reads as a broken site. So every link to it is drawn only when this
 * says yes, and the page itself sends visitors to the competitions instead. Publishing
 * one portfolio photograph brings it all back, with no setting to remember to flip.
 *
 * Like loadNavCompetitions it never rejects (it runs on every page, 404 included); on a
 * database error it answers true, so a blip hides nothing that might exist.
 */
export async function loadHasPortfolio(): Promise<boolean> {
  try {
    const db = await getDb(getDbConfig());
    const one = await db
      .collection<PhotoDoc>('photos')
      .findOne({ status: 'published', competitionId: null }, { projection: { _id: 1 } });
    return one !== null;
  } catch {
    return true;
  }
}
