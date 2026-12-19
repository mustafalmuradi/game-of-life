// Unit check: Medical Rest (Nov 9 2026). Set by Claude/Coach only. A day marked rest.workout = 'medical'
// holds the streak and the sweep, pays 0 XP, does not spend a weekly rest, and is capped at medicalPer30 (3) a calendar month.
// Injury spells (Dec 18 2026): days in a row are one use of the cap. Recovery days (Dec 19 2026): the first 3 days of a
// spell hold by themselves; past that it holds once his reason for needing longer is saved in the spell (m.medical.longer).
// Also checks the Coach tool's guards.
// Runs the real stats engine in Node with stubbed browser globals. Run: node test/medical-rest.mjs
// frozen clock (Feb 15 2027) so the month cap and the recovery-day checks are the same on any day this runs
{ const NOW = new Date(2027, 1, 15, 15, 0, 0).getTime(), Real = Date;
  globalThis.Date = class extends Real { constructor(...a){ super(...(a.length ? a : [NOW])); } static now(){ return NOW; } }; }
globalThis.window = globalThis; globalThis.localStorage = { getItem(){ return null; }, setItem(){}, removeItem(){} };
globalThis.document = { querySelector(){ return null; }, querySelectorAll(){ return []; }, getElementById(){ return null; }, addEventListener(){}, documentElement:{ setAttribute(){}, removeAttribute(){}, style:{ setProperty(){} } } };
globalThis.matchMedia = () => ({ matches:false, addEventListener(){} });
const st = await import('../src/js/core/state.js');
const stats = await import('../src/js/core/stats.js');
const { addDays, mondayOf, todayKey } = await import('../src/js/core/utils.js');

const fails = [];
const mon = addDays(mondayOf(todayKey()), -21); // three full past weeks
const train = { id:'workout', name:'Train', target:'Lift', color:'workout', since:'2000-01-01', pauses:[], restPerWeek:2, lightPerWeek:1, maxPerWeek:5, restFull:true, restFullMax:1 };
st.state.settings = st.normalizeSettings({ version:1, habits:[train], targets:{} });
if (st.state.settings.habits[0].medicalPer30 !== 3) fails.push('Train should get medicalPer30 = 3 by default, got ' + st.state.settings.habits[0].medicalPer30);
const other = st.normalizeSettings({ version:1, habits:[{ id:'read', name:'Read', since:'2000-01-01' }], targets:{} }).habits[0];
if (other.medicalPer30) fails.push('Other habits should have no Medical Rest');

// week 1: rest + light + medical + 4 done: the medical day must NOT use one of the 2 weekly rests
const plan = ['done','rest','light','med','done','done','done',  'done','med','done','med','done','done','rest',  'done','done','done','done','done','done','done'];
function load(p){ st.state.days = {}; p.forEach((x, i) => { const d = addDays(mon, i), doc = { date:d, done:{}, extras:{}, rest:{} };
  if (x === 'done') doc.done.workout = 1; else if (x === 'rest') doc.rest.workout = 1; else if (x === 'light') doc.rest.workout = 'light'; else if (x === 'med') { doc.rest.workout = 'medical'; doc.m = { medical:{ why:'quad strain, limping', at:1, by:'coach' }, rehab:{ what:'walk', at:1 } }; }
  st.state.days[d] = st.normalizeDay(doc, d); }); stats.recompute(); return st.state.stats; }
let s = load(plan);
const bd = (i) => s.byDate[addDays(mon, i)];
if (!plan.every((p, i) => bd(i).sweep)) fails.push('every day should be a clean sweep (3 medical days in the window are allowed)');
if (bd(3).base !== 0 || !(bd(3).medical || []).includes('workout')) fails.push('medical day pays 0 XP and is listed in byDate.medical, got base ' + bd(3).base);
if (!(bd(1).full || []).includes('workout')) fails.push('the full rest the same week should still pay (medical did not use it)');
if (s.habits.workout.heldBest < plan.length) fails.push('held streak should cover all ' + plan.length + ' days, best ' + s.habits.workout.heldBest);
if (s.habits.workout.medical !== 3) fails.push('3 medical days should be counted, got ' + s.habits.workout.medical);
if (s.restUsed['workout|' + mon] !== 2) fails.push('week 1 should show 2 rests used (rest + light), got ' + s.restUsed['workout|' + mon]);

// ---- injury spells: fixed dates so the calendar-month cap is exact ----
const h = st.state.settings.habits[0];
const { INJURY_FREE_DAYS, INJURY_REASON_MIN } = await import('../src/js/core/config.js');
if (INJURY_FREE_DAYS !== 3 || INJURY_REASON_MIN !== 40) fails.push('INJURY_FREE_DAYS / INJURY_REASON_MIN changed: update this test');
// days: {date: 'done' | 'med' | 'med!' (his reason for longer saved on that day) | 'rest'}; everything else between first and last is done
function span(a, b, marks){ st.state.days = {}; for (let d = a; d <= b; d = addDays(d, 1)) { const x = marks[d] || 'done', doc = { date:d, done:{}, extras:{}, rest:{} };
  if (x === 'done') doc.done.workout = 1; else if (x === 'rest') doc.rest.workout = 1; else { doc.rest.workout = 'medical'; doc.m = { medical:{ why:'mid-back locked up', at:1, by:'coach' } }; if (x === 'med!') doc.m.medical.longer = 'Still sharp when I twist; PT said give it the week before pressing again.'; }
  st.state.days[d] = st.normalizeDay(doc, d); } stats.recompute(); return st.state.stats; }
const held = (d) => (s.byDate[d].medical || []).includes('workout');
// a run of days is ONE use of the cap. Nov 2-4 (3 days) + Nov 10 + Nov 14-15 = 3 spells, 6 days, all held with nothing logged
s = span('2026-11-01', '2026-11-30', { '2026-11-02':'med', '2026-11-03':'med', '2026-11-04':'med', '2026-11-10':'med', '2026-11-14':'med', '2026-11-15':'med' });
if (!['2026-11-02', '2026-11-04', '2026-11-10', '2026-11-15'].every(held)) fails.push('3 injury spells (6 days) in one month should all hold');
if (s.habits.workout.heldBest < 30) fails.push('the streak should run through all of November, best ' + s.habits.workout.heldBest);
if (st.medicalSpells('workout').length !== 3) fails.push('expected 3 spells, got ' + st.medicalSpells('workout').length);
if (st.medicalLeft(h, '2026-11-20') !== 0) fails.push('medicalLeft should be 0 after 3 spells, got ' + st.medicalLeft(h, '2026-11-20'));
if (st.medicalLeft(h, '2026-11-15') !== 1) fails.push('medicalLeft for a day inside the 3rd spell should not count that spell, got ' + st.medicalLeft(h, '2026-11-15'));
if (!st.medicalJoins('workout', '2026-11-16') || st.medicalJoins('workout', '2026-11-20')) fails.push('medicalJoins: Nov 16 extends a spell, Nov 20 does not');
if (st.medicalLeft(h, '2026-12-01') !== 3) fails.push('the cap resets on the 1st');
// a 4th spell in the month is a miss, even with a weekly rest unused
s = span('2026-11-01', '2026-11-30', { '2026-11-02':'med', '2026-11-10':'med', '2026-11-14':'med', '2026-11-20':'med' });
if (held('2026-11-20') || s.byDate['2026-11-20'].sweep) fails.push('a 4th injury spell in the same calendar month must not hold the day');
// a spell that starts in one month and runs into the next counts in the month it started
s = span('2026-10-20', '2026-11-12', { '2026-10-30':'med', '2026-10-31':'med', '2026-11-01':'med', '2026-11-03':'med', '2026-11-05':'med', '2026-11-07':'med' });
if (!held('2026-11-01') || !held('2026-11-07')) fails.push('a spell begun in October must not use a November slot');
// recovery days: the first 3 days of a spell hold with nothing logged; day 4 on is a miss until his reason is saved
const six = {}; for (let i = 0; i < 6; i++) six[addDays('2027-01-04', i)] = 'med';
s = span('2027-01-01', '2027-01-20', six);
if (!held('2027-01-04') || !held('2027-01-05') || !held('2027-01-06')) fails.push('days 1-3 of an injury hold by themselves');
if (held('2027-01-07') || held('2027-01-09')) fails.push('days 4-6 with no reason are misses');
if (s.byDate['2027-01-07'].sweep) fails.push('an injury day past day 3 with no reason must break the sweep');
if (st.medicalSpells('workout').length !== 1 || st.medicalState(h, '2027-01-09').day !== 6) fails.push('unheld days stay part of the same spell');
if (!/past 3 recovery days/.test(st.medicalState(h, '2027-01-07').why)) fails.push('why should name the 3 recovery days, got ' + st.medicalState(h, '2027-01-07').why);
// his reason, saved on day 5, covers the whole spell: day 4 before it and day 6 after it
six['2027-01-08'] = 'med!';
s = span('2027-01-01', '2027-01-20', six);
if (!['2027-01-07', '2027-01-08', '2027-01-09'].every(held)) fails.push('with his reason saved on day 5, days 4-6 all hold');
if (s.habits.workout.medical !== 6) fails.push('6 held injury days should be counted, got ' + s.habits.workout.medical);
if (s.habits.workout.heldBest < 20) fails.push('the streak should run through the whole injury, best ' + s.habits.workout.heldBest);
if ((s.medUsed.workout || []).join() !== '2027-01-04') fails.push('medUsed should list the spell once, by its first day, got ' + (s.medUsed.workout || []).join());

// Coach guards: Train only, needs a reason, refuses past the cap; writes rest + reason; undone clears both
// the Coach tool renders after writing: give the DOM stub a forgiving element so render() is a no-op in Node
const el = new Proxy(function(){}, { get:(t, k) => k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : k === 'textContent' || k === 'innerHTML' || k === 'value' ? '' : el, set:() => true, apply:() => el });
document.querySelector = () => el; document.getElementById = () => el; document.querySelectorAll = () => []; document.createElement = () => el; document.body = el;
const coach = await import('../src/js/features/coach.js');
const tool = coach.coachToolForTest('set_habit');
const today = todayKey();
st.state.days = {}; stats.recompute();
const tryRun = (inp) => { try { tool.run(inp); return null; } catch (e) { return String(e.message || e); } };
if (!tryRun({ date:today, habit:'read', status:'medical', why:'hurt' })) fails.push('Coach must refuse Medical Rest on a habit other than Train');
st.state.settings = st.normalizeSettings({ version:1, habits:[train, { id:'read', name:'Read', since:'2000-01-01' }], targets:{} });
if (!tryRun({ date:today, habit:'workout', status:'medical' })) fails.push('Coach must refuse Medical Rest without a reason');
const err = tryRun({ date:today, habit:'workout', status:'medical', why:'quad tightness, limping, sharp pain bearing weight' });
if (err) fails.push('Coach should set Medical Rest on Train with a reason, got: ' + err);
const doc = st.state.days[today];
if (!doc || doc.rest.workout !== 'medical' || !(doc.m && doc.m.medical && /quad/.test(doc.m.medical.why))) fails.push('Coach should write rest.workout = medical and m.medical.why');
if (!(st.state.stats.byDate[today].medical || []).includes('workout')) fails.push('day 1 of an injury counts as a Medical Rest in stats with nothing else logged');
// day 4 of an injury: open until the Coach saves his detailed reason
[1, 2, 3].forEach((n) => { const d = addDays(today, -n); st.state.days[d] = st.normalizeDay({ date:d, rest:{ workout:'medical' }, m:{ medical:{ why:'quad' } } }, d); }); stats.recompute();
if ((st.state.stats.byDate[today].medical || []).includes('workout')) fails.push('day 4 is open until his reason is saved');
if (st.state.stats.byDate[today].total !== 2 || st.state.stats.byDate[today].done !== 0) fails.push('an open injury day is required but not done yet');
if (!(st.state.stats.byDate[addDays(today, -1)].medical || []).includes('workout')) fails.push('day 3 holds by itself');
const upd = coach.coachToolForTest('update_day');
const tryUpd = (inp) => { try { upd.run(inp); return null; } catch (e) { return String(e.message || e); } };
if (!tryUpd({ date:addDays(today, -40), set:{ longer:'Still sharp when I twist; PT said to give it the week.' } })) fails.push('longer must be refused on a day with no Medical Rest');
if (!/too short/.test(tryUpd({ date:today, set:{ longer:'still hurts' } }) || '')) fails.push('a short reason must be refused as not detailed');
const e2 = tryUpd({ date:today, set:{ longer:'Still sharp when I twist to the left; PT said to give it the week before pressing.' } });
if (e2) fails.push('Coach should save a detailed reason on a Medical Rest day, got: ' + e2);
if (!(st.state.stats.byDate[today].medical || []).includes('workout')) fails.push('with his reason saved, day 4 counts as a Medical Rest in stats');
if (!/twist/.test(st.state.days[today].m.medical.longer) || !/quad/.test(st.state.days[today].m.medical.why)) fails.push('the reason for longer is kept next to the injury reason');
tryRun({ date:today, habit:'workout', status:'medical', why:'quad tightness, limping, sharp pain bearing weight, day 4' });
if (!/twist/.test(st.state.days[today].m.medical.longer || '')) fails.push('re-setting the Medical Rest must keep his reason for longer');
tryUpd({ date:today, clear:['longer'] });
if (st.state.days[today].m.medical.longer || (st.state.stats.byDate[today].medical || []).length) fails.push('clearing the reason opens day 4 again');
[1, 2, 3].forEach((n) => { delete st.state.days[addDays(today, -n)]; }); stats.recompute();
tryRun({ date:today, habit:'workout', status:'undone' });
const doc2 = st.state.days[today];
if (doc2 && ((doc2.rest && doc2.rest.workout) || (doc2.m && doc2.m.medical))) fails.push('undone should clear the Medical Rest and its reason');
// cap: 3 spells already in the month -> a new one is refused, but a day next to a spell joins it
// (the spells sit on fixed days of today's month, each apart from the others and from today)
const dom = Number(today.slice(8)), day = (n) => today.slice(0, 8) + String(n).padStart(2, '0');
const three = (dom >= 9 ? [1, 3, 5] : [dom + 3, dom + 5, dom + 7]).map(day);
st.state.days = {}; three.forEach((d) => { st.state.days[d] = st.normalizeDay({ date:d, rest:{ workout:'medical' }, m:{ medical:{ why:'x' } } }, d); }); stats.recompute();
if (!tryRun({ date:today, habit:'workout', status:'medical', why:'another injury here' })) fails.push('Coach must refuse a 4th injury in the same calendar month');
if (dom >= 9) { const j = tryRun({ date:day(6), habit:'workout', status:'medical', why:'same injury, next day' }); if (j) fails.push('a day next to a spell joins it and is not refused for the cap, got: ' + j); }
console.log(fails.length ? 'medical-rest: FAIL\n  ' + fails.join('\n  ') : 'medical-rest: ok');
process.exit(fails.length ? 1 : 0);
