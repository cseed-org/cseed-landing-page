import sharp from 'sharp';
import type { JournalImage } from './markdown.ts';

/* Notion's image links expire after an hour and the site's CSP allows only its own images,
   so every image is downloaded, resized and served from the site.
   src/pages/images/journal/[file].webp.ts writes `files` into the build. */

const MAX_BYTES = 25 * 1024 * 1024;
// A 48-megapixel phone photo is the largest reasonable upload.
const MAX_PIXELS = 60_000_000;
const TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 3;
const PARALLEL = 4;

export const PHOTO_WIDTHS = [640, 1280, 2000];
/** Covers also fill the whole screen behind an entry's title. */
export const COVER_WIDTHS = [...PHOTO_WIDTHS, 3200];
export const FACE_WIDTHS = [256];

/** Raster formats, by their first bytes. The server's Content-Type proves nothing. */
function isRaster(bytes: Uint8Array): boolean {
  const start = String.fromCharCode(...bytes.subarray(0, 12));
  return /^(?:\xff\xd8\xff|\x89PNG\r\n\x1a\n|GIF8[79]a|RIFF[^]{4}WEBP|[^]{4}ftypavi[fs])/.test(
    start,
  );
}

async function fingerprint(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest.subarray(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function allowedUrl(value: string, base?: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return undefined;
  }
  // The build machine must not be sent to itself or to its own network.
  const named =
    /\.[a-z][a-z0-9-]*$/i.test(url.hostname) && !/\.(local|internal)$/i.test(url.hostname);
  const plain = !url.username && !url.password && !url.port;
  return url.protocol === 'https:' && named && plain ? url : undefined;
}

class ImageError extends Error {}

async function download(source: string): Promise<Uint8Array<ArrayBuffer>> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = allowedUrl(source);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!url) throw new ImageError('its address is not a public https link');
    const response = await fetch(url, { redirect: 'manual', signal });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      url = allowedUrl(response.headers.get('Location') ?? '', url.href);
      continue;
    }
    if (!response.ok || !response.body) throw new ImageError(`HTTP ${response.status}`);
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      // Leaving the loop cancels the download.
      if (size > MAX_BYTES) throw new ImageError('it is larger than 25 MB');
      chunks.push(chunk);
    }
    return new Uint8Array(await new Blob(chunks).arrayBuffer());
  }
  throw new ImageError('too many redirects');
}

export function imageStore(warn: (message: string) => void) {
  /** File name to contents, for the image route. */
  const files = new Map<string, Uint8Array>();
  const seen = new Map<string, Promise<JournalImage | undefined>>();
  const waiting: (() => void)[] = [];
  let active = 0;

  async function limited<T>(task: () => Promise<T>): Promise<T> {
    if (active >= PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }

  async function convert(url: string, widths: number[]): Promise<JournalImage> {
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = await download(url);
    } catch (error) {
      if (error instanceof ImageError && !/^HTTP 5/.test(error.message)) throw error;
      bytes = await download(url); // One more try for a dropped connection or a busy server.
    }
    if (!isRaster(bytes)) throw new ImageError('it is not a JPEG, PNG, WebP, GIF or AVIF');
    const id = await fingerprint(bytes);
    // sharp drops metadata, so a photo's location never reaches the site.
    const photo = sharp(bytes, { limitInputPixels: MAX_PIXELS }).autoOrient();
    const { autoOrient } = await photo.metadata();
    const sizes = [...new Set(widths.map((width) => Math.min(width, autoOrient.width)))];
    const made = [];
    for (const width of sizes) {
      const { data, info } = await photo
        .clone()
        .resize({ width })
        .webp({ quality: 80 })
        .toBuffer({ resolveWithObject: true });
      const file = `${id}-${width}.webp`;
      files.set(file, data);
      made.push({ src: `/images/journal/${file}`, width: info.width, height: info.height });
    }
    return {
      ...made.at(-1)!,
      ...(made.length > 1
        ? { srcset: made.map(({ src, width }) => `${src} ${width}w`).join(', ') }
        : {}),
    };
  }

  /** The local copy of `url`, or undefined (with a warning) when it can't be used. */
  function add(url: string, what: string, widths = PHOTO_WIDTHS) {
    const key = `${widths} ${url}`;
    let image = seen.get(key);
    if (!image) {
      image = limited(() => convert(url, widths)).catch((error) => {
        // Never the address itself: Notion's are signed.
        const reason =
          error instanceof ImageError ? error.message : 'it could not be downloaded or read';
        warn(`left out ${what}: ${reason}.`);
        return undefined;
      });
      seen.set(key, image);
    }
    return image;
  }

  return { add, files };
}
