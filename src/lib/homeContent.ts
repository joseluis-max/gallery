import { ObjectId, type Db } from 'mongodb';
import { z } from 'astro/zod';
import { getPhotoImageUrls, getPhotoSrcset, type PhotoDoc } from './photos';
import type { StorageAdapter } from './storage';

/**
 * Everything the public home page says and shows, as one document the admin edits from
 * /admin/home. One singleton rather than a collection per section: the page is read as a
 * whole on every visit, it is edited as a whole in one form, and a save is one atomic
 * replace — a half-saved home page is never served.
 *
 * Images are *references*, never URLs: either a photograph already on the platform
 * (`photoId`, so it follows that photograph's renditions and its watermark) or a file
 * uploaded for the home page alone (`assetKey` in the public bucket — portraits, cutouts,
 * equipment shots). The URL is resolved at render time, so moving buckets or CDNs never
 * strands a stored link.
 */

const text = z.object({ es: z.string().max(4000).default(''), en: z.string().max(4000).default('') });
export type LocalizedText = z.infer<typeof text>;

export const IMAGE_TREATMENTS = ['color', 'bw', 'duotone'] as const;
export type ImageTreatment = (typeof IMAGE_TREATMENTS)[number];

const image = z.object({
  photoId: z.string().max(64).nullable().default(null),
  assetKey: z.string().max(256).nullable().default(null),
  treatment: z.enum(IMAGE_TREATMENTS).default('color'),
});
export type ImageSlot = z.infer<typeof image>;

const emptyImage = (): ImageSlot => ({ photoId: null, assetKey: null, treatment: 'color' });

const link = z.object({ label: text, href: z.string().max(500).default('') });

const sectionHead = { enabled: z.boolean().default(true), eyebrow: text, title: text };

export const homeContentSchema = z.object({
  hero: z.object({
    eyebrow: text,
    title: text,
    tagline: text,
    background: image,
    /** Optional transparent PNG of the subject, layered *in front of* the title so the
     *  name sits behind the athlete. Without one the hero is a plain parallax photograph. */
    cutout: image,
    primaryCta: link,
    secondaryCta: link,
  }),
  manifesto: z.object({ enabled: z.boolean().default(true), eyebrow: text, text }),
  showcase: z.object({
    ...sectionHead,
    /** Hand-picked photographs, in order. Empty means "the featured photographs". */
    photoIds: z.array(z.string().max(64)).max(24).default([]),
  }),
  services: z.object({
    ...sectionHead,
    items: z.array(z.object({ title: text, body: text, image })).max(8).default([]),
  }),
  photographers: z.object({
    ...sectionHead,
    items: z
      .array(
        z.object({
          name: z.string().max(120).default(''),
          role: text,
          bio: text,
          specialties: text,
          portrait: image,
          instagram: z.string().max(200).default(''),
          email: z.string().max(200).default(''),
        }),
      )
      .max(12)
      .default([]),
  }),
  equipment: z.object({
    ...sectionHead,
    intro: text,
    items: z
      .array(
        z.object({
          name: z.string().max(120).default(''),
          category: text,
          description: text,
          image,
          /** Photo credit, required by the licence when the image comes from e.g. Wikimedia Commons. */
          credit: z.string().max(200).default(''),
        }),
      )
      .max(16)
      .default([]),
  }),
  stats: z.object({
    enabled: z.boolean().default(true),
    /** `value` is free text ("+40", "6 años"), so nothing here has to be a number. The
     *  two automatic figures (photographs and competitions published) are counted live. */
    showLiveCounts: z.boolean().default(true),
    items: z.array(z.object({ value: z.string().max(20).default(''), label: text })).max(6).default([]),
  }),
  contact: z.object({
    enabled: z.boolean().default(true),
    eyebrow: text,
    title: text,
    body: text,
    email: z.string().max(200).default(''),
    whatsapp: z.string().max(40).default(''),
    instagram: z.string().max(200).default(''),
  }),
  music: z.object({
    enabled: z.boolean().default(false),
    assetKey: z.string().max(256).nullable().default(null),
    title: z.string().max(120).default(''),
    volume: z.number().min(0).max(1).default(0.5),
  }),
});

export type HomeContent = z.infer<typeof homeContentSchema>;
export type HomeContentDoc = HomeContent & { _id: string; updatedAt: Date };

const L = (es: string, en: string): LocalizedText => ({ es, en });

const gearImage = (assetKey: string): ImageSlot => ({ photoId: null, assetKey, treatment: 'color' });

/**
 * Gear José added on 2026-12-14, with the product photos he supplied. Exported so
 * scripts/update-home-gear.ts can append the same items to a home page already saved in
 * Mongo (a saved equipment section replaces these defaults wholesale).
 */
export const NEW_GEAR_2026_12: HomeContent['equipment']['items'] = [
  {
    name: 'Canon EOS Rebel T5i',
    category: L('Cámara', 'Camera'),
    description: L(
      'APS-C de 18 MP, ráfaga de 5 fps y pantalla abatible para ángulos bajos junto a la pista.',
      '18 MP APS-C, 5 fps bursts and a vari-angle screen for low angles beside the course.',
    ),
    image: gearImage('/home/gear-canon-t5i.webp'),
    credit: '',
  },
  {
    name: 'Canon EOS Rebel T6',
    category: L('Cámara', 'Camera'),
    description: L(
      'APS-C de 18 MP con Wi-Fi integrado: un segundo cuerpo ligero para cubrir más puntos del evento.',
      '18 MP APS-C with built-in Wi-Fi: a light second body to cover more points of the event.',
    ),
    image: gearImage('/home/gear-canon-t6.webp'),
    credit: '',
  },
  {
    name: 'DJI Mini 3',
    category: L('Dron', 'Drone'),
    description: L(
      'Menos de 249 g, video 4K HDR y toma vertical nativa: la competencia vista desde el aire.',
      'Under 249 g, 4K HDR video and native vertical shooting: the race seen from the air.',
    ),
    image: gearImage('/home/gear-dji-mini-3.webp'),
    credit: '',
  },
  {
    name: 'DJI Avata 360',
    category: L('Dron', 'Drone'),
    description: L(
      'Dron FPV con cámara 360° en 8K: sigue al deportista de cerca y elige el encuadre después.',
      'FPV drone with an 8K 360° camera: it follows the athlete up close and you pick the framing later.',
    ),
    image: gearImage('/home/gear-dji-avata-360.webp'),
    credit: '',
  },
];

/** Both photographers together, composed from their cutouts (José's portrait and
 *  Cristian's full-length photo). Shown in front of the hero title. */
export const HERO_GROUP_CUTOUT = '/home/team-cutout.webp';

/**
 * What the page says before the admin has saved anything. Deliberately only claims that
 * José has given or the repository already states (Ecuador, sport only, the Canon
 * EOS 80D in his portrait, his Instagram) — nothing invented for José to have to retract.
 */
export const DEFAULT_HOME_CONTENT: HomeContent = {
  hero: {
    eyebrow: L('Fotografía deportiva — Ecuador', 'Sports photography — Ecuador'),
    title: L('C&C Photography', 'C&C Photography'),
    tagline: L(
      'El instante decisivo, la luz exacta. Fotografías que cuentan tu historia en movimiento.',
      'The decisive instant, the exact light. Photographs that tell your story in motion.',
    ),
    background: emptyImage(),
    cutout: { photoId: null, assetKey: HERO_GROUP_CUTOUT, treatment: 'color' },
    primaryCta: { label: L('Explorar la galería', 'Explore the gallery'), href: '/{lang}/gallery' },
    secondaryCta: { label: L('Contratar cobertura', 'Book a shoot'), href: '#contacto' },
  },
  manifesto: {
    enabled: true,
    eyebrow: L('Manifiesto', 'Manifesto'),
    text: L(
      'No fotografío competencias. Fotografío el segundo exacto en que alguien supera lo que creía posible — el sudor, la luz, el gesto que nadie más vio.',
      "I don't photograph races. I photograph the exact second someone goes past what they thought possible — the sweat, the light, the gesture nobody else saw.",
    ),
  },
  showcase: {
    enabled: true,
    eyebrow: L('Selección', 'Selection'),
    title: L('Obra destacada', 'Featured work'),
    photoIds: [],
  },
  services: {
    enabled: true,
    eyebrow: L('Servicios', 'Services'),
    title: L('Lo que puedo hacer por ti', 'What I can do for you'),
    items: [
      {
        title: L('Cobertura de competencias', 'Event coverage'),
        body: L(
          'Carreras, ciclismo, triatlón y más. Cada participante encuentra sus fotos en una galería propia del evento.',
          'Running, cycling, triathlon and more. Every participant finds their photos in the event’s own gallery.',
        ),
        image: emptyImage(),
      },
      {
        title: L('Retrato de atletas', 'Athlete portraits'),
        body: L('Sesiones para deportistas, equipos y marcas que quieren imágenes con carácter.', 'Sessions for athletes, teams and brands who want images with character.'),
        image: emptyImage(),
      },
      {
        title: L('Clubes, equipos y marcas', 'Clubs, teams & brands'),
        body: L('Contenido deportivo para redes, patrocinadores y campañas: imágenes con energía que venden.', 'Sports content for social media, sponsors and campaigns: images with energy that sell.'),
        image: emptyImage(),
      },
    ],
  },
  photographers: {
    enabled: true,
    eyebrow: L('El equipo', 'The team'),
    title: L('Fotógrafos', 'Photographers'),
    items: [
      {
        name: 'José Valdiviezo',
        role: L('Fotógrafo principal', 'Lead photographer'),
        bio: L(
          'Fotógrafo deportivo radicado en Ecuador. Persigue el instante decisivo: el gesto del esfuerzo, la tensión de la llegada y la emoción de cada competencia.',
          'Sports photographer based in Ecuador. He chases the decisive instant: the shape of effort, the tension of the finish and the emotion of every competition.',
        ),
        specialties: L('Running, Ciclismo, Triatlón, Retrato deportivo', 'Running, Cycling, Triathlon, Athlete portraits'),
        portrait: { photoId: null, assetKey: '/home/jose-cutout.webp', treatment: 'color' },
        instagram: 'pepe_photo_wildlife',
        email: 'luisj.valdiviezo20@gmail.com',
      },
    ],
  },
  equipment: {
    enabled: true,
    eyebrow: L('Herramientas', 'Tools'),
    title: L('El equipo detrás de cada imagen', 'The gear behind every image'),
    intro: L('Cuerpos y lentes elegidos para la velocidad y la luz difícil.', 'Bodies and glass chosen for speed and difficult light.'),
    items: [
      {
        name: 'Canon EOS 80D',
        category: L('Cámara', 'Camera'),
        description: L('Sensor APS-C de 24 MP, ráfaga de 7 fps y enfoque Dual Pixel para la acción.', '24 MP APS-C sensor, 7 fps bursts and Dual Pixel autofocus for action.'),
        image: { photoId: null, assetKey: '/home/gear-canon-80d.webp', treatment: 'color' },
        credit: 'Foto: MKFI, Wikimedia Commons (dominio público)',
      },
      {
        name: 'Canon EF 75-300mm f/4-5.6',
        category: L('Lente', 'Lens'),
        description: L('Teleobjetivo zoom para llegar a la acción desde la línea de carrera y congelar cada gesto.', 'Telephoto zoom to reach the action from the side of the course and freeze every gesture.'),
        image: { photoId: null, assetKey: '/home/gear-canon-ef-75-300.webp', treatment: 'color' },
        credit: 'Foto: greyfiveys, Wikimedia Commons, CC BY-SA 4.0 (fondo eliminado)',
      },
      {
        name: 'Sony α7 III',
        category: L('Cámara', 'Camera'),
        description: L(
          'Full frame de 24 MP, ráfaga de 10 fps y 693 puntos de enfoque que siguen al deportista en toda la escena.',
          '24 MP full frame, 10 fps bursts and 693 autofocus points that track the athlete across the frame.',
        ),
        image: { photoId: null, assetKey: '/home/gear-sony-a7iii.webp', treatment: 'color' },
        credit: '',
      },
      ...NEW_GEAR_2026_12,
    ],
  },
  stats: { enabled: true, showLiveCounts: true, items: [] },
  contact: {
    enabled: true,
    eyebrow: L('Contacto', 'Contact'),
    title: L('Hagamos que tu evento se vea épico', "Let's make your event look epic"),
    body: L('¿Organizas una competencia o necesitas una sesión? Escríbenos y conversemos.', 'Organising a race or need a shoot? Write to us and let’s talk.'),
    email: 'luisj.valdiviezo20@gmail.com',
    whatsapp: '+593984226554',
    instagram: 'pepe_photo_wildlife',
  },
  // Composed for the site with ElevenLabs (instrumental, 2 min, fades for the loop).
  music: { enabled: true, assetKey: '/home/ambient.mp3', title: '', volume: 0.45 },
};

const HOME_ID = 'singleton';

/**
 * A stored document is parsed *through the schema* on the way out, merged over the
 * defaults section by section. A document saved before a field existed gets that field's
 * default instead of `undefined`, so adding a section later never needs a migration.
 */
export function normalizeHomeContent(raw: unknown): HomeContent {
  const stored = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const merged: Record<string, unknown> = {};
  for (const key of Object.keys(DEFAULT_HOME_CONTENT) as (keyof HomeContent)[]) {
    const section = stored[key];
    merged[key] = section && typeof section === 'object' ? { ...DEFAULT_HOME_CONTENT[key], ...section } : DEFAULT_HOME_CONTENT[key];
  }
  const parsed = homeContentSchema.safeParse(merged);
  return parsed.success ? parsed.data : structuredClone(DEFAULT_HOME_CONTENT);
}

export async function getHomeContent(db: Db): Promise<HomeContent> {
  const doc = await db.collection<HomeContentDoc>('homeContent').findOne({ _id: HOME_ID });
  return normalizeHomeContent(doc);
}

export async function saveHomeContent(db: Db, next: HomeContent): Promise<HomeContentDoc> {
  const doc: HomeContentDoc = { ...homeContentSchema.parse(next), _id: HOME_ID, updatedAt: new Date() };
  await db.collection<HomeContentDoc>('homeContent').replaceOne({ _id: HOME_ID }, doc, { upsert: true });
  return doc;
}

/** Every photograph id the content points at, for one batched lookup. */
export function referencedPhotoIds(content: HomeContent): string[] {
  const ids = new Set<string>();
  const add = (slot: ImageSlot) => slot.photoId && ids.add(slot.photoId);
  add(content.hero.background);
  add(content.hero.cutout);
  content.showcase.photoIds.forEach((id) => ids.add(id));
  content.services.items.forEach((item) => add(item.image));
  content.photographers.items.forEach((item) => add(item.portrait));
  content.equipment.items.forEach((item) => add(item.image));
  return [...ids].filter((id) => ObjectId.isValid(id));
}

export interface ResolvedImage {
  src: string;
  srcset?: string;
  lqip?: string;
  aspectRatio?: number;
  alt: string;
  treatment: ImageTreatment;
  /** Links back to the photograph's own page when the image is a platform photograph. */
  slug?: string;
}

/**
 * Turns a stored slot into something an <img> can use. A photograph that has since been
 * unpublished or deleted resolves to `null`, and the section renders without it — the
 * home page never shows a broken image because something changed in /admin/photos.
 */
export function resolveImage(
  slot: ImageSlot,
  photos: Map<string, PhotoDoc>,
  storage: StorageAdapter,
  lang: 'es' | 'en',
): ResolvedImage | null {
  if (slot.assetKey) {
    // A leading slash is a file shipped with the site (public/), used by the defaults.
    const src = slot.assetKey.startsWith('/') ? slot.assetKey : storage.publicUrl(slot.assetKey);
    return { src, alt: '', treatment: slot.treatment };
  }
  if (slot.photoId) {
    const photo = photos.get(slot.photoId);
    if (!photo) return null;
    return {
      src: getPhotoImageUrls(photo, storage).webp,
      srcset: getPhotoSrcset(photo, storage),
      lqip: photo.lqip,
      aspectRatio: photo.aspectRatio,
      alt: photo.title[lang],
      treatment: slot.treatment,
      slug: photo.slug,
    };
  }
  return null;
}

/** `{lang}` in a stored link becomes the visitor's locale, so one href serves both. */
export function localizeHref(href: string, lang: 'es' | 'en'): string {
  return href.replaceAll('{lang}', lang);
}

/** Home-page uploads live under their own prefix, so they are never mistaken for (or
 *  cleaned up with) a photograph's derivatives. */
export const HOME_ASSET_PREFIX = 'home/';
export const MAX_HOME_IMAGE_BYTES = 25 * 1024 * 1024;
export const MAX_HOME_AUDIO_BYTES = 20 * 1024 * 1024;
export const HOME_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/tiff']);
export const HOME_AUDIO_TYPES: Record<string, string> = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav' };

/**
 * The platform photographs the home page uses wherever the admin has not chosen one:
 * the ones marked featured first (in their gallery order), topped up with the most
 * recently published so a site with few featured photographs still fills the page.
 */
export async function getHomeAutoPhotos(db: Db, limit = 12): Promise<PhotoDoc[]> {
  const photos = db.collection<PhotoDoc>('photos');
  const featured = await photos.find({ status: 'published', featured: true }).sort({ order: 1, createdAt: -1, _id: 1 }).limit(limit).toArray();
  if (featured.length >= limit) return featured;
  const recent = await photos
    .find({ status: 'published', _id: { $nin: featured.map((p) => p._id) } })
    .sort({ createdAt: -1, _id: 1 })
    .limit(limit - featured.length)
    .toArray();
  return [...featured, ...recent];
}

/** The automatic hero: the largest landscape photograph, since the hero is a wide screen
 *  and a portrait frame would be cropped to a sliver. */
export function pickHeroPhoto(photos: PhotoDoc[]): PhotoDoc | null {
  const landscape = photos.filter((p) => p.aspectRatio >= 1.2);
  const pool = landscape.length ? landscape : photos;
  return pool.reduce<PhotoDoc | null>((best, p) => (!best || p.width > best.width ? p : best), null);
}

/** Public URL of a stored asset key; keys starting with `/` are files shipped in public/. */
export function assetUrl(key: string, storage: StorageAdapter): string {
  return key.startsWith('/') ? key : storage.publicUrl(key);
}
