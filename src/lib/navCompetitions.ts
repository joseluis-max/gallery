import type { CompetitionDoc } from './competitions';
import { listPublishedCompetitions } from './competitions';
import { getDbConfig } from './config';
import { getDb } from './db';

/** What the header's competitions dropdown needs from a competition. */
export type NavCompetition = Pick<CompetitionDoc, 'slug' | 'name'>;

/** How many events the dropdown lists before "view all". */
const NAV_LIMIT = 8;

/**
 * The header dropdown's competitions.
 *
 * Never rejects: this runs on EVERY page, 404.astro included, and a database blip must
 * degrade the dropdown to a plain link rather than 500 the error page that would have to
 * report the problem. That is also what makes it safe to start and not await — the
 * middleware kicks it off before the page renders (so it overlaps the page's own queries
 * instead of running after them), and a page that never reads the result leaves behind a
 * promise that has already handled its own failure.
 */
export async function loadNavCompetitions(): Promise<NavCompetition[]> {
  try {
    const db = await getDb(getDbConfig());
    return await listPublishedCompetitions(db, NAV_LIMIT);
  } catch {
    return [];
  }
}
