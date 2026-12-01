import { ObjectId } from 'mongodb';
import { describe, expect, it } from 'vitest';
import {
  buildOrderQuery,
  csvField,
  describePayment,
  ecuadorDayStart,
  escapeRegex,
  formatEcuadorDateTime,
  isPreviewableReceipt,
  ordersQueryString,
  parseDateRange,
  parseEcuadorDay,
  parseOrderFilters,
  relativeTime,
  type OrderFilters,
} from '../../src/lib/adminOrders';

function filters(overrides: Partial<OrderFilters> = {}): OrderFilters {
  return { tab: 'all', q: '', from: null, to: null, sort: 'newest', page: 1, ...overrides };
}

describe('Ecuador dates', () => {
  it('finds the start of the Ecuador day, not the UTC day', () => {
    // 03:30 UTC on 1 Dec is 22:30 on 30 Nov in Guayaquil — still the 30th.
    expect(ecuadorDayStart(new Date('2026-12-01T03:30:00Z')).toISOString()).toBe('2026-11-30T05:00:00.000Z');
    // 05:00 UTC is exactly midnight in Guayaquil: the 1st has just begun.
    expect(ecuadorDayStart(new Date('2026-12-01T05:00:00Z')).toISOString()).toBe('2026-12-01T05:00:00.000Z');
    expect(ecuadorDayStart(new Date('2026-12-01T18:00:00Z')).toISOString()).toBe('2026-12-01T05:00:00.000Z');
  });

  it('reads a YYYY-MM-DD as midnight in Ecuador', () => {
    expect(parseEcuadorDay('2026-12-01')?.toISOString()).toBe('2026-12-01T05:00:00.000Z');
  });

  it.each(['', '2026-12-1', '12/01/2026', '2026-13-01', '2026-02-31', 'tomorrow'])('rejects %j', (value) => {
    expect(parseEcuadorDay(value)).toBeNull();
  });

  it('treats the To date as the whole of that day', () => {
    const range = parseDateRange('2026-12-01', '2026-12-03');
    expect(range.gte?.toISOString()).toBe('2026-12-01T05:00:00.000Z');
    // Exclusive bound: the start of 4 Dec, so every order placed on the 3rd is in.
    expect(range.lt?.toISOString()).toBe('2026-12-04T05:00:00.000Z');
  });

  it('allows an open-ended range', () => {
    expect(parseDateRange('2026-12-01', null)).toEqual({ gte: new Date('2026-12-01T05:00:00.000Z') });
    expect(parseDateRange(null, null)).toEqual({});
  });

  it('formats in Ecuador time whatever the server clock says', () => {
    expect(formatEcuadorDateTime('2026-12-01T03:30:00Z')).toMatch(/^30 Nov 2026,? 22:30$/);
  });
});

describe('relativeTime', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  it.each([
    ['2026-12-01T11:59:50Z', 'just now'],
    ['2026-12-01T11:55:00Z', '5 min ago'],
    ['2026-12-01T09:00:00Z', '3 h ago'],
    ['2026-11-29T12:00:00Z', '2 d ago'],
  ])('%s → %s', (at, expected) => {
    expect(relativeTime(at, now)).toBe(expected);
  });

  it('falls back to a date once it is old enough to need one', () => {
    expect(relativeTime('2026-10-01T12:00:00Z', now)).toBe('1 Oct 2026');
  });
});

describe('parseOrderFilters', () => {
  it('defaults everything', () => {
    expect(parseOrderFilters(new URLSearchParams())).toEqual(filters());
  });

  it('keeps valid values', () => {
    const parsed = parseOrderFilters(
      new URLSearchParams('tab=review&q=%20ana%20&from=2026-12-01&to=2026-12-31&sort=total-high&page=3'),
    );
    expect(parsed).toEqual(filters({ tab: 'review', q: 'ana', from: '2026-12-01', to: '2026-12-31', sort: 'total-high', page: 3 }));
  });

  it('drops anything it does not recognise instead of passing it on to the database', () => {
    const parsed = parseOrderFilters(new URLSearchParams('tab=fulfilled&sort=drop&from=yesterday&to=2026-02-31&page=-4'));
    expect(parsed).toEqual(filters());
  });

  it('floors and caps the page, and survives junk', () => {
    expect(parseOrderFilters(new URLSearchParams('page=2.9')).page).toBe(2);
    expect(parseOrderFilters(new URLSearchParams('page=abc')).page).toBe(1);
    expect(parseOrderFilters(new URLSearchParams('page=99999999')).page).toBe(10_000);
  });

  it('caps the length of the search text', () => {
    expect(parseOrderFilters(new URLSearchParams({ q: 'x'.repeat(500) })).q).toHaveLength(100);
  });
});

describe('buildOrderQuery', () => {
  const reviewIds = [new ObjectId(), new ObjectId()];

  it('is empty when nothing is filtered', () => {
    expect(buildOrderQuery(filters(), reviewIds)).toEqual({});
  });

  it('review: only orders that have a receipt waiting', () => {
    expect(buildOrderQuery(filters({ tab: 'review' }), reviewIds)).toEqual({ $and: [{ _id: { $in: reviewIds } }] });
  });

  it('awaiting: pending orders that are NOT in the review set', () => {
    expect(buildOrderQuery(filters({ tab: 'awaiting' }), reviewIds)).toEqual({
      $and: [{ status: 'pending', _id: { $nin: reviewIds } }],
    });
  });

  it('paid means money: free claims are excluded, and have a tab of their own', () => {
    expect(buildOrderQuery(filters({ tab: 'paid' }), reviewIds)).toEqual({
      $and: [{ status: 'paid', kind: { $ne: 'free-claim' } }],
    });
    expect(buildOrderQuery(filters({ tab: 'free' }), reviewIds)).toEqual({ $and: [{ kind: 'free-claim' }] });
  });

  it('applies the date range to createdAt', () => {
    const query = buildOrderQuery(filters({ from: '2026-12-01', to: '2026-12-01' }), []);
    expect(query).toEqual({
      $and: [{ createdAt: { $gte: new Date('2026-12-01T05:00:00.000Z'), $lt: new Date('2026-12-02T05:00:00.000Z') } }],
    });
  });

  it('searches email, name and photograph title, case-insensitively', () => {
    const query = buildOrderQuery(filters({ q: 'ana' }), []) as { $and: { $or: unknown[] }[] };
    expect(query.$and[0].$or).toEqual(
      expect.arrayContaining([
        { 'customer.email': { $regex: 'ana', $options: 'i' } },
        { 'customer.name': { $regex: 'ana', $options: 'i' } },
        { 'items.photoTitle': { $regex: 'ana', $options: 'i' } },
      ]),
    );
  });

  it('escapes regex metacharacters, so a search box cannot break or abuse the query', () => {
    const query = buildOrderQuery(filters({ q: 'a(b.*' }), []) as { $and: { $or: Record<string, unknown>[] }[] };
    expect(query.$and[0].$or[0]).toEqual({ 'customer.email': { $regex: 'a\\(b\\.\\*', $options: 'i' } });
    expect(escapeRegex('a(b.*')).toBe('a\\(b\\.\\*');
  });

  it('finds a full order id exactly', () => {
    const id = new ObjectId();
    const query = buildOrderQuery(filters({ q: id.toString() }), []) as { $and: { $or: unknown[] }[] };
    expect(query.$and[0].$or).toContainEqual({ _id: id });
  });

  it('finds the 8-character order number shown on screen, by matching the end of the id', () => {
    const number = new ObjectId().toString().slice(-8).toUpperCase();
    const query = buildOrderQuery(filters({ q: `#${number}` }), []) as { $and: { $or: unknown[] }[] };
    expect(query.$and[0].$or).toContainEqual({
      $expr: { $regexMatch: { input: { $toString: '$_id' }, regex: `${number}$`, options: 'i' } },
    });
  });

  it('does not try to read ordinary words as an order number', () => {
    const query = buildOrderQuery(filters({ q: 'sea lions' }), []) as { $and: { $or: Record<string, unknown>[] }[] };
    expect(query.$and[0].$or.some((clause) => '$expr' in clause || '_id' in clause)).toBe(false);
  });

  it('combines the tab, the dates and the search', () => {
    const query = buildOrderQuery(filters({ tab: 'paid', from: '2026-12-01', q: 'ana' }), []) as { $and: unknown[] };
    expect(query.$and).toHaveLength(3);
  });
});

describe('ordersQueryString', () => {
  it('omits defaults, so the clean view has a clean address', () => {
    expect(ordersQueryString(filters())).toBe('');
  });

  it('keeps the filters when one changes, and goes back to page 1', () => {
    const current = filters({ tab: 'paid', q: 'ana', page: 4 });
    expect(ordersQueryString(current, { sort: 'oldest' })).toBe('?tab=paid&q=ana&sort=oldest');
  });

  it('keeps an explicit page', () => {
    expect(ordersQueryString(filters({ tab: 'review' }), { page: 2 })).toBe('?tab=review&page=2');
  });

  it('encodes the search text', () => {
    expect(ordersQueryString(filters({ q: 'a&b c' }))).toBe('?q=a%26b+c');
  });
});

describe('describePayment', () => {
  const base = { status: 'pending', kind: 'purchase', payment: undefined } as const;

  it('says where an unpaid transfer stands', () => {
    expect(describePayment(base, null)).toEqual({ label: 'Awaiting transfer', tone: 'muted' });
    expect(describePayment(base, { status: 'in-review' })).toEqual({ label: 'Receipt in review', tone: 'attention' });
    expect(describePayment(base, { status: 'rejected' })).toEqual({ label: 'Receipt rejected', tone: 'warn' });
    // A superseded receipt means a newer one exists; the *latest* is what is passed in, so
    // a superseded one on its own simply reads as "nothing waiting".
    expect(describePayment(base, { status: 'superseded' })).toEqual({ label: 'Awaiting transfer', tone: 'muted' });
  });

  it('labels a paid order by how it was paid', () => {
    const paid = { status: 'paid', kind: 'purchase' } as const;
    expect(describePayment({ ...paid, payment: { method: 'transfer', transactionId: 'x' } }, null).label).toBe('Bank transfer');
    expect(describePayment({ ...paid, payment: { transactionId: '123', cardBrand: 'Visa' } }, null).label).toBe('Payphone (legacy)');
    expect(describePayment({ ...paid, payment: { method: 'payphone', transactionId: '123' } }, null).label).toBe('Payphone (legacy)');
  });

  it('calls a free claim a free claim, not a payment', () => {
    expect(describePayment({ status: 'paid', kind: 'free-claim', payment: undefined }, null).label).toBe('Free claim');
  });

  it('has nothing to say about a cancelled order', () => {
    expect(describePayment({ status: 'cancelled', kind: 'purchase', payment: undefined }, null).label).toBe('—');
  });
});

describe('csvField', () => {
  it('leaves ordinary text alone', () => {
    expect(csvField('Ana Perez')).toBe('Ana Perez');
    expect(csvField('6.00')).toBe('6.00');
  });

  it('quotes anything with a comma, a quote or a line break', () => {
    expect(csvField('Sea, lions')).toBe('"Sea, lions"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('a\nb')).toBe('"a\nb"');
  });

  it.each(['=HYPERLINK("http://x","y")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd', '\rcmd'])('defuses a formula: %j', (value) => {
    const field = csvField(value);
    // The apostrophe is what makes the spreadsheet read it as text.
    expect(field.replace(/^"/, '').startsWith("'")).toBe(true);
  });

  it('only guards the start of the value', () => {
    expect(csvField('a=b')).toBe('a=b');
  });
});

describe('isPreviewableReceipt', () => {
  it.each([
    ['image/jpeg', true],
    ['image/png', true],
    ['image/heic', false],
    ['image/heif', false],
    ['application/pdf', false],
  ])('%s → %s', (type, expected) => {
    expect(isPreviewableReceipt(type)).toBe(expected);
  });
});
