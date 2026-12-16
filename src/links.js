/**
 * Link checking: does the llms.txt point at pages that actually open?
 *
 * The llms.txt rules already judge the *shape* of the links — the `- [Title](url): description`
 * format. This module answers the other half of the question: are the URLs
 * behind those links alive? A dead link in an llms.txt is a promise the site
 * breaks to every agent that reads it.
 *
 * Two rules keep this from being a hazard rather than a feature:
 *
 * - **It is opt-in.** Checking links means going out to the network, which
 *   is not something a linter should do behind the user's back. `--check-links`
 *   turns it on; without it, nothing is fetched.
 * - **It never touches the private network.** The URLs come from a file on
 *   a server we do not control, so they can point anywhere — including at
 *   `127.0.0.1`, at `169.254.169.254` (the cloud metadata endpoint) or at
 *   an RFC 1918 address. An IP literal is refused outright and counted as
 *   unreachable.
 */

import { extractLlmsLinks } from '@aeolint/core';

import { USER_AGENT } from './site.js';

/**
 * How many links are checked at the same time.
 *
 * A llms.txt can list dozens of pages. Checking them one by one is slow
 * enough to be annoying; checking them all at once is rude to the server
 * we are auditing and to the servers we are pointing at. Five at a time is
 * the compromise: the common case (a handful of links) finishes in one
 * round, and a big file does not open a hundred sockets.
 */
export const LINK_CHECK_CONCURRENCY = 5;

/**
 * How long a single link request may take.
 *
 * The same 10 seconds the site-resource probes use. A link that has not
 * answered in ten seconds is not going to answer.
 */
export const LINK_TIMEOUT_MS = 10_000;

/**
 * The status recorded for a link we refuse to fetch, and for one that
 * failed. The same convention as the rest of the tool: `0` means "no HTTP
 * response was obtained".
 */
export const UNREACHABLE_STATUS = 0;

/** The cloud metadata hostnames — the fixed names the providers use. */
const BLOCKED_HOSTNAMES = [
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  'metadata.azure.com',
  'metadata.digitalocean.com',
  'kubernetes.default.svc',
];

/** The internal suffixes — mDNS and cluster naming conventions. */
const BLOCKED_SUFFIXES = [
  '.local',
  '.internal',
  '.localhost',
  '.home.arpa',
  '.cluster.local',
];

/**
 * Is this host an IP address rather than a domain name?
 *
 * The check covers the disguises as well as the plain form: `2130706433`
 * (decimal), `0x7f.1` (hex) and `0177.0.0.1` (octal) all reach the same
 * address as `127.0.0.1`, and a name resolver will happily take them.
 *
 * @param {string} host
 * @returns {boolean}
 */
export function isIpLiteral(host) {
  const h = host.toLowerCase();

  if (h.startsWith('[') || h.includes(':')) return true; // IPv6, bracketed or not

  // All digits — the decimal spelling of an IPv4 address.
  if (/^\d+$/.test(h)) return true;

  // Hexadecimal or octal spelling.
  if (/^0x[0-9a-f.]*$/i.test(h) || /^0[0-7]+(\.[0-7]+)*$/.test(h)) return true;

  // Dotted decimal, with or without the short form (`127.1`).
  return /^[\d.]+$/.test(h) && h.includes('.');
}

/**
 * May we fetch this host?
 *
 * The rule is the narrow one: **only domain names**. A host that is an IP
 * address is refused whatever it points at — the address itself is the
 * problem, because we cannot tell whether it is public without resolving
 * it, and resolving it is the thing we must not do. Refusing the whole
 * class is also what makes the decision cheap: no DNS, no lookup table of
 * private ranges, no way for the two to drift apart.
 *
 * The internal hostnames are refused too: `metadata.google.internal` and
 * friends are how the cloud providers expose their credential endpoints.
 *
 * @param {string} host
 * @returns {boolean}
 */
export function isFetchableHost(host) {
  const h = host.toLowerCase().replace(/\.$/, '');

  if (isIpLiteral(h)) {
    // An IP literal is refused as a whole — the decision does not depend on
    // which address it is.
    return false;
  }

  if (BLOCKED_HOSTNAMES.includes(h)) return false;

  for (const suffix of BLOCKED_SUFFIXES) {
    if (h.endsWith(suffix)) return false;
  }

  return true;
}

/**
 * Is this URL one we are willing to fetch?
 *
 * @param {string} raw
 * @returns {boolean}
 */
export function isFetchableUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  // Credentials in the URL: `http://ok.com@evil/` — the user sees one host
  // and the request goes to another.
  if (u.username || u.password) return false;
  return isFetchableHost(u.hostname);
}

/**
 * Fetch one link and report the status code.
 *
 * Never throws: a link that cannot be fetched comes back as status `0`,
 * which is the same answer as a refused address. The caller only needs to
 * know whether the link opened.
 *
 * @param {string} url
 * @returns {Promise<number>}
 */
async function probeOne(url) {
  if (!isFetchableUrl(url)) return UNREACHABLE_STATUS;

  /** @type {AbortController} */
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LINK_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': USER_AGENT },
    });
    // Some servers answer a HEAD with a 405 — the link may still be fine.
    // Fall back to a GET in that case rather than calling it unreachable.
    if (res.status === 405 || res.status === 501) {
      const getRes = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'user-agent': USER_AGENT },
      });
      return getRes.status;
    }
    return res.status;
  } catch {
    return UNREACHABLE_STATUS;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Check every link in an llms.txt body.
 *
 * Returns the status of each link, keyed by URL. A URL that could not be
 * reached — because it timed out, refused the connection, answered with a
 * non-2xx status, or points at an address we refuse to fetch — is recorded
 * with status `0`.
 *
 * The links are checked at most `LINK_CHECK_CONCURRENCY` at a time.
 *
 * @param {string} body the llms.txt body
 * @returns {Promise<Record<string, number>>}
 */
export async function checkLlmsLinks(body) {
  const links = extractLlmsLinks(body);
  /** @type {Record<string, number>} */
  const statuses = {};
  if (links.length === 0) return statuses;

  // The links are handed out to a fixed number of workers, each taking the
  // next index off a shared cursor. That keeps the concurrency at exactly
  // `LINK_CHECK_CONCURRENCY` no matter how many links there are.
  let next = 0;
  const workers = Array.from(
    { length: Math.min(LINK_CHECK_CONCURRENCY, links.length) },
    async () => {
      for (;;) {
        const index = next;
        next += 1;
        if (index >= links.length) return;
        const url = links[index];
        statuses[url] = await probeOne(url);
      }
    },
  );

  await Promise.all(workers);
  return statuses;
}
