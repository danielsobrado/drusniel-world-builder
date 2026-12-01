import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// `If(c, () => x.assign(y))` returns the assign node: three emits it as a
// commented-out `return`, so the statement never runs, and warns on every build.
const EXPRESSION_BODY = /\b(?:If|ElseIf|Else)\((?:[^;]*?,\s*)?\(\)\s*=>\s*(?!\{)[\w.]+\.assign\(/;

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* sources(file);
    else if (entry.name.endsWith('.js')) yield file;
  }
}

test('TSL If/Else callbacks that assign use a block body', () => {
  const offenders = [];
  for (const file of sources('src')) {
    readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
      if (EXPRESSION_BODY.test(line)) offenders.push(`${file}:${index + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});
