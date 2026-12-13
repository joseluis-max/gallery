/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

interface CartItem {
  /** Client-generated id for removing a specific line before checkout. */
  lineId: string;
  photoId: string;
}

declare namespace App {
  interface Locals {
    /** The header's competitions dropdown, started by the middleware before the page runs so
     *  the query overlaps the page's own instead of waiting behind it (Astro finishes a
     *  page's frontmatter before its layout's begins). Set for public page GETs only;
     *  BaseLayout falls back to loading it itself when absent. Never rejects. */
    navCompetitions?: Promise<import('./lib/navCompetitions').NavCompetition[]>;
    /** Whether the portfolio has published photographs, started alongside navCompetitions
     *  for the same reason. Never rejects. */
    hasPortfolio?: Promise<boolean>;
  }

  interface SessionData {
    cart?: CartItem[];
    /** The single source of truth for "who is signed in" — the admin panel and the
     *  public account area share one session, and the admin guard is a check on
     *  `user.role`, not a separate boolean flag. */
    user?: import('./lib/users').SessionUser;
  }
}
