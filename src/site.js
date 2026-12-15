/**
 * Site loading: turn a URL or a local directory into the `SiteInput` the
 * rule engine expects.
 *
 * The engine itself is pure — it never touches the network. Everything in
 * this module is the "outside" half: the fetch, the timeouts, the size caps,
 * the file reads. Keeping them here means the audit stays reproducible.
 */

import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

/**
 * @typedef {import('@aeolint/core').Fetched} Fetched
 * @typedef {import('@aeolint/core').SiteInput} SiteInput
 */

/** How long the main page request may take. */
export const PAGE_TIMEOUT_MS = 20_000;

/** How long a site-resource probe (robots.txt etc.) may take. */
export const RESOURCE_TIMEOUT_MS = 10_000;

/**
 * How much of a response body we are willing to read.
 *
 * The engine wants HTML, robots.txt, a sitemap — all of them small. A
 * runaway 100 MB response is a sign we are not looking at a website, and
 * buffering it would blow up memory for no benefit. 5 MB is comfortably
 * above any real page while still bounded.
 */
export const MAX_BODY_BYTES = 5 * 1024 * 1024;

/** The User-Agent we identify as. */
export const USER_AGENT = 'AEOLint/0.1.0 (+https://github.com/aeolint/cli)';

/** The site-level resources we probe next to the page, in probe order. */
export const RESOURCE_PATHS = [
  ['robots', 'robots.txt'],
  ['sitemap', 'sitemap.xml'],
  ['llms', 'llms.txt'],
  ['llmsFull', 'llms-full.txt'],
];

/**
 * Is this string a URL rather than a filesystem path?
 *
 * Only `http://` and `https://` count. Everything else — `./dist`,
 * `/var/www`, `C:\site` — is a path, and treating it as a URL would produce
 * a confusing `fetch failed` instead of a clear "no such directory".
 */
export function isUrl(target) {
  return /^https?:\/\//i.test(target);
}

/**
 * The origin (scheme + host + port) of a URL, without the path.
 *
 * The site resources live at the root of the site, so they are fetched from
 * the origin of the audited URL — not from the directory the URL happens to
 * point at. `https://example.com/docs/page` still probes
 * `https://example.com/robots.txt`.
 */
export function originOf(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return url;
  }
}

/**
 * Copy the response headers into a plain object with lowercase keys.
 *
 * Header names are case-insensitive on the wire, and the engine looks them
 * up by their lowercase name (`x-robots-tag`). Repeated headers are joined
 * with `", "` — that is what HTTP does for list-valued headers, and `Link`
 * needs it to carry more than one relation.
 *
 * @param {Headers} headers
 * @returns {Record<string, string>}
 */
export function collectHeaders(headers) {
  /** @type {Record<string, string>} */
  const out = {};
  if (!headers) return out;
  headers.forEach((value, name) => {
    const key = name.toLowerCase();
    const joined = Array.isArray(value) ? value.join(', ') : String(value);
    out[key] = key in out ? `${out[key]}, ${joined}` : joined;
  });
  return out;
}

/**
 * Read a response body, capped at `MAX_BODY_BYTES`.
 *
 * The cap is enforced while streaming, so a huge response is abandoned
 * rather than fully buffered.
 */
async function readBody(res) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return Buffer.concat(chunks).toString('utf8');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Fetch one URL and describe the outcome.
 *
 * Never throws: a failed fetch comes back as a `Fetched` with an `error`
 * and a null body. The engine treats "could not fetch it" and "fetched an
 * empty file" differently, and it needs to be able to tell the difference.
 *
 * @param {string} url
 * @param {number} timeoutMs
 * @returns {Promise<Fetched>}
 */
export async function fetchOne(url, timeoutMs) {
  /** @type {AbortController} */
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    const body = await readBody(res);
    return {
      url: res.url || url,
      status: res.status,
      headers: collectHeaders(res.headers),
      body,
    };
  } catch (err) {
    const reason =
      err && err.name === 'AbortError'
        ? `timeout after ${timeoutMs}ms`
        : String((err && err.message) || err);
    return {
      url,
      status: 0,
      /** @type {Record<string, string>} */
      headers: {},
      body: null,
      error: reason,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Load a live URL: the page itself, plus the site resources at its origin.
 *
 * The resource probes run concurrently and are independent — one slow or
 * missing robots.txt must not hold up the others.
 *
 * @param {string} target
 * @returns {Promise<SiteInput>}
 */
export async function loadUrl(target) {
  const page = await fetchOne(target, PAGE_TIMEOUT_MS);

  const base = originOf(target);
  const entries = await Promise.all(
    RESOURCE_PATHS.map(async ([key, file]) => {
      const fetched = await fetchOne(`${base}/${file}`, RESOURCE_TIMEOUT_MS);
      // A resource that could not be fetched is simply absent — the engine
      // distinguishes "missing" from "empty", and we must not pass an empty
      // string pretending the file was found.
      if (fetched.body === null) return [key, undefined];
      return [key, fetched];
    })
  );

  return {
    target,
    page,
    resources: Object.fromEntries(entries),
  };
}

/**
 * Read a file, returning null when it is not there.
 *
 * Missing is normal here — robots.txt is optional, and its absence is
 * itself a finding. A read that fails for any other reason is also
 * reported as "missing", because the engine has no better model for it.
 */
async function readOptional(file) {
  try {
    const info = await stat(file);
    if (!info.isFile()) return null;
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Load a local static build directory.
 *
 * The audited page is `index.html` inside the directory. A local build has
 * no HTTP response of its own, but the engine's header rules need a status
 * code, so we report `200` — the file was there, so it "served" fine.
 *
 * @param {string} target
 * @returns {Promise<SiteInput>}
 */
export async function loadPath(target) {
  const root = path.resolve(target);
  const info = await stat(root);
  const pageFile = info.isDirectory() ? path.join(root, 'index.html') : root;
  const html = await readFile(pageFile, 'utf8');

  const page = {
    url: `file://${pageFile}`,
    status: 200,
    /** @type {Record<string, string>} */
    headers: {},
    body: html,
  };

  const dir = info.isDirectory() ? root : path.dirname(root);
  const entries = await Promise.all(
    RESOURCE_PATHS.map(async ([key, file]) => {
      const body = await readOptional(path.join(dir, file));
      // No file → the resource is absent, not empty.
      if (body === null) return [key, undefined];
      return [
        key,
        {
          url: `file://${path.join(dir, file)}`,
          status: 200,
          /** @type {Record<string, string>} */
          headers: {},
          body,
        },
      ];
    })
  );

  return {
    target,
    page,
    resources: Object.fromEntries(entries),
  };
}

/**
 * Load whatever the user pointed at.
 *
 * @param {string} target
 * @returns {Promise<SiteInput>}
 */
export async function loadSite(target) {
  return isUrl(target) ? loadUrl(target) : loadPath(target);
}
