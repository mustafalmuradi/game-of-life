// Check: player stats and the 2027 look (Dec 31 2026). Six stats (Body, Spirit, Mind, Money, Build, Love) scored from
// habits, finished tasks, the ship log and skills; derived on every render, never stored, and they only go up.
// Covers the engine in Node (core/player.js), then the 2027 look in a real browser: the player card in the belt's
// place, a habit check feeding its stat, the stat sheet, and the Look switch back to Neon HUD and again to 2027.
// Run: node test/player.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fails = [];
const ok = (c, what) => { if (!c) fails.push(what); };
const eq = (got, want, what) => { if (JSON.stringify(got) !== JSON.stringify(want)) fails.push(what + ': want ' + JSON.stringify(want) + ', got ' + JSON.stringify(got)); };

/* ---------- the engine, in Node ---------- */
globalThis.window = globalThis; globalThis.localStorage = { getItem(){ return null; }, setItem(){}, removeItem(){} };
globalThis.document = { querySelector(){ return null; }, querySelectorAll(){ return []; }, getElementById(){ return null; }, addEventListener(){}, documentElement:{ getAttribute(){ return null; }, setAttribute(){}, removeAttribute(){}, style:{ setProperty(){} } } };
globalThis.matchMedia = () => ({ matches:false, addEventListener(){} });
const st = await import('../src/js/core/state.js');
const pl = await import('../src/js/core/player.js');
const { addDays } = await import('../src/js/core/utils.js');

// the curve: starts at 1, never steps down, tops out at 99
eq(pl.levelOf(0).lvl, 1, 'no points is level 1');
let prev = 0, mono = true; for (let p = 0; p <= 40000; p += 7) { const L = pl.levelOf(p).lvl; if (L < prev) mono = false; prev = L; }
ok(mono, 'the level never steps down as points grow');
eq(pl.levelOf(1e9).lvl, 99, 'the level tops out at 99');
ok(pl.levelOf(500).frac >= 0 && pl.levelOf(500).frac < 1, 'the fraction towards the next level stays inside 0 to 1');

const H = (id, name, extra) => Object.assign({ id, name, target:'x', since:'2000-01-01', pauses:[] }, extra || {});
st.state.settings = st.normalizeSettings({ version:1, targets:{}, habits:[
  H('workout', 'Train', { restPerWeek:2, lightPerWeek:1 }), H('read', 'Read'), H('meditate', 'Meditate'), H('money', 'Money-producing work'),
  H('sleep', 'Bed on time'), H('nicotine', 'No Vaping'), H('eat', 'Protein'), H('sunnah', 'Sunnah prayers'),
  H('hx1', 'Dhikr'), H('hx2', 'Family dinner'), H('hx3', 'Stretch', { stat:'love' }), H('hx4', 'Zzz', { stat:'bogus' })] });
const hb = (id) => st.state.settings.habits.filter((h) => h.id === id)[0];
// which stat a habit feeds: its id, then its name, then Mind; a stat picked in the habits sheet beats both
eq(['workout', 'sleep', 'nicotine', 'eat', 'sunnah', 'read', 'meditate', 'money'].map((id) => pl.habitStat(hb(id))), ['body', 'body', 'body', 'body', 'spirit', 'mind', 'mind', 'money'], 'the built-in habits feed their stats');
eq(pl.habitStat(hb('hx1')), 'spirit', 'a habit named Dhikr feeds Spirit');
eq(pl.habitStat(hb('hx2')), 'love', 'a habit named Family dinner feeds Love');
eq([hb('hx3').stat, pl.habitStat(hb('hx3'))], ['love', 'love'], 'a picked stat is kept by normalizeSettings and beats the name');
eq([hb('hx4').stat, pl.habitStat(hb('hx4'))], [undefined, 'mind'], 'a stat that does not exist is dropped, and the habit falls back to Mind');

const D1 = '2026-12-01', D2 = '2026-12-02', D3 = '2026-12-03', D4 = '2026-12-04';
const all = {}; st.state.settings.habits.forEach((h) => { all[h.id] = 1; });
st.state.days = {}; st.state.tasks = {}; st.state.build = { bnodes:[], bships:[], bskills:[] };
st.state.days[D1] = st.normalizeDay({ date:D1, done:all, extras:{}, rest:{} }, D1);
let p = pl.computePlayer(D1);
// Body 8+4+3+3, Spirit 12+8, Mind 12+8+8 = 28 (capped at 24), Money 14, Build 0, Love 8+8
eq(p.today.got, { body:18, spirit:20, mind:24, money:14, build:0, love:16 }, 'one full day, with the day cap on Mind');
eq(p.today.raw.mind, 28, 'the uncapped Mind total is still reported');
eq(pl.DAY_CAP, 24, 'the day cap is 24');

// a day with nothing done adds nothing and takes nothing away
const after1 = JSON.stringify(p.now.pts);
st.state.days[D2] = st.normalizeDay({ date:D2, done:{}, extras:{}, rest:{ workout:1 } }, D2);
p = pl.computePlayer(D2);
eq(JSON.stringify(p.now.pts), after1, 'a rest day with nothing checked leaves every stat where it was');
ok(p.at(D2).ovrF >= p.at(D1).ovrF, 'overall never goes down from one day to the next');

// light day pays half, extras +2 each, tasks by lane, ships and skills
st.state.days[D3] = st.normalizeDay({ date:D3, done:{ read:1 }, extras:{ read:[{ id:'a', note:'x' }, { id:'b', note:'y' }] }, rest:{ workout:'light' } }, D3);
st.state.tasks[D3] = { date:D3, schema:1, items:[
  { id:'t1', title:'Dinner with the family', lane:'Family', doneAt:5 }, { id:'t2', title:'Call the plumber', lane:'Home', doneAt:5 },
  { id:'t3', title:'Invoice', lane:'Ock Spot', doneAt:5 }, { id:'t4', title:'Not finished', lane:'Family', doneAt:null }, { id:'t5', title:'Read tafsir', lane:'Islam', doneAt:5 }] };
st.state.build.bships = [{ id:'s1', date:D3, kind:'ship', title:'A' }, { id:'s2', date:D3, kind:'fix', title:'B' }];
st.state.build.bskills = [{ id:'k1', date:D3, name:'Regex' }];
p = pl.computePlayer(D3);
eq(p.today.got, { body:4, spirit:3, mind:24, money:3, build:8, love:10 }, 'light day, extras, tasks by lane, ship log and a skill');
eq(p.today.raw.mind, 26, 'Mind that day: Read 12, two extras 4, a skill 10');
ok(!p.today.log.some((e) => /plumber|Not finished/.test(e.t)), 'a Home task and an unfinished task feed nothing');
const lv = p.now.lv; let sum = 0; Object.keys(lv).forEach((k) => { sum += lv[k].lvl + lv[k].frac; });
eq(p.now.ovr, Math.floor(sum / 6 + 1e-9), 'overall is the mean of the six levels, rounded down');
ok(JSON.stringify(pl.computePlayer(D1).now.pts) === after1, 'a date in the past is scored as of that date');

// the season
eq(pl.seasonOf(pl.computePlayer('2026-12-31')), { pre:true, to:1 }, 'Dec 31 2026: the season starts tomorrow');
const s1 = pl.seasonOf(pl.computePlayer('2027-01-01'));
eq([s1.pre, s1.day, s1.over, s1.gain], [false, 1, false, 0], 'Jan 1 2027 is day 1 with nothing gained yet');
eq(pl.seasonOf(pl.computePlayer('2027-12-31')).day, 365, 'Dec 31 2027 is day 365');

/* ---------- the 2027 look, in a browser ---------- */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE = fs.readFileSync(path.join(ROOT, 'test/fake-runtime.js'), 'utf8');
const TODAY = '2026-12-31', BASE = 'data/users/u_test/tracker';
const cloud = {};
cloud[BASE] = { version:1, targets:{}, habits:[H('workout', 'Train', { color:'workout', restPerWeek:2, lightPerWeek:1 }), H('read', 'Read', { color:'read' }), H('sunnah', 'Sunnah prayers', { color:'x3' })] };
for (let i = 1; i <= 40; i++) { const d = addDays(TODAY, -i); cloud[BASE + '/days/' + d] = { date:d, done:{ workout:1, read:1, sunnah:1 }, extras:{}, rest:{} }; }
cloud[BASE + '/days/' + TODAY] = { date:TODAY, done:{ sunnah:1 }, extras:{}, rest:{} };

function serve(dir) {
  return new Promise((res) => {
    const srv = http.createServer((req, r) => {
      const f = path.join(dir, decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '') || 'index.html');
      fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html' }); r.end(b); });
    }).listen(0, () => res(srv));
  });
}
const srv = await serve(path.join(ROOT, 'src')); const port = srv.address().port;
const b = await chromium.launch();
const page = await (await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })).newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errs.push(m.text()); });
await page.route('https://fonts.googleapis.com/**', (r) => r.abort());
await page.addInitScript(({ src, cfg }) => {
  const d = new Date('2026-12-31T17:00:00-05:00').getTime(); const Real = Date;
  class Fake extends Real { constructor(...a) { super(...(a.length ? a : [d])); } static now() { return d; } }
  window.Date = Fake; window.__fakeCfg = cfg; (0, eval)(src);
}, { src: FAKE, cfg: { seed: 1, cloud, script: [], skin: '27' } });
await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'load' });
await page.waitForTimeout(1500);
const look = () => page.evaluate(() => { const r = document.documentElement, belt = document.querySelector('#belt'); return {
  skin: r.getAttribute('data-skin'), theme: r.getAttribute('data-theme'), pc: belt.classList.contains('pc'), tiles: belt.querySelectorAll('.pc-tile').length,
  ovr: (document.querySelector('#pc-ovr') || {}).textContent || '', rank: !!belt.querySelector('h1.rank'), themeBtn: getComputedStyle(document.querySelector('#btn-theme')).display,
  season: (belt.querySelector('.pc-season') || {}).textContent || '', wide: document.documentElement.scrollWidth > window.innerWidth + 1 }; });
let u = await look();
eq([u.skin, u.theme, u.pc, u.tiles, u.rank], ['27', 'dark', true, 6, false], 'UI: the page opens on the 2027 look, always dark, with the six stats where the belt card was');
ok(/^\d+$/.test(u.ovr) && Number(u.ovr) > 1, 'UI: the hexagon shows an overall number above 1 after 40 full days, got ' + JSON.stringify(u.ovr));
ok(/Season 2027/.test(u.season) && /starts tomorrow/.test(u.season), 'UI: on Dec 31 the card says the season starts tomorrow, got ' + JSON.stringify(u.season));
eq(u.themeBtn, 'none', 'UI: the light/dark button rests on the 2027 look');
ok(!u.wide, 'UI: the Today page must not scroll sideways');
const tile = (k) => page.evaluate((key) => { const t = document.querySelector('.pc-tile[data-k="' + key + '"]'); return t ? { lvl: t.querySelector('b').textContent, today: t.querySelector('em').textContent } : null; }, k);
eq((await tile('spirit')).today, '+12 today', 'UI: Sunnah prayers, already checked, shows on the Spirit tile');
eq((await tile('mind')).today, '\u2014', 'UI: Mind has nothing yet today');
const hint = await page.evaluate(() => { const a = document.querySelector('#habits article[data-hid="read"]'); const h = a && a.querySelector('.st-hint'); return a ? { stat: a.getAttribute('data-stat'), text: h ? h.textContent : '', shown: h ? getComputedStyle(h).display : '', xp: getComputedStyle(a.querySelector('.xp-hint')).display } : null; });
eq(hint, { stat:'mind', text:'+12Mind', shown:'flex', xp:'none' }, 'UI: the Read row says what it pays (+12 Mind) in place of the XP hint');
await page.click('#habits article[data-hid="read"] button.check'); await page.waitForTimeout(400);
eq((await tile('mind')).today, '+12 today', 'UI: checking Read puts +12 on the Mind tile');
const gains = await page.evaluate(() => (document.querySelector('#day .day-gains') || {}).textContent || '');
ok(/Stat points\+24/.test(gains) && /Spirit\+12/.test(gains) && /Mind\+12/.test(gains), 'UI: the day card totals the stat points (+24: Spirit 12, Mind 12), got ' + JSON.stringify(gains));
// belt promotions and trophies still show on the 2027 look (they live on under Belts and ranks): clear any the check raised
await page.keyboard.press('Escape'); await page.waitForTimeout(150);
await page.click('.pc-tile[data-k="love"]'); await page.waitForTimeout(300);
const sheet = await page.evaluate(() => { const s = document.querySelector('#rank-sheet'); return { open: !s.hidden, text: s.textContent }; });
ok(sheet.open && /Player stat/.test(sheet.text) && /Love 1/.test(sheet.text) && /No habit feeds Love yet/.test(sheet.text) && /Stats only go up/.test(sheet.text), 'UI: the Love tile opens its stat sheet, which says nothing feeds it yet');
await page.keyboard.press('Escape');
// the other tabs get the compact row
await page.click('#sec-body'); await page.waitForTimeout(300);
const min = await page.evaluate(() => ({ min: !!document.querySelector('#belt .pc-min'), stats: document.querySelectorAll('#belt .pc-min-s').length }));
eq(min, { min:true, stats:6 }, 'UI: other tabs show the compact row with the six stats');
await page.click('#sec-hq'); await page.waitForTimeout(300);
// Look: back to Neon HUD, kept across a reload, and to 2027 again
await page.click('#btn-settings'); await page.waitForTimeout(300);
await page.click('#skin-row [data-v="neon"]'); await page.waitForTimeout(300);
u = await look();
eq([u.skin, u.pc, u.rank], ['neon', false, true], 'UI: Look > Neon HUD brings the belt card back');
ok(u.themeBtn !== 'none', 'UI: the light/dark button is back on Neon HUD');
ok(await page.evaluate(() => !document.querySelector('#theme-row').hidden), 'UI: the Theme row is back on Neon HUD');
await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(1200);
eq((await look()).skin, 'neon', 'UI: the look is kept on the device across a reload');
await page.click('#btn-settings'); await page.waitForTimeout(300);
await page.click('#skin-row [data-v="27"]'); await page.waitForTimeout(300);
u = await look();
eq([u.skin, u.theme, u.pc, u.tiles], ['27', 'dark', true, 6], 'UI: Look > 2027 Stat Sheet brings the player card back');
ok(await page.evaluate(() => document.querySelector('#theme-row').hidden), 'UI: the Theme row rests on the 2027 look');
await b.close(); srv.close();
if (errs.length) fails.push('page errors: ' + errs.join(' | '));
console.log('player: ' + (fails.length ? 'FAIL\n  ' + fails.join('\n  ') : 'ok (curve, habit to stat, day cap, a day off costs nothing, light day, extras, tasks, ships, skills, season; 2027 look, a check feeds its stat, stat sheet, compact row, Look switch and reload)'));
process.exit(fails.length ? 1 : 0);
