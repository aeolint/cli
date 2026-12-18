/**
 * The CLI: argument parsing and the two commands (`check` and `init`).
 */

import { audit, presetIncludesFamily } from '@aeolint/core';
import path from 'node:path';

import {
  discoverConfig,
  familyEnabled,
  ruleEnabled,
  severityOverride,
  writeStarterConfig,
} from './config.js';
import { checkLlmsLinks } from './links.js';
import { buildJsonReport, renderMarkdown, renderTerminal } from './report.js';
import { buildShareLink, MAX_LINK_LENGTH } from './share.js';
import { isUrl, loadSite } from './site.js';

export const VERSION = '0.1.0';

/** The presets `--preset` accepts. `geo` is an alias for `aeo`. */
const PRESETS = ['recommended', 'seo', 'aeo', 'geo'];

/** Canonical preset name — `geo` is really `aeo`. */
function canonicalPreset(name) {
  return name === 'geo' ? 'aeo' : name;
}

const USAGE = `AEOLint — The all-in-one linter for SEO, AEO, and GEO.

Usage:
  aeolint check <url-or-path> [options]
  aeolint init [--force]

Commands:
  check    Audit a URL or a local static build directory.
  init     Write a starter aeolint.config.json into the current directory.

Options for check:
  --preset <recommended|seo|aeo|geo>  Which rule set to run. Default: recommended.
  --json                              Emit a machine-readable JSON report.
  --markdown                          Emit a Markdown report brief, written for an agent to
                                      act on. Cannot be combined with --json.
  --query <question>                  Ask whether the page covers this question.
  --check-links                       Check that the links in /llms.txt actually open.
  --link-status <file>                A JSON file mapping each llms.txt link to the HTTP status it
                                      returned. The engine never fetches anything itself.
  --share                             Print a share link with the report in it. The report is
                                      compressed into the URL itself — no server, no
                                      expiry, the same link on every machine. A real
                                      report makes a link of roughly 1 KB; past
                                      3000 characters the CLI says so and points at the
                                      web app, which stores a snapshot instead.
  --config <path>                     Use a specific aeolint.config.json.
  --fail-under <score>                Exit with code 1 when the score drops below this value.

Exit codes:
  0  No errors were found (and the score met fail-under, if set).
  1  At least one Error-level finding, or the score was below fail-under.
  2  The command could not run (bad arguments, unreachable target, ...).
`;

/**
 * Parse the argument list.
 *
 * Hand-rolled rather than pulled from a dependency: the CLI has four flags
 * and one subcommand, and a parsing library would be a heavier dependency
 * than the whole program.
 */
export function parseArgs(argv) {
  const opts = {
    command: null,
    target: null,
    preset: 'recommended',
    json: false,
    markdown: false,
    share: false,
    query: undefined,
    checkLinks: false,
    linkStatusFile: null,
    config: null,
    failUnder: undefined,
    force: false,
  };

  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '--json':
        opts.json = true;
        break;
      case '--markdown':
        opts.markdown = true;
        break;
      case '--share':
        opts.share = true;
        break;
      case '--check-links':
        opts.checkLinks = true;
        break;
      case '--link-status': {
        const value = argv[++i];
        if (value === undefined) throw new Error('--link-status needs a value');
        opts.linkStatusFile = value;
        break;
      }
      case '--force':
        opts.force = true;
        break;
      case '--query': {
        const value = argv[++i];
        if (value === undefined) throw new Error('--query needs a value');
        opts.query = value;
        break;
      }
      case '--preset': {
        const value = argv[++i];
        if (value === undefined) throw new Error('--preset needs a value');
        if (!PRESETS.includes(value)) {
          throw new Error(
            `unknown preset \`${value}\` (expected: ${PRESETS.join(', ')})`,
          );
        }
        opts.preset = canonicalPreset(value);
        break;
      }
      case '--config': {
        const value = argv[++i];
        if (value === undefined) throw new Error('--config needs a value');
        opts.config = value;
        break;
      }
      case '--fail-under': {
        const value = argv[++i];
        if (value === undefined) throw new Error('--fail-under needs a value');
        const score = Number(value);
        if (!Number.isInteger(score) || score < 0 || score > 100) {
          throw new Error(`--fail-under needs a score between 0 and 100 (got \`${value}\`)`);
        }
        opts.failUnder = score;
        break;
      }
      case '-h':
      case '--help':
        opts.command = 'help';
        break;
      case '-V':
      case '--version':
        opts.command = 'version';
        break;
      default:
        if (arg.startsWith('-') && arg !== '-') {
          throw new Error(`unknown option \`${arg}\``);
        }
        rest.push(arg);
    }
  }

  if (opts.command === 'help' || opts.command === 'version') return opts;

  if (rest.length === 0) {
    throw new Error('missing command (expected `check` or `init`)');
  }
  opts.command = rest[0];
  if (opts.command !== 'check' && opts.command !== 'init') {
    throw new Error(`unknown command \`${opts.command}\` (expected \`check\` or \`init\`)`);
  }
  if (opts.command === 'check') {
    if (rest.length < 2) {
      throw new Error('`check` needs a URL or a directory');
    }
    opts.target = rest[1];
    // One report format at a time. The Rust CLI rejects the same
    // combination (clap's `conflicts_with`), and the two must agree.
    if (opts.json && opts.markdown) {
      throw new Error('`--json` and `--markdown` cannot be used together');
    }
  }

  return opts;
}

/**
 * Where to look for the config file.
 *
 * For a URL, the config lives next to where the command was run — the
 * audited site is somewhere else entirely. For a path, the config is looked
 * up from the audited directory, walking up.
 */
function configSearchStart(target) {
  return isUrl(target) ? process.cwd() : target;
}

/**
 * How the target is named in the report.
 *
 * A URL is reported as it was given. A local directory is reported by its
 * absolute path: a relative path only means something relative to the shell
 * that ran the command, and a report gets read elsewhere. The Rust CLI
 * resolves the same way, so the two agree.
 *
 * @param {string} target
 * @returns {string}
 */
export function targetLabel(target) {
  if (isUrl(target)) return target;
  return path.resolve(target);
}

/**
 * Apply the config to the findings the engine produced.
 *
 * The engine runs the whole preset; the config then narrows it — dropping
 * disabled rules and re-labeling severities. Doing it here (rather than
 * inside the engine) keeps the engine identical to the Rust one.
 */
function applyConfig(findings, config) {
  const out = [];
  for (const f of findings) {
    if (!ruleEnabled(config, f.rule)) continue;
    const severity = severityOverride(config, f.rule);
    out.push(severity ? { ...f, severity } : f);
  }
  return out;
}

/**
 * Run the `check` command.
 *
 * Returns the exit code.
 */
export async function runCheck(opts, io = defaultIo()) {
  const loaded = await loadConfig(opts);
  const config = loaded.config;
  const site = await loadSite(opts.target);

  // A main page we could not fetch is a hard error, not an empty page.
  // Auditing a body that never arrived produces findings that say nothing
  // about the site — the user needs to know the fetch failed.
  if (site.page.body === null) {
    throw new Error(
      `cannot fetch ${opts.target}${
        site.page.error ? ` (${site.page.error})` : ''
      }`,
    );
  }

  // The llms.txt links, when the user asked us to check them.
  //
  // An llms.txt that was never fetched has no links to check, so the check
  // is skipped rather than reported as "every link is dead".
  // The engine does no network I/O: whatever the caller checked comes in
  // as an input. `undefined` means "nothing was checked" — the link rule
  // stays quiet rather than calling every link broken.
  let linkStatus;
  if (opts.checkLinks) {
    const llms = site.resources?.llms;
    if (llms && llms.body !== null && llms.error === undefined) {
      linkStatus = await checkLlmsLinks(llms.body);
    }
  }
  if (opts.linkStatusFile) {
    const { readFile } = await import('node:fs/promises');
    const raw = await readFile(opts.linkStatusFile, 'utf8');
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`invalid link status map in ${opts.linkStatusFile}: ${err.message}`);
    }
    linkStatus = { ...(linkStatus ?? {}), ...parsed };
  }

  const report = audit(site, {
    preset: opts.preset,
    query: opts.query,
    linkStatus,
  });

  // The config may switch a family off entirely, which the preset alone
  // cannot express.
  const families = new Set(
    ['seo', 'aeo'].filter((family) =>
      familyEnabled(config, family, (f) => presetIncludesFamily(opts.preset, f)),
    ),
  );
  const findings = applyConfig(report.findings, config).filter(
    (f) => families.has(f.family),
  );

  const scored = rescore(findings);

  const jsonReport = buildJsonReport({
    version: VERSION,
    target: targetLabel(opts.target),
    preset: opts.preset,
    report: { ...report, findings, score: scored.score, grade: scored.grade, counts: scored.counts },
    response: { status: site.page.status, headers: site.page.headers },
  });

  if (opts.json) {
    io.out(`${JSON.stringify(jsonReport, null, 2)}\n`);
  } else if (opts.markdown) {
    io.out(renderMarkdown(jsonReport, report.rulesTotal));
  } else {
    io.out(renderTerminal(jsonReport));
  }

  // The share link goes after the report, so `--markdown --share` reads as
  // "the brief, then the link to it".
  if (opts.share) {
    printShareLink(jsonReport, report.rulesTotal, io);
  }

  if (loaded.path) io.err(`config: ${loaded.path}\n`);

  if (jsonReport.summary.errors > 0) return 1;
  const threshold = opts.failUnder ?? config.failUnder;
  if (threshold !== undefined && jsonReport.score < threshold) return 1;
  return 0;
}

/**
 * Print the share link for a report.
 *
 * The link carries the report itself, so there is nothing to store and
 * nothing to expire. But a link has to survive being pasted into a chat
 * client or an issue tracker, and very long ones get mangled — so past
 * `MAX_LINK_LENGTH` we say so and point at the web app, which stores a
 * snapshot and hands back a short link (30 days).
 */
function printShareLink(jsonReport, rulesTotal, io) {
  const link = buildShareLink(jsonReport, rulesTotal, rulesTotal);
  if (link.length > MAX_LINK_LENGTH) {
    io.out(`\nShare link: too long (${link.length} characters, the limit is ${MAX_LINK_LENGTH}).\n`);
    io.out('Run the audit on the web app to get a short link instead:\n');
    io.out(`  https://www.x-cmd.com/aeolint/?url=${encodeURIComponent(jsonReport.target)}\n`);
    return;
  }
  io.out(`\nShare link (${link.length} characters):\n`);
  io.out(`${link.url}\n`);
}

/**
 * Re-score a finding list.
 *
 * The engine scores before the config is applied, so a severity override or
 * a disabled rule would otherwise leave the score stale.
 */
export function rescore(findings) {
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warning').length;
  const infos = findings.filter((f) => f.severity === 'info').length;
  const penalty =
    Math.min(errors * 8, 60) + Math.min(warnings * 3, 25) + Math.min(infos, 10);
  const value = Math.max(0, 100 - penalty);
  const grade =
    value >= 90 ? 'A' : value >= 80 ? 'B' : value >= 70 ? 'C' : value >= 60 ? 'D' : 'F';
  return {
    score: value,
    grade,
    counts: { error: errors, warning: warnings, info: infos },
  };
}

/**
 * Load the config for a run: an explicit `--config` path, or a discovered
 * one.
 */
async function loadConfig(opts) {
  if (opts.config) {
    const { readFile } = await import('node:fs/promises');
    const { parseConfig } = await import('./config.js');
    const raw = await readFile(opts.config, 'utf8');
    return { path: opts.config, config: parseConfig(raw, opts.config) };
  }
  const found = await discoverConfig(configSearchStart(opts.target));
  if (found) return found;
  return {
    path: null,
    config: { rules: {}, overrides: {}, ignore: [], failUnder: undefined },
  };
}

/**
 * Run the `init` command.
 */
export async function runInit(opts, io = defaultIo()) {
  const written = await writeStarterConfig(process.cwd(), opts.force);
  io.out(`Wrote ${written}\n`);
  io.out('Edit it to tune rule severities, then run `aeolint check <url-or-path>`.\n');
  return 0;
}

/** The default IO streams. */
function defaultIo() {
  return {
    out: (s) => process.stdout.write(s),
    err: (s) => process.stderr.write(s),
  };
}

/**
 * The CLI entry point: parse, dispatch, and map failures to exit codes.
 */
export async function main(argv, io = defaultIo()) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    io.err(`aeolint: ${err.message}\n`);
    io.err(USAGE);
    return 2;
  }

  if (opts.command === 'help') {
    io.out(USAGE);
    return 0;
  }
  if (opts.command === 'version') {
    io.out(`aeolint ${VERSION}\n`);
    return 0;
  }

  try {
    if (opts.command === 'init') return await runInit(opts, io);
    return await runCheck(opts, io);
  } catch (err) {
    io.err(`aeolint: ${err.message}\n`);
    return 2;
  }
}
