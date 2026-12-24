// Keep the browser on the site's origin; the API remains a separate Worker.
// Pages that moved get a permanent redirect so old links, emails and QR codes keep working.
// (Old Squarespace URLs live in public/_redirects.)
const MOVED_PAGES = new Map([
  ['/giving-week', '/giving-month/'],
  ['/giving-week/', '/giving-month/'],
]);

// Sent on every response. HSTS omits includeSubDomains so that subdomains this
// repository does not manage are never forced onto HTTPS by the site.
const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

// Pages load their own scripts, styles and fonts, and Cloudflare
// Turnstile on /join/. Cloudflare's injected bot-detection script reuses the
// nonce from this header and loads from /cdn-cgi/ on this origin ('self').
export function contentSecurityPolicy(nonce) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' https://challenges.cloudflare.com`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    'frame-src https://challenges.cloudflare.com',
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    'upgrade-insecure-requests',
  ].join('; ');
}

function createNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes));
}

function secure(response, extra = {}) {
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries({ ...SECURITY_HEADERS, ...extra })) {
    secured.headers.set(name, value);
  }
  return secured;
}

// Each HTML page gets a fresh nonce on every one of its <script> elements.
function securePage(response) {
  const type = response.headers.get('Content-Type') || '';
  // A 304 keeps the browser's stored page and stored policy together; a new nonce would not match it.
  if (response.status === 304 || !type.toLowerCase().startsWith('text/html')) {
    return secure(response);
  }
  const nonce = createNonce();
  const page = secure(response, { 'Content-Security-Policy': contentSecurityPolicy(nonce) });
  // The body changes per response, so the asset's ETag no longer describes it.
  page.headers.delete('ETag');
  return new HTMLRewriter()
    .on('script', {
      element(script) {
        script.setAttribute('nonce', nonce);
      },
    })
    .transform(page);
}

const API_PATHS = new Set(['/api/membership', '/api/membership/confirm', '/api/sprout-clicks']);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Only the live hostnames, so local `wrangler dev` keeps working over HTTP.
    const insecure = url.hostname === 'cseed.co' && url.protocol === 'http:';
    if (url.hostname === 'www.cseed.co' || insecure) {
      url.hostname = 'cseed.co';
      url.protocol = 'https:';
      return secure(Response.redirect(url.href, 308));
    }
    const movedTo = MOVED_PAGES.get(url.pathname);
    if (movedTo) {
      // Relative Location, like public/_redirects; keeps query strings such as utm tags.
      return secure(
        new Response(null, { status: 301, headers: { Location: movedTo + url.search } }),
      );
    }
    if (API_PATHS.has(url.pathname)) {
      try {
        // Preserve Origin and CF-Connecting-IP for the API's existing security checks.
        return secure(await env.MEMBERSHIP_API.fetch(request));
      } catch {
        return secure(
          Response.json(
            { error: 'Membership submissions are temporarily unavailable. Please try again.' },
            { status: 503, headers: { 'Cache-Control': 'no-store' } },
          ),
        );
      }
    }
    return securePage(await env.ASSETS.fetch(request));
  },
};
