// Loads data/*.json for node tests and tools.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../data/', import.meta.url);
export const DATA_FILES = ['ship', 'frames', 'hydrostatics', 'kn', 'downflooding', 'bonjean', 'gm-limits', 'tanks', 'lightship', 'limits'];

export function loadData() {
  const data = {};
  for (const name of DATA_FILES) data[name] = JSON.parse(readFileSync(fileURLToPath(new URL(`${name}.json`, root)), 'utf8'));
  return data;
}

export function loadConditions() {
  return JSON.parse(readFileSync(fileURLToPath(new URL('conditions.json', root)), 'utf8')).conditions;
}
