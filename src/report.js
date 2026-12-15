/**
 * Report rendering: the human-readable terminal report and the JSON report.
 *
 * The terminal report deliberately mirrors the Rust CLI byte for byte where
 * it can. Two implementations of one product should read the same — a user
 * who has seen the cargo output should not need to relearn the npm one.
 */

/** The width of the score bar. */
const BAR_WIDTH = 30;

/**
 * The JSON report — the stable, machine-readable shape.
 *
 * The field names match the Rust CLI's `--json` output (`rule_id`,
 * `rule_family`, `suggestion`) so that CI gates written against one work
 * against the other.
 */
export function buildJsonReport({ version, target, preset, report, response }) {
  return {
    version,
    target,
    preset,
    score: report.score,
    grade: report.grade,
    summary: {
      errors: report.counts.error,
      warnings: report.counts.warning,
      infos: report.counts.info,
      total: report.findings.length,
    },
    response: {
      status: response.status,
      headers: response.headers,
    },
    findings: report.findings.map((f) => ({
      rule_id: f.rule,
      rule_family: f.family,
      severity: f.severity,
      message: f.message,
      suggestion: f.fix ?? '',
      ...(f.example === undefined ? {} : { example: f.example }),
      ...(f.location === undefined ? {} : { location: f.location }),
    })),
  };
}

/**
 * Render the human-readable terminal report.
 */
export function renderTerminal(jsonReport) {
  let out = '';

  out += 'AEOLint — The all-in-one linter for SEO, AEO, and GEO\n';
  out += `Target: ${jsonReport.target}\nPreset: ${jsonReport.preset}\n`;
  if (jsonReport.response.status !== 0) {
    out += `HTTP status: ${jsonReport.response.status}\n`;
  }
  out += '\n';

  // Score line.
  const filled = Math.min(
    Math.floor((jsonReport.score * BAR_WIDTH) / 100),
    BAR_WIDTH,
  );
  const bar = `${'#'.repeat(filled)}${'.'.repeat(BAR_WIDTH - filled)}`;
  out += `Score: ${jsonReport.score}/100 (grade ${jsonReport.grade})  [${bar}]\n`;
  out += `Errors: ${jsonReport.summary.errors}  Warnings: ${jsonReport.summary.warnings}  Infos: ${jsonReport.summary.infos}\n\n`;

  if (jsonReport.findings.length === 0) {
    out += 'No findings. Nice work!\n';
    return out;
  }

  for (const severity of ['error', 'warning', 'info']) {
    const group = jsonReport.findings.filter((f) => f.severity === severity);
    if (group.length === 0) continue;
    const title = severity.charAt(0).toUpperCase() + severity.slice(1);
    out += `${title} (${group.length}):\n`;
    out += `${'-'.repeat(title.length + 4)}\n`;
    for (const f of group) {
      out += `  [${f.rule_id}] ${f.message}\n`;
      out += `      fix: ${f.suggestion}\n`;
      if (f.example) {
        for (const line of f.example.split('\n')) {
          out += `      | ${line}\n`;
        }
      }
      if (f.location) {
        out += `      at: ${f.location}\n`;
      }
      out += '\n';
    }
  }

  return out;
}
