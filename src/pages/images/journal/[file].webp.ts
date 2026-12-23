import type { APIRoute, GetStaticPaths } from 'astro';
import { getJournal } from '../../../data/journal';

// Local copies of the images in journal entries (src/data/journal/images.ts).
export const getStaticPaths: GetStaticPaths = async () => {
  const { files } = await getJournal();
  return [...files].map(([file, bytes]) => ({
    params: { file: file.replace(/\.webp$/, '') },
    props: { bytes },
  }));
};

export const GET: APIRoute = ({ props }) =>
  new Response(new Uint8Array(props.bytes), { headers: { 'Content-Type': 'image/webp' } });
