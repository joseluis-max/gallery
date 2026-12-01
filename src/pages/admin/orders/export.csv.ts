import type { APIRoute } from 'astro';
import { csvField, listOrdersForExport, listReviewOrderIds, parseOrderFilters } from '../../../lib/adminOrders';
import { getDbConfig } from '../../../lib/config';
import { getDb } from '../../../lib/db';

export const prerender = false;

// This route lives under /admin/, so it's covered by the same middleware session guard
// as every other admin page — no separate auth check needed here.
//
// It reads the same query string as the Orders page (tab, search, dates, sort), so "Export
// CSV" hands back what the screen was showing — every page of it, not only the first.
export const GET: APIRoute = async ({ url }) => {
  const db = await getDb(getDbConfig());
  const filters = parseOrderFilters(url.searchParams);
  const orders = await listOrdersForExport(db, filters, await listReviewOrderIds(db));

  const header = ['Order ID', 'Date', 'Customer Email', 'Customer Name', 'Status', 'Method', 'Photos', 'Items', 'Subtotal', 'Total'];
  const rows = orders.map((order) =>
    [
      order._id.toString(),
      new Date(order.createdAt).toISOString(),
      order.customer.email,
      order.customer.name ?? '',
      order.status,
      // Blank rather than a guessed value for an unpaid order — the method is only known
      // once something has actually been paid. A paid order with no `method` predates bank
      // transfers, and every one of those was a Payphone card payment (no longer offered).
      order.payment ? (order.payment.method ?? 'payphone') : '',
      order.items.map((item) => item.photoTitle).join('; '),
      String(order.items.length),
      (order.subtotalCents / 100).toFixed(2),
      (order.totalCents / 100).toFixed(2),
    ].map(csvField),
  );

  // A byte-order mark so Excel reads the file as UTF-8; without it, "José" arrives as "JosÃ©".
  const csv = '﻿' + [header, ...rows].map((row) => row.join(',')).join('\n');

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
};
