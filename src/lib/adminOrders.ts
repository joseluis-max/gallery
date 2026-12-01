import { ObjectId } from 'mongodb';
import type { Db, Filter, Sort } from 'mongodb';
import { REVENUE_MATCH } from './analytics';
import type { BankTransferDoc } from './bankTransfer';
import type { OrderDoc } from './orders';
import { buildOrderThumbs, type OrderThumb } from './orderThumbs';
import type { StorageAdapter } from './storage';

/**
 * Everything behind the admin Orders panel (`/admin/orders`) and its CSV export.
 *
 * Two halves, kept apart on purpose. The first — filters, the Mongo query they become, Ecuador
 * date handling, the payment badge — is pure, so the rules that decide what an admin sees are
 * unit-tested without a database. The second is the handful of queries that run them.
 *
 * What "a tab" means here, since it is the part that is easy to get subtly wrong:
 *
 *  - **Needs review** — the order has a bank-transfer receipt in `in-review`. The only thing in
 *    the panel that is somebody else waiting on you.
 *  - **Awaiting payment** — `pending`, with nothing waiting for review (no receipt yet, or the
 *    last one was refused).
 *  - **Paid** — `paid` *and* an actual purchase. Every account is granted free downloads, and a
 *    claim is a real `paid` order for $0 (see OrderKind), so counting them here would bury the
 *    sales under claims. They have their own tab.
 *  - **Free** — free-credit claims.
 *  - **Cancelled / Refunded** — nothing in the app writes these statuses yet; the panel shows
 *    the tabs only once an order actually has one.
 */

export const ORDER_TABS = ['all', 'review', 'awaiting', 'paid', 'free', 'cancelled', 'refunded'] as const;
export type OrderTab = (typeof ORDER_TABS)[number];

export const ORDER_SORTS = ['newest', 'oldest', 'total-high', 'total-low'] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];

export const ORDERS_PAGE_SIZE = 25;
const MAX_PAGE = 10_000;
const MAX_QUERY_LENGTH = 100;

export interface OrderFilters {
  tab: OrderTab;
  /** Free text: email, name, photograph title, full order id, or the 8-character number. */
  q: string;
  /** `YYYY-MM-DD`, an Ecuador calendar day, or null. */
  from: string | null;
  to: string | null;
  sort: OrderSort;
  page: number;
}

// ---------------------------------------------------------------------------------------
// Dates. The photographer and every customer are in Ecuador, which is UTC-5 all year (no
// daylight saving). A bare `new Date('2026-12-01')` is UTC midnight — 19:00 the day before in
// Guayaquil — so "today" and the From/To filters would all be off by an evening. Day
// boundaries are therefore computed against a fixed -05:00 offset, explicitly.
// ---------------------------------------------------------------------------------------

const ECUADOR_OFFSET_MS = -5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The first instant of the Ecuador calendar day that `date` falls in. */
export function ecuadorDayStart(date: Date): Date {
  const wallClock = date.getTime() + ECUADOR_OFFSET_MS;
  return new Date(Math.floor(wallClock / DAY_MS) * DAY_MS - ECUADOR_OFFSET_MS);
}

/** Start of the Ecuador day named by a `YYYY-MM-DD` string; null for anything that is not a
 *  real calendar date (so `2026-02-31` is rejected rather than rolled into March). */
export function parseEcuadorDay(value: string | null | undefined): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return new Date(probe.getTime() - ECUADOR_OFFSET_MS);
}

/**
 * The `createdAt` window for a From/To pair. `to` is inclusive of the whole day it names, so
 * the upper bound is the start of the *next* Ecuador day, exclusive.
 */
export function parseDateRange(from: string | null, to: string | null): { gte?: Date; lt?: Date } {
  const start = parseEcuadorDay(from);
  const end = parseEcuadorDay(to);
  return {
    ...(start ? { gte: start } : {}),
    ...(end ? { lt: new Date(end.getTime() + DAY_MS) } : {}),
  };
}

const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Guayaquil',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** `1 Dec 2026, 14:05`, in Ecuador time regardless of where the server runs. */
export function formatEcuadorDateTime(date: Date | string): string {
  return dateTimeFormat.format(new Date(date));
}

/** A short "how long ago" for the Placed column; the exact time is in the cell's tooltip. */
export function relativeTime(date: Date | string, now = new Date()): string {
  const seconds = Math.round((now.getTime() - new Date(date).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 14) return `${days} d ago`;
  return formatEcuadorDateTime(date).split(',')[0];
}

// ---------------------------------------------------------------------------------------
// Filters → query
// ---------------------------------------------------------------------------------------

function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

export function parseOrderFilters(params: URLSearchParams): OrderFilters {
  const from = params.get('from');
  const to = params.get('to');
  const page = Math.floor(Number(params.get('page')));
  return {
    tab: oneOf(params.get('tab'), ORDER_TABS, 'all'),
    q: (params.get('q') ?? '').trim().slice(0, MAX_QUERY_LENGTH),
    from: parseEcuadorDay(from) ? from : null,
    to: parseEcuadorDay(to) ? to : null,
    sort: oneOf(params.get('sort'), ORDER_SORTS, 'newest'),
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, MAX_PAGE) : 1,
  };
}

/** Escaped before it goes anywhere near `$regex`: an unescaped `(` from a search box is a
 *  MongoServerError, and a crafted pattern is a way to make the database spin. */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The Mongo filter for a set of panel filters.
 *
 * `reviewOrderIds` is the (small) set of orders with a receipt in review — the receipts live
 * in their own collection, so "needs review" is a membership test against ids rather than a
 * join.
 */
export function buildOrderQuery(filters: OrderFilters, reviewOrderIds: ObjectId[]): Filter<OrderDoc> {
  const clauses: Filter<OrderDoc>[] = [];

  switch (filters.tab) {
    case 'review':
      clauses.push({ _id: { $in: reviewOrderIds } });
      break;
    case 'awaiting':
      clauses.push({ status: 'pending', _id: { $nin: reviewOrderIds } });
      break;
    case 'paid':
      clauses.push({ status: 'paid', kind: { $ne: 'free-claim' } });
      break;
    case 'free':
      clauses.push({ kind: 'free-claim' });
      break;
    case 'cancelled':
    case 'refunded':
      clauses.push({ status: filters.tab });
      break;
    case 'all':
      break;
  }

  const range = parseDateRange(filters.from, filters.to);
  if (range.gte || range.lt) {
    clauses.push({ createdAt: { ...(range.gte ? { $gte: range.gte } : {}), ...(range.lt ? { $lt: range.lt } : {}) } });
  }

  if (filters.q) clauses.push({ $or: searchClauses(filters.q) });

  return clauses.length === 0 ? {} : { $and: clauses };
}

function searchClauses(q: string): Filter<OrderDoc>[] {
  const pattern = { $regex: escapeRegex(q), $options: 'i' };
  const clauses: Filter<OrderDoc>[] = [
    { 'customer.email': pattern },
    { 'customer.name': pattern },
    { 'items.photoTitle': pattern },
  ];

  const hex = q.replace(/^#/, '');
  if (/^[0-9a-f]{24}$/i.test(hex)) {
    clauses.push({ _id: new ObjectId(hex) });
  } else if (/^[0-9a-f]{4,23}$/i.test(hex)) {
    // The order number on screen is the *last* 8 characters of the id. A regex on `_id` never
    // matches an ObjectId, so it is compared as a string. A scan, but the orders collection
    // is a photographer's, not a marketplace's.
    clauses.push({ $expr: { $regexMatch: { input: { $toString: '$_id' }, regex: `${escapeRegex(hex)}$`, options: 'i' } } });
  }
  return clauses;
}

const SORTS: Record<OrderSort, Sort> = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  'total-high': { totalCents: -1, _id: -1 },
  'total-low': { totalCents: 1, _id: -1 },
};

export function sortFor(sort: OrderSort): Sort {
  return SORTS[sort];
}

/**
 * Builds a `/admin/orders`-style query string from the current filters, with overrides.
 * Defaults are omitted so URLs stay short and the "clean" view has a clean address.
 * Changing the tab, the search or the date range goes back to page 1 unless a page is given.
 */
export function ordersQueryString(filters: OrderFilters, overrides: Partial<OrderFilters> = {}): string {
  const next = { ...filters, ...overrides };
  if (!('page' in overrides)) next.page = 1;
  const params = new URLSearchParams();
  if (next.tab !== 'all') params.set('tab', next.tab);
  if (next.q) params.set('q', next.q);
  if (next.from) params.set('from', next.from);
  if (next.to) params.set('to', next.to);
  if (next.sort !== 'newest') params.set('sort', next.sort);
  if (next.page > 1) params.set('page', String(next.page));
  const text = params.toString();
  return text ? `?${text}` : '';
}

// ---------------------------------------------------------------------------------------
// The payment badge
// ---------------------------------------------------------------------------------------

export type PaymentBadgeTone = 'attention' | 'ok' | 'muted' | 'warn';

export interface PaymentBadge {
  label: string;
  tone: PaymentBadgeTone;
}

/**
 * What to say in the Payment column. Derived, not stored: the order says whether it is paid
 * and how, and the latest receipt says where an unpaid transfer stands.
 */
export function describePayment(
  order: Pick<OrderDoc, 'status' | 'kind' | 'payment'>,
  latestTransfer: Pick<BankTransferDoc, 'status'> | null,
): PaymentBadge {
  if (order.kind === 'free-claim') return { label: 'Free claim', tone: 'muted' };

  if (order.status === 'paid') {
    if (order.payment?.method === 'transfer') return { label: 'Bank transfer', tone: 'ok' };
    // Paid, with a payment but no method: older than bank transfers, so it was Payphone — a
    // card gateway that no longer exists. Kept so those orders still say how they were paid.
    if (order.payment) return { label: 'Payphone (legacy)', tone: 'ok' };
    return { label: 'Paid', tone: 'ok' };
  }

  if (order.status === 'pending') {
    if (latestTransfer?.status === 'in-review') return { label: 'Receipt in review', tone: 'attention' };
    if (latestTransfer?.status === 'rejected') return { label: 'Receipt rejected', tone: 'warn' };
    return { label: 'Awaiting transfer', tone: 'muted' };
  }

  return { label: '—', tone: 'muted' };
}

/** HEIC is the one receipt type a browser cannot draw; those get a link instead of an <img>. */
export function isPreviewableReceipt(contentType: string): boolean {
  return contentType.startsWith('image/') && !contentType.includes('hei');
}

// ---------------------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------------------

/** Orders with a receipt waiting on a person. */
export async function listReviewOrderIds(db: Db): Promise<ObjectId[]> {
  const ids = await db.collection<BankTransferDoc>('bankTransfers').distinct('orderId', { status: 'in-review' });
  return ids as ObjectId[];
}

export interface OrdersSummary {
  counts: Record<OrderTab, number>;
  paidToday: { count: number; cents: number };
  revenueThisMonthCents: number;
  revenueLastMonthCents: number;
}

/**
 * The tiles and the tab counts.
 *
 * "Paid today" reads the `paid` entry in the order's history rather than `createdAt`: a
 * transfer is approved days after the order exists, and the money arrived when it was
 * approved. The month figures use `createdAt` and the server's calendar months — exactly what
 * the dashboard does — so the two screens can never show different numbers for one month.
 */
export async function getOrdersSummary(db: Db, reviewOrderIds: ObjectId[], now = new Date()): Promise<OrdersSummary> {
  const orders = db.collection<OrderDoc>('orders');
  const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

  const [all, review, awaiting, paid, free, cancelled, refunded, paidToday, months] = await Promise.all([
    orders.countDocuments({}),
    orders.countDocuments(buildOrderQuery(blankFilters('review'), reviewOrderIds)),
    orders.countDocuments(buildOrderQuery(blankFilters('awaiting'), reviewOrderIds)),
    orders.countDocuments(buildOrderQuery(blankFilters('paid'), reviewOrderIds)),
    orders.countDocuments(buildOrderQuery(blankFilters('free'), reviewOrderIds)),
    orders.countDocuments({ status: 'cancelled' }),
    orders.countDocuments({ status: 'refunded' }),
    orders
      .aggregate<{ count: number; cents: number }>([
        {
          $match: {
            ...REVENUE_MATCH,
            history: { $elemMatch: { status: 'paid', at: { $gte: ecuadorDayStart(now) } } },
          },
        },
        { $group: { _id: null, count: { $sum: 1 }, cents: { $sum: '$totalCents' } } },
      ])
      .toArray(),
    orders
      .aggregate<{ _id: 'this' | 'last'; cents: number }>([
        { $match: { ...REVENUE_MATCH, createdAt: { $gte: startOfLastMonth } } },
        {
          $group: {
            _id: { $cond: [{ $gte: ['$createdAt', startOfThisMonth] }, 'this', 'last'] },
            cents: { $sum: '$totalCents' },
          },
        },
      ])
      .toArray(),
  ]);

  const month = (key: 'this' | 'last') => months.find((row) => row._id === key)?.cents ?? 0;
  return {
    counts: { all, review, awaiting, paid, free, cancelled, refunded },
    paidToday: { count: paidToday[0]?.count ?? 0, cents: paidToday[0]?.cents ?? 0 },
    revenueThisMonthCents: month('this'),
    revenueLastMonthCents: month('last'),
  };
}

function blankFilters(tab: OrderTab): OrderFilters {
  return { tab, q: '', from: null, to: null, sort: 'newest', page: 1 };
}

export interface OrderListRow {
  order: OrderDoc;
  /** The newest receipt submitted against this order, whatever its state. */
  transfer: BankTransferDoc | null;
  badge: PaymentBadge;
}

export interface OrdersPage {
  rows: OrderListRow[];
  /** Orders matching the filters, across every page. */
  total: number;
  /** What those orders add up to — across every page, whatever their status. */
  totalCents: number;
  page: number;
  pageCount: number;
  thumbs: Record<string, OrderThumb>;
}

/**
 * One page of orders, with everything the rows need fetched in batches for that page only:
 * the newest receipt per order, and photograph thumbnails. Neither is a per-row query.
 */
export async function listOrdersPage(
  db: Db,
  storage: StorageAdapter,
  filters: OrderFilters,
  reviewOrderIds: ObjectId[],
): Promise<OrdersPage> {
  const orders = db.collection<OrderDoc>('orders');
  const query = buildOrderQuery(filters, reviewOrderIds);

  const [total, sums] = await Promise.all([
    orders.countDocuments(query),
    orders.aggregate<{ cents: number }>([{ $match: query }, { $group: { _id: null, cents: { $sum: '$totalCents' } } }]).toArray(),
  ]);

  const pageCount = Math.max(1, Math.ceil(total / ORDERS_PAGE_SIZE));
  const page = Math.min(filters.page, pageCount);

  const pageOrders = await orders
    .find(query)
    .sort(sortFor(filters.sort))
    .skip((page - 1) * ORDERS_PAGE_SIZE)
    .limit(ORDERS_PAGE_SIZE)
    .toArray();

  const [receipts, thumbs] = await Promise.all([
    pageOrders.length === 0
      ? []
      : db
          .collection<BankTransferDoc>('bankTransfers')
          .find({ orderId: { $in: pageOrders.map((order) => order._id) } })
          .sort({ submittedAt: -1 })
          .toArray(),
    buildOrderThumbs(db, storage, { items: pageOrders.flatMap((order) => order.items) }),
  ]);

  // Newest first, so the first receipt seen for an order is its latest.
  const latest = new Map<string, BankTransferDoc>();
  for (const receipt of receipts) {
    const key = receipt.orderId.toString();
    if (!latest.has(key)) latest.set(key, receipt);
  }

  return {
    rows: pageOrders.map((order) => {
      const transfer = latest.get(order._id.toString()) ?? null;
      return { order, transfer, badge: describePayment(order, transfer) };
    }),
    total,
    totalCents: sums[0]?.cents ?? 0,
    page,
    pageCount,
    thumbs,
  };
}

/**
 * One CSV field. Two jobs:
 *
 * - Quoting, the ordinary way.
 * - Spreadsheet formula injection. Names and photograph titles are typed by customers and
 *   admins, and a cell that starts with `=`, `+`, `-` or `@` is a formula the moment Excel or
 *   Sheets opens the file — `=HYPERLINK(...)` in someone's display name would run on the
 *   machine of whoever exports the orders. A leading apostrophe makes it plain text.
 */
export function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

/** Every order matching the filters, for the CSV — no paging, newest first by default. */
export async function listOrdersForExport(db: Db, filters: OrderFilters, reviewOrderIds: ObjectId[]): Promise<OrderDoc[]> {
  return db
    .collection<OrderDoc>('orders')
    .find(buildOrderQuery(filters, reviewOrderIds))
    .sort(sortFor(filters.sort))
    .toArray();
}
