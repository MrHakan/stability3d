// Acceptance test: booklet loading conditions within the 2 % band (PLAN.md, v0.1).
// Known exceptions are listed explicitly with the reason; anything else must pass.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KNOWN, SF_PEAK_LIMIT, validate } from '../../tools/validate.mjs';

const rows = validate();

test('all 81 booklet conditions are checked', () => {
  assert.equal(rows.length, 81);
});

for (const row of rows) {
  test(`booklet condition ${row.id}: ${row.title}`, () => {
    const allowed = KNOWN[row.id]?.metrics ?? [];
    for (const [key, m] of Object.entries(row.metrics)) {
      if (m.pass) continue;
      assert.ok(allowed.includes(key), `${key} ${m.ours.toFixed(3)} vs booklet ${m.theirs.toFixed(3)} (${m.pct.toFixed(2)} %)`);
      if (key === 'sfMax') assert.ok(Math.abs(m.pct) <= SF_PEAK_LIMIT, `${key} ${m.pct.toFixed(2)} % beyond ${SF_PEAK_LIMIT} %`);
    }
    assert.ok(Math.abs(row.closure.sf) < 50, `shear closure ${row.closure.sf}`);
  });
}
