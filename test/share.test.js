/**
 * The share link: the payload format, and the bytes it must produce.
 *
 * A share link is an address for a piece of data. That only works if the
 * address is the **same** everywhere — so the Rust CLI (`aeolint/aeolint`)
 * builds the same JSON, in the same key order, and compresses it with the
 * same encoder. The payload string below is pinned in both repos: if either
 * side drifts, one of the two tests fails.
 *
 * The fixture is a **report**, not a site — the point is the format, and a
 * report keeps the test independent of the rules.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deflateRaw } from '../src/deflate.js';
import {
  buildShareLink,
  buildSharePayload,
  decodePayload,
  encodePayload,
  payloadJson,
  SHARE_BASE_URL,
} from '../src/share.js';

/** The report the fixture is built from. */
function fixtureReport() {
  return {
    target: 'https://example.com/',
    preset: 'recommended',
    score: 76,
    grade: 'C',
    summary: { errors: 2, warnings: 0, infos: 1, total: 3 },
    response: { status: 200, headers: {} },
    findings: [
      {
        rule_id: 'seo/title-missing',
        rule_family: 'seo',
        severity: 'error',
        message: 'The page has no <title> element.',
        suggestion: 'Add a <title> of 10-60 characters.',
        example: '<title>AEOLint</title>',
        location: 'head > title',
      },
      {
        rule_id: 'seo/description-missing',
        rule_family: 'seo',
        severity: 'error',
        message: 'The page has no meta description.',
        suggestion: 'Add a <meta name="description"> of 50-160 characters.',
      },
      {
        rule_id: 'aeo/llms-txt-missing',
        rule_family: 'aeo',
        severity: 'info',
        message: 'No /llms.txt was found.',
        suggestion: 'Add an /llms.txt describing the site.',
      },
    ],
  };
}

/**
 * The payload JSON the fixture must produce.
 *
 * The key order is the format — `target`, `score`, `grade`, `counts`,
 * `findings`, `rulesTotal`, `rulesChecked`, `preset`.
 */
const FIXTURE_JSON =
  '{"target":"https://example.com/","score":76,"grade":"C","counts":{"error":2,"warning":0,"info":1},' +
  '"findings":[' +
  '{"rule_id":"seo/title-missing","rule_family":"seo","severity":"error","message":"The page has no <title> element.",' +
  '"suggestion":"Add a <title> of 10-60 characters.","example":"<title>AEOLint</title>","location":"head > title"},' +
  '{"rule_id":"seo/description-missing","rule_family":"seo","severity":"error","message":"The page has no meta description.",' +
  '"suggestion":"Add a <meta name=\\"description\\"> of 50-160 characters.","example":null,"location":null},' +
  '{"rule_id":"aeo/llms-txt-missing","rule_family":"aeo","severity":"info","message":"No /llms.txt was found.",' +
  '"suggestion":"Add an /llms.txt describing the site.","example":null,"location":null}' +
  '],"rulesTotal":34,"rulesChecked":34,"preset":"recommended"}';

/**
 * The payload string the fixture must produce.
 *
 * The same string is pinned in the Rust CLI's test. If the two
 * implementations ever disagree, these two constants stop matching — and
 * that is exactly the point.
 */
const FIXTURE_PAYLOAD =
  'rZNNa8MwDIb_itE5_donhK5Qym5ju_S2juHFSmLmj2Cra0fpf5-chJGOlV12s6VXr_QY-QAkQ4UEOdRETcwnE9xL2xgcF95OIINY-' +
  'ICQ395kUAWp-AgrDhd-6yhCfgAMwQfILzLYyeC0qyCfZqBd6SGfHTMotVMcZe3zAcLW4KtWbBLRT0iTwZHVMaayrMuW0mrz2SlSf_' +
  'zAoCkFuk4ZWIxRVmmSdY2i4aOoZRTOi3nruBBo0KKjcarfVhVG0t6xfqmUkN8qX4rZdHQzFUUtgywIQ0wV_QOwvBcu758etKN5N--' +
  'CJcYXsresUSqxEG0KjtlPRIWxCLpJ4v8EtUhSDLzPkbY6Jy3ebWAg30BLfz0dzc7ju60xQ9R0PwWUDGiMjSPa01k6Fp3Stasxh' +
  'Hv0orUZs43YMWDJy6V-R3IDaQf0xk0F8ftETfg3wEs3X1x7kgbyy6v-vqqxeEemSpEmYGw_RUD-BrxKijPHLw';

test('the payload JSON has the pinned key order', () => {
  const payload = buildSharePayload(fixtureReport(), 34, 34);
  assert.equal(payloadJson(payload), FIXTURE_JSON);
});

test('the payload matches the Rust CLI', () => {
  const link = buildShareLink(fixtureReport(), 34, 34);
  assert.equal(link.payload, FIXTURE_PAYLOAD);
  assert.equal(link.json, FIXTURE_JSON);
});

test('the link carries the payload', () => {
  const link = buildShareLink(fixtureReport(), 34, 34);
  assert.equal(link.url, `${SHARE_BASE_URL}?r=${FIXTURE_PAYLOAD}`);
  assert.equal(link.length, link.url.length);
});

test('a report with no findings still shares', () => {
  const report = fixtureReport();
  report.findings = [];
  report.summary = { errors: 0, warnings: 0, infos: 0, total: 0 };
  const link = buildShareLink(report, 34, 34);
  assert.ok(link.url.startsWith('https://www.x-cmd.com/aeolint/report/?r='));
  assert.ok(link.payload.length > 0);
});

test('the same report always gives the same link', () => {
  const first = buildShareLink(fixtureReport(), 34, 34);
  const second = buildShareLink(fixtureReport(), 34, 34);
  assert.equal(first.url, second.url);
});

test('the payload round-trips back to the same report', async () => {
  const link = buildShareLink(fixtureReport(), 34, 34);
  const back = await decodePayload(link.payload);
  assert.deepEqual(back, buildSharePayload(fixtureReport(), 34, 34));
});

test('the payload is a raw deflate stream any inflater accepts', async () => {
  const link = buildShareLink(fixtureReport(), 34, 34);
  // The browser reads this with `DecompressionStream('deflate-raw')` — the
  // same call the test makes, so the check is that the bytes are a
  // well-formed raw deflate stream.
  const bytes = Buffer.from(link.payload, 'base64url');
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const chunks = [];
  const reader = ds.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
  }
  assert.equal(Buffer.concat(chunks).toString('utf8'), FIXTURE_JSON);
});

test('the encoder is deterministic', () => {
  const bytes = new TextEncoder().encode(FIXTURE_JSON);
  const first = Buffer.from(deflateRaw(bytes)).toString('base64url');
  const second = Buffer.from(deflateRaw(bytes)).toString('base64url');
  assert.equal(first, second);
  assert.equal(first, encodePayload(FIXTURE_JSON));
});
