// Check: light eating days (Dec 4 2026). A day he marks (day.m.lightEat = true) aims for targets.calLight
// (2,700) instead of targets.cal (3,274); protein is the same every day. Since Dec 18 2026 the mark itself checks
// Eat enough and no calorie total unchecks it (m.lightAuto remembers the mark did the checking). He picks the days himself, up to
// targets.lightEatPerWeek (2) a Monday-Sunday week. Covers the engine and the Coach in Node, then the Today button and
// the Targets card in a real browser. Run: node test/light-eat.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fails = [];
const eq = (got, want, what) => { if (JSON.stringify(got) !== JSON.stringify(want)) fails.push(what + ': want ' + JSON.stringify(want) + ', got ' + JSON.stringify(got)); };
const ok = (cond, what) => { if (!cond) fails.push(what); };

/* ---------- part 1: the engine and the Coach, in Node with stubbed browser globals ---------- */
globalThis.window = globalThis; globalThis.localStorage = { getItem(){ return null; }, setItem(){}, removeItem(){} };
const el = new Proxy(function(){}, { get:(t, k) => k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : k === 'textContent' || k === 'innerHTML' || k === 'value' ? '' : el, set:() => true, apply:() => el });
globalThis.document = { querySelector:() => el, querySelectorAll:() => [], getElementById:() => el, createElement:() => el, contains:() => false, addEventListener(){}, body:el, documentElement:{ setAttribute(){}, removeAttribute(){}, style:{ setProperty(){} } } };
globalThis.matchMedia = () => ({ matches:false, addEventListener(){} });
globalThis.requestAnimationFrame = () => 0;
const st = await import('../src/js/core/state.js');
const stats = await import('../src/js/core/stats.js');
const body = await import('../src/js/features/body.js');
const coach = await import('../src/js/features/coach.js');
const { addDays } = await import('../src/js/core/utils.js');

const eat = { id:'eat', name:'Eat enough', target:'Hit your Cal AI calorie goal', color:'x2', since:'2000-01-01', pauses:[], restPerWeek:1, restManual:true, extraCap:0 };
// a second habit that is never checked keeps these days short of a clean sweep (the sweep burst needs a real window)
const read = { id:'read', name:'Read', target:'25 minutes', color:'read', since:'2000-01-01', pauses:[] };
const fresh = (targets) => { st.state.settings = st.normalizeSettings({ version:1, habits:[eat, read], targets:targets || {} }); st.state.days = {}; stats.recompute(); };
const MON = '2026-11-02', day = (i) => addDays(MON, i); // a fixed past week, Monday to Sunday
const done = (d) => !!(st.state.days[d] && st.state.days[d].done.eat);
const log = (d, m) => body.commitMetrics(d, Object.assign({}, body.metricsOf(d), m), body.metricsOf(d), false);
const throws = (fn) => { try { fn(); return null; } catch (e) { return String(e.message || e); } };

fresh();
eq([st.T().cal, st.T().calLight, st.T().lightEatPerWeek], [3274, 2700, 2], 'default targets (old saved settings pick up the new keys)');
eq(Math.round(st.weekCalPlan()), 3110, 'planned weekly average with both light days used');
eq(st.lightCarb(), 330, 'carbs on a light eating day');
eq(st.calTargetOf(day(1)), 3274, 'an unmarked day is a full-target day');

// calories already logged, then the day is marked: 2,750 misses 3,274 but clears 2,700
log(day(1), { cal:2750 });
ok(!done(day(1)), '2,750 on a normal day must not check Eat enough');
let r = body.setLightEat(day(1), true);
eq([r.target, r.leftThisWeek, r.notes], [2700, 1, ['Eat enough checked']], 'marking a day with 2,750 logged');
eq(st.habitTarget(st.habitById('eat'), day(1)), 'Light eating day: counts as done \u00b7 aim for 2,700+ calories', 'habit target on a light eating day');
eq(st.habitTarget(st.habitById('eat'), day(2)), '3,274+ calories in Cal AI', 'habit target on a normal day');
r = body.setLightEat(day(1), false);
ok(!done(day(1)) && r.notes.join() === 'Eat enough unchecked', 'taking the mark off puts the day back at 3,274 and unchecks it');
ok(!('lightEat' in body.metricsOf(day(1))), 'the mark is removed from the day, not stored as false');

// marked first, calories after
body.setLightEat(day(1), true);
ok(done(day(1)), 'a light eating day counts with the 2,750 already on it');
log(day(1), { cal:2600 }); ok(done(day(1)), 'a total under 2,700 never unchecks a light eating day');
log(day(1), { cal:1900 }); ok(done(day(1)), 'not even a very short one: the check stands');
ok(body.metricsOf(day(1)).lightEat === true, 'logging calories must keep the light mark');

// Dec 18 2026: the mark alone checks Eat enough, with nothing logged; taking it off undoes only its own check
r = body.setLightEat(day(2), true);
ok(done(day(2)) && r.notes.join() === 'Eat enough checked' && body.metricsOf(day(2)).lightAuto === true, 'marking a day with no calories logged checks Eat enough, got ' + JSON.stringify(r.notes));
ok((st.state.stats.byDate[day(2)].excused || []).indexOf('eat') < 0 && st.state.stats.byDate[day(2)].done === 1, 'it scores as a done day, not as a rest');
r = body.setLightEat(day(2), false);
ok(!done(day(2)) && r.notes.join() === 'Eat enough unchecked' && !(st.state.days[day(2)] && st.state.days[day(2)].m), 'taking the mark off a day with nothing logged unchecks it and leaves no stray fields');
st.state.days[day(2)] = st.normalizeDay({ date:day(2), done:{ eat:5 }, extras:{}, rest:{} }, day(2)); stats.recompute();
body.setLightEat(day(2), true); ok(!body.metricsOf(day(2)).lightAuto, 'a day he had already checked himself is not flagged as checked by the mark');
body.setLightEat(day(2), false); ok(done(day(2)), 'and taking the mark off leaves his own check alone');
st.state.days[day(3)] = st.normalizeDay({ date:day(3), done:{}, extras:{}, rest:{ eat:7 } }, day(3)); stats.recompute();
body.setLightEat(day(3), true); ok(done(day(3)) && !(st.state.days[day(3)].rest || {}).eat, 'marking a day that was resting turns the rest into a check');
body.setLightEat(day(3), false); delete st.state.days[day(2)]; delete st.state.days[day(3)]; stats.recompute();

// the weekly cap: 2 a Monday-Sunday week, his pick
body.setLightEat(day(4), true);
eq(body.lightEatOpen(day(5)), { ok:false, why:'Both light eating days this week are used.' }, 'a third light eating day in the week');
ok(/Both light eating days/.test(throws(() => body.setLightEat(day(5), true)) || ''), 'setLightEat must refuse a third in the week');
ok(body.setLightEat(day(4), true).unchanged, 'marking a marked day again is a no-op, not an error');
ok(body.lightEatOpen(day(7)).ok, 'the next week starts fresh');
ok(/not ahead of time/.test(body.lightEatOpen('2099-01-01').why || ''), 'a future day cannot be marked');

// weekly review: each logged day is held to its own target
fresh();
[0, 1, 2, 3, 4, 5, 6].forEach((i) => { if (i === 2 || i === 6) body.setLightEat(day(i), true); log(day(i), { cal: i === 2 || i === 6 ? 2700 : 3274, carb: i === 2 || i === 6 ? 330 : 430, pro:190 }); });
let w = body.weekReview(MON), row = (k) => w.defs.filter((x) => x.k === k)[0];
eq([row('cal').t, Math.round(row('cal').cur.v), row('cal').light], [3110, 3110, 2], 'weekly calories: target and average with 2 light days');
eq(row('carb').t, 401, 'weekly carbs target with 2 light days');
eq(row('pro').t, 190, 'protein target does not move');
ok(!w.lever || (w.lever.key !== 'cal' && w.lever.key !== 'carb'), 'a week eaten to plan must not be flagged short on calories or carbs, got ' + JSON.stringify(w.lever));
ok([0, 1, 2, 3, 4, 5, 6].every((i) => done(day(i))), 'every day eaten to its own target is checked');
eq(body.weekReview(addDays(MON, 7)).defs[0].t, 3274, 'a week with nothing logged shows the normal target');

// the monthly calorie rule: eating the plan (3,110 average) is not "under target"
[6, 13, 20, 27].forEach((i) => log(day(i), { weight:163 }));
for (let i = 7; i <= 27; i++) { const light = i % 7 === 2 || i % 7 === 6; if (light) body.setLightEat(day(i), true); log(day(i), { cal: light ? 2700 : 3274 }); }
let wt = body.weightTrend();
ok(wt.rec && wt.rec.delta === 200 && !wt.rec.caveat, 'flat weight while eating the plan: the rule adds 200 with no "hit the target first" caveat, got ' + JSON.stringify(wt.rec));
body.applyCalories(200);
eq([st.T().cal, st.T().calLight], [3474, 2900], 'the calorie rule moves both day types');

// the Coach: update_day lightEat with the same guards, and set_targets
fresh();
const ud = coach.coachToolForTest('update_day'), stg = coach.coachToolForTest('set_targets');
ok(!throws(() => ud.run({ date:day(0), set:{ lightEat:true, cal:2800 } })) && done(day(0)), 'Coach: lightEat true with 2,800 checks Eat enough');
ud.run({ date:day(3), set:{ lightEat:true } });
ok(/Both light eating days/.test(throws(() => ud.run({ date:day(5), set:{ lightEat:true } })) || ''), 'Coach must refuse a third light eating day in the week');
ud.run({ date:day(0), set:{ lightEat:false } });
ok(!done(day(0)) && !st.isLightEat(day(0)), 'Coach: lightEat false takes the mark off and re-scores the day');
ok(/must be true or false/.test(throws(() => ud.run({ date:day(0), set:{ lightEat:'yes' } })) || ''), 'Coach: lightEat takes true or false only');
ok(/must be under cal/.test(throws(() => stg.run({ changes:{ calLight:3300 } })) || ''), 'Coach: calLight at or over cal is refused');
ok(/must be under cal/.test(throws(() => stg.run({ changes:{ cal:2600 } })) || ''), 'Coach: cal at or under calLight is refused');
stg.run({ changes:{ lightEatPerWeek:0 } });
ok(!st.lightEatOn() && st.calTargetOf(day(3)) === 3274 && !body.lightEatOpen(day(5)).ok, 'lightEatPerWeek 0 turns light eating days off: marked days go back to the full target');

/* ---------- part 2: the Today button and the Targets card, in a browser ---------- */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE = fs.readFileSync(path.join(ROOT, 'test/fake-runtime.js'), 'utf8');
const TODAY = '2026-12-10', BASE = 'data/users/u_test/tracker'; // a Thursday; Monday of that week is already a light eating day
const cloud = {};
cloud[BASE] = { version:1, habits:[eat, read], targets:{} };
cloud[BASE + '/days/2026-12-07'] = { date:'2026-12-07', done:{ eat:1 }, extras:{}, rest:{}, m:{ lightEat:true, cal:2710 } };
function serve(dir) {
  return new Promise((res) => {
    const srv = http.createServer((req, rs) => {
      const p = path.join(dir, decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '') || 'index.html');
      fs.readFile(p, (e, b) => { if (e) { rs.writeHead(404); rs.end(); return; } rs.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : 'text/html' }); rs.end(b); });
    }).listen(0, () => res(srv));
  });
}
const srv = await serve(path.join(ROOT, 'src')); const port = srv.address().port;
const b = await chromium.launch();
const page = await (await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })).newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(({ src, cfg }) => {
  const d = new Date('2026-12-10T10:00:00-05:00').getTime(); const Real = Date;
  class Fake extends Real { constructor(...a) { super(...(a.length ? a : [d])); } static now() { return d; } }
  window.Date = Fake; window.__fakeCfg = cfg; (0, eval)(src);
}, { src: FAKE, cfg: { seed: 1, cloud, script: [] } });
await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'load' });
await page.waitForTimeout(1500);
const eatRow = () => page.evaluate(() => {
  const a = [...document.querySelectorAll('#view-today article.habit')].find((x) => /Eat enough/.test(x.querySelector('h3') ? x.querySelector('h3').textContent : ''));
  if (!a) return null;
  const lb = a.querySelector('[data-act="light-eat"]');
  return { target: (a.querySelector('.target') || {}).textContent || '', btn: lb ? lb.textContent : null, pressed: lb ? lb.getAttribute('aria-pressed') : null, life: !!a.querySelector('[data-act="rest"]'), done: a.classList.contains('is-done'), wide: document.documentElement.scrollWidth > window.innerWidth };
});
let u = await eatRow();
if (!u) fails.push('UI: Eat enough row not found on Today');
else {
  ok(/^3,274\+ calories in Cal AI/.test(u.target) && /1 of 2 light days left/.test(u.target), 'UI: a normal day reads 3,274+ with 1 of 2 light days left (Monday used one), got ' + JSON.stringify(u.target));
  ok(u.btn === 'Light eating day' && u.pressed === 'false' && u.life, 'UI: Light eating day and Life happens buttons both show, got ' + JSON.stringify(u));
  ok(!u.wide, 'UI: the Today page must not scroll sideways with both buttons on the row');
  await page.click('#view-today [data-act="light-eat"]'); await page.waitForTimeout(400);
  u = await eatRow();
  ok(/^Light eating day: counts as done · aim for 2,700\+ calories/.test(u.target) && /0 of 2 light days left/.test(u.target) && u.done, 'UI: after the tap the row is checked and reads counts as done, aim for 2,700+, 0 of 2 left, got ' + JSON.stringify(u.target));
  ok(u.btn === 'Undo light day' && u.pressed === 'true', 'UI: the button turns into Undo light day, got ' + JSON.stringify(u.btn));
  ok(/Light eating day: aim for 2,700\+, protein stays 190g · Eat enough checked/.test(await page.evaluate(() => document.body.innerText)), 'UI: the toast says the day is checked and what to aim for');
  await page.waitForTimeout(2500); // the day doc is saved on a short timer
  const saved = await page.evaluate((k) => { try { const c = JSON.parse(sessionStorage.getItem('__fake_cloud') || '{}'); return JSON.stringify(c[k] || null); } catch (e) { return 'err ' + e.message; } }, BASE + '/days/' + TODAY);
  ok(/"lightEat":true/.test(saved), 'UI: the mark is saved on the day doc (m.lightEat), got ' + saved);
  // Monday (already light, 2,710 logged, checked) shows the tag and no button: the page marks today only
  await page.click('#week .week-grid'); await page.waitForTimeout(300);
  await page.evaluate(() => { const x = document.querySelector('#week [data-d="2026-12-07"]'); if (x) x.click(); }); await page.waitForTimeout(400);
  const mondayRow = await page.evaluate(() => { const a = [...document.querySelectorAll('#view-today article.habit')].find((x) => /Eat enough/.test(x.textContent)); return a ? { sel: document.querySelector('#day h2') ? document.querySelector('#day h2').textContent : '', tag: (a.querySelector('.rest-tag') || {}).textContent || '', btn: !!a.querySelector('[data-act="light-eat"]'), target: (a.querySelector('.target') || {}).textContent || '', done: a.classList.contains('is-done') } : null; });
  ok(mondayRow && /Dec 7/.test(mondayRow.sel), 'UI: Monday should be the selected day, got ' + JSON.stringify(mondayRow && mondayRow.sel));
  ok(mondayRow && mondayRow.done && mondayRow.tag === 'Light day' && !mondayRow.btn && /aim for 2,700\+/.test(mondayRow.target), 'UI: a past light eating day shows 2,700+, checked, a Light day tag and no button, got ' + JSON.stringify(mondayRow));
  // Targets card
  await page.evaluate(() => { const s = document.querySelector('[data-section="body"], #sec-body'); if (s) s.click(); });
  await page.waitForTimeout(300);
  const targets = await page.evaluate(() => { const v = document.querySelector('#view-body'); if (!v || !v.innerHTML) { const t = document.querySelector('#tab-body'); if (t) t.click(); } return new Promise((res) => setTimeout(() => { const c = [...document.querySelectorAll('#view-body section.card')].find((x) => /Targets/.test(x.querySelector('h3') ? x.querySelector('h3').textContent : '')); res(c ? c.textContent : ''); }, 400)); });
  ok(/3,274Calories on training days/.test(targets) && /2,700Calories on a light eating day, up to 2 a week/.test(targets) && /Weekly average about 3,110/.test(targets), 'UI: the Targets card lists both numbers and the 3,110 weekly average, got ' + JSON.stringify(targets.slice(0, 400)));
  ok(/Protein every day, light eating days included/.test(targets) && /~330g on a light eating day/.test(targets), 'UI: the Targets card says protein holds and gives light-day carbs');
}
await b.close(); srv.close();
if (errs.length) fails.push('page errors: ' + errs.join(' | '));
console.log('light-eat: ' + (fails.length ? 'FAIL\n  ' + fails.join('\n  ') : 'ok (engine, weekly review, calorie rule, Coach guards, Today button, Targets card)'));
process.exit(fails.length ? 1 : 0);
