// Keep the browser on the site's origin; the API remains a separate Worker.
// Pages that moved get a permanent redirect so old links, emails and QR codes keep working.
// (Old Squarespace URLs live in public/_redirects.)
const MOVED_PAGES = new Map([
  ['/giving-week', '/giving-month/'],
  ['/giving-week/', '/giving-month/'],
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname === 'www.cseed.co') {
      url.hostname = 'cseed.co';
      url.protocol = 'https:';
      return Response.redirect(url.href, 308);
    }
    const movedTo = MOVED_PAGES.get(url.pathname);
    if (movedTo) {
      // Relative Location, like public/_redirects; keeps query strings such as utm tags.
      return new Response(null, { status: 301, headers: { Location: movedTo + url.search } });
    }
    if (url.pathname === '/api/membership') {
      try {
        // Preserve Origin and CF-Connecting-IP for the API's existing security checks.
        return await env.MEMBERSHIP_API.fetch(request);
      } catch {
        return Response.json(
          { error: 'Membership submissions are temporarily unavailable. Please try again.' },
          { status: 503, headers: { 'Cache-Control': 'no-store' } },
        );
      }
    }
    return env.ASSETS.fetch(request);
  },
};
