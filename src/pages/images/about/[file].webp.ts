import type { APIRoute, GetStaticPaths } from 'astro';
import { resizeWallPhoto, wallFiles } from '../../../data/photo-wall-images';

// Resized copies of the /about-us/ wall photos (src/data/photo-wall.ts).
export const getStaticPaths: GetStaticPaths = async () =>
  (await wallFiles()).map(({ file, photo, width }) => ({
    params: { file },
    props: { photo, width },
  }));

export const GET: APIRoute = async ({ props }) =>
  new Response(new Uint8Array(await resizeWallPhoto(props.photo, props.width)), {
    headers: { 'Content-Type': 'image/webp' },
  });
