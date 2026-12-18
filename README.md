# AEOLint CLI

> **The all-in-one linter for SEO, AEO, and GEO. Audit your website for Google, ChatGPT, and Perplexity.**

**AEOLint** is a one-stop static checker for the modern web. It audits a site in a single pass across three lenses:

- **SEO** — the traditional technical foundation: titles, descriptions, headings, canonicals, robots, sitemaps, image alt text, OpenGraph.
- **AEO** — *Answer Engine Optimization*: making sure AI answer engines (ChatGPT, Perplexity, AI Overviews) can crawl, parse, and quote your page.
- **GEO** — *Generative Engine Optimization*: the same content, measured for how well generative engines can extract and cite it.

This is the **npm** implementation. It runs on Node (>= 18) on top of the
[`@aeolint/core`](https://www.npmjs.com/package/@aeolint/core) rule engine —
the same rules the Rust `aeolint` binary runs, with the same output. There is
no native module to compile and no binary to download: `npx aeolint` just
works.

> The Rust implementation lives in [aeolint/aeolint](https://github.com/aeolint/aeolint)
> and is distributed through crates.io. Both are the same product — the rule
> ids, severities, messages and report layout are identical.

## Installation

```bash
npx aeolint check https://example.com
```

Or install it globally:

```bash
npm install -g aeolint
aeolint check https://example.com
```

## Usage

Audit a live URL:

```bash
aeolint check https://example.com
```

Audit a local static build:

```bash
aeolint check ./dist
```

Emit machine-readable JSON (for CI, or for an agent to consume):

```bash
aeolint check https://example.com --json
```

Emit a Markdown brief for another agent to act on:

```bash
aeolint check https://example.com --markdown
```

Write a starter configuration file:

```bash
aeolint init
```

### Options

| Flag | Description |
|---|---|
| `--preset <recommended\|seo\|aeo\|geo>` | Which rule set to run. Default: `recommended`. |
| `--json` | Emit a structured JSON report instead of the terminal report. Cannot be combined with `--markdown`. |
| `--markdown` | Emit a Markdown report brief, written for an agent to act on. Cannot be combined with `--json`. |
| `--config <path>` | Use a specific `aeolint.config.json`. |
| `--fail-under <score>` | Exit with code 1 when the score drops below this value. |
| `--share` | Print a share link with the report in it — no server, no expiry, the link *is* the data. |
| `--force` | (`aeolint init` only) Overwrite an existing config file. |

### The share link

```text
report JSON → deflate-raw → base64url → ?r=
```

The JSON is compact and its **key order is the format** — `target`, `score`,
`grade`, `counts`, `findings`, `rulesTotal`, `rulesChecked`, `preset`. The Rust
CLI and the browser build the same order.

The compression is **our own deterministic DEFLATE encoder**, not the
platform's: zlib's output changed between versions, and "compress it the
usual way" is not a stable contract. A share link has to be the same string
everywhere.

The expected bytes live in **one** file —
[`aeolint/sdk/fixtures/share-vector.json`](https://github.com/aeolint/sdk/blob/main/fixtures/share-vector.json) —
and all three engines (this CLI, the Rust CLI, the web app) measure themselves
against it. Two copies of a pinned string drift silently: change one side,
the other still passes its own test, and the link stops opening.

### Presets

| Preset | Rules run | Use when |
|---|---|---|
| `recommended` (default) | SEO + AEO/GEO | You want the full picture. |
| `seo` | SEO only | You care about classic search rankings. |
| `aeo` | AEO/GEO only | You are optimizing specifically for AI answer engines. |
| `geo` | Alias of `aeo` | Same as `aeo`; provided for discoverability. |

### Exit codes

| Code | Meaning |
|---|---|
| `0` | No errors were found (and the score met `fail-under`, if set). |
| `1` | At least one Error-level finding, or the score was below `fail-under`. |
| `2` | The command could not run — bad arguments, unreachable target, broken config. |

## How the CLI fetches

For a **URL** target, the CLI fetches the page itself, then probes four
site-level resources at the **same origin** (not the same path):

| Resource | Path | Notes |
|---|---|---|
| robots.txt | `/robots.txt` | A body that looks like an HTML error page is treated as absent, not as a robots file. |
| sitemap.xml | `/sitemap.xml` | Same HTML-error-page test. |
| llms.txt | `/llms.txt` | Informational rule only — see the rule table in the Rust repo's README. |
| llms-full.txt | `/llms-full.txt` | The long-form variant. |

A resource that could not be fetched is reported as **absent**, never as an
empty file — the engine distinguishes "there is no robots.txt" from "robots.txt
is empty", and only the first is a finding.

For a **local directory** target, the CLI reads `index.html` from that
directory, plus `robots.txt`, `sitemap.xml`, `llms.txt` and `llms-full.txt` if
they sit next to it. A local build has no HTTP response, so the status is
reported as `200` and the headers are empty.

### Fetching limits

| Setting | Value | Why |
|---|---|---|
| Page timeout | 20 s | A page that has not answered in 20 s is not worth auditing. |
| Resource timeout | 10 s | The four probes run concurrently, so the slowest one bounds the wait. |
| Body cap | 5 MB | The engine wants HTML and text; a 100 MB response is not a website. |
| User-Agent | `AEOLint/0.1.0 (+https://github.com/aeolint/cli)` | Identifies the tool honestly. |

## Configuration

AEOLint looks for `aeolint.config.json` in the audited directory and walks up
from there. A starter file is written by `aeolint init`:

```json
{
  "$schema": "https://aeolint.dev/schema/aeolint.config.json",
  "rules": {
    "seo": true,
    "aeo": true
  },
  "overrides": {
    "seo/img-alt-missing": {
      "severity": "warning"
    },
    "aeo/llms-txt-summary-missing": {
      "enabled": false
    }
  },
  "ignore": [
    "node_modules/**",
    "dist/vendor/**"
  ],
  "fail_under": 70
}
```

| Key | Meaning |
|---|---|
| `rules` | Turn a whole family on or off (`seo`, `aeo`, `geo`). |
| `overrides` | Per-rule `enabled` and `severity` (`error`, `warning`, `info`). |
| `ignore` | Paths to skip. |
| `fail_under` | Minimum score before the command exits non-zero. |

The config only ever **narrows** the preset: a family switched off in the
config stays off, and a severity override is applied on top of whatever the
engine found.

## Scoring

Every audit produces a score from 0 to 100, plus a letter grade:

- **Errors** cost 8 points each (capped at 60)
- **Warnings** cost 3 points each (capped at 25)
- **Infos** cost 1 point each (capped at 10)

| Grade | Score |
|---|---|
| A | 90–100 |
| B | 80–89 |
| C | 70–79 |
| D | 60–69 |
| F | below 60 |

## JSON output

`--json` emits a stable, structured report — suitable for CI gates or for an
agent to consume.

```json
{
  "version": "0.2.0",
  "target": "https://example.com",
  "preset": "recommended",
  "score": 72,
  "grade": "C",
  "counts": { "error": 1, "warning": 4, "info": 2 },
  "rulesTotal": 40,
  "rulesChecked": 40,
  "response": {
    "status": 200,
    "headers": { "content-type": "text/html; charset=utf-8" }
  },
  "page": { "url": "https://example.com", "status": 200, "title": "Example", "h1": ["Example"], "indexable": true, "hreflang": [], "words": 120 },
  "findings": [
    {
      "rule": "seo/canonical-missing",
      "family": "seo",
      "severity": "error",
      "message": "The page has no <link rel=\"canonical\"> element.",
      "fix": "Add an absolute canonical URL pointing at this page.",
      "example": "<link rel=\"canonical\" href=\"https://example.com/page\">",
      "location": "head > link[rel=canonical]"
    }
  ]
}
```

## Markdown output

`--markdown` emits a brief written for **another agent to act on**. Paste it
into an agent session and the agent has everything it needs: what is wrong,
where it is, and what the fix looks like.

```markdown
# AEOLint report — https://example.com

Score 88/100 (B) · 16 of 34 rules fired · Errors 3 · Warnings 4 · Infos 9

## Errors (3)

- **seo/description-missing** — The page has no meta description.
  - Fix: Add a <meta name="description"> of 50-160 characters.
  - Location: head > meta[name=description]
  - Example: <meta name="description" content="A concise 50-160 character summary of this page.">
```

The findings are grouped by severity — errors first, then warnings, then
infos — and each one carries a `Fix`, a `Location` and an `Example`. A
detail the rule does not provide is left out entirely rather than written
as `none`.

The Rust CLI renders the same bytes for the same audit.

## Development

```bash
npm install
npm test          # node --test
npx tsc --noEmit  # type check
```

The rule engine is a separate package (`@aeolint/core`). In development it is
linked from the local checkout via `"@aeolint/core": "file:../sdk"`; before
publishing, that dependency is swapped for the published version.

## License

Licensed under either of [MIT](https://opensource.org/licenses/MIT) or
[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0), at your option.

Repository: https://github.com/aeolint/cli
