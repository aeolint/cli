/**
 * The CLI test suite.
 *
 * Uses the node built-in test runner — no test framework dependency, in
 * keeping with the "pure node, no heavy dependencies" rule.
 */

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { main, parseArgs, rescore } from '../src/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'site');

/**
 * Run the CLI with the given arguments, capturing what it wrote.
 */
async function run(argv) {
  let out = '';
  let err = '';
  const code = await main(argv, {
    out: (s) => {
      out += s;
      return true;
    },
    err: (s) => {
      err += s;
      return true;
    },
  });
  return { code, out, err };
}

/** A throwaway directory that cleans itself up. */
async function tmpDir() {
  return mkdtemp(path.join(tmpdir(), 'aeolint-test-'));
}

test('parseArgs: reads the target, preset and flags', () => {
  const opts = parseArgs(['check', 'https://example.com', '--preset', 'seo', '--json']);
  assert.equal(opts.command, 'check');
  assert.equal(opts.target, 'https://example.com');
  assert.equal(opts.preset, 'seo');
  assert.equal(opts.json, true);
});

test('parseArgs: `geo` is an alias for `aeo`', () => {
  assert.equal(parseArgs(['check', 'https://example.com', '--preset', 'geo']).preset, 'aeo');
});

test('parseArgs: rejects an unknown preset', () => {
  assert.throws(() => parseArgs(['check', 'https://example.com', '--preset', 'nope']), /unknown preset/);
});

test('parseArgs: rejects an out-of-range --fail-under', () => {
  assert.throws(() => parseArgs(['check', 'x', '--fail-under', '120']), /between 0 and 100/);
});

test('parseArgs: rejects an unknown option', () => {
  assert.throws(() => parseArgs(['check', 'x', '--nope']), /unknown option/);
});

test('check: audits a local directory', async () => {
  const { code, out } = await run(['check', FIXTURE]);

  assert.match(out, /AEOLint — The all-in-one linter for SEO, AEO, and GEO/);
  assert.match(out, /Target: /);
  assert.match(out, /Score: \d+\/100 \(grade [A-F]\)/);
  assert.match(out, /Errors: \d+  Warnings: \d+  Infos: \d+/);
  // The fixture has no llms.txt, so that rule must fire.
  assert.match(out, /aeo\/llms-txt-missing/);
  // The fixture ships a robots.txt and a sitemap.xml, so those must not fire.
  assert.doesNotMatch(out, /seo\/robots-missing/);
  assert.doesNotMatch(out, /seo\/sitemap-missing/);
  // The heading order in the fixture skips h2 -> h3.
  assert.match(out, /seo\/heading-order/);

  // The fixture has no errors, so the exit code is 0.
  assert.equal(code, 0);
});

test('check: --json emits the structured report', async () => {
  const { code, out } = await run(['check', FIXTURE, '--json']);

  const report = JSON.parse(out);
  assert.equal(report.target, FIXTURE);
  assert.equal(report.preset, 'recommended');
  assert.equal(typeof report.score, 'number');
  assert.ok(report.score >= 0 && report.score <= 100);
  assert.ok(['A', 'B', 'C', 'D', 'F'].includes(report.grade));
  assert.equal(typeof report.summary.errors, 'number');
  assert.equal(typeof report.summary.warnings, 'number');
  assert.equal(typeof report.summary.infos, 'number');
  assert.equal(report.summary.total, report.findings.length);
  assert.equal(report.response.status, 200);
  assert.equal(typeof report.response.headers, 'object');
  assert.ok(Array.isArray(report.findings));

  for (const f of report.findings) {
    assert.equal(typeof f.rule_id, 'string');
    assert.ok(['seo', 'aeo'].includes(f.rule_family));
    assert.ok(['error', 'warning', 'info'].includes(f.severity));
    assert.equal(typeof f.message, 'string');
    assert.equal(typeof f.suggestion, 'string');
  }

  assert.equal(code, 0);
});

test('check: --preset seo filters out the AEO rules', async () => {
  const { out } = await run(['check', FIXTURE, '--json', '--preset', 'seo']);
  const report = JSON.parse(out);

  assert.equal(report.preset, 'seo');
  assert.ok(report.findings.length > 0);
  for (const f of report.findings) {
    assert.equal(f.rule_family, 'seo');
  }
  assert.ok(!report.findings.some((f) => f.rule_id.startsWith('aeo/')));
});

test('check: --preset aeo filters out the SEO rules', async () => {
  const { out } = await run(['check', FIXTURE, '--json', '--preset', 'aeo']);
  const report = JSON.parse(out);

  assert.equal(report.preset, 'aeo');
  for (const f of report.findings) {
    assert.equal(f.rule_family, 'aeo');
  }
  assert.ok(!report.findings.some((f) => f.rule_id.startsWith('seo/')));
});

test('check: the presets really do change the finding set', async () => {
  const all = JSON.parse((await run(['check', FIXTURE, '--json'])).out);
  const seo = JSON.parse((await run(['check', FIXTURE, '--json', '--preset', 'seo'])).out);
  const aeo = JSON.parse((await run(['check', FIXTURE, '--json', '--preset', 'aeo'])).out);

  assert.ok(seo.findings.length < all.findings.length);
  assert.ok(aeo.findings.length < all.findings.length);
});

test('check: an error-level finding exits non-zero', async () => {
  const dir = await tmpDir();
  try {
    // A page with no title, no description and no h1 — all errors.
    await writeFile(
      path.join(dir, 'index.html'),
      '<!DOCTYPE html><html><head></head><body><p>hi</p></body></html>',
      'utf8',
    );
    const { code, out } = await run(['check', dir, '--json']);
    const report = JSON.parse(out);
    assert.ok(report.summary.errors > 0);
    assert.equal(code, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('check: --fail-under exits non-zero when the score is too low', async () => {
  const dir = await tmpDir();
  try {
    await writeFile(
      path.join(dir, 'index.html'),
      '<!DOCTYPE html><html><head></head><body><p>hi</p></body></html>',
      'utf8',
    );
    const { code } = await run(['check', dir, '--fail-under', '95']);
    assert.equal(code, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('check: --fail-under passes when the score is good enough', async () => {
  const { code } = await run(['check', FIXTURE, '--fail-under', '10']);
  assert.equal(code, 0);
});

test('check: a missing target is a hard error', async () => {
  const { code, err } = await run(['check', '/definitely/not/here']);
  assert.equal(code, 2);
  assert.match(err, /aeolint:/);
});

test('check: an unfetchable URL is a hard error, not an empty page', async () => {
  const { code, err, out } = await run([
    'check',
    'https://this-domain-really-does-not-exist-aeolint-test.invalid',
  ]);
  assert.equal(code, 2);
  assert.match(err, /cannot fetch/);
  // No report is emitted — an audit of a body that never arrived would say
  // nothing about the site.
  assert.equal(out, '');
});

test('init: writes the starter config', async () => {
  const dir = await tmpDir();
  const cwd = process.cwd();
  try {
    process.chdir(dir);
    const { code, out } = await run(['init']);
    assert.equal(code, 0);
    assert.match(out, /Wrote aeolint\.config\.json/);

    const raw = await readFile(path.join(dir, 'aeolint.config.json'), 'utf8');
    const config = JSON.parse(raw);
    assert.equal(config.rules.seo, true);
    assert.equal(config.rules.aeo, true);
    assert.ok(config.overrides);
    assert.ok(Array.isArray(config.ignore));
    assert.equal(typeof config.fail_under, 'number');
  } finally {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  }
});

test('init: refuses to overwrite an existing config', async () => {
  const dir = await tmpDir();
  const cwd = process.cwd();
  try {
    process.chdir(dir);
    await writeFile(path.join(dir, 'aeolint.config.json'), '{"rules":{}}', 'utf8');
    const { code, err } = await run(['init']);
    assert.equal(code, 2);
    assert.match(err, /already exists/);

    // The existing file is untouched.
    const raw = await readFile(path.join(dir, 'aeolint.config.json'), 'utf8');
    assert.equal(raw, '{"rules":{}}');
  } finally {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  }
});

test('init: --force overwrites an existing config', async () => {
  const dir = await tmpDir();
  const cwd = process.cwd();
  try {
    process.chdir(dir);
    await writeFile(path.join(dir, 'aeolint.config.json'), '{"rules":{}}', 'utf8');
    const { code } = await run(['init', '--force']);
    assert.equal(code, 0);
    const config = JSON.parse(
      await readFile(path.join(dir, 'aeolint.config.json'), 'utf8'),
    );
    assert.equal(config.rules.seo, true);
  } finally {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  }
});

test('check: a config file disables rules and overrides severities', async () => {
  const dir = await tmpDir();
  try {
    await mkdir(path.join(dir, 'site'), { recursive: true });
    await writeFile(
      path.join(dir, 'site', 'index.html'),
      '<!DOCTYPE html><html><head><title>Some title</title></head><body><h1>x</h1><img src="a.png"></body></html>',
      'utf8',
    );
    await writeFile(
      path.join(dir, 'site', 'aeolint.config.json'),
      JSON.stringify({
        rules: { seo: true, aeo: false },
        overrides: { 'seo/img-alt-missing': { severity: 'warning' } },
      }),
      'utf8',
    );

    const { out } = await run(['check', path.join(dir, 'site'), '--json']);
    const report = JSON.parse(out);

    // The aeo family was switched off by the config.
    assert.ok(!report.findings.some((f) => f.rule_family === 'aeo'));

    // The severity override took effect.
    const alt = report.findings.find((f) => f.rule_id === 'seo/img-alt-missing');
    assert.ok(alt, 'the img-alt rule should still fire');
    assert.equal(alt.severity, 'warning');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('rescore: mirrors the engine scoring', () => {
  const many = Array.from({ length: 20 }, () => ({ severity: 'error' }));
  const scored = rescore(many);
  assert.equal(scored.score, 40); // 100 - min(20 * 8, 60)
  assert.equal(scored.grade, 'F');

  // Five errors cost 40 points: a D.
  const five = Array.from({ length: 5 }, () => ({ severity: 'error' }));
  assert.equal(rescore(five).score, 60);
  assert.equal(rescore(five).grade, 'D');

  const none = rescore([]);
  assert.equal(none.score, 100);
  assert.equal(none.grade, 'A');
});

test('parseArgs: reads --share', () => {
  assert.equal(parseArgs(['check', 'https://example.com', '--share']).share, true);
});

test('check: --share prints a share link', async () => {
  const { out } = await run(['check', FIXTURE, '--share']);

  assert.match(out, /Share link \(\d+ characters\):/);
  const url = out.match(/https:\/\/www\.x-cmd\.com\/aeolint\/report\/\?r=(\S+)/);
  assert.ok(url, 'the share link must be printed');
  // The payload is base64url: no padding, no characters that need escaping.
  assert.match(url[1], /^[A-Za-z0-9_-]+$/);
});

test('check: --share works together with --markdown', async () => {
  const { out } = await run(['check', FIXTURE, '--markdown', '--share']);

  // The brief comes first, then the link.
  const brief = out.indexOf('# AEOLint report');
  const link = out.indexOf('Share link');
  assert.ok(brief >= 0, 'the Markdown brief must be printed');
  assert.ok(link > brief, 'the link comes after the brief');
});

test('check: --share does not change the exit code', async () => {
  const { code } = await run(['check', FIXTURE, '--share']);
  assert.equal(code, 0);
});

test('check: --share honours --fail-under', async () => {
  const { code } = await run(['check', FIXTURE, '--share', '--fail-under', '100']);
  assert.equal(code, 1);
});
