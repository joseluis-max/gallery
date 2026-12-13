import { ObjectId } from 'mongodb';
// `z` for Action input schemas must come from 'astro/zod', not the plain 'zod' package,
// so it's guaranteed to be the exact zod instance the Actions runtime uses internally.
import { z } from 'astro/zod';
import { ActionError, defineAction } from 'astro:actions';
import { admin } from './admin';
import { auth } from './auth';
import { downloads } from './downloads';
import { requireSessionUser } from './sessionGuard';
import { transfer } from './transfer';
import { addCartItem, hasCartItem, removeCartItem } from '../lib/cart';
import { buildCartView } from '../lib/cartView';
import { createStorage, getDbConfig } from '../lib/config';
import { getDictionary } from '../lib/i18n';
import { getDb } from '../lib/db';
import { createPendingOrder, type OrderItem } from '../lib/orders';
import { computeCartPricing } from '../lib/pricing';
import { getSettings } from '../lib/settings';

function parsePhotoId(raw: string): InstanceType<typeof ObjectId> {
  try {
    return new ObjectId(raw);
  } catch {
    throw new ActionError({ code: 'BAD_REQUEST', message: 'INVALID_PHOTO_ID' });
  }
}

export const server = {
  admin,
  auth,
  downloads,
  transfer,

  addToCart: defineAction({
    accept: 'json',
    input: z.object({ photoId: z.string().min(1) }),
    handler: async (input, context) => {
      // The photographs are for registered visitors, and so is the cart. A cookie check
      // rather than `requireSessionUser`: this fires on every toggle, and checkout — which
      // does the full database re-validation — is where an account must really be live.
      if (!(await context.session?.get('user'))) {
        throw new ActionError({ code: 'UNAUTHORIZED', message: 'AUTH_REQUIRED' });
      }

      const db = await getDb(getDbConfig());
      const photo = await db.collection('photos').findOne({ _id: parsePhotoId(input.photoId), status: 'published' });
      if (!photo) throw new ActionError({ code: 'NOT_FOUND', message: 'PHOTO_NOT_FOUND' });

      // A photograph of a free-download competition is never *sold*: its page offers the
      // free claim instead, so a paid line for it would be a price on something the
      // competition already gives away. Refused rather than priced, so the cart can't
      // hold a mixture that no longer makes sense at checkout.
      if (photo.competitionId) {
        const competition = await db.collection('competitions').findOne({ _id: photo.competitionId }, { projection: { freeDownload: 1 } });
        if (competition?.freeDownload === true) {
          throw new ActionError({ code: 'BAD_REQUEST', message: 'FREE_COMPETITION_PHOTO' });
        }
      }

      const cart = (await context.session?.get('cart')) ?? [];
      // Adding the same photo twice is a no-op rather than a second line: one purchase
      // mints one download token for that photo, so a second line would charge again for
      // a file the buyer already has.
      const next = hasCartItem(cart, input.photoId) ? cart : addCartItem(cart, { photoId: input.photoId });
      context.session?.set('cart', next);

      // The line's id goes back to the caller so a toggle button (gallery grid, buy panel)
      // can flip straight to "remove" without a round trip to re-read the session.
      const lineId = next.find((item) => item.photoId === input.photoId)!.lineId;
      return { count: next.length, lineId };
    },
  }),

  removeFromCart: defineAction({
    accept: 'json',
    input: z.object({ lineId: z.string().min(1), lang: z.enum(['es', 'en']) }),
    handler: async (input, context) => {
      const cart = (await context.session?.get('cart')) ?? [];
      const next = removeCartItem(cart, input.lineId);
      context.session?.set('cart', next);

      // Returns the whole recomputed view, not just a count: volume tiers price the cart
      // as a whole, so removing one line can change what every remaining line costs. The
      // page re-renders from this instead of guessing.
      const db = await getDb(getDbConfig());
      const view = await buildCartView(db, createStorage(), next, input.lang, getDictionary(input.lang).cart.digitalFile);
      return { count: next.length, view };
    },
  }),

  checkout: defineAction({
    accept: 'json',
    input: z.object({ lang: z.enum(['es', 'en']) }),
    handler: async (input, context) => {
      // Buying needs an account: the photographs are for registered visitors, so the cart
      // of a guest is empty anyway, and every order now belongs to someone. Re-validated
      // against the database (not the cookie) because this is where money is committed to.
      const user = await requireSessionUser(context);

      const cart = (await context.session?.get('cart')) ?? [];
      if (cart.length === 0) {
        throw new ActionError({ code: 'BAD_REQUEST', message: 'CART_EMPTY' });
      }

      const db = await getDb(getDbConfig());
      const settings = await getSettings(db);

      // Every line is re-priced here from the server's own database state — the session
      // cart is only ever a set of photo references, never a price, so nothing the client
      // sent can affect what gets charged. Volume tiers depend on the whole cart, so the
      // photos are resolved first and priced together.
      const photos = [];
      for (const cartItem of cart) {
        const photo = await db.collection('photos').findOne({ _id: parsePhotoId(cartItem.photoId), status: 'published' });
        if (!photo) throw new ActionError({ code: 'BAD_REQUEST', message: 'PHOTO_UNAVAILABLE' });
        photos.push(photo);
      }

      const pricing = computeCartPricing(
        photos.map((photo) => ({
          photoId: photo._id.toString(),
          overrideCents: photo.pricing?.digitalPriceCents,
          groupId: photo.competitionId ? photo.competitionId.toString() : undefined,
        })),
        settings,
      );

      const orderItems: OrderItem[] = photos.map((photo, i) => ({
        photoId: photo._id,
        photoSlug: photo.slug,
        photoTitle: photo.title.en,
        unitPriceCents: pricing.lines[i].unitPriceCents,
        totalCents: pricing.lines[i].unitPriceCents,
      }));

      const subtotalCents = pricing.totalCents;
      const totalCents = pricing.totalCents;

      // Free photos are claimed through the free-credit flow, which never touches the cart,
      // so a $0 total here means a misconfigured price rather than a legitimate free order —
      // and a transfer for nothing is not something anyone can sensibly review.
      if (totalCents <= 0) {
        throw new ActionError({ code: 'BAD_REQUEST', message: 'INVALID_TOTAL' });
      }

      const order = await createPendingOrder(db, {
        items: orderItems,
        subtotalCents,
        totalCents,
        user: { id: user._id, email: user.email, name: user.name },
      });

      context.session?.set('cart', []);

      // A relative path: the cart page navigates straight to it, and the checkout page is
      // ours — there is nothing hosted elsewhere to resolve.
      return { url: `/${input.lang}/checkout/${order._id.toString()}`, orderId: order._id.toString() };
    },
  }),
};
