import { Marked, type Tokens } from 'marked';

/* Turns a Notion page into HTML.

   The input is Notion-flavored Markdown (v2): CommonMark plus Notion's own XML-like tags.
   https://developers.notion.com/guides/data-apis/notion-flavored-markdown

   Nothing in it is trusted. src/site-worker.js puts a valid nonce on every <script> in a
   page, so any HTML that got through here would run. Raw HTML is therefore switched off in
   the Markdown parser, and only the tags named below mean anything. Every other "<" comes
   out as text. Block tags are matched line by line first; what is between them goes to the
   Markdown parser. */

export interface JournalImage {
  src: string;
  srcset?: string;
  width?: number;
  height?: number;
}

export interface RenderOptions {
  /** The local copy of a remote image, or undefined to leave the image out. */
  image: (url: string) => JournalImage | undefined;
  warn?: (message: string) => void;
}

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const decodeEntities = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ENTITIES[name]);

const SITE = 'https://cseed.co';

/** A link that is safe to put in href, or undefined. Allows http, https, mailto and relative. */
export function safeHref(href: string): string | undefined {
  let url: URL;
  try {
    // The same parser browsers use, so "java\nscript:" and friends are seen for what they are.
    url = new URL(href, SITE);
  } catch {
    return undefined;
  }
  if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) return undefined;
  if (href.startsWith('#')) return href;
  if (url.origin === SITE) return url.pathname + url.search + url.hash;
  return url.href;
}

function link(href: string, html: string): string {
  const safe = safeHref(href);
  if (!safe) return html;
  const external = safe.startsWith('http') ? ' target="_blank" rel="noopener noreferrer"' : '';
  return `<a href="${escapeHtml(safe)}"${external}>${html}</a>`;
}

// ---- Tags ------------------------------------------------------------------------------

const TAG = String.raw`((?:\s+[\w-]+(?:="[^"]*")?)*)\s*(\/?)>`;

function attributes(source: string): Record<string, string> {
  return Object.fromEntries(
    [...source.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [
      name,
      decodeEntities(value),
    ]),
  );
}

/** Finds the tag that closes `name`, given text that starts just inside it. */
function findClose(text: string, name: string): { start: number; end: number } | undefined {
  // Skip escaped tags and fenced code, whose contents are literal.
  const scan = new RegExp(
    String.raw`\\<|^[ \t]*(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1[\x60~]*[ \t]*$|<(\/?)${name}(?=[\s/>])[^<>"]*(?:"[^"]*"[^<>"]*)*>`,
    'gm',
  );
  let depth = 1;
  for (const match of text.matchAll(scan)) {
    if (match[2] === undefined || match[0].endsWith('/>')) continue;
    depth += match[2] ? -1 : 1;
    if (depth === 0) return { start: match.index, end: match.index + match[0].length };
  }
  return undefined;
}

const INLINE: Record<string, string> = { b: 'strong', i: 'em', s: 's', u: 'u' };
const INLINE_TAG = new RegExp(`^<(b|i|s|u|code|span|mention|date|br|link-preview)${TAG}`);

const BLOCKS = [
  'columns',
  'callout',
  'quote',
  'toggle',
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'ul',
  'ol',
  'todo',
  'table',
  'equation',
  'image',
  'file',
  'pdf',
  'audio',
  'video',
  'bookmark',
  'embed',
  'link-preview',
  'external_object_instance',
  'tabs',
  'tab',
  'synced-block',
  'synced-block-reference',
  // Left out of the page: private or meaningless outside Notion.
  'page',
  'folder',
  'database',
  'mail',
  'meeting-notes',
  'custom-block',
  'table-of-contents',
  'unknown',
];
const BLOCK_TAG = new RegExp(String.raw`^<(${BLOCKS.join('|')})(?=[\s/>])${TAG}`);
// Notion signs links to uploaded files; they stop working an hour later.
const EXPIRING = /[?&]X-Amz-|\bexpirationTimestamp=|\.amazonaws\.com\/|\bfile\.notion\.so\//i;
const MAX_DEPTH = 12;

const plainText = (html: string) =>
  decodeEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

function formatDate(iso: string): string | undefined {
  const date = new Date(`${iso}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(date.getTime())) return undefined;
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

// ---- Renderer --------------------------------------------------------------------------

export function renderMarkdown(source: string, { image, warn = () => {} }: RenderOptions): string {
  const inline = (text: string) => markdown.parseInline(text) as string;

  function figure(url: string, caption: string): string {
    const local = image(url);
    if (!local) return '';
    // An early draft of the journal had a "polaroid:" style. Captions may still start with it.
    const html = inline(caption.replace(/^\s*polaroid:\s*/i, '').trim());
    const size =
      local.width && local.height ? ` width="${local.width}" height="${local.height}"` : '';
    const srcset = local.srcset
      ? ` srcset="${escapeHtml(local.srcset)}" sizes="(max-width: 46em) 100vw, 43rem"`
      : '';
    return (
      `<figure class="journal-photo">` +
      `<img src="${escapeHtml(local.src)}"${srcset} alt="${escapeHtml(plainText(html))}"${size} loading="lazy" decoding="async">` +
      `${html ? `<figcaption>${html}</figcaption>` : ''}</figure>\n`
    );
  }

  const markdown = new Marked({
    gfm: true,
    tokenizer: {
      // No token: "<" is then ordinary text, which is escaped on output.
      html: () => undefined,
      tag: () => undefined,
      // Notion always fences code, so indented text is only text.
      code: () => undefined,
    },
    extensions: [
      {
        name: 'notion',
        level: 'inline',
        start: (text) => {
          const at = text.indexOf('<');
          return at < 0 ? undefined : at;
        },
        tokenizer(text) {
          const open = INLINE_TAG.exec(text);
          if (!open) return undefined;
          const [raw, name, attrs, closed] = open;
          if (closed || name === 'br') return { type: 'notion', raw, name, attrs, text: '' };
          const rest = text.slice(raw.length);
          const close = findClose(rest, name);
          if (!close) return undefined;
          const inner = rest.slice(0, close.start);
          return {
            type: 'notion',
            raw: raw + rest.slice(0, close.end),
            name,
            attrs,
            text: inner,
            // Code and mention labels are literal; everything else can nest.
            tokens: name === 'code' || name === 'mention' ? [] : this.lexer.inlineTokens(inner, []),
          };
        },
        renderer(token) {
          const attrs = attributes(token.attrs);
          const content = () => this.parser.parseInline(token.tokens ?? []);
          switch (token.name) {
            case 'br':
              return '<br>';
            case 'code':
              return `<code>${escapeHtml(token.text)}</code>`;
            case 'mention':
              return escapeHtml(token.text);
            case 'date': {
              const range = [attrs.start, attrs.end].map((day) => day && formatDate(day));
              return range.filter(Boolean).join(' to ');
            }
            case 'link-preview':
              return linkTo(attrs.url ?? '', content());
            case 'span':
              return content();
            default: {
              const tag = INLINE[token.name];
              return `<${tag}>${content()}</${tag}>`;
            }
          }
        },
      },
    ],
    renderer: {
      // The page has the only <h1>.
      heading({ tokens, depth }) {
        const level = Math.min(Math.max(depth, 2), 4);
        return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`;
      },
      link({ href, tokens }) {
        return link(href, this.parser.parseInline(tokens));
      },
      image({ href, text }) {
        return figure(href, text);
      },
      paragraph({ tokens }) {
        // A figure cannot sit inside a <p>, so split the text around it.
        let html = '';
        let run: Tokens.Generic[] = [];
        const flush = () => {
          const text = this.parser.parseInline(run).trim();
          if (text) html += `<p>${text}</p>\n`;
          run = [];
        };
        for (const token of tokens) {
          if (token.type === 'image') {
            flush();
            html += this.parser.parseInline([token]);
          } else run.push(token);
        }
        flush();
        return html;
      },
      code({ text }) {
        return `<pre><code>${escapeHtml(text)}</code></pre>\n`;
      },
    },
  });

  function linkTo(url: string, html: string): string {
    const safe = safeHref(url);
    if (!url || !safe) return html;
    const host = safe.startsWith('http') ? new URL(safe).hostname.replace(/^www\./, '') : safe;
    return link(url, html.trim() || escapeHtml(host));
  }

  const parseMarkdown = (text: string) =>
    text.trim()
      ? (markdown.parse(text) as string)
          // Only the parser writes a real <table>; text ones are escaped.
          .replaceAll('<table>', '<div class="journal-table"><table>')
          .replaceAll('</table>', '</table></div>')
      : '';

  /** Text with block tags in it. */
  function blocks(text: string, depth = 0): string {
    let html = '';
    let pending = '';
    let fence = '';
    let rest = text;
    while (rest) {
      const lineEnd = rest.indexOf('\n') + 1 || rest.length;
      const line = rest.slice(0, lineEnd);
      const fenced = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence) {
        if (fenced?.startsWith(fence) && /^\s*[`~]+\s*$/.test(line)) fence = '';
      } else if (fenced) {
        fence = fenced;
      } else if (depth < MAX_DEPTH) {
        const open = BLOCK_TAG.exec(rest);
        const after = open && rest.slice(open[0].length);
        const close = open && !open[3] ? findClose(after!, open[1]) : { start: 0, end: 0 };
        if (open && close) {
          html += parseMarkdown(pending);
          pending = '';
          html += block(
            open[1],
            attributes(open[2]),
            after!.slice(0, close.start).replace(/^\n+|\n+$/g, ''),
            depth + 1,
          );
          rest = after!.slice(close.end);
          continue;
        }
      }
      pending += line;
      rest = rest.slice(lineEnd);
    }
    return html + parseMarkdown(pending);
  }

  /** The contents of each direct <name> child. */
  function children(text: string, names: string) {
    const found: { name: string; attrs: Record<string, string>; content: string }[] = [];
    const open = new RegExp(`<(${names})(?=[\\s/>])${TAG}`, 'g');
    let match: RegExpExecArray | null;
    while ((match = open.exec(text))) {
      const start = match.index + match[0].length;
      const close = match[3] ? { start: 0, end: 0 } : findClose(text.slice(start), match[1]);
      if (!close) break;
      found.push({
        name: match[1],
        attrs: attributes(match[2]),
        content: text.slice(start, start + close.start).replace(/^\n+|\n+$/g, ''),
      });
      open.lastIndex = start + close.end;
    }
    return found;
  }

  /** Notion's container shape: a title, a blank line, then child blocks. */
  function titled(content: string, depth: number) {
    const gap = /\n[ \t]*\n/.exec(content);
    return {
      title: inline((gap ? content.slice(0, gap.index) : content).trim()),
      body: gap ? blocks(content.slice(gap.index + gap[0].length), depth) : '',
    };
  }

  function block(
    name: string,
    attrs: Record<string, string>,
    content: string,
    depth: number,
  ): string {
    switch (name) {
      case 'columns': {
        const columns = children(content, 'column')
          .map((column) => blocks(column.content, depth).trim())
          .filter(Boolean);
        if (columns.length < 2) return columns.join('');
        // Two photos share one frame and fade (EntryBody.astro); without scripts they stack.
        const photo = /^<figure\b(?:(?!<\/figure>)[\s\S])*<\/figure>$/;
        if (columns.length === 2 && columns.every((html) => photo.test(html))) {
          return `<div class="journal-fade">\n${columns.join('\n')}\n</div>\n`;
        }
        return `<div class="journal-columns">\n${columns
          .map((html) => `<div>${html}</div>`)
          .join('\n')}\n</div>\n`;
      }
      case 'callout': {
        // A custom Notion icon is a link or a name; show only real emoji.
        const icon = /^\p{Extended_Pictographic}/u.test(attrs.icon ?? '')
          ? `<span aria-hidden="true">${escapeHtml(attrs.icon)}</span>\n`
          : '';
        return `<aside class="journal-callout">${icon}<div>${blocks(content, depth)}</div></aside>\n`;
      }
      case 'quote': {
        const { title, body } = titled(content, depth);
        return `<blockquote>${title && `<p>${title}</p>\n`}${body}</blockquote>\n`;
      }
      case 'toggle': {
        const { title, body } = titled(content, depth);
        return `<details><summary>${title || 'more'}</summary>\n${body}</details>\n`;
      }
      case 'p':
      case 'todo': {
        const { title, body } = titled(content, depth);
        const box =
          name === 'todo'
            ? `<input type="checkbox" disabled${attrs.checked === 'true' ? ' checked' : ''}> `
            : '';
        return (title ? `<p>${box}${title}</p>\n` : '') + body;
      }
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4': {
        const { title, body } = titled(content, depth);
        const tag = name === 'h1' ? 'h2' : name;
        return (title ? `<${tag}>${title}</${tag}>\n` : '') + body;
      }
      case 'ul':
      case 'ol': {
        const type =
          name === 'ol' && /^[1ai]$/.test(attrs.type ?? '') ? ` type="${attrs.type}"` : '';
        const items = children(content, 'li').map((item) => {
          const { title, body } = titled(item.content, depth);
          return `<li>${title}${body && `\n${body}`}</li>\n`;
        });
        return items.length ? `<${name}${type}>\n${items.join('')}</${name}>\n` : '';
      }
      case 'table': {
        const rows = children(content, 'tr').map(
          (row, y) =>
            `<tr>${children(row.content, 'th|td')
              .map((cell, x) => {
                const header =
                  cell.name === 'th' ||
                  (y === 0 && attrs['header-row'] === 'true') ||
                  (x === 0 && attrs['header-column'] === 'true');
                const tag = header ? 'th' : 'td';
                return `<${tag}>${inline(cell.content.trim())}</${tag}>`;
              })
              .join('')}</tr>\n`,
        );
        return `<div class="journal-table"><table>\n${rows.join('')}</table></div>\n`;
      }
      case 'equation':
        return `<pre><code>${escapeHtml(content)}</code></pre>\n`;
      case 'image':
        return attrs.source ? figure(attrs.source, content) : '';
      case 'file':
      case 'pdf':
      case 'audio':
      case 'video':
      case 'bookmark':
      case 'embed':
      case 'link-preview': {
        const url = attrs.source ?? attrs.url ?? '';
        if (EXPIRING.test(url)) {
          warn(`left out an uploaded ${name}: its Notion link expires. Link to a public copy.`);
          return '';
        }
        const html = linkTo(url, inline(content));
        return html && `<p>${html}</p>\n`;
      }
      case 'tabs':
      case 'synced-block':
      case 'synced-block-reference':
        return blocks(content, depth);
      case 'tab': {
        const { title, body } = titled(content, depth);
        return (title ? `<h3>${title}</h3>\n` : '') + body;
      }
      case 'table-of-contents':
        return '';
      default:
        warn(`left out a Notion block the journal does not support (${name}).`);
        return '';
    }
  }

  return blocks(source.replace(/\r\n?/g, '\n')).trim();
}
