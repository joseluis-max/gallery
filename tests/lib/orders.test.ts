import { ObjectId } from 'mongodb';
import type { Db } from 'mongodb';
import { describe, expect, it, vi } from 'vitest';
import { createPendingOrder, getOrderById, markOrderPaid, type OrderItem, type OrderPayment } from '../../src/lib/orders.ts';

function makeMockDb(config: {
  insertOneResult?: unknown;
  findOneAndUpdateResult?: unknown;
  findOneResult?: unknown;
  updateOneResult?: unknown;
}) {
  const ordersCollection = {
    insertOne: vi.fn().mockResolvedValue(config.insertOneResult),
    findOneAndUpdate: vi.fn().mockResolvedValue(config.findOneAndUpdateResult),
    findOne: vi.fn().mockResolvedValue(config.findOneResult ?? null),
    updateOne: vi.fn().mockResolvedValue(config.updateOneResult ?? {}),
  };
  const db = { collection: vi.fn(() => ordersCollection) } as unknown as Db;
  return { db, ordersCollection };
}

const sampleItems: OrderItem[] = [
  {
    photoId: new ObjectId(),
    photoSlug: 'sea-lions-dock',
    photoTitle: 'Sea Lions',
    unitPriceCents: 2000,
    totalCents: 2000,
  },
];

describe('createPendingOrder', () => {
  const buyer = { id: new ObjectId(), email: 'buyer@example.com', name: 'Buyer' };

  it('inserts a pending order bound to the buyer, with a history entry, and returns it with the inserted id', async () => {
    const insertedId = new ObjectId();
    const { db, ordersCollection } = makeMockDb({ insertOneResult: { insertedId } });

    const order = await createPendingOrder(db, {
      items: sampleItems,
      subtotalCents: 2000,
      totalCents: 2000,
      user: buyer,
    });

    expect(order._id).toBe(insertedId);
    expect(order.status).toBe('pending');
    expect(order.userId).toBe(buyer.id);
    expect(order.customer).toEqual({ email: 'buyer@example.com', name: 'Buyer' });
    expect(order.history).toHaveLength(1);
    expect(order.history[0].status).toBe('pending');
    expect(order.totalCents).toBe(2000);

    const insertedDoc = ordersCollection.insertOne.mock.calls[0][0];
    expect(insertedDoc.currency).toBe('usd');
    expect(insertedDoc.items).toBe(sampleItems);
  });

  // Free-credit claims are also real `paid` orders, so every revenue aggregation filters
  // on `kind`. A purchase that forgot to set it would be counted correctly by luck today
  // and incorrectly the moment the filter flips to an equality check.
  it('marks the order as a purchase, not a free claim', async () => {
    const { db, ordersCollection } = makeMockDb({ insertOneResult: { insertedId: new ObjectId() } });

    const order = await createPendingOrder(db, { items: sampleItems, subtotalCents: 2000, totalCents: 2000, user: buyer });

    expect(order.kind).toBe('purchase');
    expect(ordersCollection.insertOne.mock.calls[0][0].kind).toBe('purchase');
  });
});

describe('markOrderPaid', () => {
  const orderId = new ObjectId();
  const payment: OrderPayment = { method: 'transfer', transactionId: '65a1b2c3d4e5f60718293a4b', reference: '0012345' };

  it('filters on status: "pending" so an already-paid order can never be double-processed', async () => {
    const { db, ordersCollection } = makeMockDb({ findOneAndUpdateResult: { _id: orderId, status: 'paid' } });

    await markOrderPaid(db, { orderId, payment, actor: 'admin:jose@example.com' });

    const [filter] = ordersCollection.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: orderId, status: 'pending' });
  });

  it('returns null when the guard filter matches nothing (already paid, or nonexistent)', async () => {
    const { db } = makeMockDb({ findOneAndUpdateResult: null });
    const result = await markOrderPaid(db, { orderId, payment, actor: 'admin:jose@example.com' });
    expect(result).toBeNull();
  });

  it('sets status and payment in the update, and leaves the customer alone', async () => {
    const { db, ordersCollection } = makeMockDb({ findOneAndUpdateResult: { _id: orderId } });

    await markOrderPaid(db, { orderId, payment, actor: 'admin:jose@example.com' });

    const [, update] = ordersCollection.findOneAndUpdate.mock.calls[0];
    expect(update.$set).not.toHaveProperty('customer');
    expect(update.$set.status).toBe('paid');
    expect(update.$set.payment).toEqual(payment);
  });

  // The actor is whatever the caller says it is. Asserted with two different values
  // because the behavioural claim is "it is not hard-coded" — pinning one string here is
  // how the previous version passed while being wrong for every non-webhook caller.
  it('attributes the "paid" history entry to the caller', async () => {
    for (const actor of ['admin:jose@example.com', 'admin:ana@example.com']) {
      const { db, ordersCollection } = makeMockDb({ findOneAndUpdateResult: { _id: orderId } });
      await markOrderPaid(db, { orderId, payment, actor });
      const [, update] = ordersCollection.findOneAndUpdate.mock.calls[0];
      expect(update.$push.history).toMatchObject({ status: 'paid', actor });
    }
  });
});

describe('getOrderById', () => {
  it('looks up by _id', async () => {
    const orderId = new ObjectId();
    const { db, ordersCollection } = makeMockDb({ findOneResult: { _id: orderId } });
    const order = await getOrderById(db, orderId);
    expect(ordersCollection.findOne).toHaveBeenCalledWith({ _id: orderId });
    expect(order?._id).toBe(orderId);
  });
});
