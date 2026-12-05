// "Want to make it easier?" (habit stacking on the habit row, Dec 2026).
// Checks: sliding a habit right (mouse and touch) uncovers the button, a slide never checks the habit under it, an up-down
// drag is not a slide, a tap elsewhere closes it, the keyboard reaches it; the sheet (While / After, Return adds, three at
// most, flip, remove), one settings write per save, the line under the habit with its own check (m.stk on the day doc,
// the habit untouched), a reload, stacks saved by the first version of this feature, removing the last tie, future days.
// Run: node test/stacks.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeCloud } from './fixture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE = fs.readFileSync(path.join(ROOT, 'test/fake-runtime.js'), 'utf8');
const TODAY = '2026-10-07', YDAY = '2026-10-06', DAY2 = '2026-10-05';
const BASE = 'data/users/u_test/tracker';

function cloudFixture(edit) {
  const c = makeCloud(TODAY), cloud = {};
  if (edit) edit(c);
  cloud[BASE] = JSON.parse(JSON.stringify(c.settings));
  for (const k of Object.keys(c.days)) cloud[BASE + '/days/' + k] = c.days[k];
  for (const l of c.lifts) { const b = { ...l }; delete b.id; cloud[BASE + '/lifts/' + l.id] = b; }
  for (const cn of ['bnodes', 'bships', 'bskills']) for (const x of c.build[cn]) { const b = { ...x }; delete b.id; cloud[BASE + '/' + cn + '/' + x.id] = b; }
  return cloud;
}
function serve(dir) {
  return new Promise((res) => {
    const srv = http.createServer((req, r) => {
      const p = path.join(dir, decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '') || 'index.html');
      fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : 'text/html' }); r.end(b); });
    }).listen(0, () => res(srv));
  });
}
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };
const srv = await serve(path.join(ROOT, 'src')); const port = srv.address().port;
const b = await chromium.launch();

async function open(cloud) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', hasTouch: true });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) errs.push('console: ' + m.text()); });
  await page.addInitScript(({ src, cfg }) => {
    const d = new Date('2026-10-07T12:00:00-04:00').getTime(); const Real = Date;
    class Fake extends Real { constructor(...a) { super(...(a.length ? a : [d])); } static now() { return d; } }
    window.Date = Fake; window.__fakeCfg = cfg; (0, eval)(src);
  }, { src: FAKE, cfg: { seed: 3, cloud, script: [] } });
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  return { ctx, page, errs };
}
const writes = (page, p) => page.evaluate((x) => window.__fake.log.filter((e) => e.op === 'set' && e.path === x).map((e) => e.body), p);
const settle = (page) => page.waitForTimeout(650); // the day queue flushes after 400 ms
const row = (page, id) => page.locator(`#habits .habit[data-hid="${id}"]`);
const habitDone = (page, id) => row(page, id).locator('[data-act="toggle"]').getAttribute('aria-pressed').then((v) => v === 'true');
const shifted = async (page, id) => Math.round(await row(page, id).evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41));
const lines = (page, id) => row(page, id).locator('.hstk-li').evaluateAll((els) => els.map((e) => e.querySelector('.hstk-mode').textContent + ' ' + e.querySelector('.hstk-what').textContent + (e.classList.contains('is-done') ? ' [x]' : '')));
async function slide(page, id, dx, opts = {}) {
  const el = row(page, id); await el.scrollIntoViewIfNeeded();
  const bb = await el.boundingBox(), x = bb.x + (opts.from || 40), y = bb.y + bb.height / 2, dy = opts.dy || 0; // starts on the round check on purpose
  if (opts.touch) {
    await el.dispatchEvent('pointerdown', { pointerId: 5, pointerType: 'touch', clientX: x, clientY: y, button: 0, isPrimary: true, bubbles: true });
    for (let i = 1; i <= 8; i++) await page.evaluate(([cx, cy]) => window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 5, pointerType: 'touch', clientX: cx, clientY: cy, isPrimary: true })), [x + dx * i / 8, y + dy * i / 8]);
    await page.evaluate(([cx, cy]) => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 5, pointerType: 'touch', clientX: cx, clientY: cy, isPrimary: true })), [x + dx, y + dy]);
  } else {
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x + dx * i / 8, y + dy * i / 8);
    await page.mouse.up();
  }
  await page.waitForTimeout(420); // the snap
}
const fresh = (c) => { delete c.days[TODAY]; };

// 1) the slide, the sheet, the line and its check
let saved;
{
  const { ctx, page, errs } = await open(cloudFixture(fresh));
  ok(await page.locator('#stacks').count() === 0, 'there is no separate stacks card any more');
  ok(await row(page, 'read').locator('.hsw').count() === 1 && (await shifted(page, 'read')) === 0, 'every habit row carries the hidden button and starts closed');
  ok((await row(page, 'read').locator('.hsw').textContent()) === 'Want to make it easier?', 'button wording');
  // an up-down drag is a scroll, not a slide
  await slide(page, 'read', 20, { dy: 90 });
  ok((await shifted(page, 'read')) === 0, 'a mostly vertical drag must not open the row');
  // a short slide snaps back
  await slide(page, 'read', 40);
  ok((await shifted(page, 'read')) === 0, 'a short slide snaps back');
  // a real slide, started on the check itself: the row opens and the habit is NOT checked
  await slide(page, 'read', 150);
  ok((await shifted(page, 'read')) === 176, 'a slide to the right opens the row: ' + await shifted(page, 'read'));
  ok(!(await habitDone(page, 'read')), 'sliding must not check the habit under the finger');
  // a tap on another row closes it (and still does its own job)
  await row(page, 'meditate').locator('[data-act="toggle"]').click(); await settle(page);
  ok((await shifted(page, 'read')) === 0 && await habitDone(page, 'meditate'), 'a tap elsewhere closes the open row');
  await row(page, 'meditate').locator('[data-act="toggle"]').click(); await settle(page);
  // open again, tap the open row itself: closes, checks nothing
  await slide(page, 'read', 150);
  await row(page, 'read').locator('h3').click(); await page.waitForTimeout(350);
  ok((await shifted(page, 'read')) === 0 && !(await habitDone(page, 'read')), 'a tap on the open row closes it and does nothing else');
  // slide back left closes
  await slide(page, 'read', 150); await slide(page, 'read', -150, { from: 220 });
  ok((await shifted(page, 'read')) === 0, 'sliding back left closes it');

  // the button opens the sheet for that habit
  const before = (await writes(page, BASE)).length;
  await slide(page, 'read', 150);
  await row(page, 'read').locator('.hsw').click();
  ok(await page.locator('#stack-sheet').isVisible() && (await page.locator('#sk-sub').textContent()) === 'Read', 'the sheet opens for Read');
  ok((await shifted(page, 'read')) === 0, 'opening the sheet puts the row back');
  await page.click('#sk-form button[type="submit"]');
  ok(await page.locator('#stack-sheet').isVisible() && (await writes(page, BASE)).length === before, 'Save with nothing typed writes nothing');
  await page.fill('#sk-custom', 'Morning coffee'); await page.press('#sk-custom', 'Enter');
  ok(await page.locator('#stack-sheet').isVisible() && await page.locator('#sk-form .sk-drow').count() === 1, 'Return adds the line and keeps the sheet open');
  ok((await page.locator('#sk-form .sk-flip').textContent()) === 'While', 'While is the default');
  await page.fill('#sk-custom', 'morning coffee'); await page.click('#sk-form [data-act="sk-add"]');
  ok(await page.locator('#sk-form .sk-drow').count() === 1, 'the same thing twice is refused');
  await page.click('#sk-form [data-act="sk-mode"][data-v="after"]');
  await page.fill('#sk-custom', 'Fajr'); await page.click('#sk-form [data-act="sk-add"]');
  await page.fill('#sk-custom', 'Lunch');           // left typed: Save adds it
  await page.click('#sk-form button[type="submit"]'); await page.waitForTimeout(300);
  ok(!(await page.locator('#stack-sheet').isVisible()), 'Save closes the sheet');
  let w = await writes(page, BASE);
  ok(w.length === before + 1, 'Save writes settings once, wrote ' + (w.length - before));
  saved = w.at(-1).stacks;
  ok(Array.isArray(saved) && saved.length === 1 && saved[0].nodes.length === 4, 'saved: ' + JSON.stringify(saved));
  const ns = saved ? saved[0].nodes : [];
  ok(ns[0].t === 'habit' && ns[0].ref === 'read' && ns[0].mode === null && ns[1].label === 'Morning coffee' && ns[1].mode === 'while' && ns[2].label === 'Fajr' && ns[2].mode === 'after' && ns[3].label === 'Lunch' && ns[3].mode === 'after' && ns.slice(1).every((n) => n.t === 'act' && n.since === TODAY), 'node shapes: ' + JSON.stringify(ns));
  ok(JSON.stringify(await lines(page, 'read')) === JSON.stringify(['While Morning coffee', 'After Fajr', 'After Lunch']), 'lines under Read: ' + (await lines(page, 'read')).join(' | '));
  ok(await row(page, 'meditate').locator('.hstk-li').count() === 0, 'other habits have no lines');

  // a line's check: its own mark on the day doc, the habit untouched, no XP
  const xp = await page.locator('#day .xp-big').textContent();
  await row(page, 'read').locator('.hstk-li').nth(0).click(); await settle(page);
  let dw = await writes(page, BASE + '/days/' + TODAY);
  ok(dw.length && dw.at(-1).m && dw.at(-1).m.stk && dw.at(-1).m.stk[ns[1].id] > 0, 'the check lands in m.stk: ' + JSON.stringify(dw.at(-1)));
  ok((await lines(page, 'read'))[0] === 'While Morning coffee [x]' && !(await habitDone(page, 'read')), 'the line is checked, the habit is not');
  ok((await page.locator('#day .xp-big').textContent()) === xp, 'a line pays no XP');
  await row(page, 'read').locator('[data-act="toggle"]').click(); await settle(page);
  ok(await habitDone(page, 'read') && (await lines(page, 'read'))[0].endsWith('[x]'), 'checking the habit leaves the line alone');
  await row(page, 'read').locator('[data-act="toggle"]').click(); await settle(page);
  await row(page, 'read').locator('.hstk-li').nth(0).click(); await settle(page);
  const last = await page.evaluate((x) => window.__fake.log.filter((e) => e.path === x).at(-1), BASE + '/days/' + TODAY);
  ok(last && (last.op === 'delete' || !(last.body && last.body.m && last.body.m.stk)), 'unchecking leaves no m.stk behind: ' + JSON.stringify(last));

  // three is the limit; flip and remove in the sheet
  await slide(page, 'read', 150, { touch: true });
  ok((await shifted(page, 'read')) === 176, 'a touch slide opens the row too: ' + await shifted(page, 'read'));
  await row(page, 'read').locator('.hsw').click();
  ok(await page.locator('#sk-form .sk-drow').count() === 3 && await page.locator('#sk-custom').count() === 0, 'at three the add field is gone');
  await page.locator('#sk-form .sk-drow').nth(0).locator('.sk-flip').click();
  await page.locator('#sk-form .sk-drow').nth(2).locator('.sk-x').click();
  await page.click('#sk-form button[type="submit"]'); await page.waitForTimeout(300);
  w = await writes(page, BASE); saved = w.at(-1).stacks;
  ok(saved[0].nodes.length === 3 && saved[0].nodes[1].mode === 'after' && saved[0].nodes[1].id === ns[1].id && saved[0].id, 'flip + remove saved: ' + JSON.stringify(saved[0].nodes));
  ok(JSON.stringify(await lines(page, 'read')) === JSON.stringify(['After Morning coffee', 'After Fajr']), 'lines after the edit: ' + (await lines(page, 'read')).join(' | '));

  // keyboard: Tab to the hidden button slides the row; Enter opens the sheet
  await row(page, 'read').locator('.hsw').focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); await page.waitForTimeout(400);
  ok((await shifted(page, 'read')) === 176, 'keyboard focus on the button slides the row open: ' + await shifted(page, 'read'));
  await page.keyboard.press('Enter');
  ok(await page.locator('#stack-sheet').isVisible(), 'Enter on the button opens the sheet');
  await page.keyboard.press('Escape');

  // a future day: no button, no lines
  await page.click('[data-act="month-open"]'); await page.click('[data-act="mv-day"][data-d="2026-10-09"]').catch(() => fails.push('could not open a future day'));
  ok(await page.locator('#habits .hsw').count() === 0 && await page.locator('#habits .hstk-li').count() === 0, 'future days have no slide and no lines');
  await page.click('[data-act="go-today"]');
  ok(!errs.length, 'page errors: ' + errs.join(' | '));
  await ctx.close();
}

// 2) a reload keeps them; stacks saved by the first version (anchor habit + typed action) show as lines; the last tie removed deletes the field
{
  const { ctx, page, errs } = await open(cloudFixture((c) => {
    fresh(c);
    c.settings.stacks = [
      { createdAt: 1, id: 'skA', name: 'Read stack', since: YDAY, nodes: [{ id: 'nA0', mode: null, ref: 'read', since: YDAY, t: 'habit' }, { id: 'nA1', label: 'Shower', mode: 'while', since: YDAY, t: 'act' }] },
      { createdAt: 2, id: 'skB', name: '', since: TODAY, nodes: [{ id: 'nB0', mode: null, ref: 'meditate', since: TODAY, t: 'habit' }, { id: 'nB1', label: 'Driving anywhere, keep it on finger', mode: 'while', since: TODAY, t: 'act' }] }];
    c.days[YDAY] = c.days[YDAY] || { date: YDAY, done: {}, extras: {} }; c.days[YDAY].m = Object.assign({}, c.days[YDAY].m, { stk: { nA1: 1 } });
  }));
  ok(JSON.stringify(await lines(page, 'read')) === JSON.stringify(['While Shower']), 'first-version stack shows under its habit: ' + (await lines(page, 'read')).join(' | '));
  ok(JSON.stringify(await lines(page, 'meditate')) === JSON.stringify(['While Driving anywhere, keep it on finger']), 'second one too: ' + (await lines(page, 'meditate')).join(' | '));
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'a long line must not widen the page');
  // yesterday shows yesterday's check; a tie added today is not on yesterday
  await page.click(`#week .wday[data-d="${YDAY}"]`).catch(() => {}); await page.click(`[data-act="mv-day"][data-d="${YDAY}"]`).catch(() => {}); await page.waitForTimeout(200);
  ok(JSON.stringify(await lines(page, 'read')) === JSON.stringify(['While Shower [x]']) && (await lines(page, 'meditate')).length === 0, 'a past day shows its own state: ' + (await lines(page, 'read')).join('|') + ' / ' + (await lines(page, 'meditate')).join('|'));
  await page.click('[data-act="go-today"]');
  const before = (await writes(page, BASE)).length;
  for (const id of ['read', 'meditate']) {
    await slide(page, id, 150); await row(page, id).locator('.hsw').click();
    await page.locator('#sk-form .sk-x').click();
    await page.click('#sk-form button[type="submit"]'); await page.waitForTimeout(300);
  }
  const w = await writes(page, BASE);
  ok(w.length === before + 2 && w.at(-2).stacks.length === 1 && w.at(-2).stacks[0].id === 'skB' && w.at(-1).stacks === undefined, 'removing the last tie drops the stack, then the field: ' + JSON.stringify(w.slice(-2).map((x) => x.stacks)));
  ok(await page.locator('#habits .hstk-li').count() === 0, 'no lines left');
  ok(!errs.length, 'page errors: ' + errs.join(' | '));
  await ctx.close();
}

await b.close(); srv.close();
if (fails.length) { console.log('stacks: FAIL\n - ' + fails.join('\n - ')); process.exit(1); }
console.log('stacks: ok (slide by mouse, touch and keyboard, no stray checks, sheet, three at most, line checks, reload, first-version stacks, remove, future days)');
