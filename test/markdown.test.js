/**
 * The Markdown report (`--markdown`) — the agent-facing brief.
 *
 * The format is a contract: the Rust CLI (`aeolint/aeolint`) renders the
 * same bytes for the same audit, and an agent that learned to read one brief
 * can read the other. These tests pin the format down exactly — a
 * character-level change here is a change to what every agent downstream
 * sees.
 *
 * The Rust side has the mirror-image test in
 * `aeolint/aeolint/crates/aeolint/tests/markdown.rs`; the expected strings
 * are the same.
 */

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { main } from '../src/index.js';
import { renderMarkdown } from '../src/report.js';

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

/**
 * A report with a fixed shape, so the expected Markdown is stable.
 *
 * @returns {any}
 */
function report() {
  return {
    version: '0.1.0',
    target: 'https://example.com',
    preset: 'recommended',
    score: 88,
    grade: 'B',
    summary: { errors: 1, warnings: 0, infos: 0, total: 1 },
    response: { status: 200, headers: {} },
    findings: [
      {
        rule_id: 'seo/description-missing',
        rule_family: 'seo',
        severity: 'error',
        message: 'The page has no meta description.',
        suggestion: 'Add a <meta name="description"> of 50-160 characters.',
        location: 'head > meta[name=description]',
        example:
          '<meta name="description" content="A concise 50-160 character summary of this page.">',
      },
    ],
  };
}

/**
 * The brief for the report above, character for character.
 */
const EXPECTED = `# AEOLint report — https://example.com

Score 88/100 (B) · 1 of 40 rules fired · Errors 1 · Warnings 0 · Infos 0

## Errors (1)

- **seo/description-missing** — The page has no meta description.
  - Fix: Add a <meta name="description"> of 50-160 characters.
  - Location: head > meta[name=description]
  - Example: <meta name="description" content="A concise 50-160 character summary of this page.">
`;

test('the brief has the agreed shape', () => {
  assert.equal(renderMarkdown(report(), 40), EXPECTED);
});

test('the brief opens with the target and the score', () => {
  const lines = renderMarkdown(report(), 40).split('\n');
  assert.equal(lines[0], '# AEOLint report — https://example.com');
  assert.equal(lines[1], '');
  assert.equal(
    lines[2],
    'Score 88/100 (B) · 1 of 40 rules fired · Errors 1 · Warnings 0 · Infos 0',
  );
});

test('the sections come in error warning info order', () => {
  const r = report();
  r.findings = [
    {
      rule_id: 'aeo/tldr-missing',
      rule_family: 'aeo',
      severity: 'info',
      message: 'info one.',
      suggestion: 'fix.',
    },
    {
      rule_id: 'seo/title-length',
      rule_family: 'seo',
      severity: 'warning',
      message: 'warning one.',
      suggestion: 'fix.',
    },
    {
      rule_id: 'seo/title-missing',
      rule_family: 'seo',
      severity: 'error',
      message: 'error one.',
      suggestion: 'fix.',
    },
  ];
  const md = renderMarkdown(r, 40);

  assert.ok(md.indexOf('## Errors') < md.indexOf('## Warnings'), md);
  assert.ok(md.indexOf('## Warnings') < md.indexOf('## Infos'), md);
});

test('a missing detail omits its line entirely', () => {
  const r = report();
  r.findings = [
    {
      rule_id: 'seo/title-missing',
      rule_family: 'seo',
      severity: 'error',
      message: 'The page has no <title> element.',
      suggestion: 'Add a unique <title> of 10-60 characters.',
    },
  ];
  const md = renderMarkdown(r, 40);

  // The fix is there; the location and the example are not.
  assert.ok(md.includes('  - Fix: Add a unique <title> of 10-60 characters.\n'));
  assert.ok(!md.includes('Location:'));
  assert.ok(!md.includes('Example:'));
  // And certainly no "none" placeholders.
  assert.ok(!md.includes('none'));
});

test('a multi-line example is collapsed onto one line', () => {
  const r = report();
  r.findings = [
    {
      rule_id: 'seo/opengraph-missing',
      rule_family: 'seo',
      severity: 'warning',
      message: 'Missing OpenGraph meta tag(s).',
      suggestion: 'Add all three.',
      example:
        '<meta property="og:title" content="...">\n<meta property="og:image" content="...">',
    },
  ];
  const md = renderMarkdown(r, 40);

  // One line, with the newline turned into a literal escape.
  const line = md.split('\n').find((l) => l.startsWith('  - Example:'));
  assert.equal(
    line,
    '  - Example: <meta property="og:title" content="...">\\n<meta property="og:image" content="...">',
  );
});

test('a report without findings has no sections', () => {
  const r = report();
  r.findings = [];
  r.summary = { errors: 0, warnings: 0, infos: 0, total: 0 };
  r.score = 100;
  r.grade = 'A';

  const md = renderMarkdown(r, 40);
  assert.equal(
    md,
    '# AEOLint report — https://example.com\n\n' +
      'Score 100/100 (A) · 0 of 40 rules fired · Errors 0 · Warnings 0 · Infos 0\n',
  );
  assert.ok(!md.includes('## Errors'));
  assert.ok(!md.includes('## Warnings'));
  assert.ok(!md.includes('## Infos'));
});

test('check: --markdown emits the brief', async () => {
  const { code, out } = await run(['check', FIXTURE, '--markdown']);

  assert.ok(out.startsWith('# AEOLint report — '), out.slice(0, 80));
  assert.match(out, /^Score \d+\/100 \([A-F]\) · \d+ of 40 rules fired · Errors \d+ · Warnings \d+ · Infos \d+$/m);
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

test('check: --markdown names a local directory by its absolute path', async () => {
  const { out } = await run(['check', FIXTURE, '--markdown']);
  assert.ok(
    out.startsWith(`# AEOLint report — ${path.resolve(FIXTURE)}\n`),
    out.slice(0, 120),
  );
});

test('check: the absolute path is lexical, not resolved through symlinks', async () => {
  // On macOS `/tmp` is a symlink to `/private/tmp`. The Rust CLI resolves
  // lexically too (it cannot use `canonicalize`), and the two briefs have
  // to be byte-identical — so neither may resolve the symlink.
  const { out } = await run(['check', '/tmp', '--markdown']).catch(() => ({ out: '' }));
  // `/tmp` may not hold an auditable site; the assertion only applies when
  // the audit actually ran.
  if (out.startsWith('# AEOLint report — ')) {
    assert.ok(
      !out.includes('/private/tmp'),
      'the path must not be resolved through symlinks',
    );
  }
});

test('check: --markdown cannot be combined with --json', async () => {
  const { code, err, out } = await run(['check', FIXTURE, '--json', '--markdown']);
  assert.equal(code, 2);
  assert.match(err, /--json.*--markdown/);
  // No report at all — one format at a time.
  assert.equal(out, '');
});

test('check: --markdown still honours --fail-under', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'aeolint-test-'));
  try {
    await writeFile(
      path.join(dir, 'index.html'),
      '<!DOCTYPE html><html><head></head><body><p>hi</p></body></html>',
      'utf8',
    );
    const { code } = await run(['check', dir, '--markdown', '--fail-under', '95']);
    assert.equal(code, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('check: --markdown exits 1 when there is an error-level finding', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'aeolint-test-'));
  try {
    await writeFile(
      path.join(dir, 'index.html'),
      '<!DOCTYPE html><html><head></head><body><p>hi</p></body></html>',
      'utf8',
    );
    const { code, out } = await run(['check', dir, '--markdown']);
    assert.equal(code, 1);
    assert.match(out, /^## Errors \(\d+\)$/m);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
