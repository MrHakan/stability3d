// Acceptance test: booklet loading conditions within the 2 % band (PLAN.md, v0.1).
// Known exceptions are listed explicitly with the reason; anything else must pass.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KNOWN, KNOWN_VERDICTS, SF_PEAK_LIMIT, validate } from '../../tools/validate.mjs';

const rows = validate();

test('all 81 booklet conditions are checked', () => {
  assert.equal(rows.length, 81);
});

test('only the far-out-of-table condition is flagged as unbalanced', () => {
  assert.deepEqual(rows.filter((r) => r.warnings.includes('strength-balance')).map((r) => r.id), ['typical-37']);
});

for (const row of rows) {
  test(`booklet condition ${row.id}: ${row.title}`, () => {
    const allowed = KNOWN[row.id]?.metrics ?? [];
    for (const [key, m] of Object.entries(row.metrics)) {
      if (m.pass) continue;
      assert.ok(allowed.includes(key), `${key} ${m.ours.toFixed(3)} vs booklet ${m.theirs.toFixed(3)} (${m.pct.toFixed(2)} %)`);
      if (key === 'sfMax') assert.ok(Math.abs(m.pct) <= SF_PEAK_LIMIT, `${key} ${m.pct.toFixed(2)} % beyond ${SF_PEAK_LIMIT} %`);
      const ceiling = KNOWN[row.id]?.ceiling?.[key];
      if (ceiling != null) assert.ok(Math.abs(m.pct) <= ceiling, `${key} ${m.pct.toFixed(2)} % beyond its ${ceiling} % ceiling`);
    }
    assert.ok(Math.abs(row.closure.sf) < 50, `shear closure ${row.closure.sf}`);
    for (const v of row.verdicts) {
      if (v.agree) continue;
      assert.ok(KNOWN_VERDICTS[row.id]?.criteria.includes(v.id), `IMO verdict ${v.id} differs: ${v.ours.toFixed(3)} vs booklet ${v.theirs.toFixed(3)}`);
    }
    // Buoyancy must balance LCG before the end correction, except where the condition is flagged.
    if (!row.warnings.includes('strength-balance')) assert.ok(Math.abs(row.balance.lcbError) <= 0.1, `LCB − LCG ${row.balance.lcbError}`);
  });
}
