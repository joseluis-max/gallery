import { describe, expect, it } from 'vitest';
import { ObjectId } from 'mongodb';
import { DEFAULT_HOME_CONTENT, homeContentSchema, localizeHref, normalizeHomeContent, referencedPhotoIds, resolveImage } from '../../src/lib/homeContent.ts';
import { LocalFsStorageAdapter } from '../../src/lib/storage.ts';

describe('normalizeHomeContent', () => {
  it('returns the defaults for a missing document', () => {
    expect(normalizeHomeContent(null)).toEqual(DEFAULT_HOME_CONTENT);
  });

  it('fills sections a stored document predates', () => {
    const stored = { hero: { ...DEFAULT_HOME_CONTENT.hero, title: { es: 'Hola', en: 'Hi' } } };
    const out = normalizeHomeContent(stored);
    expect(out.hero.title.es).toBe('Hola');
    expect(out.equipment).toEqual(DEFAULT_HOME_CONTENT.equipment);
  });

  it('falls back to defaults rather than throwing on a corrupt document', () => {
    expect(normalizeHomeContent({ music: { volume: 'loud' } })).toEqual(DEFAULT_HOME_CONTENT);
  });

  it('round-trips through the save schema', () => {
    expect(homeContentSchema.parse(DEFAULT_HOME_CONTENT)).toEqual(DEFAULT_HOME_CONTENT);
  });
});

describe('referencedPhotoIds', () => {
  it('collects every valid photo id once', () => {
    const id = new ObjectId().toString();
    const content = structuredClone(DEFAULT_HOME_CONTENT);
    content.hero.background.photoId = id;
    content.showcase.photoIds = [id, 'not-an-id'];
    expect(referencedPhotoIds(content)).toEqual([id]);
  });
});

describe('resolveImage', () => {
  const storage = new LocalFsStorageAdapter('/tmp/unused');
  it('resolves an uploaded asset to its public URL', () => {
    const img = resolveImage({ photoId: null, assetKey: 'home/a.webp', treatment: 'bw' }, new Map(), storage, 'es');
    expect(img).toMatchObject({ src: '/local-public/home/a.webp', treatment: 'bw' });
  });
  it('drops a photograph that is no longer published', () => {
    expect(resolveImage({ photoId: new ObjectId().toString(), assetKey: null, treatment: 'color' }, new Map(), storage, 'es')).toBeNull();
  });
});

it('localizeHref substitutes the locale', () => {
  expect(localizeHref('/{lang}/gallery', 'en')).toBe('/en/gallery');
});
