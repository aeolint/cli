#!/usr/bin/env node
/**
 * The `aeolint` command.
 *
 * A thin shell around `src/index.js` — it only maps the process exit code.
 */

import { main } from '../src/index.js';

const code = await main(process.argv.slice(2));
process.exitCode = code;
