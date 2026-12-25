/*
 * The C-sprout as an SVG string, for the buildspace sections (tracks, timeline, garden, empty
 * states). It follows the design system's character rules: the C opens to the right and is
 * never mirrored, two leaves grow from the top, limbs are an even thickness with round ends,
 * everything is flat. Pass colors, an expression, limb targets and an optional held tool.
 *
 * Imported by Astro frontmatter (rendered at build time) and by page scripts.
 */
export interface SproutOptions {
  /** body color */
  c: string;
  /** face color */
  f?: string;
  /** cheek color */
  b?: string;
  /** leaf color */
  g?: string;
  /** leaf vein color */
  v?: string;
  /** eyes: dot, shut, up (happy arcs), lol (chevrons), vr (headset) */
  e?: 'dot' | 'shut' | 'up' | 'lol' | 'vr';
  /** mouth: smile (closed) or anything else for the open grin */
  m?: string;
  /** left hand target */
  l?: [number, number];
  /** right hand target (also where a tool is held) */
  r?: [number, number];
  /** held tool */
  t?: 'roller' | 'hammer' | 'wrench' | 'laptop' | 'pencil';
  /** tool angle in degrees */
  a?: number;
  /** draw a ladder behind */
  ladder?: boolean;
}

const tools: Record<string, string> = {
  roller:
    '<path d="M-140 0H620" stroke="#1B1B1B" stroke-width="30" stroke-linecap="round"/><rect x="570" y="-175" width="100" height="350" rx="50" fill="var(--rc,#2F55E8)"/>',
  hammer:
    '<path d="M-60 0H520" stroke="var(--hc,#FF8038)" stroke-width="40" stroke-linecap="round"/><rect x="440" y="-120" width="150" height="240" rx="30" fill="#1B1B1B"/>',
  wrench:
    '<path d="M0 0H330" stroke="#2F55E8" stroke-width="44" stroke-linecap="round"/><path d="M455 -78A92 92 0 1 0 455 78" stroke="#2F55E8" stroke-width="44" stroke-linecap="round" fill="none"/>',
  laptop:
    '<g transform="rotate(12)"><rect x="-150" y="-190" width="300" height="200" rx="22" fill="#1B1B1B"/><path d="M-60 -130L-100 -92L-60 -54M60 -130L100 -92L60 -54M22 -146L-22 -40" stroke="#7ADFBB" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/><rect x="-180" y="6" width="360" height="32" rx="16" fill="#fff"/></g>',
  pencil:
    '<path d="M-90 0H330" stroke="#F5D140" stroke-width="66"/><path d="M330 -33L420 0L330 33Z" fill="#FFF4DC"/><path d="M392 -11L420 0L392 11Z" fill="#1B1B1B"/><rect x="-140" y="-33" width="56" height="66" rx="14" fill="#FF5A3D"/>',
};

export function sprout(o: SproutOptions): string {
  const c = o.c;
  const [lx, ly] = o.l || [-330, 20];
  const [rx, ry] = o.r || [326, -320];
  const ink = o.f || '#fff';
  const eyes = {
    dot: `<ellipse cx="-104" cy="-192" rx="36" ry="46" fill="${ink}"/><ellipse cx="104" cy="-192" rx="36" ry="46" fill="${ink}"/>`,
    shut: '<path d="M-140 -190H-66M66 -190H140"/>',
    up: '<path d="M-140 -172Q-104 -232 -68 -172M68 -172Q104 -232 140 -172"/>',
    lol: '<path d="M-138 -222L-72 -190L-138 -158M138 -222L72 -190L138 -158"/>',
    vr: '<path d="M-270 -190H270" stroke="#1B1B1B" stroke-width="40"/><rect x="-196" y="-262" width="392" height="150" rx="62" fill="#1B1B1B" stroke="#fff" stroke-width="16"/><path d="M-130 -214Q-60 -238 0 -232" stroke="#7ADFBB" stroke-width="18"/>',
  }[o.e || 'dot'];
  const vr = o.e === 'vr';
  const mouth =
    o.m === 'smile'
      ? `<path d="M-74 ${vr ? -88 : -138}q74 ${vr ? 50 : 80} 148 0" fill="none" stroke="${ink}" stroke-width="25" stroke-linecap="round"/>`
      : `<path d="M-66 -152H66Q74 -152 74 -143C72 -98 40 -72 0 -72S-72 -98 -74 -143Q-74 -152 -66 -152Z" fill="${ink}"/><path d="M-38 -93C-26 -114 26 -114 38 -93Q20 -83 0 -83T-38 -93Z" fill="#FF7A6B"/>`;
  const limb = (a: number, b: number, x: number, y: number) =>
    `<path d="M${a} ${b}L${x} ${y}"/><circle r="46" cx="${x}" cy="${y}" fill="${c}" stroke="none"/>`;
  const tool = o.t
    ? `<g transform="translate(${rx} ${ry}) rotate(${o.a ?? -50})" fill="none">${tools[o.t]}</g>`
    : '';
  const ladder = o.ladder
    ? '<g stroke="#FF8038" stroke-width="36" stroke-linecap="round" fill="none"><path d="M-420 800L-359 -250M420 800L480 -250M-401 480H438M-381 150H458M-361 -180H478"/></g>'
    : '';
  return `<svg viewBox="-520 -560 1040 1060" aria-hidden="true">${ladder}
 <g fill="none" stroke="${c}" stroke-width="46" stroke-linecap="round">${limb(-220, -140, lx, ly)}<path d="M-88 270L-104 374M88 270L104 374"/><g fill="${c}" stroke="none"><ellipse cx="-104" cy="385" rx="60" ry="35"/><ellipse cx="104" cy="385" rx="60" ry="35"/></g></g>
 <g class="arm">${tool}<g fill="none" stroke="${c}" stroke-width="46" stroke-linecap="round">${limb(190, -190, rx, ry)}</g></g>
 <g transform="translate(0 -290)"><path d="M0 -78C-34 -178 -120 -204 -250 -176C-198 -92 -112 -56 0 -78Z M0 -78C6 -204 92 -256 240 -216C196 -124 108 -78 0 -78Z" fill="${o.g || '#80C41A'}" stroke="${o.g || '#80C41A'}" stroke-width="16" stroke-linejoin="round"/><path d="M0 14V-74Q-60 -138 -158 -150M0 -74Q56 -156 152 -186" fill="none" stroke="${o.v || '#30881C'}" stroke-width="26" stroke-linecap="round"/></g>
 <path d="M238.3 -143.2A278 278 0 1 0 213 178.7L110.9 93.7A110 118 0 1 1 98.7 -30.6Z" fill="${c}" stroke="${c}" stroke-width="44" stroke-linejoin="round"/>
 <g fill="none" stroke="${ink}" stroke-width="25" stroke-linecap="round" stroke-linejoin="round">${eyes}</g>${mouth}
 <g fill="${o.b || '#ffffff55'}"><ellipse cx="-172" cy="-122" rx="27" ry="18"/><ellipse cx="172" cy="-122" rx="27" ry="18"/></g></svg>`;
}

export const yellow: SproutOptions = {
  c: '#F5D140',
  f: '#1B1B1B',
  b: '#F2A93B',
  g: '#2E9B34',
  v: '#14532D',
};
export const cream: SproutOptions = {
  c: '#FFF4DC',
  f: '#1B1B1B',
  b: '#FFC09A',
  g: '#14532D',
  v: '#A9DB4E',
};
