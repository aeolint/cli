/**
 * The link checker and the two new options.
 *
 * The checker goes out to the network, so the tests here do not touch the
 * network either: they cover the decisions the checker makes *before* it
 * fetches anything — which URLs it refuses, and which it would fetch.
 *
 * The Rust CLI has the mirror-image test in
 * `aeolint/aeolint/crates/aeolint/tests/llms.rs`.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseArgs } from '../src/index.js';
import {
  checkLlmsLinks,
  isFetchableHost,
  isFetchableUrl,
  isIpLiteral,
  LINK_CHECK_CONCURRENCY,
  LINK_TIMEOUT_MS,
  UNREACHABLE_STATUS,
} from '../src/links.js';

test('parseArgs: reads --query', () => {
  const opts = parseArgs(['check', 'https://example.com', '--query', 'how to check llms.txt']);
  assert.equal(opts.query, 'how to check llms.txt');
});

test('parseArgs: --query without a value is an error', () => {
  assert.throws(() => parseArgs(['check', 'https://example.com', '--query']), /--query needs a value/);
});

test('parseArgs: --query is absent unless asked for', () => {
  assert.equal(parseArgs(['check', 'https://example.com']).query, undefined);
});

test('parseArgs: reads --check-links', () => {
  const opts = parseArgs(['check', 'https://example.com', '--check-links']);
  assert.equal(opts.checkLinks, true);
});

test('parseArgs: the links are not checked unless asked for', () => {
  assert.equal(parseArgs(['check', 'https://example.com']).checkLinks, false);
});

test('an IP literal host is recognised in every disguise', () => {
  for (const host of [
    '127.0.0.1',
    '169.254.169.254',
    '10.0.0.1',
    '192.168.1.1',
    '2130706433', // decimal
    '0x7f.1', // hex
    '0177.0.0.1', // octal
    '127.1', // shortened
    '::1',
    '[::1]',
  ]) {
    assert.ok(isIpLiteral(host), `${host} should be an IP literal`);
  }
  for (const host of ['example.com', 'www.example.com', 'sub.example.co.uk']) {
    assert.ok(!isIpLiteral(host), `${host} should not be an IP literal`);
  }
});

test('an IP literal host is never fetched', () => {
  // The whole class is refused: the address itself is the problem, and we
  // cannot tell whether it is public without resolving it.
  for (const host of [
    '127.0.0.1',
    '169.254.169.254',
    '10.0.0.1',
    '192.168.1.1',
    '172.16.0.1',
    '::1',
  ]) {
    assert.ok(!isFetchableHost(host), `${host} must not be fetched`);
  }
});

test('an internal hostname is never fetched', () => {
  for (const host of [
    'metadata.google.internal',
    'metadata.goog',
    'instance-data',
    'metadata.azure.com',
    'printer.local',
    'db.internal',
    'thing.localhost',
  ]) {
    assert.ok(!isFetchableHost(host), `${host} must not be fetched`);
  }
});

test('an ordinary domain is fetched', () => {
  for (const host of ['example.com', 'www.example.com', 'docs.example.com']) {
    assert.ok(isFetchableHost(host), `${host} should be fetchable`);
  }
});

test('a URL with the wrong scheme is not fetched', () => {
  assert.ok(!isFetchableUrl('file:///etc/passwd'));
  assert.ok(!isFetchableUrl('javascript:alert(1)'));
  assert.ok(!isFetchableUrl('data:text/html,<h1>x</h1>'));
  assert.ok(!isFetchableUrl('not a url at all'));
});

test('a URL with credentials is not fetched', () => {
  // `http://ok.example.com@evil.example/` — the user sees one host and the
  // request goes to another.
  assert.ok(!isFetchableUrl('http://ok.example.com@evil.example/'));
});

test('an ordinary URL is fetched', () => {
  assert.ok(isFetchableUrl('https://example.com/page'));
  assert.ok(isFetchableUrl('http://example.com/page'));
  assert.ok(isFetchableUrl('https://example.com:8443/page'));
});

test('the concurrency and the timeout are the agreed ones', () => {
  assert.equal(LINK_CHECK_CONCURRENCY, 5);
  assert.equal(LINK_TIMEOUT_MS, 10_000);
});

test('a refused link is reported as unreachable, without a request', async () => {
  // The point of this test is that no request is made at all: the check
  // refuses the address before it reaches the network.
  const statuses = await checkLlmsLinks(
    '- [Loopback](http://127.0.0.1:9/): nope.\n- [Metadata](http://169.254.169.254/): nope.\n',
  );
  assert.deepEqual(statuses, {
    'http://127.0.0.1:9/': UNREACHABLE_STATUS,
    'http://169.254.169.254/': UNREACHABLE_STATUS,
  });
});

test('an llms.txt without links needs no checking', async () => {
  assert.deepEqual(await checkLlmsLinks('# Example\n\n> Just a summary.\n'), {});
});
