// Habit stacks (Dec 2026): the Today card and the builder sheet.
// Checks: the empty state, building a chain (habit anchor + typed action, While and After), one settings write per save,
// check-off (an action writes m.stk on the day doc, a habit node is the habit's own check), "Check both" on a While step,
// the streak across days, edit / flip / remove, the saved chain surviving a reload, delete with Undo, and future days.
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
const habitDone = (page, id) => page.locator(`#habits [data-act="toggle"][data-h="${id}"]`).getAttribute('aria-pressed').then((v) => v === 'true');
const nodeNames = (page) => page.$$eval('#stacks .sk-node .sk-txt b', (els) => els.map((e) => e.textContent));
const count = (page) => page.locator('#stacks .sk-count').first().textContent();

// a clean slate for today: nothing logged yet, so every check below is a real change
const fresh = (c) => { delete c.days[TODAY]; };

// 1) empty state, build a While chain, check it off, edit it, reload, delete
let saved;
{
  const { ctx, page, errs } = await open(cloudFixture(fresh));
  ok(await page.locator('#stacks').isVisible(), 'the stacks card should show on Today');
  ok(await page.locator('#stacks [data-act="sk-new"]').count() === 1 && (await page.locator('#stacks .sk').count()) === 0, 'empty state: one Build button, no chains');
  const before = (await writes(page, BASE)).length;

  await page.click('#stacks [data-act="sk-new"]');
  ok(await page.locator('#stack-sheet').isVisible(), 'the builder sheet should open');
  ok(await page.locator('#sk-form .sk-seg').count() === 0, 'no While/After choice before there is an anchor');
  await page.click('#sk-form [data-act="sk-pick"][data-ref="read"]');
  ok(await page.locator('#sk-form .sk-drow').count() === 1 && (await page.locator('#sk-form .sk-drow .sk-tag').textContent()) === 'Anchor', 'the first pick is the anchor');
  ok(await page.locator('#sk-form [data-act="sk-pick"][data-ref="read"]').count() === 0, 'a habit already in the chain is not offered again');
  // saving with only an anchor must not write anything
  await page.click('#sk-form button[type="submit"]');
  ok(await page.locator('#stack-sheet').isVisible() && (await writes(page, BASE)).length === before, 'an anchor alone is not a stack');
  await page.click('#sk-form [data-act="sk-mode"][data-v="while"]');
  await page.fill('#sk-custom', 'Brush teeth');
  await page.press('#sk-custom', 'Enter'); // Return adds the link and keeps the sheet open
  ok(await page.locator('#stack-sheet').isVisible(), 'Return in the action field should add, not save');
  ok(await page.locator('#sk-form .sk-drow').count() === 2, 'the typed action joins the chain');
  ok((await page.locator('#sk-form .sk-drow').nth(1).locator('small').textContent()) === 'Same time as Read', 'link line: ' + await page.locator('#sk-form .sk-drow').nth(1).locator('small').textContent());
  await page.fill('#sk-custom', 'brush teeth'); await page.click('#sk-form [data-act="sk-add"]');
  ok(await page.locator('#sk-form .sk-drow').count() === 2, 'the same action twice is refused');
  await page.fill('#sk-custom', '');
  await page.fill('#sk-name', 'Morning');
  await page.click('#sk-form button[type="submit"]'); await page.waitForTimeout(300);
  ok(!(await page.locator('#stack-sheet').isVisible()), 'Save closes the sheet');
  let w = await writes(page, BASE);
  ok(w.length === before + 1, 'Save should write settings once, wrote ' + (w.length - before));
  saved = w.at(-1) && w.at(-1).stacks;
  ok(Array.isArray(saved) && saved.length === 1 && saved[0].nodes.length === 2, 'saved stacks: ' + JSON.stringify(saved));
  const [a, t] = saved ? saved[0].nodes : [{}, {}];
  ok(a.t === 'habit' && a.ref === 'read' && a.mode === null && t.t === 'act' && t.label === 'Brush teeth' && t.mode === 'while', 'node shapes: ' + JSON.stringify(saved && saved[0].nodes));
  ok(saved && saved[0].since === TODAY && a.since === TODAY && saved[0].name === 'Morning', 'since / name: ' + JSON.stringify(saved && saved[0]));

  // the card: one step holding both nodes
  ok(JSON.stringify(await nodeNames(page)) === JSON.stringify(['Read', 'Brush teeth']), 'card nodes: ' + (await nodeNames(page)).join(','));
  ok(await page.locator('#stacks .sk-step').count() === 1 && await page.locator('#stacks .sk-join').count() === 1, 'a While pair shares one step');
  ok((await count(page)) === '0/2', 'count before: ' + await count(page));
  ok(await page.locator('#stacks [data-act="sk-step"]').count() === 1, 'two open nodes in one step: Check both is offered');

  // the action: one tap writes m.stk on the day doc
  await page.locator('#stacks .sk-node').nth(1).locator('.sk-check').click(); await settle(page);
  let dw = await writes(page, BASE + '/days/' + TODAY);
  ok(dw.length && dw.at(-1).m && dw.at(-1).m.stk && dw.at(-1).m.stk[t.id] > 0, 'action check should land in m.stk: ' + JSON.stringify(dw.at(-1)));
  ok((await count(page)) === '1/2' && await page.locator('#stacks [data-act="sk-step"]').count() === 0, 'one left: no Check both');
  ok(!(await habitDone(page, 'read')), 'checking the action must not check the habit');
  const xpBefore = await page.locator('#day .xp-big').textContent();

  // the habit node is the habit: same check on both cards, XP paid once
  await page.locator('#stacks .sk-node').nth(0).locator('.sk-check').click(); await settle(page);
  ok(await habitDone(page, 'read'), 'the habit node should check Read on the habits card');
  dw = await writes(page, BASE + '/days/' + TODAY);
  ok(dw.at(-1).done && dw.at(-1).done.read > 0 && dw.at(-1).m.stk[t.id] > 0, 'day doc after both: ' + JSON.stringify(dw.at(-1)));
  ok((await page.locator('#day .xp-big').textContent()) !== xpBefore, 'checking the habit through the chain pays its XP');
  ok(await page.locator('#stacks .sk.is-done').count() === 1 && (await count(page)) === '2/2', 'chain complete');
  ok((await page.locator('#stacks .sk .streak').textContent()) === '1d', 'streak after the first full day: ' + await page.locator('#stacks .sk .streak').textContent().catch(() => 'none'));

  // unchecking from the habits card shows on the chain
  await page.click('#habits [data-act="toggle"][data-h="read"]'); await settle(page);
  ok((await count(page)) === '1/2' && await page.locator('#stacks .sk.is-done').count() === 0 && await page.locator('#stacks .sk .streak').count() === 0, 'unchecking the habit reopens the chain');
  // uncheck the action too, then Check both in one tap
  await page.locator('#stacks .sk-node').nth(1).locator('.sk-check').click(); await settle(page);
  const last = await page.evaluate((x) => window.__fake.log.filter((e) => e.path === x).at(-1), BASE + '/days/' + TODAY);
  ok(last && (last.op === 'delete' || !(last.body && last.body.m && last.body.m.stk)), 'an unchecked action leaves no m.stk behind (an empty day is deleted): ' + JSON.stringify(last));
  const nDay = (await page.evaluate((x) => window.__fake.log.filter((e) => e.path === x).length, BASE + '/days/' + TODAY));
  await page.click('#stacks [data-act="sk-step"]'); await settle(page);
  ok(await page.locator('#stacks .sk.is-done').count() === 1 && await habitDone(page, 'read'), 'Check both completes the step');
  ok((await page.evaluate((x) => window.__fake.log.filter((e) => e.path === x).length, BASE + '/days/' + TODAY)) === nDay + 1, 'Check both is one write');

  // edit: add an After link, flip it, flip it back
  await page.click('#stacks [data-act="sk-edit"]');
  ok((await page.locator('#sk-name').inputValue()) === 'Morning' && await page.locator('#sk-form .sk-drow').count() === 2, 'Edit opens the saved chain');
  await page.click('#sk-form [data-act="sk-pick"][data-ref="meditate"]'); // After is the default link
  await page.locator('#sk-form .sk-drow').nth(2).locator('[data-act="sk-flip"]').click();
  ok((await page.locator('#sk-form .sk-drow').nth(2).locator('.sk-flip').textContent()) === 'While', 'the pill flips After to While');
  await page.locator('#sk-form .sk-drow').nth(2).locator('[data-act="sk-flip"]').click();
  await page.click('#sk-form button[type="submit"]'); await page.waitForTimeout(300);
  w = await writes(page, BASE); saved = w.at(-1).stacks;
  ok(saved[0].nodes.length === 3 && saved[0].nodes[2].mode === 'after' && saved[0].nodes[2].ref === 'meditate' && saved[0].nodes[0].id === a.id, 'edited chain: ' + JSON.stringify(saved[0].nodes));
  ok(await page.locator('#stacks .sk-step').count() === 2 && await page.locator('#stacks .sk-link').count() === 1, 'an After link opens step 2');
  ok(await page.locator('#stacks .sk-step.is-next').count() === 1 && (await page.locator('#stacks .sk-step.is-next .sk-num').textContent()) === '2', 'step 2 is next');
  ok((await count(page)) === '2/3' && await page.locator('#stacks .sk.is-done').count() === 0, 'a new link reopens today');

  // a future day: the card steps aside, like the habit checks
  await page.click('[data-act="month-open"]'); await page.click('[data-act="mv-day"][data-d="2026-10-09"]').catch(() => fails.push('could not open a future day'));
  ok(!(await page.locator('#stacks').isVisible()), 'future days hide the stacks card');
  await page.click('[data-act="go-today"]');
  ok(await page.locator('#stacks').isVisible(), 'back on today the card returns');
  ok(!errs.length, 'page errors: ' + errs.join(' | '));
  await ctx.close();
}

// 2) reload with the saved chain: it survives, and a streak counts back over full days only as far as the chain goes
{
  const sk = JSON.parse(JSON.stringify(saved[0])); sk.since = DAY2; sk.nodes.forEach((n) => { n.since = DAY2; });
  const act = sk.nodes[1].id;
  const { ctx, page, errs } = await open(cloudFixture((c) => {
    c.settings.stacks = [sk];
    delete c.days[TODAY];
    for (const d of [YDAY, DAY2]) { c.days[d] = c.days[d] || { date: d, done: {}, extras: {} }; c.days[d].done.read = 1; c.days[d].done.meditate = 1; c.days[d].m = Object.assign({}, c.days[d].m, { stk: { [act]: 1 } }); }
    const d3 = '2026-10-04'; c.days[d3] = c.days[d3] || { date: d3, done: {}, extras: {} }; c.days[d3].done.read = 1; c.days[d3].done.meditate = 1; c.days[d3].m = Object.assign({}, c.days[d3].m, { stk: { [act]: 1 } }); // before `since`: must not count
  }));
  ok(JSON.stringify(await nodeNames(page)) === JSON.stringify(['Read', 'Brush teeth', 'Meditate']), 'the chain survives a reload: ' + (await nodeNames(page)).join(','));
  ok((await page.locator('#stacks .sk .streak').textContent().catch(() => '')) === '2d', 'streak holds from yesterday while today is open, and stops at the day it was built: ' + await page.locator('#stacks .sk .streak').textContent().catch(() => 'none'));
  for (const i of [0, 1, 2]) { await page.locator('#stacks .sk-node').nth(i).locator('.sk-check').click(); await settle(page); }
  ok((await page.locator('#stacks .sk .streak').textContent().catch(() => '')) === '3d', 'finishing today extends it: ' + await page.locator('#stacks .sk .streak').textContent().catch(() => 'none'));
  // yesterday: a past day shows its own state
  await page.click(`#week .wday[data-d="${YDAY}"]`).catch(() => {});
  // delete: two taps, then Undo
  await page.click('[data-act="go-today"]').catch(() => {});
  const before = (await writes(page, BASE)).length;
  await page.click('#stacks [data-act="sk-edit"]');
  await page.click('#sk-form [data-act="sk-delete"]');
  ok(await page.locator('#stack-sheet').isVisible() && (await writes(page, BASE)).length === before, 'the first Delete tap only arms it');
  await page.click('#sk-form [data-act="sk-delete"]'); await page.waitForTimeout(300);
  let w = await writes(page, BASE);
  ok(w.length === before + 1 && w.at(-1).stacks === undefined, 'deleting the last stack removes the field: ' + JSON.stringify(w.at(-1) && w.at(-1).stacks));
  ok(await page.locator('#stacks .sk').count() === 0 && await page.locator('#stacks .sk-empty').count() === 1, 'back to the empty state');
  await page.click('.toast button'); await page.waitForTimeout(300);
  w = await writes(page, BASE);
  ok(w.at(-1).stacks && w.at(-1).stacks.length === 1 && await page.locator('#stacks .sk').count() === 1, 'Undo brings the stack back');
  ok(!errs.length, 'page errors: ' + errs.join(' | '));
  await ctx.close();
}

// 3) a chain whose habit is resting: the node shows the rest, cannot be tapped, and still counts as held
{
  const { ctx, page, errs } = await open(cloudFixture((c) => {
    c.settings.stacks = [{ id: 'skr', name: '', since: TODAY, createdAt: 1, nodes: [{ id: 'n1', t: 'habit', ref: 'workout', mode: null, since: TODAY }, { id: 'n2', t: 'act', label: 'Stretch', mode: 'after', since: TODAY }] }];
    c.days[TODAY] = { date: TODAY, done: {}, extras: {}, rest: { workout: 1 } };
  }));
  ok((await page.locator('#stacks .sk-top h3').textContent()) === 'Train stack', 'an unnamed stack takes its anchor name: ' + await page.locator('#stacks .sk-top h3').textContent());
  ok(await page.locator('#stacks .sk-node.is-rest').count() === 1 && await page.locator('#stacks .sk-node.is-rest .sk-check').isDisabled(), 'a resting habit is shown as rest and locked');
  ok((await count(page)) === '1/2', 'a rest day holds its link: ' + await count(page));
  await page.locator('#stacks .sk-node').nth(1).locator('.sk-check').click(); await settle(page);
  ok(await page.locator('#stacks .sk.is-done').count() === 1, 'rest + the action = chain held');
  ok(!errs.length, 'page errors: ' + errs.join(' | '));
  await ctx.close();
}

await b.close(); srv.close();
if (fails.length) { console.log('stacks: FAIL\n - ' + fails.join('\n - ')); process.exit(1); }
console.log('stacks: ok (build, While and After, check-off, Check both, streak, edit, reload, delete + Undo, rest days, future days)');
