// Check: calories paused, protein goal (Dec 27 2026). With targets.eatBy = 'protein' the Eat enough habit is hit at
// targets.pro: Cal AI protein at or over it checks the day, a short number only unchecks a past day, and calories do
// nothing. Light eating days and the monthly calorie rule are off. Also: Train may now carry 4 rest days a week
// (3 full-body days + 1 light + 3 rest). Run: node test/protein-goal.mjs
const fails = [];
const ok = (cond, what) => { if (!cond) fails.push(what); };
globalThis.window = globalThis; globalThis.localStorage = { getItem(){ return null; }, setItem(){}, removeItem(){} };
const el = new Proxy(function(){}, { get:(t, k) => k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : k === 'textContent' || k === 'innerHTML' || k === 'value' ? '' : el, set:() => true, apply:() => el });
globalThis.document = { querySelector:() => el, querySelectorAll:() => [], getElementById:() => el, createElement:() => el, contains:() => false, addEventListener(){}, body:el, documentElement:{ setAttribute(){}, removeAttribute(){}, style:{ setProperty(){} } } };
globalThis.matchMedia = () => ({ matches:false, addEventListener(){} });
globalThis.requestAnimationFrame = () => 0; globalThis.innerWidth = 390; globalThis.innerHeight = 844;
const st = await import('../src/js/core/state.js');
const stats = await import('../src/js/core/stats.js');
const body = await import('../src/js/features/body.js');
const coach = await import('../src/js/features/coach.js');
const { addDays } = await import('../src/js/core/utils.js');

const eat = { id:'eat', name:'Eat enough', target:'x', color:'x2', since:'2000-01-01', pauses:[], restPerWeek:1, restManual:true, extraCap:0 };
const train = { id:'workout', name:'Train', target:'x', color:'workout', since:'2000-01-01', pauses:[], restPerWeek:4, lightPerWeek:1, maxPerWeek:3, restFull:true, restFullMax:1 };
// a habit that is never checked keeps days short of a clean sweep (the sweep burst needs a real window)
const read = { id:'read', name:'Read', target:'25 minutes', color:'read', since:'2000-01-01', pauses:[] };
const fresh = (targets) => { st.state.settings = st.normalizeSettings({ version:1, habits:[eat, train, read], targets:targets || {} }); st.state.days = {}; stats.recompute(); };
const MON = '2026-11-02', day = (i) => addDays(MON, i);
const done = (d) => !!(st.state.days[d] && st.state.days[d].done.eat);
const log = (d, m) => body.commitMetrics(d, Object.assign({}, body.metricsOf(d), m), body.metricsOf(d), false);

// default stays calories
fresh({});
ok(!st.eatByProtein() && st.T().eatBy === 'cal', 'default eatBy is cal');
log(day(0), { pro:200, cal:2000 }); ok(!done(day(0)), 'calorie mode: protein alone does not check');

// protein mode
fresh({ eatBy:'protein', pro:160 });
ok(st.eatByProtein(), 'eatBy protein is on');
ok(st.habitTarget(st.habitById('eat'), day(1)) === '160g+ protein in Cal AI', 'row target reads the protein goal, got ' + st.habitTarget(st.habitById('eat'), day(1)));
ok(!st.lightEatOn(), 'light eating days are off in protein mode');
log(day(1), { cal:1500, pro:165 }); ok(done(day(1)), '165g protein checks the day, whatever the calories');
log(day(2), { cal:3500, pro:120 }); ok(!done(day(2)), '3,500 calories with 120g protein does not check');
log(day(1), { pro:150 }); ok(!done(day(1)), 'a corrected protein total under the goal unchecks a past day');
log(day(1), { pro:170 }); ok(done(day(1)), 'and back over it checks again');
ok(body.weightTrend().rec === null || body.weightTrend().rec.paused || body.weightTrend().need, 'calorie rule is paused (or not enough weigh-ins)');
// enough Sunday weigh-ins for the rule to run: it must report paused, not a calorie change
fresh({ eatBy:'protein', pro:160 });
['2026-10-04', '2026-10-11', '2026-10-18', '2026-10-25'].forEach((d, i) => { st.state.days[d] = st.normalizeDay({ date:d, m:{ weight:160 + i*0.1 } }, d); });
const wt = body.weightTrend();
ok(wt.rec && wt.rec.paused && wt.rec.delta === 0, 'with weigh-ins, the calorie rule says paused, got ' + JSON.stringify(wt.rec));

// Train: 3 full-body + 1 light + 3 rest = every day held
fresh({ eatBy:'protein', pro:160 });
ok(st.habitById('workout').restPerWeek === 4, 'Train keeps 4 rest days a week (cap raised from 3), got ' + st.habitById('workout').restPerWeek);
const wk = { 0:'done', 1:'rest', 2:'done', 3:'light', 4:'done', 5:'rest', 6:'rest' };
Object.keys(wk).forEach((i) => { const d = day(+i), doc = { date:d, done:{}, extras:{}, rest:{} };
  if (wk[i] === 'done') doc.done.workout = 1; else if (wk[i] === 'light') doc.rest.workout = 'light'; else doc.rest.workout = 1;
  st.state.days[d] = st.normalizeDay(doc, d); });
stats.recompute();
ok(st.state.stats.habits.workout.heldBest >= 7, '3 full-body + 1 light + 3 rest holds all 7 days, best ' + st.state.stats.habits.workout.heldBest);

// Coach: set_targets takes eatBy, refuses junk; rules mention the pause
const tg = coach.coachToolForTest('set_targets');
fresh({});
let err = null; try { tg.run({ changes:{ eatBy:'protein' } }); } catch (e) { err = String(e.message || e); }
ok(!err && st.eatByProtein(), 'Coach set_targets eatBy protein works, got ' + err);
err = null; try { tg.run({ changes:{ eatBy:'keto' } }); } catch (e) { err = String(e.message || e); }
ok(/eatBy is/.test(err || ''), 'Coach refuses an unknown eatBy');

console.log('protein-goal: ' + (fails.length ? 'FAIL\n  ' + fails.join('\n  ') : 'ok'));
process.exit(fails.length ? 1 : 0);
