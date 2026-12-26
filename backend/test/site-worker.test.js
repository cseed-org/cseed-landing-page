import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import site from '../../src/site-worker.js';
import api from '../src/index.js';

test('www redirects before serving the form, retaining path and query', async () => {
  const response = await site.fetch(new Request('https://www.cseed.co/join/?from=club'), {});
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('Location'), 'https://cseed.co/join/?from=club');
});

test('http redirects to https on cseed.co only, without a loop', async () => {
  const response = await site.fetch(new Request('http://cseed.co/join/?from=club'), {});
  assert.equal(response.status, 308);
  const location = response.headers.get('Location');
  assert.equal(location, 'https://cseed.co/join/?from=club');

  const env = { ASSETS: { fetch: async () => new Response('asset') } };
  for (const url of [location, 'http://localhost:8787/join/', 'http://127.0.0.1:8787/join/']) {
    const served = await site.fetch(new Request(url), env);
    assert.equal(served.status, 200, url);
    assert.equal(await served.text(), 'asset', url);
  }

  // http + www takes one hop, not two.
  const www = await site.fetch(new Request('http://www.cseed.co/'), {});
  assert.equal(www.headers.get('Location'), 'https://cseed.co/');
});

test('old giving-week links permanently redirect to giving-month, keeping the query', async () => {
  const env = {
    ASSETS: {
      fetch() {
        throw new Error('moved pages must not be served from assets');
      },
    },
  };
  for (const path of ['/giving-week/', '/giving-week']) {
    const response = await site.fetch(new Request(`https://cseed.co${path}`), env);
    assert.equal(response.status, 301, path);
    assert.equal(response.headers.get('Location'), '/giving-month/', path);
  }
  const tagged = await site.fetch(new Request('https://cseed.co/giving-week/?utm_source=qr'), env);
  assert.equal(tagged.status, 301);
  assert.equal(tagged.headers.get('Location'), '/giving-month/?utm_source=qr');
});

for (const path of ['/api/membership', '/api/membership/confirm'])
  test(`${path} forwards the original request and preserves API errors`, async () => {
    const request = new Request(`https://cseed.co${path}`, {
      method: 'POST',
      headers: {
        Origin: 'https://cseed.co',
        'CF-Connecting-IP': '192.0.2.1',
        'Content-Type': 'application/json',
      },
      body: '{"submission_id":"synthetic"}',
    });
    const response = await site.fetch(request, {
      MEMBERSHIP_API: {
        async fetch(forwarded) {
          assert.equal(forwarded, request);
          assert.equal(await forwarded.text(), '{"submission_id":"synthetic"}');
          return Response.json({ error: 'Please wait.' }, { status: 429 });
        },
      },
    });
    assert.equal(response.status, 429);
    assert.deepEqual(await response.json(), { error: 'Please wait.' });
  });

test('unavailable API returns readable, non-cacheable JSON', async () => {
  const response = await site.fetch(new Request('https://cseed.co/api/membership'), {
    MEMBERSHIP_API: {
      fetch() {
        throw new Error('offline');
      },
    },
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.match((await response.json()).error, /temporarily unavailable/);
});

test('other requests use assets, never expose internal API routes', async () => {
  for (const path of [
    '/join/',
    '/join/confirm/',
    '/internal/member-names',
    '/internal/discord-bot/member-id',
    '/internal/discord-bot/members-present',
    '/internal/discord-bot/member-name',
    '/api/membership/confirm/',
    '/api/membership/other',
  ]) {
    const request = new Request(`https://cseed.co${path}`);
    const response = await site.fetch(request, {
      ASSETS: {
        fetch: async (forwarded) => {
          assert.equal(forwarded, request);
          return new Response('asset');
        },
      },
    });
    assert.equal(await response.text(), 'asset');
  }
});

test('production CORS permits both site hosts but rejects unrelated origins', async () => {
  const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const allowed = config.match(/"ALLOWED_ORIGINS":\s*"([^"]+)"/)[1];
  for (const origin of ['https://cseed.co', 'https://www.cseed.co', 'https://untrusted.example']) {
    const response = await api.fetch(
      new Request('https://api.example/api/membership', {
        method: 'OPTIONS',
        headers: { Origin: origin },
      }),
      { ALLOWED_ORIGINS: allowed },
    );
    const trusted = origin !== 'https://untrusted.example';
    assert.equal(response.status, trusted ? 204 : 403);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), trusted ? origin : null);
  }
});

// Node has no HTMLRewriter; this stand-in applies the same script handler with a regex.
function withHtmlRewriter(fn) {
  return async () => {
    const previous = globalThis.HTMLRewriter;
    globalThis.HTMLRewriter = class {
      on(selector, handler) {
        this.handler = handler;
        return this;
      }
      // The real transform returns a Response; the async fetch handler awaits either.
      async transform(response) {
        const html = (await response.text()).replace(/<script\b/g, () => {
          const attrs = {};
          this.handler.element({ setAttribute: (name, value) => (attrs[name] = value) });
          return `<script nonce="${attrs.nonce}"`;
        });
        return new Response(html, response);
      }
    };
    try {
      await fn();
    } finally {
      globalThis.HTMLRewriter = previous;
    }
  };
}

const assetsServing = (body, headers) => ({
  ASSETS: { fetch: async () => new Response(body, { headers }) },
});

test(
  'pages get a nonce-based CSP and security headers; each response has a new nonce',
  withHtmlRewriter(async () => {
    const html = '<html><script type="module">a()</script><script src="/x.js"></script></html>';
    const env = assetsServing(html, { 'Content-Type': 'text/html; charset=utf-8', ETag: '"x"' });
    const nonces = [];
    for (let i = 0; i < 2; i++) {
      const response = await site.fetch(new Request('https://cseed.co/join/'), env);
      const csp = response.headers.get('Content-Security-Policy');
      const nonce = csp.match(/'nonce-([A-Za-z0-9+/=]+)'/)[1];
      nonces.push(nonce);
      const body = await response.text();
      assert.equal(body.split(`nonce="${nonce}"`).length - 1, 2);
      assert.match(csp, /frame-ancestors 'none'/);
      assert.match(csp, /script-src 'self' 'nonce-[^']+' https:\/\/challenges\.cloudflare\.com/);
      assert.match(csp, /style-src 'self' 'unsafe-inline';/);
      assert.match(csp, /font-src 'self';/);
      assert.match(csp, /frame-src https:\/\/challenges\.cloudflare\.com/);
      assert.doesNotMatch(csp, /unsafe-eval|script-src[^;]*unsafe-inline/);
      assert.equal(response.headers.get('ETag'), null);
      assert.equal(response.headers.get('X-Frame-Options'), 'DENY');
      assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
      assert.equal(response.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
      assert.match(response.headers.get('Strict-Transport-Security'), /^max-age=\d{8}/);
      assert.match(response.headers.get('Permissions-Policy'), /camera=\(\)/);
    }
    assert.notEqual(nonces[0], nonces[1]);
  }),
);

test('non-HTML assets, redirects and API responses get security headers but no page CSP', async () => {
  const responses = [
    await site.fetch(
      new Request('https://cseed.co/favicon.svg'),
      assetsServing('<svg/>', { 'Content-Type': 'image/svg+xml' }),
    ),
    await site.fetch(new Request('https://www.cseed.co/'), {}),
    await site.fetch(new Request('https://cseed.co/giving-week/'), {}),
    await site.fetch(new Request('https://cseed.co/api/membership'), {
      MEMBERSHIP_API: { fetch: async () => Response.json({ ok: true }, { status: 202 }) },
    }),
  ];
  for (const response of responses) {
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.ok(response.headers.get('Strict-Transport-Security'));
    assert.equal(response.headers.get('Content-Security-Policy'), null);
  }
});

test('a 304 for a page keeps the stored policy instead of sending a mismatched nonce', async () => {
  const response = await site.fetch(new Request('https://cseed.co/'), {
    ASSETS: {
      fetch: async () =>
        new Response(null, { status: 304, headers: { 'Content-Type': 'text/html' } }),
    },
  });
  assert.equal(response.status, 304);
  assert.equal(response.headers.get('Content-Security-Policy'), null);
});
