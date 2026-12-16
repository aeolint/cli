/**
 * Report rendering: the human-readable terminal report, the JSON report and
 * the Markdown report.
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

/**
 * Render the Markdown report (`--markdown`).
 *
 * This is the **agent-facing** report: the whole point is that somebody
 * can paste the output into their own agent session and have it act on the
 * findings without re-reading the JSON.
 *
 * The format is fixed and mirrored byte for byte by the Rust CLI
 * (`crates/aeolint/src/report.rs`). Two implementations, one product — the
 * same audit must read the same to a machine and to a human.
 *
 * The shape:
 *
 * ```text
 * # AEOLint report — <target>
 *
 * Score 88/100 (B) · 16 of 31 rules fired · Errors 3 · Warnings 4 · Infos 9
 *
 * ## Errors (3)
 *
 * - **seo/description-missing** — The page has no meta description.
 *   - Fix: Add a <meta name="description"> of 50-160 characters.
 *   - Location: head > meta[name=description]
 *   - Example: <meta name="description" content="...">
 * ```
 *
 * The optional `Fix` / `Location` / `Example` lines are omitted entirely
 * when the finding has no such value — a line saying `none` is noise, and
 * an agent reading the brief should not have to special-case it.
 *
 * @param {object} jsonReport
 * @param {number} rulesTotal how many rules the preset ran in total
 * @returns {string}
 */
export function renderMarkdown(jsonReport, rulesTotal) {
  let out = '';

  out += `# AEOLint report — ${jsonReport.target}\n\n`;
  out +=
    `Score ${jsonReport.score}/100 (${jsonReport.grade}) · ` +
    `${jsonReport.summary.total} of ${rulesTotal} rules fired · ` +
    `Errors ${jsonReport.summary.errors} · ` +
    `Warnings ${jsonReport.summary.warnings} · ` +
    `Infos ${jsonReport.summary.infos}\n`;

  for (const severity of ['error', 'warning', 'info']) {
    const group = jsonReport.findings.filter((f) => f.severity === severity);
    if (group.length === 0) continue;
    out += `\n## ${SEVERITY_PLURAL[severity]} (${group.length})\n\n`;
    for (const f of group) {
      out += `- **${f.rule_id}** — ${f.message}\n`;
      if (f.suggestion) {
        out += `  - Fix: ${f.suggestion}\n`;
      }
      if (f.location) {
        out += `  - Location: ${f.location}\n`;
      }
      if (f.example) {
        out += `  - Example: ${oneLine(f.example)}\n`;
      }
    }
  }

  return out;
}

/**
 * The section heading for a severity: `Errors`, `Warnings`, `Infos`.
 *
 * The Markdown report uses the plural form as the section title, because
 * the heading introduces a list of things. The terminal report uses the
 * singular (`Error (3):`) because it is a label on a count.
 */
const SEVERITY_PLURAL = {
  error: 'Errors',
  warning: 'Warnings',
  info: 'Infos',
};

/**
 * Collapse a multi-line example into a single line.
 *
 * The Markdown report gives every detail exactly one line, so an example
 * that spans several lines (a block of meta tags, say) has to fit on one.
 * Newlines become the two characters `\n` — a literal escape, not a real
 * break — so the original structure is still recoverable by whoever reads
 * it. The Rust side does the same thing, character for character.
 *
 * @param {string} text
 * @returns {string}
 */
function oneLine(text) {
  return text.replace(/\r\n/g, '\\n').replace(/\n/g, '\\n').replace(/\r/g, '\\n');
}
