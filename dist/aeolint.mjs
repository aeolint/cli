#!/usr/bin/env node
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/config.js
var config_exports = {};
__export(config_exports, {
  CONFIG_NAME: () => CONFIG_NAME,
  STARTER_CONFIG: () => STARTER_CONFIG,
  discoverConfig: () => discoverConfig,
  familyEnabled: () => familyEnabled,
  parseConfig: () => parseConfig,
  ruleEnabled: () => ruleEnabled,
  severityOverride: () => severityOverride,
  writeStarterConfig: () => writeStarterConfig
});
import { readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";
async function discoverConfig(start) {
  let dir = path.resolve(start);
  for (; ; ) {
    const candidate = path.join(dir, CONFIG_NAME);
    try {
      const info = await stat(candidate);
      if (info.isFile()) {
        const raw = await readFile(candidate, "utf8");
        return { path: candidate, config: parseConfig(raw, candidate) };
      }
    } catch {
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
function parseConfig(raw, sourcePath) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`invalid JSON in ${sourcePath}: ${err.message}`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`invalid config in ${sourcePath}: expected a JSON object`);
  }
  return {
    rules: parsed.rules && typeof parsed.rules === "object" ? parsed.rules : {},
    overrides: parsed.overrides && typeof parsed.overrides === "object" ? parsed.overrides : {},
    ignore: Array.isArray(parsed.ignore) ? parsed.ignore : [],
    failUnder: typeof parsed.fail_under === "number" ? parsed.fail_under : void 0
  };
}
function familyEnabled(config, family, presetIncludes) {
  const configured = family === "seo" ? config.rules.seo : config.rules.aeo ?? config.rules.geo;
  if (configured === false) return false;
  return presetIncludes(family);
}
function ruleEnabled(config, ruleId) {
  const override = config.overrides[ruleId];
  if (override && typeof override === "object" && override.enabled === false) {
    return false;
  }
  return true;
}
function severityOverride(config, ruleId) {
  const override = config.overrides[ruleId];
  if (!override || typeof override !== "object") return void 0;
  const severity = override.severity;
  if (severity === "error" || severity === "warning" || severity === "info") {
    return severity;
  }
  return void 0;
}
async function writeStarterConfig(dir, force) {
  const target = path.join(dir, CONFIG_NAME);
  try {
    await stat(target);
    if (!force) {
      throw new Error(`${CONFIG_NAME} already exists (use --force to overwrite)`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("already exists")) throw err;
  }
  await writeFile(target, `${JSON.stringify(STARTER_CONFIG, null, 2)}
`, "utf8");
  return path.relative(process.cwd(), target) || CONFIG_NAME;
}
var CONFIG_NAME, STARTER_CONFIG;
var init_config = __esm({
  "src/config.js"() {
    CONFIG_NAME = "aeolint.config.json";
    STARTER_CONFIG = {
      $schema: "https://aeolint.dev/schema/aeolint.config.json",
      rules: {
        seo: true,
        aeo: true
      },
      overrides: {
        "seo/img-alt-missing": {
          severity: "warning"
        },
        "aeo/llms-txt-summary-missing": {
          enabled: false
        }
      },
      ignore: ["node_modules/**", "dist/vendor/**"],
      fail_under: 70
    };
  }
});

// ../sdk/dist/score.js
function score(findings) {
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  const infos = findings.filter((f) => f.severity === "info").length;
  const penalty = Math.min(errors * 8, 60) + Math.min(warnings * 3, 25) + Math.min(infos, 10);
  const value = Math.max(0, 100 - penalty);
  const grade = value >= 90 ? "A" : value >= 80 ? "B" : value >= 70 ? "C" : value >= 60 ? "D" : "F";
  return { value, grade, errors, warnings, infos };
}
function countBySeverity(findings) {
  const counts = { error: 0, warning: 0, info: 0 };
  for (const f of findings)
    counts[f.severity] += 1;
  return counts;
}

// ../sdk/dist/finding.js
var SEVERITY_ORDER = {
  error: 0,
  warning: 1,
  info: 2
};
function finding(rule, family, severity, message, fix) {
  return { rule, family, severity, message, fix };
}
function withExample(f, example) {
  return { ...f, example };
}
function withLocation(f, location) {
  return { ...f, location };
}
function sortBySeverity(findings) {
  return findings.map((f, index) => ({ f, index })).sort((a, b) => {
    const d = SEVERITY_ORDER[a.f.severity] - SEVERITY_ORDER[b.f.severity];
    return d !== 0 ? d : a.index - b.index;
  }).map((entry) => entry.f);
}

// ../sdk/dist/html.js
var VOID_ELEMENTS = /* @__PURE__ */ new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr"
]);
var RAW_TEXT_ELEMENTS = /* @__PURE__ */ new Set(["script", "style", "textarea", "title"]);
var RAW_TEXT_NO_ENTITIES = /* @__PURE__ */ new Set(["script", "style"]);
var HEAD_ONLY_ELEMENTS = /* @__PURE__ */ new Set([
  "base",
  "basefont",
  "bgsound",
  "link",
  "meta",
  "noframes",
  "script",
  "style",
  "template",
  "title"
]);
var AUTO_CLOSE = {
  // A heading element closes an open heading element and an open
  // paragraph: `<h1>a<h2>b` makes two siblings, and so does `<p>x<h1>y`.
  h1: /* @__PURE__ */ new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p"]),
  h2: /* @__PURE__ */ new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p"]),
  h3: /* @__PURE__ */ new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p"]),
  h4: /* @__PURE__ */ new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p"]),
  h5: /* @__PURE__ */ new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p"]),
  h6: /* @__PURE__ */ new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p"]),
  li: /* @__PURE__ */ new Set(["li"]),
  dt: /* @__PURE__ */ new Set(["dt", "dd"]),
  dd: /* @__PURE__ */ new Set(["dt", "dd"]),
  p: /* @__PURE__ */ new Set(["p"]),
  option: /* @__PURE__ */ new Set(["option"]),
  optgroup: /* @__PURE__ */ new Set(["option", "optgroup"]),
  thead: /* @__PURE__ */ new Set(["tbody", "tfoot", "thead"]),
  tbody: /* @__PURE__ */ new Set(["tbody", "tfoot", "thead"]),
  tfoot: /* @__PURE__ */ new Set(["tbody", "tfoot", "thead"]),
  tr: /* @__PURE__ */ new Set(["tr", "tbody", "tfoot", "thead"]),
  td: /* @__PURE__ */ new Set(["td", "th", "tr", "tbody", "tfoot", "thead"]),
  th: /* @__PURE__ */ new Set(["td", "th", "tr", "tbody", "tfoot", "thead"])
};
var NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\xA0",
  copy: "\xA9",
  reg: "\xAE",
  hellip: "\u2026",
  mdash: "\u2014",
  ndash: "\u2013",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201C",
  rdquo: "\u201D",
  eacute: "\xE9",
  egrave: "\xE8",
  agrave: "\xE0",
  ccedil: "\xE7",
  uuml: "\xFC",
  ouml: "\xF6",
  auml: "\xE4",
  szlig: "\xDF",
  euro: "\u20AC",
  pound: "\xA3",
  yen: "\xA5",
  deg: "\xB0",
  middot: "\xB7",
  bull: "\u2022",
  times: "\xD7",
  laquo: "\xAB",
  raquo: "\xBB",
  trade: "\u2122"
};
function decodeEntities(text) {
  if (!text.includes("&"))
    return text;
  return text.replace(/&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, body) => {
    if (body.startsWith("#")) {
      const isHex = body[1] === "x" || body[1] === "X";
      const code2 = Number.parseInt(isHex ? body.slice(2) : body.slice(1), isHex ? 16 : 10);
      if (!Number.isFinite(code2) || code2 < 0 || code2 > 1114111)
        return match;
      try {
        return String.fromCodePoint(code2);
      } catch {
        return match;
      }
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named ?? match;
  });
}
function escapeAttrValue(value) {
  return value.replace(/"/g, "&quot;");
}
function makeElement(tag, attrs) {
  let openTag = `<${tag}`;
  for (const [name, value] of attrs) {
    openTag += ` ${name}="${escapeAttrValue(value)}"`;
  }
  openTag += ">";
  return { tag, attrs, children: [], text: "", openTag };
}
function parseHtml(source) {
  const elements = [];
  const root = makeElement("#root", /* @__PURE__ */ new Map());
  elements.push(root);
  const html = makeElement("html", /* @__PURE__ */ new Map());
  const head = makeElement("head", /* @__PURE__ */ new Map());
  const body = makeElement("body", /* @__PURE__ */ new Map());
  root.children.push(html);
  html.children.push(head, body);
  elements.push(html, head, body);
  let stack = [{ el: html, parent: null }];
  let i = 0;
  const len = source.length;
  const current = () => {
    const top = stack[stack.length - 1];
    return top.el === html ? contentTarget() : top.el;
  };
  let sawHead = false;
  let sawBody = false;
  let inHead = true;
  const contentTarget = () => sawBody ? body : inHead ? head : body;
  const leaveHead = () => {
    if (!sawBody) {
      sawBody = true;
      inHead = false;
    }
  };
  while (i < len) {
    const lt = source.indexOf("<", i);
    if (lt === -1) {
      appendText(current(), source.slice(i));
      break;
    }
    if (lt > i) {
      appendText(current(), source.slice(i, lt));
    }
    if (source.startsWith("<!--", lt)) {
      const end = source.indexOf("-->", lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }
    if (source.startsWith("<!", lt) || source.startsWith("<?", lt)) {
      const end = source.indexOf(">", lt);
      i = end === -1 ? len : end + 1;
      continue;
    }
    if (source.startsWith("</", lt)) {
      const end = source.indexOf(">", lt);
      const raw2 = source.slice(lt + 2, end === -1 ? len : end);
      const tag2 = raw2.trim().toLowerCase().split(/[\s/]/)[0] ?? "";
      i = end === -1 ? len : end + 1;
      if (tag2 === "html" || tag2 === "head" || tag2 === "body") {
        if (tag2 === "body")
          leaveHead();
        continue;
      }
      closeElement(stack, tag2);
      continue;
    }
    const tagEnd = findTagEnd(source, lt);
    const raw = source.slice(lt + 1, tagEnd);
    const selfClosing = raw.trimEnd().endsWith("/");
    const tagBody = selfClosing ? raw.trimEnd().slice(0, -1) : raw;
    const { tag, attrs } = parseTag(tagBody);
    i = tagEnd + 1;
    if (!tag)
      continue;
    if (tag === "html") {
      continue;
    }
    if (tag === "head") {
      sawHead = true;
      continue;
    }
    if (tag === "body") {
      sawBody = true;
      inHead = false;
      continue;
    }
    if (!HEAD_ONLY_ELEMENTS.has(tag)) {
      leaveHead();
    }
    autoClose(stack, tag);
    const el = makeElement(tag, attrs);
    const stackTop = stack[stack.length - 1];
    const parent = stackTop.el === html ? { el: contentTarget(), parent: null } : stackTop;
    parent.el.children.push(el);
    elements.push(el);
    if (!selfClosing && !VOID_ELEMENTS.has(tag)) {
      stack.push({ el, parent });
      if (RAW_TEXT_ELEMENTS.has(tag)) {
        const closeIdx = findRawTextEnd(source, i, tag);
        const rawText = source.slice(i, closeIdx.contentEnd);
        if (rawText) {
          el.children.push(textNode(RAW_TEXT_NO_ENTITIES.has(tag) ? rawText : decodeEntities(rawText)));
        }
        i = closeIdx.next;
        stack.pop();
      }
    }
  }
  assignText(root);
  for (const el of elements) {
    if (el !== root)
      assignText(el);
  }
  return { root, elements };
}
function textNode(text) {
  return {
    tag: "#text",
    attrs: /* @__PURE__ */ new Map(),
    children: [],
    text,
    openTag: ""
  };
}
function appendText(el, raw) {
  if (!raw)
    return;
  el.children.push(textNode(decodeEntities(raw)));
}
function findTagEnd(source, start) {
  let quote = null;
  for (let i = start + 1; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === quote)
        quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ">")
      return i;
  }
  return source.length;
}
function findRawTextEnd(source, from, tag) {
  const needle = `</${tag}`;
  let idx = from;
  while (idx < source.length) {
    const found = source.toLowerCase().indexOf(needle, idx);
    if (found === -1)
      return { contentEnd: source.length, next: source.length };
    const after = source[found + needle.length];
    if (after === void 0 || after === ">" || after === "/" || /\s/.test(after)) {
      const gt = source.indexOf(">", found);
      return {
        contentEnd: found,
        next: gt === -1 ? source.length : gt + 1
      };
    }
    idx = found + needle.length;
  }
  return { contentEnd: source.length, next: source.length };
}
function parseTag(body) {
  const trimmed = body.trim();
  const match = /^([a-zA-Z][a-zA-Z0-9:-]*)/.exec(trimmed);
  const tag = match ? match[1].toLowerCase() : "";
  const attrs = /* @__PURE__ */ new Map();
  if (!match)
    return { tag, attrs };
  const rest = trimmed.slice(match[1].length);
  const attrRe = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;
  let m;
  while ((m = attrRe.exec(rest)) !== null) {
    const name = m[1].toLowerCase();
    const rawValue = m[2] ?? m[3] ?? m[4] ?? "";
    if (!attrs.has(name)) {
      attrs.set(name, decodeEntities(rawValue));
    }
  }
  return { tag, attrs };
}
var SPECIAL_ELEMENTS = /* @__PURE__ */ new Set([
  "address",
  "applet",
  "area",
  "article",
  "aside",
  "base",
  "basefont",
  "bgsound",
  "blockquote",
  "body",
  "br",
  "button",
  "caption",
  "center",
  "col",
  "colgroup",
  "dd",
  "details",
  "dir",
  "div",
  "dl",
  "dt",
  "embed",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "frame",
  "frameset",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "head",
  "header",
  "hgroup",
  "hr",
  "html",
  "iframe",
  "img",
  "input",
  "keygen",
  "li",
  "link",
  "listing",
  "main",
  "marquee",
  "menu",
  "meta",
  "nav",
  "noembed",
  "noframes",
  "noscript",
  "object",
  "ol",
  "p",
  "param",
  "plaintext",
  "pre",
  "script",
  "section",
  "select",
  "source",
  "style",
  "summary",
  "table",
  "tbody",
  "td",
  "template",
  "textarea",
  "tfoot",
  "th",
  "thead",
  "title",
  "tr",
  "track",
  "ul",
  "wbr",
  "xmp"
]);
function closeElement(stack, tag) {
  if (!tag)
    return;
  for (let i = stack.length - 1; i > 0; i--) {
    const open = stack[i].el.tag;
    if (open === tag) {
      stack.length = i;
      return;
    }
    if (SPECIAL_ELEMENTS.has(open) && !DEDICATED_END_TAGS.has(open)) {
      return;
    }
  }
}
var DEDICATED_END_TAGS = /* @__PURE__ */ new Set([
  "body",
  "html",
  "p",
  "li",
  "dd",
  "dt",
  "option",
  "optgroup",
  "tr",
  "td",
  "th",
  "thead",
  "tbody",
  "tfoot",
  "colgroup",
  "caption",
  "rt",
  "rp",
  "button",
  "form",
  "frameset",
  "head"
]);
function autoClose(stack, tag) {
  const closes = AUTO_CLOSE[tag];
  if (!closes)
    return;
  for (let i = stack.length - 1; i > 0; i--) {
    const open = stack[i].el.tag;
    if (closes.has(open)) {
      stack.length = i;
      return;
    }
    if (open === "body" || open === "html" || open === "#root")
      return;
  }
}
function assignText(el) {
  const nodes = [];
  collectTextNodes(el, nodes);
  const joined = nodes.join(" ");
  el.text = joined;
  return joined;
}
function collectTextNodes(el, out) {
  for (const child of el.children) {
    if (child.tag === "#text") {
      out.push(child.text);
    } else {
      collectTextNodes(child, out);
    }
  }
}
function selectByTag(elements, tags) {
  const wanted = new Set(Array.isArray(tags) ? tags : [tags]);
  return elements.filter((el) => wanted.has(el.tag));
}
function elementText(el) {
  return el.text.trim();
}

// ../sdk/dist/rules/common.js
var Doc = class {
  /** All elements, in document order. */
  elements;
  /** The raw source, kept for parity with the Rust `Doc`. */
  raw;
  constructor(raw) {
    this.raw = raw;
    this.elements = parseHtml(raw).elements;
  }
  /**
   * All elements matching a **tag-name** selector, as `(text, openTag)`.
   *
   * The Rust version takes a full CSS selector; the rules only ever use
   * tag names and comma-separated tag lists, so that is all we support.
   */
  select(selector) {
    const tags = parseTagSelector(selector);
    if (tags === null)
      return [];
    return selectByTag(this.elements, tags).map((el) => [
      elementText(el),
      el.openTag
    ]);
  }
  /** The raw elements matching a tag-name selector. */
  selectElements(selector) {
    const tags = parseTagSelector(selector);
    if (tags === null)
      return [];
    return selectByTag(this.elements, tags);
  }
  /**
   * All `content` values of `<meta>` tags whose `name` or `property`
   * matches the given key (case-insensitive).
   */
  metaContent(key) {
    const out = [];
    const wanted = key.toLowerCase();
    for (const el of this.selectElements("meta")) {
      const name = el.attrs.get("name") ?? el.attrs.get("property");
      if (name === void 0)
        continue;
      if (name.toLowerCase() !== wanted)
        continue;
      const content = el.attrs.get("content");
      if (content === void 0)
        continue;
      out.push(content);
    }
    return out;
  }
  /** The first `content` value for a meta key, if any. */
  metaFirst(key) {
    return this.metaContent(key)[0];
  }
  /** The `<title>` text of the document. */
  title() {
    const el = this.selectElements("title")[0];
    return el === void 0 ? void 0 : elementText(el);
  }
  /** The `<link rel="canonical">` href, if any. */
  canonical() {
    for (const el of this.selectElements("link")) {
      const rel = el.attrs.get("rel");
      if (rel === void 0)
        continue;
      if (rel.toLowerCase() !== "canonical")
        continue;
      const href = el.attrs.get("href");
      if (href === void 0)
        continue;
      return href.trim();
    }
    return void 0;
  }
  /**
   * The visible text of the body.
   *
   * Scripts and styles are **not** stripped. The Rust engine walks every
   * descendant text node, and the contents of `<script>` and `<style>` are
   * text nodes, so their source ends up in the result. That is the
   * behaviour both engines implement — the Rust port reproduces it exactly
   * — so the two stay reconciled.
   */
  visibleText() {
    let text = "";
    for (const el of this.selectElements("body")) {
      text += elementText(el);
    }
    if (text.trim() === "") {
      for (const el of this.selectElements("html")) {
        text += elementText(el);
      }
    }
    return normalizeWs(text);
  }
};
function parseTagSelector(selector) {
  const parts = selector.split(",").map((p) => p.trim().toLowerCase()).filter((p) => p.length > 0);
  if (parts.length === 0) {
    console.error(`aeolint: unsupported CSS selector ${JSON.stringify(selector)}`);
    return null;
  }
  for (const part of parts) {
    if (!/^[a-z][a-z0-9-]*$/.test(part)) {
      console.error(`aeolint: unsupported CSS selector ${JSON.stringify(selector)}`);
      return null;
    }
  }
  return parts;
}
function attrOf(snippet, attr) {
  const match = /^\s*<([a-zA-Z][a-zA-Z0-9:-]*)\s*([\s\S]*?)\/?>$/.exec(snippet);
  if (!match)
    return void 0;
  const attrs = parseAttrs(match[2] ?? "");
  return attrs.get(attr.toLowerCase());
}
function parseAttrs(raw) {
  const attrs = /* @__PURE__ */ new Map();
  const re = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    const name = m[1].toLowerCase();
    if (!attrs.has(name))
      attrs.set(name, m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}
function normalizeWs(s) {
  return s.replace(/\s+/g, " ").trim();
}
function displayLen(s) {
  let count = 0;
  for (const _ of s)
    count++;
  return count;
}
function looksLikeQuestion(text) {
  const t = text.trim();
  if (t === "")
    return false;
  if (t.endsWith("?"))
    return true;
  const lower = t.toLowerCase();
  return ["what ", "how ", "why ", "when ", "where ", "which ", "who "].some((p) => lower.startsWith(p));
}
function questionWord(text) {
  const lower = text.trim().toLowerCase();
  for (const w of ["what", "how", "why", "when", "where", "which", "who"]) {
    if (lower.startsWith(`${w} `))
      return w;
  }
  return void 0;
}

// ../sdk/dist/rules/seo.js
var FAMILY = "seo";
function run(doc, page, robotsPresent, sitemapPresent) {
  const findings = [];
  findings.push(...titleRule(doc));
  findings.push(...descriptionRule(doc));
  findings.push(...h1Rule(doc));
  findings.push(...headingOrderRule(doc));
  findings.push(...canonicalRule(doc));
  findings.push(...robotsSitemapRule(robotsPresent, sitemapPresent));
  findings.push(...imgAltRule(doc));
  findings.push(...opengraphRule(doc));
  findings.push(...httpStatusRule(page));
  findings.push(...xRobotsTagRule(doc, page));
  findings.push(...linkCanonicalConflictRule(doc, page));
  return findings;
}
function titleRule(doc) {
  const out = [];
  const raw = doc.title();
  if (raw === void 0) {
    out.push(withLocation(withExample(finding("seo/title-missing", FAMILY, "error", "The page has no <title> element.", "Add a unique <title> of 10-60 characters that describes the page."), "<title>AEOLint \u2014 The all-in-one SEO/AEO/GEO linter</title>"), "head > title"));
    return out;
  }
  const title = normalizeWs(raw);
  const len = displayLen(title);
  if (len < 10) {
    out.push(withLocation(finding("seo/title-length", FAMILY, "warning", `The <title> is ${len} characters long; 10-60 is recommended.`, `Expand the title to at least 10 characters (currently ${len}).`), `head > title: "${title}"`));
  } else if (len > 60) {
    out.push(withLocation(finding("seo/title-length", FAMILY, "warning", `The <title> is ${len} characters long; 10-60 is recommended.`, `Shorten the title to at most 60 characters (currently ${len}).`), `head > title: "${title}"`));
  }
  return out;
}
function descriptionRule(doc) {
  const out = [];
  const raw = doc.metaFirst("description");
  if (raw === void 0) {
    out.push(withLocation(withExample(finding("seo/description-missing", FAMILY, "error", "The page has no meta description.", 'Add a <meta name="description"> of 50-160 characters.'), '<meta name="description" content="A concise 50-160 character summary of this page.">'), "head > meta[name=description]"));
    return out;
  }
  const desc = normalizeWs(raw);
  const len = displayLen(desc);
  if (len < 50) {
    out.push(withLocation(finding("seo/description-length", FAMILY, "warning", `The meta description is ${len} characters long; 50-160 is recommended.`, `Expand the description to at least 50 characters (currently ${len}).`), "head > meta[name=description]"));
  } else if (len > 160) {
    out.push(withLocation(finding("seo/description-length", FAMILY, "warning", `The meta description is ${len} characters long; 50-160 is recommended.`, `Shorten the description to at most 160 characters (currently ${len}).`), "head > meta[name=description]"));
  }
  return out;
}
function h1Rule(doc) {
  const h1s = doc.select("h1");
  if (h1s.length === 0) {
    return [
      withLocation(withExample(finding("seo/h1-missing", FAMILY, "error", "The page has no <h1> element.", "Add exactly one <h1> that states the page's main subject."), "<h1>What is AEO (Answer Engine Optimization)?</h1>"), "body > h1")
    ];
  }
  if (h1s.length === 1)
    return [];
  const n = h1s.length;
  return [
    withLocation(finding("seo/h1-multiple", FAMILY, "warning", `The page has ${n} <h1> elements; exactly one is recommended.`, "Keep a single <h1> and demote the other headings to <h2>."), "body > h1")
  ];
}
function headingOrderRule(doc) {
  const levels = [];
  for (const el of doc.selectElements("h1, h2, h3, h4, h5, h6")) {
    const name = el.tag.toLowerCase();
    const level = name === "h1" ? 1 : name === "h2" ? 2 : name === "h3" ? 3 : name === "h4" ? 4 : name === "h5" ? 5 : 6;
    const text = normalizeWs(el.text);
    levels.push([level, text]);
  }
  const out = [];
  for (let i = 0; i + 1 < levels.length; i++) {
    const [prev, prevText] = levels[i];
    const [cur, curText] = levels[i + 1];
    if (cur > prev + 1) {
      out.push(withLocation(finding("seo/heading-order", FAMILY, "warning", `Heading level jumps from h${prev} to h${cur} ("${prevText}" -> "${curText}").`, `Use h${prev + 1} after h${prev} instead of skipping a level.`), "body headings"));
    }
  }
  return out;
}
function canonicalRule(doc) {
  const href = doc.canonical();
  if (href === void 0) {
    return [
      withLocation(withExample(finding("seo/canonical-missing", FAMILY, "error", 'The page has no <link rel="canonical"> element.', "Add an absolute canonical URL pointing at this page."), '<link rel="canonical" href="https://example.com/page">'), "head > link[rel=canonical]")
    ];
  }
  const trimmed = href.trim();
  if (trimmed === "") {
    return [
      withLocation(finding("seo/canonical-invalid", FAMILY, "error", "The canonical link has an empty href.", "Point the canonical link at an absolute URL of this page."), "head > link[rel=canonical]")
    ];
  }
  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
    return [
      withLocation(finding("seo/canonical-invalid", FAMILY, "warning", `The canonical URL "${trimmed}" is not absolute.`, "Use an absolute URL (including https://) for the canonical link."), "head > link[rel=canonical]")
    ];
  }
  return [];
}
function robotsSitemapRule(robotsPresent, sitemapPresent) {
  const out = [];
  if (!robotsPresent) {
    out.push(withLocation(withExample(finding("seo/robots-missing", FAMILY, "warning", "robots.txt could not be fetched, or the response was not a robots.txt.", "Publish a robots.txt at the site root so crawlers know what to fetch."), "User-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap.xml"), "/robots.txt"));
  }
  if (!sitemapPresent) {
    out.push(withLocation(withExample(finding("seo/sitemap-missing", FAMILY, "warning", "sitemap.xml could not be fetched, or the response was not a sitemap.", "Publish a sitemap.xml listing the important pages of the site."), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://example.com/</loc></url>\n</urlset>'), "/sitemap.xml"));
  }
  return out;
}
function imgAltRule(doc) {
  const out = [];
  const imgs = doc.select("img");
  const missing = imgs.filter(([, snippet]) => attrOf(snippet, "alt") === void 0).length;
  if (missing > 0) {
    out.push(withLocation(withExample(finding("seo/img-alt-missing", FAMILY, "error", `${missing} <img> element(s) have no alt attribute.`, 'Give every image a descriptive alt attribute (use alt="" for decorative images).'), '<img src="chart.png" alt="Quarterly revenue chart">'), "body > img"));
  }
  return out;
}
function opengraphRule(doc) {
  const out = [];
  const missing = ["og:title", "og:description", "og:image"].filter((k) => {
    const v = doc.metaFirst(k);
    return v === void 0 || v.trim() === "";
  });
  if (missing.length > 0) {
    out.push(withLocation(withExample(finding("seo/opengraph-missing", FAMILY, "warning", `Missing OpenGraph meta tag(s): ${missing.join(", ")}.`, "Add all three OpenGraph tags so social and AI previews render correctly."), '<meta property="og:title" content="...">\n<meta property="og:description" content="...">\n<meta property="og:image" content="https://example.com/og.png">'), "head > meta[property^=og:]"));
  }
  return out;
}
function httpStatusRule(page) {
  if (page.status === 0 || page.status >= 200 && page.status < 300) {
    return [];
  }
  return [
    withLocation(finding("seo/http-status", FAMILY, "error", `The page was served with HTTP ${page.status} \u2014 the findings below describe an error page, not the intended content.`, "Fix the URL or the response so the audited page returns 2xx."), `HTTP ${page.status}`)
  ];
}
function xRobotsTagRule(doc, page) {
  const raw = page.headers["x-robots-tag"];
  if (raw === void 0)
    return [];
  const directives = raw.toLowerCase();
  const blocked = [];
  if (directives.includes("noindex"))
    blocked.push("noindex");
  if (directives.includes("nofollow"))
    blocked.push("nofollow");
  if (blocked.length === 0)
    return [];
  const metaRobots = (doc.metaFirst("robots") ?? "").toLowerCase();
  const bodySaysNoindex = metaRobots.includes("noindex");
  const contradiction = blocked.includes("noindex") && !bodySaysNoindex;
  let detail = "";
  if (contradiction) {
    detail = " The page's own markup does not say noindex, so the header contradicts it.";
  } else if (bodySaysNoindex) {
    detail = ` The page's <meta name="robots"> agrees.`;
  }
  return [
    withLocation(finding("seo/x-robots-tag", FAMILY, "info", `The response header \`X-Robots-Tag: ${raw.trim()}\` keeps this page out of the index.${detail}`, "If the page should be indexed, remove the `noindex` directive from the `X-Robots-Tag` header."), "X-Robots-Tag")
  ];
}
function linkCanonicalConflictRule(doc, page) {
  const headerCanonical = headerCanonicalUrl(page);
  if (headerCanonical === void 0)
    return [];
  const pageCanonical = doc.canonical();
  if (pageCanonical === void 0) {
    return [];
  }
  const headerUrl = normalizeCanonical(headerCanonical);
  const pageUrl = normalizeCanonical(pageCanonical);
  if (headerUrl === pageUrl)
    return [];
  return [
    withLocation(finding("seo/link-canonical-conflict", FAMILY, "error", `The \`Link: rel=canonical\` header points at ${headerUrl} but the page's <link rel="canonical"> points at ${pageUrl}.`, 'Make the `Link` header and the `<link rel="canonical">` element name the same URL.'), "Link: rel=canonical")
  ];
}
function headerCanonicalUrl(page) {
  const raw = page.headers["link"];
  if (raw === void 0)
    return void 0;
  for (const part of splitLinkHeader(raw)) {
    const semi = part.indexOf(";");
    const target = (semi === -1 ? part : part.slice(0, semi)).trim().replace(/^</, "").replace(/>$/, "").trim();
    if (target === "")
      continue;
    const params = semi === -1 ? "" : part.slice(semi + 1);
    if (paramsHaveRel(params, "canonical"))
      return target;
  }
  return void 0;
}
function splitLinkHeader(raw) {
  const parts = [];
  let current = "";
  let inAngle = false;
  let inQuotes = false;
  for (const ch of raw) {
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === "<" && !inQuotes) {
      inAngle = true;
      current += ch;
    } else if (ch === ">" && !inQuotes) {
      inAngle = false;
      current += ch;
    } else if (ch === "," && !inAngle && !inQuotes) {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim() !== "")
    parts.push(current);
  return parts;
}
function paramsHaveRel(params, wanted) {
  for (const param of params.split(";")) {
    const eq = param.indexOf("=");
    if (eq === -1)
      continue;
    const key = param.slice(0, eq).trim();
    if (key.toLowerCase() !== "rel")
      continue;
    const value = param.slice(eq + 1).trim().replace(/^"|"$/g, "");
    for (const rel of value.split(/\s+/)) {
      if (rel.toLowerCase() === wanted)
        return true;
    }
  }
  return false;
}
function normalizeCanonical(url) {
  const trimmed = url.trim();
  if (trimmed.length > 1)
    return trimmed.replace(/\/+$/, "");
  return trimmed;
}

// ../sdk/dist/rules/aeo.js
var FAMILY2 = "aeo";
var AI_CRAWLERS = [
  // --- search citation: blocking these hides the site from AI answers ---
  {
    name: "OAI-SearchBot",
    label: "OpenAI search index (ChatGPT citations)",
    class: "search-citation"
  },
  {
    name: "Claude-SearchBot",
    label: "Anthropic search index (Claude citations)",
    class: "search-citation"
  },
  {
    name: "PerplexityBot",
    label: "Perplexity answer engine",
    class: "search-citation"
  },
  // --- training: blocking these is a choice, not an error ---
  { name: "GPTBot", label: "OpenAI model training crawler", class: "training" },
  { name: "ClaudeBot", label: "Anthropic model training crawler", class: "training" },
  { name: "Google-Extended", label: "Google AI/Gemini grounding", class: "training" },
  { name: "CCBot", label: "Common Crawl (open training corpus)", class: "training" },
  { name: "Bytespider", label: "ByteDance model training crawler", class: "training" },
  // --- user-triggered: not governed by robots.txt at all ---
  {
    name: "ChatGPT-User",
    label: "ChatGPT on behalf of a user (not governed by robots.txt)",
    class: "user-triggered"
  },
  {
    name: "Claude-User",
    label: "Claude on behalf of a user (not governed by robots.txt)",
    class: "user-triggered"
  },
  {
    name: "Perplexity-User",
    label: "Perplexity on behalf of a user (not governed by robots.txt)",
    class: "user-triggered"
  }
];
var ROBOTS_GOVERNED_CRAWLERS = AI_CRAWLERS.filter((c) => c.class !== "user-triggered");
function run2(doc, resources) {
  const findings = [];
  findings.push(...aiCrawlerRule(resources));
  findings.push(...llmsTxtRule(resources));
  findings.push(...jsonLdRule(doc));
  findings.push(...aiFriendlyRule(doc));
  return findings;
}
function aiCrawlerRule(resources) {
  const out = [];
  const robots = resources.robotsTxt;
  if (robots === void 0) {
    out.push(withLocation(withExample(finding("aeo/ai-crawlers-robots-missing", FAMILY2, "warning", "robots.txt is not available, so AI crawler access cannot be verified.", "Publish a robots.txt that explicitly allows AI crawlers."), "User-agent: OAI-SearchBot\nAllow: /\n\nUser-agent: Claude-SearchBot\nAllow: /\n\nUser-agent: PerplexityBot\nAllow: /\n\nUser-agent: GPTBot\nAllow: /\n\nUser-agent: ClaudeBot\nAllow: /\n\nUser-agent: Google-Extended\nAllow: /\n"), "/robots.txt"));
    return out;
  }
  const lower = robots.toLowerCase();
  for (const crawler of ROBOTS_GOVERNED_CRAWLERS) {
    const bot = crawler.name;
    const lowered = bot.toLowerCase();
    const section = robotsSection(lower, lowered);
    if (section === void 0) {
      out.push(withLocation(withExample(finding("aeo/ai-crawler-not-allowed", FAMILY2, "info", `robots.txt has no explicit group for ${bot} (${crawler.label}). It is a ${crawler.class} crawler${whyExplicitMatters(crawler.class)}.`, `Add an explicit \`User-agent: ${bot}\` + \`Allow: /\` group so ${bot} access is unambiguous.`), `User-agent: ${bot}
Allow: /`), `/robots.txt (${bot})`));
    } else if (sectionBlocks(section)) {
      const severity = crawler.class === "search-citation" ? "error" : "warning";
      const message = crawler.class === "search-citation" ? `robots.txt blocks ${bot} (${crawler.label}). This is a search-citation crawler: blocking it keeps the site out of AI answers.` : `robots.txt blocks ${bot} (${crawler.label}). This is a model-training crawler, so blocking it is a choice \u2014 make it knowingly.`;
      const suggestion = crawler.class === "search-citation" ? `Allow ${bot} in robots.txt \u2014 it is the crawler that brings traffic from AI answers.` : `If you want to allow ${bot} for training, add \`User-agent: ${bot}\` + \`Allow: /\`; if not, no change is needed.`;
      out.push(withLocation(withExample(finding("aeo/ai-crawler-blocked", FAMILY2, severity, message, suggestion), `User-agent: ${bot}
Allow: /`), `/robots.txt (${bot})`));
    }
  }
  return out;
}
function whyExplicitMatters(crawlerClass) {
  switch (crawlerClass) {
    case "search-citation":
      return " \u2014 it is how AI answers find you, so the policy should be stated, not left to the wildcard";
    case "training":
      return " \u2014 the wildcard group decides for you, so the training policy is never written down";
    case "user-triggered":
      return " \u2014 it does not read robots.txt, so only a CDN rule can stop it";
  }
}
function parseRobotsGroups(robotsLower) {
  const groups = [];
  let agents = [];
  let directives = [];
  let expectingAgents = false;
  const flush = () => {
    if (agents.length > 0) {
      groups.push({ agents, directives });
      agents = [];
      directives = [];
    } else {
      directives = [];
    }
  };
  for (const rawLine of robotsLower.split("\n")) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#"))
      continue;
    const colon = line.indexOf(":");
    if (colon === -1)
      continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!expectingAgents) {
        flush();
        expectingAgents = true;
      }
      agents.push(value);
    } else {
      expectingAgents = false;
      directives.push([key, value]);
    }
  }
  flush();
  return groups;
}
function robotsSection(robotsLower, agent) {
  const group = parseRobotsGroups(robotsLower).find((g) => g.agents.some((a) => a === agent));
  return group?.directives;
}
function sectionBlocks(directives) {
  let blocked = false;
  for (const [key, value] of directives) {
    const val = value.trim().toLowerCase();
    if (key === "disallow") {
      if (val === "" || val === "/")
        return true;
      blocked = true;
    } else if (key === "allow") {
      if (val === "/")
        return false;
    }
  }
  return blocked;
}
function llmsTxtRule(resources) {
  const out = [];
  const llms = resources.llmsTxt;
  if (llms === void 0) {
    out.push(withLocation(withExample(finding("aeo/llms-txt-missing", FAMILY2, "info", "/llms.txt is missing.", "Optional: publish an /llms.txt that gives AI agents a curated map of your site."), "# AEOLint\n\n> The all-in-one linter for SEO, AEO, and GEO.\n\n## Docs\n- [Getting started](https://example.com/docs/start): how to install and run AEOLint."), "/llms.txt"));
    return out;
  }
  const trimmed = llms.trim();
  if (trimmed === "") {
    out.push(withLocation(finding("aeo/llms-txt-empty", FAMILY2, "warning", "/llms.txt is empty.", "Fill /llms.txt with an H1 title, a blockquote summary and links to key pages."), "/llms.txt"));
    return out;
  }
  const lines = llms.split("\n");
  const h1Line = lines.find((l) => l.trimStart().startsWith("# "));
  const h1 = h1Line === void 0 ? void 0 : h1Line.trimStart().replace(/^# /, "").trim();
  if (h1 === void 0) {
    out.push(withLocation(finding("aeo/llms-txt-title-missing", FAMILY2, "info", "/llms.txt has no H1 title (a line starting with `# `).", "Start the file with an H1 describing the site, e.g. `# Your Site Name`."), "/llms.txt"));
  } else if (displayLen(h1) < 3) {
    out.push(withLocation(finding("aeo/llms-txt-title-missing", FAMILY2, "info", "The /llms.txt H1 title is empty or too short.", "Give the /llms.txt H1 a descriptive site name."), "/llms.txt"));
  }
  if (!lines.some((l) => l.trimStart().startsWith("> "))) {
    out.push(withLocation(withExample(finding("aeo/llms-txt-summary-missing", FAMILY2, "info", "/llms.txt has no blockquote summary (a line starting with `> `).", "Add a one-line blockquote summary right under the H1."), "> A one-sentence summary of what this site offers."), "/llms.txt"));
  }
  const linkRe = /^\s*[-*]\s*\[([^\]]+)\]\(([^)]+)\)\s*:\s*(.+)$/;
  const bareLinkRe = /^\s*[-*]\s*\[[^\]]+\]\([^)]+\)\s*$/;
  let links = 0;
  let badLinks = 0;
  for (const rawLine of lines) {
    const l = rawLine.trim();
    if (!l.startsWith("- ") && !l.startsWith("* "))
      continue;
    links += 1;
    if (linkRe.test(l))
      continue;
    if (bareLinkRe.test(l))
      badLinks += 1;
  }
  if (links === 0) {
    out.push(withLocation(finding("aeo/llms-txt-links-missing", FAMILY2, "info", "/llms.txt contains no links to key pages.", "List the important pages as `- [Title](url): description` entries."), "/llms.txt"));
  } else if (badLinks > 0) {
    out.push(withLocation(withExample(finding("aeo/llms-txt-link-format", FAMILY2, "warning", `${badLinks} link(s) in /llms.txt lack the \`: description\` suffix.`, "Use the format `- [Title](https://url): short description` for every link."), "- [Pricing](https://example.com/pricing): plans and limits."), "/llms.txt"));
  }
  return out;
}
var IMPORTANT_SCHEMA_TYPES = ["FAQPage", "HowTo", "Article", "Organization"];
function jsonLdRule(doc) {
  const out = [];
  const jsonld = [];
  for (const el of doc.selectElements("script")) {
    const body = el.text.trim();
    if (body === "")
      continue;
    const type = el.attrs.get("type");
    const isLd = type !== void 0 && type.trim().toLowerCase() === "application/ld+json";
    const looksLikeJson = body.startsWith("{") || body.startsWith("[") || body.includes('"@context"') || body.includes('"@type"');
    if (!isLd && !looksLikeJson)
      continue;
    const candidate = stripJsonIslands(body);
    if (candidate === "")
      continue;
    if (!jsonld.some((b) => b.trim() === candidate.trim())) {
      jsonld.push(candidate);
    }
  }
  if (jsonld.length === 0) {
    out.push(withLocation(withExample(finding("aeo/jsonld-missing", FAMILY2, "warning", "No JSON-LD structured data found.", "Add a JSON-LD block so answer engines can classify and quote the page."), '<script type="application/ld+json">\n{\n  "@context": "https://schema.org",\n  "@type": "FAQPage",\n  "mainEntity": []\n}\n</script>'), 'head > script[type="application/ld+json"]'));
    return out;
  }
  const types = [];
  for (const block of jsonld) {
    let value;
    try {
      value = JSON.parse(block.trim());
    } catch {
      out.push(withLocation(finding("aeo/jsonld-invalid", FAMILY2, "error", "A JSON-LD block is not valid JSON.", "Fix the JSON syntax so the block parses as valid JSON."), 'script[type="application/ld+json"]'));
      continue;
    }
    collectTypes(value, types);
  }
  const hasImportant = types.some((t) => IMPORTANT_SCHEMA_TYPES.some((i) => i.toLowerCase() === t.toLowerCase()));
  if (!hasImportant && types.length > 0) {
    out.push(withLocation(withExample(finding("aeo/jsonld-type-suboptimal", FAMILY2, "info", `No high-value schema type found (found: ${types.join(", ")}).`, "Add FAQPage, HowTo, Article or Organization markup \u2014 these drive AI answers."), '{\n  "@context": "https://schema.org",\n  "@type": "FAQPage",\n  "mainEntity": [\n    {\n      "@type": "Question",\n      "name": "What is AEO?",\n      "acceptedAnswer": { "@type": "Answer", "text": "..." }\n    }\n  ]\n}'), 'script[type="application/ld+json"]'));
  }
  return out;
}
function collectTypes(value, out) {
  if (Array.isArray(value)) {
    for (const item of value)
      collectTypes(item, out);
    return;
  }
  if (value !== null && typeof value === "object") {
    const map = value;
    const t = map["@type"];
    if (typeof t === "string")
      out.push(t);
    for (const v of Object.values(map))
      collectTypes(v, out);
  }
}
function stripJsonIslands(body) {
  const m = /(\{[\s\S]*\}|\[[\s\S]*\])/.exec(body);
  return m?.[1] ?? body;
}
function aiFriendlyRule(doc) {
  const out = [];
  const text = doc.visibleText();
  const textLen = displayLen(text);
  if (textLen < 100) {
    out.push(withLocation(finding("aeo/content-thin", FAMILY2, "warning", `The page exposes only ${textLen} characters of server-rendered text.`, "Server-render the main content (or pre-render it) so crawlers can read it without JavaScript."), "body"));
  }
  const headings = doc.select("h1, h2, h3");
  const questionHeadings = headings.filter(([t]) => looksLikeQuestion(t)).length;
  if (headings.length === 0) {
    out.push(withLocation(finding("aeo/question-headings-missing", FAMILY2, "info", "The page has no headings to frame answers with.", "Add headings that phrase the reader's question, e.g. `What is ...?`."), "body headings"));
  } else if (questionHeadings === 0) {
    out.push(withLocation(withExample(finding("aeo/question-headings-missing", FAMILY2, "info", "No What/How/Why-style question headings were found.", "Phrase at least one heading as the question a reader would ask."), "<h2>What is AEO (Answer Engine Optimization)?</h2>"), "body headings"));
  }
  const firstParagraph = doc.select("p").map(([t]) => t).find((t) => t.trim() !== "");
  if (firstParagraph === void 0) {
    out.push(withLocation(finding("aeo/tldr-missing", FAMILY2, "info", "The page has no paragraph to carry a TL;DR summary.", "Open the content with a one- or two-sentence answer to the page's question."), "body > p"));
    return out;
  }
  const p = normalizeWs(firstParagraph);
  const words = p.split(/\s+/).filter((w) => w !== "").length;
  const leadsWithAnswer = questionWord(p) !== void 0 || p.startsWith("TL;DR") || p.startsWith("TL;DR:") || p.startsWith("In short") || p.startsWith("Summary:");
  if (words < 12) {
    out.push(withLocation(withExample(finding("aeo/tldr-missing", FAMILY2, "info", "The first paragraph is too short to serve as a TL;DR.", "Make the opening paragraph state the answer directly in one or two sentences."), "<p><strong>TL;DR:</strong> AEOLint checks SEO, AEO and GEO in one pass.</p>"), "body > p"));
  } else if (!leadsWithAnswer) {
    out.push(withLocation(withExample(finding("aeo/tldr-missing", FAMILY2, "info", "The first paragraph does not lead with a direct answer.", "Start the content with the conclusion (or a `TL;DR:` line) before the details."), "<p><strong>TL;DR:</strong> AEOLint checks SEO, AEO and GEO in one pass.</p>"), "body > p"));
  }
  return out;
}

// ../sdk/dist/index.js
var RULES = [
  // ---- SEO family: the traditional technical foundation ----
  { id: "seo/title-missing", family: "seo", severity: "error", checks: "The page has a <title> element." },
  { id: "seo/title-length", family: "seo", severity: "warning", checks: "The title is 10-60 characters." },
  { id: "seo/description-missing", family: "seo", severity: "error", checks: "The page has a meta description." },
  { id: "seo/description-length", family: "seo", severity: "warning", checks: "The description is 50-160 characters." },
  { id: "seo/h1-missing", family: "seo", severity: "error", checks: "The page has an <h1>." },
  { id: "seo/h1-multiple", family: "seo", severity: "warning", checks: "The page has exactly one <h1>." },
  { id: "seo/heading-order", family: "seo", severity: "warning", checks: "Heading levels do not skip (no h1 -> h3)." },
  { id: "seo/canonical-missing", family: "seo", severity: "error", checks: "A canonical link exists." },
  { id: "seo/canonical-invalid", family: "seo", severity: "error", alsoSeverity: "warning", checks: "The canonical URL is present and absolute (empty href -> Error, relative -> Warning)." },
  { id: "seo/robots-missing", family: "seo", severity: "warning", checks: "robots.txt is reachable and looks like a robots.txt." },
  { id: "seo/sitemap-missing", family: "seo", severity: "warning", checks: "sitemap.xml is reachable and looks like a sitemap." },
  { id: "seo/img-alt-missing", family: "seo", severity: "error", checks: "Every <img> has an alt attribute." },
  { id: "seo/opengraph-missing", family: "seo", severity: "warning", checks: "og:title, og:description and og:image are all present." },
  { id: "seo/http-status", family: "seo", severity: "error", checks: "The final response status is 2xx." },
  { id: "seo/x-robots-tag", family: "seo", severity: "info", checks: "The X-Robots-Tag response header does not say noindex / nofollow." },
  { id: "seo/link-canonical-conflict", family: "seo", severity: "error", checks: "The Link: rel=canonical header agrees with the page canonical." },
  // ---- AEO / GEO family: the increment for the AI era ----
  { id: "aeo/ai-crawler-blocked", family: "aeo", severity: "error", alsoSeverity: "warning", checks: "robots.txt does not block the AI crawlers (search-citation -> Error, training -> Warning)." },
  { id: "aeo/ai-crawler-not-allowed", family: "aeo", severity: "info", checks: "The AI crawlers have an explicit User-agent group." },
  { id: "aeo/ai-crawlers-robots-missing", family: "aeo", severity: "warning", checks: "robots.txt exists at all, so crawler access can be verified." },
  { id: "aeo/llms-txt-missing", family: "aeo", severity: "info", checks: "/llms.txt exists at the site root (optional \u2014 informational)." },
  { id: "aeo/llms-txt-empty", family: "aeo", severity: "warning", checks: "/llms.txt is not empty." },
  { id: "aeo/llms-txt-title-missing", family: "aeo", severity: "info", checks: "/llms.txt has an H1 title." },
  { id: "aeo/llms-txt-summary-missing", family: "aeo", severity: "info", checks: "/llms.txt has a blockquote summary." },
  { id: "aeo/llms-txt-links-missing", family: "aeo", severity: "info", checks: "/llms.txt links to key pages." },
  { id: "aeo/llms-txt-link-format", family: "aeo", severity: "warning", checks: "Links use the `- [Title](url): description` format." },
  { id: "aeo/jsonld-missing", family: "aeo", severity: "warning", checks: "JSON-LD structured data exists." },
  { id: "aeo/jsonld-invalid", family: "aeo", severity: "error", checks: "The JSON-LD block is syntactically valid JSON." },
  { id: "aeo/jsonld-type-suboptimal", family: "aeo", severity: "info", checks: "A high-value type (FAQPage, HowTo, Article, Organization) is used." },
  { id: "aeo/content-thin", family: "aeo", severity: "warning", checks: "Enough text is server-rendered for a crawler to read." },
  { id: "aeo/question-headings-missing", family: "aeo", severity: "info", checks: "Headings are phrased as What / How / Why questions." },
  { id: "aeo/tldr-missing", family: "aeo", severity: "info", checks: "The first paragraph leads with the conclusion." }
];
var RULE_COUNT = RULES.length;
var RULE_IDS = RULES.map((r) => r.id);
function presetIncludesFamily(preset, family) {
  switch (preset) {
    case "recommended":
      return true;
    case "seo":
      return family === "seo";
    case "aeo":
      return family === "aeo";
  }
}
function rulesForPreset(preset) {
  return RULES.filter((r) => presetIncludesFamily(preset, r.family)).length;
}
function isPresent(resource) {
  if (resource === void 0)
    return false;
  if (resource.error !== void 0 && resource.error !== "")
    return false;
  return resource.body !== null;
}
function looksLikeHtml(body) {
  const head = body.replace(LEADING_WHITESPACE, "").toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html") || head.startsWith("<head") || head.startsWith("<body");
}
var LEADING_WHITESPACE = new RegExp("^[\\t\\n\\v\\f\\r\\u0020\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+");
function audit(site, opts) {
  const preset = opts?.preset ?? "recommended";
  const html = site.page.body ?? "";
  const doc = new Doc(html);
  const robots = site.resources?.robots;
  const sitemap = site.resources?.sitemap;
  const llms = site.resources?.llms;
  const findings = [];
  if (presetIncludesFamily(preset, "seo")) {
    findings.push(...run(
      doc,
      { status: site.page.status, headers: site.page.headers },
      // "Present" means the body came back **and** it is not an HTML
      // error page wearing a 200 status code.
      isPresent(robots) && !looksLikeHtml(robots.body),
      isPresent(sitemap) && !looksLikeHtml(sitemap.body)
    ));
  }
  if (presetIncludesFamily(preset, "aeo")) {
    findings.push(...run2(doc, {
      // Same presence test as the SEO rules: the body came back **and**
      // it is not an HTML error page wearing a 200 status code. The Rust
      // engine applies the same test inside `ai_crawler_rule` — if the two
      // sides judged "present" differently, they would disagree on every
      // site whose robots.txt is a 404 page.
      robotsTxt: isPresent(robots) && !looksLikeHtml(robots.body) ? robots.body : void 0,
      sitemapXml: isPresent(sitemap) ? sitemap.body : void 0,
      // Same presence test as robots and sitemap: the body came back
      // **and** it is not an HTML error page wearing a 200 status code.
      llmsTxt: isPresent(llms) && !looksLikeHtml(llms.body) ? llms.body : void 0,
      llmsFullTxt: isPresent(site.resources?.llmsFull) ? site.resources.llmsFull.body : void 0
    }));
  }
  const scored = score(findings);
  return {
    score: scored.value,
    grade: scored.grade,
    counts: countBySeverity(findings),
    findings: sortBySeverity(findings),
    rulesTotal: rulesForPreset(preset),
    rulesChecked: rulesForPreset(preset)
  };
}

// src/index.js
init_config();

// src/report.js
var BAR_WIDTH = 30;
function buildJsonReport({ version, target, preset, report, response }) {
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
      total: report.findings.length
    },
    response: {
      status: response.status,
      headers: response.headers
    },
    findings: report.findings.map((f) => ({
      rule_id: f.rule,
      rule_family: f.family,
      severity: f.severity,
      message: f.message,
      suggestion: f.fix ?? "",
      ...f.example === void 0 ? {} : { example: f.example },
      ...f.location === void 0 ? {} : { location: f.location }
    }))
  };
}
function renderTerminal(jsonReport) {
  let out = "";
  out += "AEOLint \u2014 The all-in-one linter for SEO, AEO, and GEO\n";
  out += `Target: ${jsonReport.target}
Preset: ${jsonReport.preset}
`;
  if (jsonReport.response.status !== 0) {
    out += `HTTP status: ${jsonReport.response.status}
`;
  }
  out += "\n";
  const filled = Math.min(
    Math.floor(jsonReport.score * BAR_WIDTH / 100),
    BAR_WIDTH
  );
  const bar = `${"#".repeat(filled)}${".".repeat(BAR_WIDTH - filled)}`;
  out += `Score: ${jsonReport.score}/100 (grade ${jsonReport.grade})  [${bar}]
`;
  out += `Errors: ${jsonReport.summary.errors}  Warnings: ${jsonReport.summary.warnings}  Infos: ${jsonReport.summary.infos}

`;
  if (jsonReport.findings.length === 0) {
    out += "No findings. Nice work!\n";
    return out;
  }
  for (const severity of ["error", "warning", "info"]) {
    const group = jsonReport.findings.filter((f) => f.severity === severity);
    if (group.length === 0) continue;
    const title = severity.charAt(0).toUpperCase() + severity.slice(1);
    out += `${title} (${group.length}):
`;
    out += `${"-".repeat(title.length + 4)}
`;
    for (const f of group) {
      out += `  [${f.rule_id}] ${f.message}
`;
      out += `      fix: ${f.suggestion}
`;
      if (f.example) {
        for (const line of f.example.split("\n")) {
          out += `      | ${line}
`;
        }
      }
      if (f.location) {
        out += `      at: ${f.location}
`;
      }
      out += "\n";
    }
  }
  return out;
}

// src/site.js
import { readFile as readFile2, stat as stat2 } from "node:fs/promises";
import path2 from "node:path";
var PAGE_TIMEOUT_MS = 2e4;
var RESOURCE_TIMEOUT_MS = 1e4;
var MAX_BODY_BYTES = 5 * 1024 * 1024;
var USER_AGENT = "AEOLint/0.1.0 (+https://github.com/aeolint/cli)";
var RESOURCE_PATHS = [
  ["robots", "robots.txt"],
  ["sitemap", "sitemap.xml"],
  ["llms", "llms.txt"],
  ["llmsFull", "llms-full.txt"]
];
function isUrl(target) {
  return /^https?:\/\//i.test(target);
}
function originOf(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return url;
  }
}
function collectHeaders(headers) {
  const out = {};
  if (!headers) return out;
  headers.forEach((value, name) => {
    const key = name.toLowerCase();
    const joined = Array.isArray(value) ? value.join(", ") : String(value);
    out[key] = key in out ? `${out[key]}, ${joined}` : joined;
  });
  return out;
}
async function readBody(res) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {
      });
      return Buffer.concat(chunks).toString("utf8");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString("utf8");
}
async function fetchOne(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      }
    });
    const body = await readBody(res);
    return {
      url: res.url || url,
      status: res.status,
      headers: collectHeaders(res.headers),
      body
    };
  } catch (err) {
    const reason = err && err.name === "AbortError" ? `timeout after ${timeoutMs}ms` : String(err && err.message || err);
    return {
      url,
      status: 0,
      /** @type {Record<string, string>} */
      headers: {},
      body: null,
      error: reason
    };
  } finally {
    clearTimeout(timer);
  }
}
async function loadUrl(target) {
  const page = await fetchOne(target, PAGE_TIMEOUT_MS);
  const base = originOf(target);
  const entries = await Promise.all(
    RESOURCE_PATHS.map(async ([key, file]) => {
      const fetched = await fetchOne(`${base}/${file}`, RESOURCE_TIMEOUT_MS);
      if (fetched.body === null) return [key, void 0];
      return [key, fetched];
    })
  );
  return {
    target,
    page,
    resources: Object.fromEntries(entries)
  };
}
async function readOptional(file) {
  try {
    const info = await stat2(file);
    if (!info.isFile()) return null;
    return await readFile2(file, "utf8");
  } catch {
    return null;
  }
}
async function loadPath(target) {
  const root = path2.resolve(target);
  const info = await stat2(root);
  const pageFile = info.isDirectory() ? path2.join(root, "index.html") : root;
  const html = await readFile2(pageFile, "utf8");
  const page = {
    url: `file://${pageFile}`,
    status: 200,
    /** @type {Record<string, string>} */
    headers: {},
    body: html
  };
  const dir = info.isDirectory() ? root : path2.dirname(root);
  const entries = await Promise.all(
    RESOURCE_PATHS.map(async ([key, file]) => {
      const body = await readOptional(path2.join(dir, file));
      if (body === null) return [key, void 0];
      return [
        key,
        {
          url: `file://${path2.join(dir, file)}`,
          status: 200,
          /** @type {Record<string, string>} */
          headers: {},
          body
        }
      ];
    })
  );
  return {
    target,
    page,
    resources: Object.fromEntries(entries)
  };
}
async function loadSite(target) {
  return isUrl(target) ? loadUrl(target) : loadPath(target);
}

// src/index.js
var VERSION = "0.1.0";
var PRESETS = ["recommended", "seo", "aeo", "geo"];
function canonicalPreset(name) {
  return name === "geo" ? "aeo" : name;
}
var USAGE = `AEOLint \u2014 The all-in-one linter for SEO, AEO, and GEO.

Usage:
  aeolint check <url-or-path> [options]
  aeolint init [--force]

Commands:
  check    Audit a URL or a local static build directory.
  init     Write a starter aeolint.config.json into the current directory.

Options for check:
  --preset <recommended|seo|aeo|geo>  Which rule set to run. Default: recommended.
  --json                              Emit a machine-readable JSON report.
  --config <path>                     Use a specific aeolint.config.json.
  --fail-under <score>                Exit with code 1 when the score drops below this value.

Exit codes:
  0  No errors were found (and the score met fail-under, if set).
  1  At least one Error-level finding, or the score was below fail-under.
  2  The command could not run (bad arguments, unreachable target, ...).
`;
function parseArgs(argv) {
  const opts = {
    command: null,
    target: null,
    preset: "recommended",
    json: false,
    config: null,
    failUnder: void 0,
    force: false
  };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case "--json":
        opts.json = true;
        break;
      case "--force":
        opts.force = true;
        break;
      case "--preset": {
        const value = argv[++i];
        if (value === void 0) throw new Error("--preset needs a value");
        if (!PRESETS.includes(value)) {
          throw new Error(
            `unknown preset \`${value}\` (expected: ${PRESETS.join(", ")})`
          );
        }
        opts.preset = canonicalPreset(value);
        break;
      }
      case "--config": {
        const value = argv[++i];
        if (value === void 0) throw new Error("--config needs a value");
        opts.config = value;
        break;
      }
      case "--fail-under": {
        const value = argv[++i];
        if (value === void 0) throw new Error("--fail-under needs a value");
        const score2 = Number(value);
        if (!Number.isInteger(score2) || score2 < 0 || score2 > 100) {
          throw new Error(`--fail-under needs a score between 0 and 100 (got \`${value}\`)`);
        }
        opts.failUnder = score2;
        break;
      }
      case "-h":
      case "--help":
        opts.command = "help";
        break;
      case "-V":
      case "--version":
        opts.command = "version";
        break;
      default:
        if (arg.startsWith("-") && arg !== "-") {
          throw new Error(`unknown option \`${arg}\``);
        }
        rest.push(arg);
    }
  }
  if (opts.command === "help" || opts.command === "version") return opts;
  if (rest.length === 0) {
    throw new Error("missing command (expected `check` or `init`)");
  }
  opts.command = rest[0];
  if (opts.command !== "check" && opts.command !== "init") {
    throw new Error(`unknown command \`${opts.command}\` (expected \`check\` or \`init\`)`);
  }
  if (opts.command === "check") {
    if (rest.length < 2) {
      throw new Error("`check` needs a URL or a directory");
    }
    opts.target = rest[1];
  }
  return opts;
}
function configSearchStart(target) {
  return isUrl(target) ? process.cwd() : target;
}
function applyConfig(findings, config) {
  const out = [];
  for (const f of findings) {
    if (!ruleEnabled(config, f.rule)) continue;
    const severity = severityOverride(config, f.rule);
    out.push(severity ? { ...f, severity } : f);
  }
  return out;
}
async function runCheck(opts, io = defaultIo()) {
  const loaded = await loadConfig(opts);
  const config = loaded.config;
  const site = await loadSite(opts.target);
  if (site.page.body === null) {
    throw new Error(
      `cannot fetch ${opts.target}${site.page.error ? ` (${site.page.error})` : ""}`
    );
  }
  const report = audit(site, { preset: opts.preset });
  const families = new Set(
    ["seo", "aeo"].filter(
      (family) => familyEnabled(config, family, (f) => presetIncludesFamily(opts.preset, f))
    )
  );
  const findings = applyConfig(report.findings, config).filter(
    (f) => families.has(f.family)
  );
  const scored = rescore(findings);
  const jsonReport = buildJsonReport({
    version: VERSION,
    target: opts.target,
    preset: opts.preset,
    report: { ...report, findings, score: scored.score, grade: scored.grade, counts: scored.counts },
    response: { status: site.page.status, headers: site.page.headers }
  });
  if (opts.json) {
    io.out(`${JSON.stringify(jsonReport, null, 2)}
`);
  } else {
    io.out(renderTerminal(jsonReport));
  }
  if (loaded.path) io.err(`config: ${loaded.path}
`);
  if (jsonReport.summary.errors > 0) return 1;
  const threshold = opts.failUnder ?? config.failUnder;
  if (threshold !== void 0 && jsonReport.score < threshold) return 1;
  return 0;
}
function rescore(findings) {
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  const infos = findings.filter((f) => f.severity === "info").length;
  const penalty = Math.min(errors * 8, 60) + Math.min(warnings * 3, 25) + Math.min(infos, 10);
  const value = Math.max(0, 100 - penalty);
  const grade = value >= 90 ? "A" : value >= 80 ? "B" : value >= 70 ? "C" : value >= 60 ? "D" : "F";
  return {
    score: value,
    grade,
    counts: { error: errors, warning: warnings, info: infos }
  };
}
async function loadConfig(opts) {
  if (opts.config) {
    const { readFile: readFile3 } = await import("node:fs/promises");
    const { parseConfig: parseConfig2 } = await Promise.resolve().then(() => (init_config(), config_exports));
    const raw = await readFile3(opts.config, "utf8");
    return { path: opts.config, config: parseConfig2(raw, opts.config) };
  }
  const found = await discoverConfig(configSearchStart(opts.target));
  if (found) return found;
  return {
    path: null,
    config: { rules: {}, overrides: {}, ignore: [], failUnder: void 0 }
  };
}
async function runInit(opts, io = defaultIo()) {
  const written = await writeStarterConfig(process.cwd(), opts.force);
  io.out(`Wrote ${written}
`);
  io.out("Edit it to tune rule severities, then run `aeolint check <url-or-path>`.\n");
  return 0;
}
function defaultIo() {
  return {
    out: (s) => process.stdout.write(s),
    err: (s) => process.stderr.write(s)
  };
}
async function main(argv, io = defaultIo()) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    io.err(`aeolint: ${err.message}
`);
    io.err(USAGE);
    return 2;
  }
  if (opts.command === "help") {
    io.out(USAGE);
    return 0;
  }
  if (opts.command === "version") {
    io.out(`aeolint ${VERSION}
`);
    return 0;
  }
  try {
    if (opts.command === "init") return await runInit(opts, io);
    return await runCheck(opts, io);
  } catch (err) {
    io.err(`aeolint: ${err.message}
`);
    return 2;
  }
}

// bin/aeolint.mjs
var code = await main(process.argv.slice(2));
process.exitCode = code;
