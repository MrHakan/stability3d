// Browser flows (Playwright): start-up, editing, waves, charts, Learn, Quiz, help dialogs, offline.
// Usage: npm run test:browser   (BROWSER_EXECUTABLE_PATH may point at a local Chromium)

import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { serve } from '../tools/serve.mjs';

const OUT = 'test-results';
mkdirSync(OUT, { recursive: true });
const server = await serve(0);
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({
  executablePath: process.env.BROWSER_EXECUTABLE_PATH || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

let failures = 0;
const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(`ok   ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`FAIL ${name}\n     ${err.message.split('\n')[0]}`);
  }
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});
const app = () => page.evaluate(() => {
  const s = window.__stability3d;
  return s && {
    disp: s.result.float.displacement,
    trim: s.result.float.trim,
    gom: s.result.stability.gom,
    list: s.result.list,
    wave: s.result.wave && { mode: s.result.wave.mode, cons: s.result.wave.conservation },
    preset: s.state.presetId,
    midBm: s.result.strength.points.find((p) => p.frame === 68).bm,
  };
});

await step('loads without errors and shows the default condition', async () => {
  await page.goto(base);
  await page.waitForFunction(() => window.__stability3d?.result, null, { timeout: 30000 });
  const s = await app();
  assert(s.preset === 'typical-04', `default preset ${s.preset}`);
  assert(Math.abs(s.disp - 78954) < 5, `displacement ${s.disp}`);
  assert(await page.locator('#summary .stat').count() >= 10, 'summary card rendered');
  assert(await page.locator('#criteria tbody tr').count() === 7, 'IMO criteria rows');
  assert(await page.locator('#tank-plan .plan-tank').count() >= 28, 'tank plan has cargo and ballast tanks');
  assert(!(await page.locator('#boot').count()), 'boot screen removed');
  await page.screenshot({ path: `${OUT}/01-default.png` });
});

await step('3D scene renders', async () => {
  await page.waitForFunction(() => window.__stability3d?.scene, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const fps = await page.evaluate(() => Number(document.querySelector('#scene').dataset.fps || 0));
  assert(fps > 0, 'render loop running');
  results.push(`     fps (software renderer) ${fps.toFixed(1)}`);
});

await step('preset menu loads the full-load condition', async () => {
  await page.selectOption('#preset-select', 'typical-13');
  await page.waitForTimeout(300);
  const s = await app();
  assert(Math.abs(s.disp - 170588.5) < 20, `displacement ${s.disp}`);
  assert(s.midBm < 0, 'full load sags in still water');
  assert(await page.locator('#booklet-compare details').count() === 1, 'booklet comparison shown for an unchanged preset');
});

await step('editing a tank changes the result and hides the booklet comparison', async () => {
  const before = await app();
  const slider = page.locator('#fill-no-1-c-o-t-p');
  await slider.fill('20');
  await slider.dispatchEvent('input');
  await page.waitForTimeout(300);
  const after = await app();
  assert(after.disp < before.disp - 5000, `displacement ${before.disp} → ${after.disp}`);
  assert(after.trim < before.trim, 'emptying a forward tank trims by the stern');
  assert(await page.locator('#booklet-compare details').count() === 0, 'comparison hidden after editing');
});

await step('cargo tanks stop at 98 %, ballast tanks can be pressed full', async () => {
  assert((await page.locator('#fill-no-2-c-o-t-p').getAttribute('max')) === '98', 'cargo slider max');
  assert((await page.locator('#fill-no-2-w-b-t-p').getAttribute('max')) === '100', 'ballast slider max');
  const chips = await page.locator('.tank-group[data-group="cargo"] .group-all .chip').allTextContents();
  assert(!chips.includes('100 %') && chips.includes('98 %'), `cargo chips: ${chips.join(', ')}`);
  const slider = page.locator('#fill-no-2-c-o-t-p');
  await slider.focus();
  await page.keyboard.press('End');
  await page.waitForFunction(() => /^98(\.0)? %$/.test(document.querySelector('#fill-no-2-c-o-t-p-out')?.textContent.trim()), null, { timeout: 5000 });
});

await step('clicking a tank on the plan selects its row', async () => {
  await page.locator('#tank-plan [data-id="no-3-w-b-t-s"]').click();
  await page.waitForTimeout(200);
  assert(await page.locator('.tank-row.selected[data-id="no-3-w-b-t-s"]').count() === 1, 'row selected');
});

await step('wave crest and trough balance keep W and LCG', async () => {
  // Wait for the recompute rather than a fixed delay: slow CI renderers can take longer than a frame.
  const waveIs = (mode) => page.waitForFunction((m) => (window.__stability3d?.result?.wave?.mode ?? 'still') === m, mode, { timeout: 15000 });
  await page.click('[data-wave="hog"]');
  await waveIs('hog');
  let s = await app();
  assert(s.wave?.mode === 'hog', 'hog mode');
  assert(Math.abs(s.wave.cons.displacement) < 0.1 && Math.abs(s.wave.cons.lcg) < 0.1, 'conservation');
  await page.click('[data-wave="sag"]');
  await waveIs('sag');
  s = await app();
  assert(s.wave?.mode === 'sag', 'sag mode');
  await page.screenshot({ path: `${OUT}/02-sag.png` });
  await page.click('[data-wave="still"]');
  await waveIs('still');
});

await step('loading mistakes teach hogging, sagging and list', async () => {
  await page.click('#scenario-chips .chip:has-text("Cargo amidships only")');
  await page.waitForTimeout(300);
  assert((await app()).midBm < 0, 'sagging');
  await page.click('#scenario-chips .chip:has-text("Ends only")');
  await page.waitForTimeout(300);
  assert((await app()).midBm > 0, 'hogging');
  await page.click('#scenario-chips .chip:has-text("One side only")');
  await page.waitForTimeout(300);
  assert(Math.abs((await app()).list) > 2, 'list');
  assert(await page.locator('#sentences li').count() >= 3, 'status sentences');
});

await step('chart tabs and the check-point table', async () => {
  for (const c of ['loads', 'gz', 'points', 'strength']) {
    await page.click(`[data-chart="${c}"]`);
    await page.waitForTimeout(150);
  }
  await page.click('[data-chart="points"]');
  assert(await page.locator('#points-table tbody tr').count() === 15, '15 check frames');
  await page.click('[data-limits="port"]');
  assert(await page.locator('#points-table caption:has-text("harbour")').count() === 1, 'harbour limits');
  // A wave case is judged at sea: the harbour radio is disabled and unchecked, and comes back in still water.
  const waveIs = (mode) => page.waitForFunction((m) => (window.__stability3d?.result?.wave?.mode ?? 'still') === m, mode, { timeout: 15000 });
  await waveIs('still');
  await page.click('[data-wave="sag"]');
  await waveIs('sag');
  const lim = () => page.evaluate(() => [...document.querySelectorAll('[data-limits]')].map((b) => `${b.dataset.limits}:${b.getAttribute('aria-checked')}:${b.disabled}`).join(' '));
  assert((await lim()) === 'sea:true:false port:false:true', `limits in wave mode: ${await lim()}`);
  assert(await page.locator('#wave-height').isEnabled(), 'wave sliders enabled on a wave');
  await page.click('[data-wave="still"]');
  await waveIs('still');
  assert((await lim()) === 'sea:false:false port:true:false', `limits back in still water: ${await lim()}`);
  assert(await page.locator('#wave-height').isDisabled(), 'wave sliders disabled in still water');
  await page.click('[data-limits="sea"]');
  await page.click('[data-chart="strength"]');
});

await step('help dialog opens and links to Learn', async () => {
  await page.click('.panel-results .help-btn[data-help="stability"]');
  assert(await page.locator('#help-dialog[open]').count() === 1, 'dialog open');
  assert((await page.locator('#help-body').innerText()).includes('0.055'), 'IMO criteria text');
  await page.click('#help-open-learn');
  // Wait for the view switch instead of a fixed pause (a 200 ms sleep was flaky on CI runners).
  await page.waitForSelector('#view-learn:not([hidden])', { timeout: 5000 });
  assert(await page.locator('#view-learn:not([hidden])').count() === 1, 'Learn view shown');
  assert(await page.locator('#view-sim[hidden]').count() === 1, 'simulator hidden');
});

await step('quiz asks, answers and loads the case', async () => {
  await page.click('#tab-quiz');
  await page.waitForSelector('.quiz-option');
  await page.locator('.quiz-option').first().click();
  assert(await page.locator('.quiz-explain').count() === 1, 'explanation shown');
  assert((await page.locator('.quiz-score').innerText()).endsWith('/ 1'), 'score counted');
  await page.click('[data-act="try"]');
  await page.waitForTimeout(300);
  assert(await page.locator('#view-sim:not([hidden])').count() === 1, 'back in the simulator');
  assert((await app()).preset === 'quiz', 'quiz condition loaded');
});

await step('tools: draft survey reads the simulated marks back', async () => {
  await page.click('#tab-sim');
  await page.selectOption('#preset-select', 'typical-13');
  await page.waitForFunction(() => window.__stability3d?.state?.presetId === 'typical-13', null, { timeout: 10000 });
  await page.waitForTimeout(150);
  await page.click('#tab-tools');
  assert(await page.locator('#view-tools:not([hidden])').count() === 1, 'Tools view shown');
  await page.click('#sv-from-sim');
  const text = await page.locator('#sv-out').innerText();
  const disp = await page.evaluate(() => window.__stability3d.result.float.displacement);
  const m = text.match(/Displacement, trimmed tables\s*([\d,.]+)/);
  assert(m, 'trimmed-table displacement shown');
  assert(Math.abs(Number(m[1].replace(/,/g, '')) - disp) < disp * 0.001, `survey ${m[1]} vs ${disp}`);
  await page.click('#sv-example');
  // Booklet reference 1 prints 41,198.6 t; the trimmed tables give 41,203 t from the rounded readings.
  assert(/Displacement, trimmed tables\s*41,(19|20)\d\.\d/.test(await page.locator('#sv-out').innerText()), 'booklet example ≈ 41,200 t');
});

await step('tools: ullage loads a tank and stops at 98 %', async () => {
  await page.click('#tool-tab-ullage');
  await page.selectOption('#ul-tank', 'no-3-c-o-t-p');
  await page.fill('#ul-ullage', '0.1');
  await page.locator('#ul-ullage').dispatchEvent('input');
  assert((await page.locator('#ul-out').innerText()).includes('filling limit'), 'over-limit warning');
  await page.click('#ul-apply');
  await page.waitForFunction(() => {
    const s = window.__stability3d;
    const t = s.model.tankById.get('no-3-c-o-t-p');
    return Math.abs(s.state.tanks['no-3-c-o-t-p'].volume / t.capacity - 0.98) < 1e-9;
  }, null, { timeout: 5000 });
  assert((await page.locator('#ul-applied').innerText()).includes('capped at 98 %'), 'capped message');
  await page.fill('#ul-ullage', '');
  await page.locator('#ul-ullage').dispatchEvent('input');
  assert(await page.locator('#ul-apply').isDisabled(), 'a blank ullage is not read as zero');
  await page.fill('#ul-ullage', '2');
  await page.locator('#ul-ullage').dispatchEvent('input');
});

await step('tools: sequence example and weather criterion render', async () => {
  await page.click('#tool-tab-sequence');
  await page.click('#sq-example');
  assert(await page.locator('.seq-table tbody tr').count() === 1 + 2 * 4, 'three steps with three stages between each');
  assert((await page.locator('.seq-verdict').innerText()).includes('Sequence OK'), 'sequence verdict');
  await page.click('#tool-tab-weather');
  await page.waitForSelector('#wx-out table');
  assert((await page.locator('#wx-out').innerText()).includes('Area b'), 'weather table');
  await page.screenshot({ path: `${OUT}/04-tools-weather.png`, fullPage: false });
});

await step('save, open and share a condition', async () => {
  await page.click('#tab-sim');
  await page.selectOption('#preset-select', 'typical-20');
  await page.waitForFunction(() => window.__stability3d?.state?.presetId === 'typical-20', null, { timeout: 10000 });
  await page.waitForTimeout(150);
  const disp = await page.evaluate(() => window.__stability3d.result.float.displacement);
  await page.click('#save-btn');
  await page.fill('#save-name', 'Browser test');
  await page.click('#save-confirm');
  assert(await page.locator('.saved-item').filter({ hasText: 'Browser test' }).count() === 1, 'saved in the list');
  await page.click('#save-dialog .icon-btn');
  await page.click('#empty-btn');
  await page.waitForFunction((d) => Math.abs(window.__stability3d.result.float.displacement - d) > 1000, disp, { timeout: 5000 });
  await page.click('#save-btn');
  await page.locator('.saved-item').filter({ hasText: 'Browser test' }).locator('[data-act="open"]').click();
  await page.waitForFunction((d) => Math.abs(window.__stability3d.result.float.displacement - d) < 0.01, disp, { timeout: 5000 });
  const code = await page.evaluate(async () => {
    const { encodeShare, snapshot } = await import('./src/app/persist.js');
    const s = window.__stability3d;
    return encodeShare(s.model, snapshot(s.state, 'Shared'));
  });
  const p2 = await context.newPage();
  await p2.goto(`${base}?c=${code}`);
  await p2.waitForFunction(() => window.__stability3d?.result, null, { timeout: 30000 });
  await p2.waitForTimeout(200);
  const d2 = await p2.evaluate(() => window.__stability3d.result.float.displacement);
  assert(Math.abs(d2 - disp) < disp * 0.0005, `shared ${d2} vs ${disp}`);
  assert((await p2.locator('#file-status').innerText()).includes('Shared'), 'status names the shared condition');
  await p2.goto(`${base}?c=%25%25bad`);
  await p2.waitForFunction(() => window.__stability3d?.result, null, { timeout: 30000 });
  assert((await p2.locator('#file-status').innerText()).includes('Damaged share link'), 'damaged link reported');
  await p2.close();
});

await step('load line check, typed fill, density message and reload after editing a shared condition', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await p.bringToFront(); // results are recomputed on animation frames, which a background page does not get
  await p.goto(`${base}?condition=typical-39`);
  await p.waitForFunction(() => window.__stability3d?.result, null, { timeout: 30000 });
  const ll = p.locator('.load-line-check');
  assert((await ll.locator('.pill').innerText()) === 'Pass', 'typical-39 passes the load line');
  const note = await ll.locator('.ll-note').innerText();
  assert(note.includes('rounding allowance of 5 mm and 1 t') && note.includes('not a rule figure'), `allowance named: ${note}`);
  // Typed fill: the slider follows to 0.1 %, and the address no longer names the booklet condition.
  const row = p.locator('.tank-row').first();
  await row.locator('.tank-pct input').fill('75.3');
  await row.locator('.tank-pct input').press('Enter');
  await p.waitForFunction(() => !new URL(location.href).searchParams.has('condition'), null, { timeout: 5000 });
  // The result is recomputed on the next animation frame, which can be slow beside other pages.
  await p.waitForFunction(() => window.__stability3d.result.float.displacement < 181000, null, { timeout: 15000 });
  assert((await row.locator('.tank-slider').inputValue()) === '75.3', `slider ${await row.locator('.tank-slider').inputValue()}`);
  // A density out of range is put back, with a message and without marking the field invalid.
  const sg = row.locator('.tank-sg input');
  const sg0 = await sg.inputValue();
  await sg.fill('2.5');
  await sg.press('Enter');
  await sg.blur();
  assert((await row.locator('[data-msg]').innerText()).length > 0, 'density message shown');
  assert((await sg.inputValue()) === sg0, 'density put back');
  assert((await sg.getAttribute('aria-invalid')) === null, 'not marked invalid once put back');
  // A blank fill clears the message.
  await row.locator('.tank-pct input').fill('');
  await row.locator('.tank-pct input').dispatchEvent('change');
  assert((await row.locator('[data-msg]').innerText()) === '', 'blank fill clears the message');
  const edited = await p.evaluate(() => window.__stability3d.result.float.displacement);
  assert(edited < 181000, `the typed fill took effect: ${edited}`);
  await p.reload();
  await p.waitForFunction((e) => Math.abs(window.__stability3d?.result?.float.displacement - e) < 0.5, edited, { timeout: 30000 })
    .catch(() => assert(false, 'reload restores the edit'));
  assert((await p.locator('#file-status').innerText()).includes('Restored'), 'status says restored');
  await p.close();
  await ctx.close();
  await page.bringToFront();
});

await step('the address follows the loading: an edit on a share link, Reset and a menu pick', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await p.bringToFront();
  const disp = () => p.evaluate(() => window.__stability3d.result.float.displacement);
  // The result is recomputed on an animation frame, which can be slow beside other pages: wait for it.
  const settle = (pred, arg, msg) => p.waitForFunction(pred, arg, { timeout: 30000 }).catch(() => assert(false, msg));
  const ready = () => settle(() => window.__stability3d?.result, null, 'page ready');
  // A share link, edited, then reloaded: the edit comes back.
  await p.goto(`${base}?condition=typical-13`);
  await ready();
  const booklet = await disp();
  const code = await p.evaluate(async () => {
    const { encodeShare, snapshot } = await import('./src/app/persist.js');
    const s = window.__stability3d;
    return encodeShare(s.model, snapshot(s.state, 'Shared'));
  });
  await p.goto(`${base}?mode=sim&c=${code}`);
  await ready();
  assert(new URL(p.url()).searchParams.has('c'), 'an unedited share link keeps its address');
  const pct = p.locator('.tank-row').first().locator('.tank-pct input');
  await pct.fill('40');
  await pct.press('Enter');
  await p.waitForFunction(() => !new URL(location.href).searchParams.has('c'), null, { timeout: 5000 });
  assert(new URL(p.url()).searchParams.get('mode') === 'sim', 'other parameters kept');
  await settle((b) => Math.abs(window.__stability3d.result.float.displacement - b) > 1000, booklet, 'the edit took effect');
  const edited = await disp();
  await p.reload();
  await settle((e) => Math.abs(window.__stability3d?.result?.float.displacement - e) < 0.5, edited, 'reload restores the edit made on a share link');
  // On a page opened as ?condition=, an edit and then Reset write the booklet condition back to the
  // address, so a reload shows it.
  await p.goto(`${base}?condition=typical-13`);
  await ready();
  await pct.fill('40');
  await pct.press('Enter');
  await p.waitForFunction(() => !new URL(location.href).searchParams.has('condition'), null, { timeout: 5000 });
  // A reload of the edited page still follows: Reset then writes the condition back.
  await p.reload();
  await ready();
  await p.click('#reset-btn');
  await p.waitForFunction(() => new URL(location.href).searchParams.get('condition') === 'typical-13', null, { timeout: 5000 });
  await p.reload();
  await settle((b) => Math.abs(window.__stability3d?.result?.float.displacement - b) < 0.5, booklet, 'reload after Reset shows the booklet condition');
  // A condition picked from the menu replaces the one named in the address.
  await p.selectOption('#preset-select', 'typical-39');
  await p.waitForFunction(() => new URL(location.href).searchParams.get('condition') === 'typical-39', null, { timeout: 5000 });
  await p.close();
  await ctx.close();
  await page.bringToFront();
});

await step('print report is filled before printing', async () => {
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  const html = await page.locator('#print-report').innerHTML();
  assert(html.includes('Intact stability') && html.includes('Longitudinal strength'), 'report sections');
  await page.emulateMedia({ media: 'print' });
  await page.screenshot({ path: `${OUT}/05-print.png`, fullPage: true });
  await page.emulateMedia({ media: 'screen' });
});

await step('works offline after the first visit', async () => {
  await page.goto(base);
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready, null, { timeout: 15000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.__stability3d?.result, null, { timeout: 30000 });
  assert(Math.abs((await app()).disp - 78954) < 5, 'offline result');
  await context.setOffline(false);
});

await step('narrow screen layout has no horizontal overflow', async () => {
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await phone.goto(base);
  await phone.waitForFunction(() => window.__stability3d?.result, null, { timeout: 30000 });
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const order = () => [...document.querySelectorAll('#view-sim > *')].map((e) => e.classList[e.classList.length - 1]).join(' ');
  const phoneOrder = await phone.evaluate(order);
  assert(phoneOrder.startsWith('stage panel-loading'), `phone DOM order: ${phoneOrder}`);
  assert((await page.evaluate(order)).startsWith('panel-loading stage'), 'desktop DOM order');
  await phone.screenshot({ path: `${OUT}/03-phone.png`, fullPage: false });
  await phone.close();
  assert(overflow <= 1, `horizontal overflow ${overflow}px`);
});

await step('no console errors', async () => {
  assert(errors.length === 0, errors.join(' | '));
});

await browser.close();
server.close();
console.log(results.join('\n'));
console.log(failures ? `${failures} browser check(s) failed` : 'browser: all checks passed');
process.exit(failures ? 1 : 0);
