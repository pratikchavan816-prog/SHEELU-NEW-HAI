import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const I18N = fs.readFileSync(path.join(ROOT, 'src/i18n.jsx'), 'utf8');

function sourceFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) sourceFiles(full, acc);
    else if (/\.(jsx?|mjs)$/.test(entry)) acc.push(full);
  }
  return acc;
}

test('every translation key used by the UI exists in English and Hindi', () => {
  const used = new Set();
  for (const file of sourceFiles(path.join(ROOT, 'src'))) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/\bt\(\s*'([a-zA-Z0-9._-]+)'/g)) used.add(match[1]);
    // Dynamic status labels: t(`status.${...}`)
    if (source.includes('t(`status.')) {
      for (const status of ['pending', 'confirmed', 'cancelled']) used.add(`status.${status}`);
    }
  }

  assert.ok(used.size > 50, 'expected the UI to reference many translation keys');

  const missing = [];
  for (const key of used) {
    const pattern = new RegExp(`'${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}':`, 'g');
    const occurrences = (I18N.match(pattern) || []).length;
    if (occurrences < 2) missing.push(`${key} (found ${occurrences})`);
  }

  assert.deepEqual(missing, [], `translation keys missing from a language: ${missing.join(', ')}`);
});
