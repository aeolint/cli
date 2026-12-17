/**
 * The share link: a datalink whose payload is the report itself.
 *
 * The link looks like this:
 *
 * ```
 * https://www.x-cmd.com/aeolint/report/?r=<payload>
 * ```
 *
 * and `<payload>` is the report, compressed and base64url-encoded. There is
 * no server-side storage, no snapshot, no expiry: the URL *is* the data.
 *
 * That is the datalink idea — a URL that names a document rather than
 * pointing at a program. Open it anywhere and you get the same report;
 * feed it to an agent and it gets the report without an API call.
 *
 * The encoding, fixed so the Rust CLI and this one agree byte for byte:
 *
 * ```
 * report JSON → deflate-raw → base64url → ?r=
 * ```
 *
 * The JSON is **compact** (no whitespace) and its **key order is fixed** by
 * the payload builder below — not by whatever the report object happens to
 * look like. The Rust CLI builds the same JSON with the same key order, and
 * each repo's test pins the encoded bytes of a shared fixture.
 *
 * The compression is our own deterministic DEFLATE encoder (see
 * `src/deflate.js`) rather than the platform's: zlib's output changed
 * between versions, so "compress it the usual way" is not a stable
 * contract. A share link has to be the same string everywhere.
 *
 * The browser reads it back with the native
 * `DecompressionStream('deflate-raw')` — the payload is a plain raw-DEFLATE
 * stream, so nothing special is needed on that side.
 */

import { deflateRaw } from './deflate.js';

/** Where the report page lives. */
export const SHARE_BASE_URL = 'https://www.x-cmd.com/aeolint/report/';

/**
 * The longest share link we will print.
 *
 * Long links get mangled by chat clients, mail clients and issue trackers.
 * Past this length the report goes to the web app instead, which stores a
 * snapshot and hands back a short link (30-day expiry).
 */
export const MAX_LINK_LENGTH = 3000;

/**
 * Build the share payload — the report, minus everything that does not
 * belong in a link.
 *
 * Only the findings travel: no HTML body, no response headers, no version.
 * A link is public, so it carries the conclusions and nothing else.
 *
 * The key order here **is** the format. Rust builds the same order; the
 * two must not drift.
 *
 * @param {object} jsonReport the report as built by `buildJsonReport`
 * @param {number} rulesTotal how many rules the preset ran in total
 * @param {number} rulesChecked how many rules were actually checked
 * @returns {object}
 */
export function buildSharePayload(jsonReport, rulesTotal, rulesChecked) {
  return {
    target: jsonReport.target,
    score: jsonReport.score,
    grade: jsonReport.grade,
    counts: {
      error: jsonReport.summary.errors,
      warning: jsonReport.summary.warnings,
      info: jsonReport.summary.infos,
    },
    findings: jsonReport.findings.map((f) => ({
      rule_id: f.rule_id,
      rule_family: f.rule_family,
      severity: f.severity,
      message: f.message,
      suggestion: f.suggestion,
      example: f.example ?? null,
      location: f.location ?? null,
    })),
    rulesTotal,
    rulesChecked,
    preset: jsonReport.preset,
  };
}

/**
 * The payload as the exact JSON string that gets compressed.
 *
 * Compact, and with the key order the format fixes.
 *
 * @param {object} payload
 * @returns {string}
 */
export function payloadJson(payload) {
  return JSON.stringify(payload);
}

/**
 * Encode the payload for a URL: deflate-raw, then base64url.
 *
 * base64url, not base64: the standard alphabet has `+` and `/`, which have
 * to be percent-encoded in a URL. The url-safe alphabet has `-` and `_`
 * instead, so the payload can go into the query string untouched.
 *
 * @param {string} json
 * @returns {string}
 */
export function encodePayload(json) {
  const bytes = new TextEncoder().encode(json);
  const compressed = deflateRaw(bytes);
  return Buffer.from(compressed).toString('base64url');
}

/**
 * Build the share link for a report.
 *
 * @param {object} jsonReport the report as built by `buildJsonReport`
 * @param {number} rulesTotal
 * @param {number} rulesChecked
 * @returns {{url: string, payload: string, json: string, length: number}}
 */
export function buildShareLink(jsonReport, rulesTotal, rulesChecked) {
  const payload = buildSharePayload(jsonReport, rulesTotal, rulesChecked);
  const json = payloadJson(payload);
  const encoded = encodePayload(json);
  return {
    url: `${SHARE_BASE_URL}?r=${encoded}`,
    payload: encoded,
    json,
    length: `${SHARE_BASE_URL}?r=${encoded}`.length,
  };
}

/**
 * Decode a payload back into the report object.
 *
 * The browser does this with `DecompressionStream('deflate-raw')`; this is
 * the Node-side twin, used by the tests to prove the round trip.
 *
 * @param {string} encoded
 * @returns {Promise<object>}
 */
export async function decodePayload(encoded) {
  const compressed = Buffer.from(encoded, 'base64url');
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(compressed);
  writer.close();
  const chunks = [];
  const reader = ds.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
