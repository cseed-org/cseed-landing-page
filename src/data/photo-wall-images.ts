import sharp from 'sharp';
import { WALL, type WallPhoto } from './photo-wall';

/* The wall's spots are much smaller than the original photos, so visitors get resized copies.
   src/pages/images/about/[file].webp.ts writes them into the build. */

const WIDTHS = [480, 800, 1200, 1600];

// The build and the dev server both run from the repository root.
const original = (photo: WallPhoto) => sharp(`public${photo.src}`).autoOrient();
const fileName = (photo: WallPhoto, width: number) =>
  `${photo.src.replace(/^\/images\/|\.\w+$/g, '').replaceAll('/', '-')}-${width}`;

async function sizesOf(photo: WallPhoto) {
  const { width, height } = (await original(photo).metadata()).autoOrient;
  const largest = Math.min(width, WIDTHS[WIDTHS.length - 1]);
  return { width, height, widths: [...WIDTHS.filter((w) => w < largest), largest] };
}

/** What an <img> needs to show a photo at the right size. */
export async function wallImage(photo: WallPhoto) {
  const { width, height, widths } = await sizesOf(photo);
  const url = (w: number) => `/images/about/${fileName(photo, w)}.webp`;
  return {
    width,
    height,
    src: url(widths[Math.min(1, widths.length - 1)]),
    srcset: widths.map((w) => `${url(w)} ${w}w`).join(', '),
  };
}

/** Every copy to write: its file name, the photo, and how wide to make it. */
export async function wallFiles() {
  const lists = await Promise.all(
    WALL.flat().map(async (photo) =>
      (await sizesOf(photo)).widths.map((width) => ({
        file: fileName(photo, width),
        photo,
        width,
      })),
    ),
  );
  return lists.flat();
}

export const resizeWallPhoto = (photo: WallPhoto, width: number) =>
  original(photo).resize({ width }).webp({ quality: 74 }).toBuffer();
