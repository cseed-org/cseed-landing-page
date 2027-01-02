import type { APIRoute, GetStaticPaths } from 'astro';
import sharp from 'sharp';
import { getJournal } from '../../../data/journal';
import { publicPages, socialCard } from '../../../data/seo';

/* Link-preview cards: each page's photo cut to 1200x630 and saved as a JPEG, the size and
   format X, LinkedIn, Facebook, iMessage, Slack, Discord, and WhatsApp all render. */

const JOURNAL = '/images/journal/';

export const getStaticPaths: GetStaticPaths = async () => {
  const pages = Object.entries(await publicPages());
  const cards = new Map(
    pages.map(([path, page]) => {
      const { image, source } = socialCard(path, page);
      return [image, source];
    }),
  );
  // Pages outside publicPages(), such as the 404 page, share the homepage's card.
  const fallback = socialCard('/');
  cards.set(fallback.image, cards.get(fallback.image) ?? fallback.source);
  return [...cards].map(([image, source]) => ({
    params: { card: image.slice('/images/social/'.length, -'.jpg'.length) },
    props: { source },
  }));
};

async function sourceBytes(source: string): Promise<Uint8Array | string> {
  if (!source.startsWith(JOURNAL)) return `public${source}`;
  const bytes = (await getJournal()).files.get(source.slice(JOURNAL.length));
  if (!bytes) throw new Error(`Social card: no journal image ${source}`);
  return bytes;
}

export const GET: APIRoute = async ({ props }) => {
  const card = await sharp(await sourceBytes(props.source))
    .autoOrient()
    .resize(1200, 630, { fit: 'cover', position: 'attention' })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
  return new Response(new Uint8Array(card), { headers: { 'Content-Type': 'image/jpeg' } });
};
