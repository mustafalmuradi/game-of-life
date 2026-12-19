// UI check: a Medical Rest day (rest.workout = 'medical', set by the Coach) shows on Today as "Medical rest · 0 XP"
// with its reason, keeps the Train row checked, has no Undo or Medical button on the page (Coach-only), and the
// streak holds. Second pass (recovery days, Dec 19 2026): day 3 of an injury holds with nothing logged and no buttons;
// day 4 is open and asks for his reason; with the reason saved it holds. Run: node test/medical-ui.mjs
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

// recovery days: Jan 10-12 2027 is one injury with nothing logged on it. Today is day 3: held
const mk = (d, extra) => ({ date:d, done:{ read:1 }, extras:{}, rest:{ workout:'medical' }, m:{ medical:Object.assign({ why:'mid-back locked up', at:1, by:'coach' }, extra || {}) } });
const base2 = () => { const c = {}; c[BASE] = cloud[BASE]; ['2027-01-07', '2027-01-08', '2027-01-09'].forEach((d) => { c[BASE + '/days/' + d] = { date:d, done:{ workout:1, read:1 }, extras:{}, rest:{} }; }); return c; };
const cloud2 = base2(); ['2027-01-10', '2027-01-11', '2027-01-12'].forEach((d) => { cloud2[BASE + '/days/' + d] = mk(d); });
const day3 = await (await open('2027-01-12T10:00:00-05:00', cloud2)).evaluate(readRow);
// the next day is day 4: open, and it asks for his reason
cloud2[BASE + '/days/2027-01-13'] = mk('2027-01-13');
const day4 = await (await open('2027-01-13T10:00:00-05:00', cloud2)).evaluate(readRow);
// with his reason saved on day 4 it holds
const cloud3 = base2(); ['2027-01-10', '2027-01-11', '2027-01-12'].forEach((d) => { cloud3[BASE + '/days/' + d] = mk(d); });
cloud3[BASE + '/days/2027-01-13'] = mk('2027-01-13', { longer:'Still sharp when I twist; PT said give it the week before pressing again.' });
const day4ok = await (await open('2027-01-13T10:00:00-05:00', cloud3)).evaluate(readRow);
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
if (!day3 || !day4 || !day4ok) fails.push('Train row not found on the injury days');
else {
  if (!day3.done || !/0 XP/.test(day3.tag)) fails.push('day 3 holds by itself with "Medical rest · 0 XP", got ' + JSON.stringify(day3.tag));
  if (!/Medical rest, day 3: mid-back locked up/.test(day3.target)) fails.push('day 3 should say day 3 and the reason, got ' + JSON.stringify(day3.target));
  if (day3.rehabBtns.length || day3.restAct || day3.medBtn) fails.push('no buttons on a held injury day');
  if (!/6d/.test(day3.streak)) fails.push('streak on day 3 should read 6d (3 trained + 3 recovery days), got ' + JSON.stringify(day3.streak));
  if (day4.done) fails.push('day 4 with no reason should be open, not held');
  if (!/Medical rest, day 4/.test(day4.target) || !/past 3 recovery days: tell the Coach why you need longer/.test(day4.target)) fails.push('day 4 should ask for his reason, got ' + JSON.stringify(day4.target));
  if (!/needs your reason/.test(day4.tag)) fails.push('day 4 tag should read "Medical rest · needs your reason", got ' + JSON.stringify(day4.tag));
  if (day4.rehabBtns.length || day4.restAct || day4.medBtn) fails.push('no rehab, rest or Medical buttons on an open injury day');
  if (!/6d/.test(day4.streak)) fails.push('streak on an open day 4 should still read 6d, got ' + JSON.stringify(day4.streak));
  if (!day4ok.done || !/0 XP/.test(day4ok.tag) || !/7d/.test(day4ok.streak)) fails.push('with his reason saved, day 4 holds and the streak reads 7d, got ' + JSON.stringify([day4ok.tag, day4ok.streak]));
}
console.log('medical-ui: ' + (fails.length ? 'FAIL\n  ' + fails.join('\n  ') : 'ok'));
process.exit(fails.length ? 1 : 0);
