import { parse, ELEMENT_NODE, TEXT_NODE, type Node } from 'ultrahtml';

// Chrome, controls, and decoration that are not page copy.
const SKIP_TAGS = new Set([
  'head',
  'script',
  'style',
  'noscript',
  'svg',
  'template',
  'iframe',
  'form',
  'button',
  'select',
  'textarea',
  'nav',
  'footer',
]);
const BLOCK_TAGS = new Set([
  'p',
  'div',
  'section',
  'article',
  'header',
  'main',
  'aside',
  'ul',
  'ol',
  'dl',
  'dt',
  'dd',
  'blockquote',
  'figure',
  'figcaption',
  'table',
  'tr',
  'br',
  'hr',
]);

const decode = (text: string) =>
  text
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');

const skipped = (node: Node) =>
  SKIP_TAGS.has(node.name) ||
  node.attributes['aria-hidden'] === 'true' ||
  'hidden' in node.attributes ||
  'data-llms-skip' in node.attributes ||
  /(?:^|\s)nav-bar(?:\s|$)/.test(node.attributes.class ?? '');

function inline(node: Node): string {
  if (node.type === TEXT_NODE) return decode(node.value);
  if (node.type !== ELEMENT_NODE || skipped(node)) return '';
  if (node.name === 'br') return ' ';
  if (node.attributes['aria-label']) return node.attributes['aria-label'];
  if (node.name === 'img') return node.attributes.alt ?? '';
  return (node.children ?? []).map(inline).join('');
}

function blocks(node: Node, out: string[]): void {
  if (node.type === TEXT_NODE) {
    // Source line breaks inside a paragraph are layout, not text.
    out.push(decode(node.value).replace(/\s+/g, ' '));
    return;
  }
  if (node.type !== ELEMENT_NODE && node.children) {
    for (const child of node.children) blocks(child, out);
    return;
  }
  if (node.type !== ELEMENT_NODE || skipped(node)) return;
  const heading = /^h([1-6])$/.exec(node.name);
  if (heading) {
    const text = inline(node).replace(/\s+/g, ' ').trim();
    // Page sections sit under the page's own "#" heading in the combined file.
    if (text) out.push(`\n\n${'#'.repeat(Math.min(Number(heading[1]) + 1, 6))} ${text}\n\n`);
    return;
  }
  if (node.name === 'img') return;
  if (node.name === 'li') out.push('\n- ');
  else if (BLOCK_TAGS.has(node.name)) out.push('\n');
  const children = node.children ?? [];
  children.forEach((child, i) => {
    blocks(child, out);
    // Adjacent inline elements (a label span then its value span) read as separate words.
    if (child.type === ELEMENT_NODE && children[i + 1]?.type === ELEMENT_NODE) out.push(' ');
  });
  if (BLOCK_TAGS.has(node.name) || node.name === 'li') out.push('\n');
}

/** Readable text of a rendered page: headings as Markdown, one paragraph per line. */
export function pageText(html: string): string {
  const out: string[] = [];
  blocks(parse(html), out);
  return out
    .join('')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line, i, lines) => line || lines[i - 1])
    .join('\n')
    .replace(/^- $/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
