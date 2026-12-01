import type { Db, ObjectId } from 'mongodb';

export type OrderStatus = 'pending' | 'paid' | 'cancelled' | 'refunded';

/** Purchases and free-credit claims are both real, `paid` orders — that's deliberate:
 *  `consumeDownloadToken` gates on order status, so modelling a free claim this way means
 *  a free download flows through the exact same paywall check as a purchase, with no
 *  second code path to an original file. This field is what keeps $0 claims out of the
 *  revenue aggregations. */
export type OrderKind = 'purchase' | 'free-claim';

export interface OrderItem {
  photoId: ObjectId;
  /** Denormalized at order time so the order/admin views never depend on the photo
   *  still existing or being published later. */
  photoSlug: string;
  photoTitle: string;
  unitPriceCents: number;
  totalCents: number;
}

export interface OrderHistoryEntry {
  status: OrderStatus;
  at: Date;
  actor: string;
  note?: string;
}

/** How the money arrived. `'transfer'` is the only way to pay now; `'payphone'` (a card
 *  gateway) was removed, and stays in the type because orders paid that way are still in the
 *  database and still have to be displayed.
 *
 *  Absent on orders paid before there was more than one way, which were all Payphone —
 *  readers should treat `undefined` as `'payphone'` rather than back-filling, since nothing
 *  about those orders is in doubt. */
export type PaymentMethod = 'payphone' | 'transfer';

/**
 * What was recorded when the payment was accepted. Display and support data only —
 * nothing in here is ever re-read to decide entitlement. `status` is what decides that,
 * and `consumeDownloadToken` is the only thing that reads it.
 *
 * A bank transfer has no gateway to answer, so `transactionId` carries our own review id
 * and `reference` carries whatever the buyer said their transfer was called.
 *
 * The card fields (`authorizationCode`, `cardBrand`, `lastDigits`, `document`) were filled
 * in by the Payphone gateway, which is gone; they are read-only history on the orders paid
 * that way, which is why every one of them is optional and why the admin panel renders
 * whatever is present rather than a fixed set of rows. `document` is the buyer's cédula/RUC,
 * which the gateway's widget collected and which issuing an SRI factura needs — it cannot be
 * obtained again for those orders.
 */
export interface OrderPayment {
  method?: PaymentMethod;
  transactionId: string;
  authorizationCode?: string;
  cardBrand?: string;
  lastDigits?: string;
  document?: string;
  /** Bank transfers only: the buyer's own description of the transfer, unverified. */
  reference?: string;
}

export interface OrderDoc {
  _id: ObjectId;
  /** Set only when the order was placed by a signed-in account, and never inferred
   *  afterwards from a matching email — signup emails are unverified, so back-filling
   *  by address would let anyone claim a stranger's order history by registering with
   *  their address. Guest orders simply stay guest orders. */
  userId?: ObjectId;
  kind: OrderKind;
  items: OrderItem[];
  subtotalCents: number;
  totalCents: number;
  currency: 'usd';
  status: OrderStatus;
  /** Set once, when payment is confirmed. Deliberately not a reference to a *submission*:
   *  a buyer whose receipt is refused uploads another, so one order can have several, and a
   *  single field here could only ever hold "the latest", which reads like "the" payment and
   *  isn't. That 1:N relationship lives in `bankTransfers.orderId` instead. */
  payment?: OrderPayment;
  customer: { email: string; name?: string };
  history: OrderHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

export interface NewOrderInput {
  items: OrderItem[];
  subtotalCents: number;
  totalCents: number;
  /** The account placing the order. Required: buying needs an account, and this is the only
   *  way an order is ever bound to a user. (Orders placed before accounts were required have
   *  no `userId`, and `canViewOrder` still serves them by their order id.) */
  user: { id: ObjectId; email: string; name?: string };
}

/**
 * The order exists before any receipt does — the checkout page needs an order id to show as
 * the transfer's concept, and to have something to attach the buyer's comprobante to.
 *
 * The account's email is seeded here, and it is where the download links go — the entire
 * deliverable of the purchase. The buyer can correct it when they upload their receipt.
 */
export async function createPendingOrder(db: Db, input: NewOrderInput): Promise<OrderDoc> {
  const now = new Date();
  const doc: Omit<OrderDoc, '_id'> = {
    userId: input.user.id,
    kind: 'purchase',
    items: input.items,
    subtotalCents: input.subtotalCents,
    totalCents: input.totalCents,
    currency: 'usd',
    status: 'pending',
    customer: { email: input.user.email, name: input.user.name },
    history: [{ status: 'pending', at: now, actor: 'system', note: 'Order created, awaiting payment' }],
    createdAt: now,
    updatedAt: now,
  };
  const result = await db.collection<Omit<OrderDoc, '_id'>>('orders').insertOne(doc);
  return { ...doc, _id: result.insertedId };
}

export interface FreeClaimInput {
  user: { id: ObjectId; email: string; name?: string };
  item: OrderItem;
}

/**
 * Records a free-credit claim as a real order, `paid`, for $0.
 *
 * Two things about this are deliberate:
 *
 * 1. **It's an order at all.** `consumeDownloadToken` gates on order status, so modelling
 *    a claim this way means a free download travels the exact same paywall path as a
 *    purchase. There is no second, looser route to an original file — which is the whole
 *    reason `mintDownloadToken` still requires an orderId.
 * 2. **It is inserted already `paid`,** in one write, rather than inserted `pending` and
 *    patched. Any window where the order is pending is a window where the customer's own
 *    freshly-minted token is rejected by that same status check.
 *
 * No payment attempt is ever created for one of these: nothing was charged, so there is
 * nothing for a gateway to confirm.
 */
export async function createFreeClaimOrder(db: Db, input: FreeClaimInput): Promise<OrderDoc> {
  const now = new Date();
  const doc: Omit<OrderDoc, '_id'> = {
    userId: input.user.id,
    kind: 'free-claim',
    items: [input.item],
    subtotalCents: 0,
    totalCents: 0,
    currency: 'usd',
    status: 'paid',
    customer: { email: input.user.email, name: input.user.name },
    history: [{ status: 'paid', at: now, actor: 'free-claim', note: 'Free download claimed' }],
    createdAt: now,
    updatedAt: now,
  };
  const result = await db.collection<Omit<OrderDoc, '_id'>>('orders').insertOne(doc);
  return { ...doc, _id: result.insertedId };
}

/** The existing free claim for this photograph, if the account already has one. */
export async function findFreeClaim(db: Db, userId: ObjectId, photoId: ObjectId): Promise<OrderDoc | null> {
  return db.collection<OrderDoc>('orders').findOne({ userId, kind: 'free-claim', 'items.photoId': photoId });
}

/**
 * Atomically flips a pending order to paid — the `status: 'pending'` filter guard means a
 * double-clicked Approve, or two admins approving at once, can never double-process the
 * same order.
 */
export interface MarkOrderPaidParams {
  orderId: ObjectId;
  payment: OrderPayment;
  /** Required rather than defaulted. The history entry exists to answer "who did this",
   *  and a default is precisely how a new caller silently inherits someone else's name —
   *  which is what happened to `'stripe-webhook'`, hard-coded here until it was no longer
   *  the only path that marked an order paid. */
  actor: string;
}

export async function markOrderPaid(db: Db, params: MarkOrderPaidParams): Promise<OrderDoc | null> {
  const now = new Date();
  const result = await db.collection<OrderDoc>('orders').findOneAndUpdate(
    { _id: params.orderId, status: 'pending' },
    {
      $set: {
        status: 'paid',
        payment: params.payment,
        updatedAt: now,
      },
      $push: { history: { status: 'paid', at: now, actor: params.actor, note: 'Payment confirmed' } },
    },
    { returnDocument: 'after' },
  );
  return result;
}

export async function getOrderById(db: Db, id: ObjectId): Promise<OrderDoc | null> {
  return db.collection<OrderDoc>('orders').findOne({ _id: id });
}

/** Orders a signed-in customer may see in their account area. Keyed on `userId` only —
 *  see the field's comment on why matching by email would be a hole, not a feature. */
export async function listOrdersForUser(db: Db, userId: ObjectId, limit = 100): Promise<OrderDoc[]> {
  return db.collection<OrderDoc>('orders').find({ userId }).sort({ createdAt: -1 }).limit(limit).toArray();
}

/**
 * Whether a given viewer may see an order.
 *
 * Guest orders stay reachable by anyone holding the (unguessable, 96-bit) order id, as
 * they were before accounts existed — that link is what a guest gets after checkout and
 * in their confirmation email, and there's no account to authenticate them against.
 * Orders owned by an account are restricted to that account and to admins.
 */
export function canViewOrder(order: Pick<OrderDoc, 'userId'>, viewer: { id: string; role: string } | undefined): boolean {
  if (!order.userId) return true;
  if (!viewer) return false;
  return viewer.role === 'admin' || order.userId.toString() === viewer.id;
}
