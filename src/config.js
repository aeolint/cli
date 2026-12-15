/**
 * Configuration file handling (`aeolint.config.json`).
 *
 * The Rust CLI also understands TOML; the npm CLI stays JSON-only — the
 * config file is written by `aeolint init`, so it is always JSON unless a
 * user hand-edits it.
 */

import { readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';

/** The config file name we look for. */
export const CONFIG_NAME = 'aeolint.config.json';

/** The starter configuration written by `aeolint init`. */
export const STARTER_CONFIG = {
  $schema: 'https://aeolint.dev/schema/aeolint.config.json',
  rules: {
    seo: true,
    aeo: true,
  },
  overrides: {
    'seo/img-alt-missing': {
      severity: 'warning',
    },
    'aeo/llms-txt-summary-missing': {
      enabled: false,
    },
  },
  ignore: ['node_modules/**', 'dist/vendor/**'],
  fail_under: 70,
};

/**
 * Find the config file, walking up from `start`.
 *
 * The walk mirrors the Rust CLI: a config in a parent directory applies to
 * everything below it, so a monorepo can have one config at the root.
 */
export async function discoverConfig(start) {
  let dir = path.resolve(start);
  for (;;) {
    const candidate = path.join(dir, CONFIG_NAME);
    try {
      const info = await stat(candidate);
      if (info.isFile()) {
        const raw = await readFile(candidate, 'utf8');
        return { path: candidate, config: parseConfig(raw, candidate) };
      }
    } catch {
      // Not here — keep walking up.
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * Parse a config file, rejecting anything malformed loudly.
 *
 * A silently ignored typo in `overrides` would mean a rule the user thinks
 * they turned off is still firing — better to say so.
 */
export function parseConfig(raw, sourcePath) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`invalid JSON in ${sourcePath}: ${err.message}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`invalid config in ${sourcePath}: expected a JSON object`);
  }
  return {
    rules: parsed.rules && typeof parsed.rules === 'object' ? parsed.rules : {},
    overrides:
      parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {},
    ignore: Array.isArray(parsed.ignore) ? parsed.ignore : [],
    failUnder:
      typeof parsed.fail_under === 'number' ? parsed.fail_under : undefined,
  };
}

/**
 * Whether a rule family is enabled, taking both the config and the preset
 * into account. The config can only narrow what the preset allows.
 */
export function familyEnabled(config, family, presetIncludes) {
  const configured =
    family === 'seo' ? config.rules.seo : config.rules.aeo ?? config.rules.geo;
  if (configured === false) return false;
  return presetIncludes(family);
}

/**
 * Whether a single rule is enabled (the config can disable it).
 */
export function ruleEnabled(config, ruleId) {
  const override = config.overrides[ruleId];
  if (override && typeof override === 'object' && override.enabled === false) {
    return false;
  }
  return true;
}

/**
 * The severity the config forces onto a rule, if any.
 */
export function severityOverride(config, ruleId) {
  const override = config.overrides[ruleId];
  if (!override || typeof override !== 'object') return undefined;
  const severity = override.severity;
  if (severity === 'error' || severity === 'warning' || severity === 'info') {
    return severity;
  }
  return undefined;
}

/**
 * Write the starter config into `dir`.
 *
 * Refuses to clobber an existing file unless `force` is set — the same
 * guard the Rust CLI has.
 */
export async function writeStarterConfig(dir, force) {
  const target = path.join(dir, CONFIG_NAME);
  try {
    await stat(target);
    if (!force) {
      throw new Error(`${CONFIG_NAME} already exists (use --force to overwrite)`);
    }
  } catch (err) {
    // Only a stat failure is "no file"; an Error we threw must escape.
    if (err instanceof Error && err.message.includes('already exists')) throw err;
  }
  await writeFile(target, `${JSON.stringify(STARTER_CONFIG, null, 2)}\n`, 'utf8');
  // The path is reported relative to the working directory, the way the
  // Rust CLI does — `aeolint init` writes into the current directory, so
  // the long absolute path is noise.
  return path.relative(process.cwd(), target) || CONFIG_NAME;
}
