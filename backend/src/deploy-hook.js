const DEPLOY_HOOK_PREFIX = 'https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/';

/** Asks Workers Builds to rebuild the site. `label` says which feature asked, in every error. */
export async function requestSiteBuild(env, label) {
  if (!env.SITE_DEPLOY_HOOK_URL?.startsWith(DEPLOY_HOOK_PREFIX)) {
    throw new Error(`${label}: configure SITE_DEPLOY_HOOK_URL with a Workers Builds deploy hook.`);
  }
  // Empty request: no names, identifiers, or other private data in the rebuild trigger.
  let response;
  try {
    response = await fetch(env.SITE_DEPLOY_HOOK_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      // Workers rejects redirect: 'error' before sending the request. Return
      // redirects unchanged so the !response.ok check below rejects them.
      redirect: 'manual',
    });
  } catch {
    // Fetch errors can contain the secret hook URL. Never propagate the original error.
    throw new Error(`${label}: deploy hook request failed or timed out.`);
  }
  if (!response.ok) {
    throw new Error(`${label}: deploy hook returned HTTP ${response.status}.`);
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`${label}: invalid deploy hook response.`);
  }
  if (result?.success !== true || !result.result?.build_uuid) {
    throw new Error(`${label}: deploy hook did not confirm a build.`);
  }
}
