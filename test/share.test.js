/**
 * The share link: the payload format, and the bytes it must produce.
 *
 * A share link is an address for a piece of data. That only works if the
 * address is the **same** everywhere — so the Rust CLI (`aeolint/aeolint`)
 * builds the same JSON, in the same key order, and compresses it with the
 * same encoder.
 *
 * The expectations live in **one** file: `aeolint/sdk/fixtures/share-vector.json`.
 * It used to be pinned twice — once here, once in the Rust test — and two
 * copies of a string drift silently: change one side, the other still passes
 * its own test, and the link stops opening. Now the shared file is the only
 * place the bytes are written down, and both engines measure themselves
 * against it.
 *
 * The fixture is a **report**, not a site — the point is the format, and a
 * report keeps the test independent of the rules.
 */

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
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

/**
 * The shared fixture: `aeolint/sdk/fixtures/share-vector.json`.
 *
 * The sibling repo is how the Rust CLI reads the rule corpus too. When it is
 * not there, the tests skip — a missing sibling is a layout problem, not a
 * format problem.
 */
const VECTOR_PATH = path.resolve(process.cwd(), '../sdk/fixtures/share-vector.json');

/** @type {{report: object, payloadJson: string, payload: string} | null} */
let vector = null;
if (existsSync(VECTOR_PATH)) {
  vector = JSON.parse(readFileSync(VECTOR_PATH, 'utf8'));
} else {
  console.error(`跳过：找不到共享 fixture ${VECTOR_PATH}`);
}

/**
 * The report the fixture is built from.
 *
 * The findings come from the shared fixture; the parts of a report that the
 * payload does not carry do not travel, so they cannot drift the format.
 */
function fixtureReport() {
  if (vector === null) return null;
  const r = vector.report;
  return {
    target: r.target,
    preset: r.preset,
    score: r.score,
    grade: r.grade,
    counts: r.counts,
    findings: r.findings.map((f) => ({
      rule: f.rule_id,
      family: f.rule_family,
      severity: f.severity,
      message: f.message,
      fix: f.suggestion,
      ...(f.example === null ? {} : { example: f.example }),
      ...(f.location === null ? {} : { location: f.location }),
    })),
  };
}

/** How many rules the fixture's report claims to have run. */
function fixtureRuleCounts() {
  if (vector === null) return [0, 0];
  return [vector.report.rulesTotal, vector.report.rulesChecked];
}

/**
 * The expected bytes, from the shared fixture.
 *
 * These are the **only** place the format's bytes are written down; the Rust
 * CLI measures itself against the same file.
 */
const FIXTURE_JSON = vector === null ? '' : vector.payloadJson;
const FIXTURE_PAYLOAD = vector === null ? '' : vector.payload;

/** Skip the format tests when the sibling repo is not checked out. */
const SKIP = vector === null ? '找不到共享 fixture（兄弟仓 aeolint/sdk）' : false;

test('the payload JSON has the pinned key order', { skip: SKIP }, () => {
  const payload = buildSharePayload(fixtureReport(), ...fixtureRuleCounts());
  assert.equal(payloadJson(payload), FIXTURE_JSON);
});

test('the payload matches the Rust CLI', { skip: SKIP }, () => {
  const link = buildShareLink(fixtureReport(), ...fixtureRuleCounts());
  assert.equal(link.payload, FIXTURE_PAYLOAD);
  assert.equal(link.json, FIXTURE_JSON);
});

test('the link carries the payload', { skip: SKIP }, () => {
  const link = buildShareLink(fixtureReport(), ...fixtureRuleCounts());
  assert.equal(link.url, `${SHARE_BASE_URL}?r=${FIXTURE_PAYLOAD}`);
  assert.equal(link.length, link.url.length);
});

test('a report with no findings still shares', { skip: SKIP }, () => {
  const report = fixtureReport();
  report.findings = [];
  report.summary = { errors: 0, warnings: 0, infos: 0, total: 0 };
  const link = buildShareLink(report, ...fixtureRuleCounts());
  assert.ok(link.url.startsWith('https://www.x-cmd.com/aeolint/report/?r='));
  assert.ok(link.payload.length > 0);
});

test('the same report always gives the same link', { skip: SKIP }, () => {
  const first = buildShareLink(fixtureReport(), ...fixtureRuleCounts());
  const second = buildShareLink(fixtureReport(), ...fixtureRuleCounts());
  assert.equal(first.url, second.url);
});

test('the payload round-trips back to the same report', async () => {
  const link = buildShareLink(fixtureReport(), ...fixtureRuleCounts());
  const back = await decodePayload(link.payload);
  assert.deepEqual(back, buildSharePayload(fixtureReport(), ...fixtureRuleCounts()));
});

test('the payload is a raw deflate stream any inflater accepts', async () => {
  const link = buildShareLink(fixtureReport(), ...fixtureRuleCounts());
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

test('the encoder is deterministic', { skip: SKIP }, () => {
  const bytes = new TextEncoder().encode(FIXTURE_JSON);
  const first = Buffer.from(deflateRaw(bytes)).toString('base64url');
  const second = Buffer.from(deflateRaw(bytes)).toString('base64url');
  assert.equal(first, second);
  assert.equal(first, encodePayload(FIXTURE_JSON));
});
