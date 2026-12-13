import { randomUUID } from 'node:crypto';
import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { writeAuditLog } from '../../../lib/audit';
import { createStorage, getDbConfig } from '../../../lib/config';
import { getDb } from '../../../lib/db';
import {
  HOME_ASSET_PREFIX,
  HOME_AUDIO_TYPES,
  HOME_IMAGE_TYPES,
  MAX_HOME_AUDIO_BYTES,
  MAX_HOME_IMAGE_BYTES,
} from '../../../lib/homeContent';
import { findActiveUserById, isAdmin } from '../../../lib/users';

export const prerender = false;

/** Long edge of an uploaded home image. The hero is the largest thing it can become. */
const MAX_EDGE = 2400;

/**
 * Uploads one file for the home page — a portrait, a cutout, an equipment shot, the
 * background music — and answers with the key to store in the home content.
 *
 * An endpoint rather than an Action because Actions cap request bodies at 1 MB, and a
 * portrait straight off the camera is twenty times that. The raw file is the body and its
 * own Content-Type says what it is; a cross-site page cannot send that without a CORS
 * preflight this route never answers, and the middleware's origin check runs first anyway.
 *
 * Images are re-encoded to WebP (alpha kept, so a background-removed PNG stays a cutout)
 * and never carry the photographs' watermark: these are the site's own furniture, not
 * merchandise.
 */
export const POST: APIRoute = async ({ request, session }) => {
  const user = await session?.get('user');
  if (!isAdmin(user)) return new Response('Unauthorized', { status: 401 });
  const db = await getDb(getDbConfig());
  const current = await findActiveUserById(db, user!.id);
  if (!current || current.role !== 'admin') return new Response('Unauthorized', { status: 401 });

  const contentType = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const isImage = HOME_IMAGE_TYPES.has(contentType);
  const audioExt = HOME_AUDIO_TYPES[contentType];
  if (!isImage && !audioExt) return Response.json({ error: 'TYPE_NOT_ALLOWED' }, { status: 415 });

  const limit = isImage ? MAX_HOME_IMAGE_BYTES : MAX_HOME_AUDIO_BYTES;
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > limit) return Response.json({ error: 'TOO_LARGE' }, { status: 413 });
  const body = Buffer.from(await request.arrayBuffer());
  if (body.byteLength === 0) return Response.json({ error: 'EMPTY' }, { status: 400 });
  if (body.byteLength > limit) return Response.json({ error: 'TOO_LARGE' }, { status: 413 });

  const storage = createStorage();
  let key: string;
  let width: number | undefined;
  let height: number | undefined;

  if (isImage) {
    let webp: Buffer;
    try {
      const out = await sharp(body)
        .rotate()
        .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 84, alphaQuality: 90 })
        .toBuffer({ resolveWithObject: true });
      webp = out.data;
      width = out.info.width;
      height = out.info.height;
    } catch {
      return Response.json({ error: 'UNREADABLE_IMAGE' }, { status: 400 });
    }
    key = `${HOME_ASSET_PREFIX}${randomUUID()}.webp`;
    await storage.putObject({ bucket: 'public', key, body: webp, contentType: 'image/webp' });
  } else {
    key = `${HOME_ASSET_PREFIX}${randomUUID()}.${audioExt}`;
    await storage.putObject({ bucket: 'public', key, body, contentType });
  }

  await writeAuditLog(db, {
    actor: current.email,
    action: 'home.asset_upload',
    targetType: 'homeAsset',
    targetId: key,
    before: null,
    after: { key, contentType, bytes: body.byteLength },
  });

  return Response.json({ key, url: storage.publicUrl(key), width, height });
};
