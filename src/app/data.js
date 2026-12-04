// Loads the extracted booklet data once. Paths are relative so the app works under any Pages path.

export const DATA_FILES = [
  'ship',
  'frames',
  'hydrostatics',
  'kn',
  'downflooding',
  'bonjean',
  'gm-limits',
  'tanks',
  'lightship',
  'limits',
  'conditions',
];

export async function loadData(base = './data/') {
  const entries = await Promise.all(
    DATA_FILES.map(async (name) => {
      const res = await fetch(`${base}${name}.json`);
      if (!res.ok) throw new Error(`Could not load ${name}.json (${res.status})`);
      return [name, await res.json()];
    }),
  );
  return Object.fromEntries(entries);
}
