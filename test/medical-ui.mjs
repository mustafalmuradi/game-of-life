// UI check: a Medical Rest day (rest.workout = 'medical', set by the Coach) shows on Today as "Medical rest · 0 XP"
// with its reason, keeps the Train row checked, has no Undo or Medical button on the page (Coach-only), and the
// streak holds. Second pass (injury spells, Dec 18 2026): on day 3 of an injury the row is open with Walk / Rehab
// buttons, and tapping one holds the day. Run: node test/medical-ui.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE = fs.readFileSync(path.join(ROOT, 'test/fake-runtime.js'), 'utf8');
const TODAY = '2026-11-09', BASE = 'data/users/u_test/tracker';
const train = { id:'workout', name:'Train', target:'5 strength + 1 light a week', color:'workout', since:'2000-01-01', pauses:[], restPerWeek:2, maxPerWeek:5, lightPerWeek:1, restFull:true, restFullMax:1 };
const cloud = {};
cloud[BASE] = { version:1, habits:[train, { id:'read', name:'Read', target:'25 minutes', color:'read', since:'2000-01-01', pauses:[] }], targets:{} };
['2026-11-06', '2026-11-07', '2026-11-08'].forEach((d) => { cloud[BASE + '/days/' + d] = { date:d, done:{ workout:1, read:1 }, extras:{}, rest:{} }; });
cloud[BASE + '/days/' + TODAY] = { date:TODAY, done:{ read:1 }, extras:{}, rest:{ workout:'medical' }, m:{ medical:{ why:'quad tightness, limping', at:1, by:'coach' } } };

function serve(dir) {
  return new Promise((res) => {
    const srv = http.createServer((req, r) => {
      const p = path.join(dir, decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '') || 'index.html');
      fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : 'text/html' }); r.end(b); });
    }).listen(0, () => res(srv));
  });
}

const srv = await serve(path.join(ROOT, 'src')); const port = srv.address().port;
const b = await chromium.launch();
const errs = [];
const readRow = () => {
  const rows = [...document.querySelectorAll('#view-today article.habit')];
  const t = rows.find((a) => /Train/.test(a.querySelector('h3') ? a.querySelector('h3').textContent : ''));
  return t ? { tag: (t.querySelector('.rest-tag') || {}).textContent || '', target: (t.querySelector('.target') || {}).textContent || '', done: t.classList.contains('is-done'),
    undo: !!t.querySelector('.rest-btn:not([data-act="rehab"])'), restAct: !!t.querySelector('[data-act="rest"]'), medBtn: !!document.querySelector('[data-act="medical"]'), streak: (t.querySelector('.streak') || {}).textContent || '',
    rehabBtns: [...t.querySelectorAll('[data-act="rehab"]')].map((x) => x.textContent) } : null;
};
async function open(iso, data) {
  const page = await (await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })).newPage();
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript(({ src, cfg, iso }) => {
    const d = new Date(iso).getTime(); const Real = Date;
    class Fake extends Real { constructor(...a) { super(...(a.length ? a : [d])); } static now() { return d; } }
    window.Date = Fake; window.__fakeCfg = cfg; (0, eval)(src);
  }, { src: FAKE, cfg: { seed: 1, cloud: data, script: [] }, iso });
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  return page;
}
const p1 = await open('2026-11-09T10:00:00-05:00', cloud);
const r = await p1.evaluate(readRow);

// injury spell: Jan 10-12 2027 is one injury; days 1 and 2 have rehab logged, today (day 3) does not yet
const cloud2 = {}; cloud2[BASE] = cloud[BASE];
['2027-01-07', '2027-01-08', '2027-01-09'].forEach((d) => { cloud2[BASE + '/days/' + d] = { date:d, done:{ workout:1, read:1 }, extras:{}, rest:{} }; });
['2027-01-10', '2027-01-11'].forEach((d) => { cloud2[BASE + '/days/' + d] = { date:d, done:{ read:1 }, extras:{}, rest:{ workout:'medical' }, m:{ medical:{ why:'mid-back locked up', at:1, by:'coach' }, rehab:{ what:'walk', at:1 } } }; });
cloud2[BASE + '/days/2027-01-12'] = { date:'2027-01-12', done:{ read:1 }, extras:{}, rest:{ workout:'medical' }, m:{ medical:{ why:'mid-back locked up', at:1, by:'coach' } } };
const p2 = await open('2027-01-12T10:00:00-05:00', cloud2);
const open3 = await p2.evaluate(readRow);
await p2.click('#view-today article.habit [data-act="rehab"][data-w="walk"]');
await p2.waitForTimeout(400);
const held3 = await p2.evaluate(readRow);
await b.close(); srv.close();
const fails = [];
if (errs.length) fails.push('page errors: ' + errs.join(' | '));
if (!r) fails.push('Train row not found on Today');
else {
  if (!/Medical rest/.test(r.tag) || !/0 XP/.test(r.tag)) fails.push('tag should read "Medical rest · 0 XP", got ' + JSON.stringify(r.tag));
  if (!/Medical rest: quad tightness, limping/.test(r.target)) fails.push('target line should carry the reason, got ' + JSON.stringify(r.target));
  if (!r.done) fails.push('Train row should show as held (is-done)');
  if (r.undo || r.restAct) fails.push('no Undo / rest button on a Medical Rest day (Coach-only)');
  if (r.medBtn) fails.push('the page must not have a Medical Rest button');
  if (r.rehabBtns.length) fails.push('a held day (before the rehab rule) shows no rehab buttons');
  if (!/4d/.test(r.streak)) fails.push('streak should hold at 4d (3 trained + today), got ' + JSON.stringify(r.streak));
}
if (!open3 || !held3) fails.push('Train row not found on the injury-spell day');
else {
  if (open3.done) fails.push('day 3 with no rehab logged should be open, not held');
  if (!/Medical rest, day 3: mid-back locked up/.test(open3.target) || !/log a walk or your rehab/.test(open3.target)) fails.push('open day should say day 3 and ask for rehab, got ' + JSON.stringify(open3.target));
  if (open3.rehabBtns.join() !== 'Walk,Rehab') fails.push('open day should offer Walk and Rehab, got ' + JSON.stringify(open3.rehabBtns));
  if (open3.restAct || open3.medBtn) fails.push('no rest or Medical button on an open injury day');
  if (!/5d/.test(open3.streak)) fails.push('streak before logging should read 5d (3 trained + 2 held injury days), got ' + JSON.stringify(open3.streak));
  if (!held3.done || !/0 XP/.test(held3.tag)) fails.push('after tapping Walk the day should be held with "Medical rest · 0 XP", got ' + JSON.stringify(held3.tag));
  if (!/rehab: walk/.test(held3.target)) fails.push('held day should show the rehab logged, got ' + JSON.stringify(held3.target));
  if (held3.rehabBtns.length) fails.push('the rehab buttons go away once it is logged');
  if (!/6d/.test(held3.streak)) fails.push('streak after logging should read 6d, got ' + JSON.stringify(held3.streak));
}
console.log('medical-ui: ' + (fails.length ? 'FAIL\n  ' + fails.join('\n  ') : 'ok'));
process.exit(fails.length ? 1 : 0);
