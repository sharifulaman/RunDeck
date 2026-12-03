// Cloudflare Pages worker for rundeckapp.pages.dev.
//
// GET /api/downloads → { total, latest: { tag_name, assets }, updated }
// Asks GitHub for the release list at most once every few minutes and reuses the
// answer, so visitors never use up GitHub's 60-requests-per-hour limit themselves.
// Every other path is the static site as usual.
//
// Optional: add a GITHUB_TOKEN secret to the Pages project (any token, no scopes
// needed for a public repo) to raise GitHub's limit from 60 to 5000 per hour.

const REPO = "sharifulaman/RunDeck";
const FRESH_MS = 5 * 60 * 1000; // ask GitHub again after 5 minutes

// kept between requests while this worker instance stays warm
let last = null; // { body, at }

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/downloads") return env.ASSETS.fetch(request);

    if (last && Date.now() - last.at < FRESH_MS) return json(last.body, 200, 120);

    // shared edge cache (works on custom domains; a no-op on *.pages.dev)
    const key = new Request(`${url.origin}/api/downloads`);
    const cached = await caches.default.match(key).catch(() => null);
    if (cached) return cached;

    try {
      const body = await fromGitHub(env.GITHUB_TOKEN);
      last = { body, at: Date.now() };
      const res = json(body, 200, 120);
      ctx.waitUntil(caches.default.put(key, json(body, 200, FRESH_MS / 1000)).catch(() => {}));
      return res;
    } catch (err) {
      // GitHub unavailable or rate limited: an older count beats no count
      if (last) return json({ ...last.body, stale: true }, 200, 60);
      return json({ error: String(err.message || err) }, 502, 30);
    }
  },
};

async function fromGitHub(token) {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "rundeck-website" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100`, { headers });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  const releases = (await r.json()).filter((rel) => !rel.draft);
  const total = releases.reduce((n, rel) => n + rel.assets.reduce((m, a) => m + (a.download_count || 0), 0), 0);
  const newest = releases.find((rel) => !rel.prerelease) || releases[0] || null;
  return {
    total,
    latest: newest && {
      tag_name: newest.tag_name,
      assets: newest.assets.map((a) => ({ name: a.name, browser_download_url: a.browser_download_url, download_count: a.download_count })),
    },
    updated: new Date().toISOString(),
  };
}

function json(data, status, maxAge) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${maxAge}`,
      "access-control-allow-origin": "*",
    },
  });
}
