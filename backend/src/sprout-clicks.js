/* The click counter behind the sprout mascot: "N people have clicked on me".
   GET returns {count}. POST adds one click and returns the new {count}.
   It stores a single number, no IPs and nothing about who clicked. */

const HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Origin',
};

export async function handleSproutClicks(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim());
  const headers = { ...HEADERS };
  // Same-origin GETs (through the site Worker) send no Origin; a browser on
  // another site must be one we list.
  if (origin) {
    if (!allowed.includes(origin)) {
      return new Response(JSON.stringify({ error: 'Origin not allowed.' }), {
        status: 403,
        headers,
      });
    }
    headers['Access-Control-Allow-Origin'] = origin;
  }
  const reply = (status, body, extra = {}) =>
    new Response(JSON.stringify(body), { status, headers: { ...headers, ...extra } });

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...headers,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '600',
      },
    });
  }
  if (request.method !== 'GET' && request.method !== 'POST') {
    return reply(405, { error: 'Use GET or POST.' }, { Allow: 'GET, POST, OPTIONS' });
  }

  try {
    if (request.method === 'POST') {
      // A POST must come from a page on a listed site, never a bare script.
      if (!origin) return reply(403, { error: 'Origin not allowed.' });
      const ip = request.headers.get('CF-Connecting-IP');
      if (env.CLICK_LIMITER && ip) {
        const { success } = await env.CLICK_LIMITER.limit({ key: `sprout:${ip}` });
        // Over the limit the click just isn't counted; the mascot still answers.
        if (!success) {
          const row = await env.DB.prepare('SELECT count FROM Sprout_clicks WHERE id = 1').first();
          return reply(200, { count: row?.count ?? 0 });
        }
      }
      const row = await env.DB.prepare(
        'UPDATE Sprout_clicks SET count = count + 1 WHERE id = 1 RETURNING count',
      ).first();
      return reply(200, { count: row?.count ?? 0 });
    }
    const row = await env.DB.prepare('SELECT count FROM Sprout_clicks WHERE id = 1').first();
    return reply(200, { count: row?.count ?? 0 });
  } catch {
    console.error('sprout_clicks_failed: check D1 and migration 0006');
    return reply(503, { error: 'The counter is unavailable.' });
  }
}
