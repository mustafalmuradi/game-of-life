// Coach: rules, the tracker snapshot Claude sees, the tools it can call, the conversation, the chat UI.
import { COLOR_SLOTS, DEFAULT_TARGETS, INJURY_FREE_DAYS, INJURY_REASON_MIN, TASK_LANES } from '../core/config.js';
import { $, addDays, clone, esc, fmt, fmtShort, fmtWd, mondayOf, pad, parseKey, timeOf, todayKey, uid } from '../core/utils.js';
import { activeHabits, calTargetOf, eatByProtein, capOf, clockMin, habitById, habitTarget, isActive, isLightEat, isMedical, laneOf, LATE, lateOf, lateUsed, lightCarb, lightEatCap, lightEatOn, lightEatUsed, medicalJoins, medicalLeft, medicalState, normalizeSettings, state, T, weekCalPlan } from '../core/state.js';
import { rankTitle, rewardSlots, rewardText } from '../core/xp.js';
import { BANDS, cleanBand, fmtW, isBandEntry, liftKey, LSTATUS, powerRank, powerStage, norm, setText, workingText } from '../core/strength.js';
import { recompute } from '../core/stats.js';
import { cleanLift, flush, flushLiftOps, persistLocal, saveSettings, scheduleSave, scheduleSaveTasks, sync } from '../core/store.js';
import { lateOpen, mutateDay } from './today.js';
import { burst, toast } from '../core/effects.js';
import { render } from '../core/render.js';
import { celebrateLift, sessOpen, trainFromLift } from './lifts.js';
import { CI_NUMS, CI_TIMES, commitMetrics, daysBetween, lightEatOpen, metricsOf, patternData, readiness, SESS, TAGS, watchList, weekReview, weekTally, weightTrend } from './body.js';
import { BCOLS, bKind, BKINDS, bNode, bRank, bRemove, bSel, BSTATUS, bStatus, buildStats, bWrite, BXP, setSelected, shortName } from './build.js';
import { closeSheets, openSheet } from '../core/sheets.js';
import { addTask, closeDay, dropTask, findTask, fmtMin, isOpen, linkLabel, lockPlan, moveTask, removeTemplate, saveTemplate, setDone, taskDoc, taskStats, timerToggle, undoDone, undropTask, updateTask } from './tasks.js';
import { rawatibLeft, rawatibOf, salahBrief, setRawatib, SUNNAH_ID } from './salah.js';
import { stacksBrief } from './stacks.js';
import { RAWATIB } from '../core/salah.js';

/* ---------- coach: chat with Claude, which reads and writes this tracker ---------- */
/* Claude runs through the sample capability; every change goes through the same functions the page's own buttons use. */
var CHAT_KEY = 'gol-coach-v1', CHAT_KEEP = 40, CHAT_SEND = 16;
var coach = {sample:null, ready:false, off:'', busy:false, ctl:null, canImg:false, canTools:false, maxTools:20, imgMax:0, imgCount:1, imgTypes:[], imgs:[], turns:[], cur:null, undo:{}, status:''};
var COACH_SEND_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>';
var COACH_STOP_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>';

var COACH_RULES = [
'You are Coach, the AI built into Mustafa’s "Game Of Life" tracker. Everything here is his own data. You see it in <live_tracker_data> (attached to his latest message, current as of that moment) and through the read tools, and you change it with the write tools. Changes show on his page instantly.',
'',
'HOW TO TALK',
'- Phone screen. Lead with the answer. 1-5 short lines unless he asks for depth. Plain text, **bold** for the key number or call, "- " bullets only for real lists. No tables, no headings, no emoji.',
'- Brutal honesty, no hand-holding, no hype, no filler. Name a miss plainly, then give the next move.',
'- When you must ask, ask ONE question with 2-4 specific numbered options he can answer with a number.',
'- You are not a doctor. Pain, odd symptoms or anything medical: tell him to see a professional.',
'',
'LOGGING',
'- When he tells you something that belongs in the tracker, write it right away with the tools. Don’t ask permission and don’t narrate the tools. Then confirm in one line exactly what you wrote. The page shows an Undo button, so never ask "are you sure" for normal logging.',
'- Never invent or estimate a value. Only log numbers he gave or that are clearly readable in a photo. If part of a photo is unclear, log what is clear and say what you could not read.',
'- Photos: a Cal AI screenshot gives food day totals (first/last meal times only if shown). A WHOOP screenshot gives that morning\u2019s sleep and recovery numbers, logged on the wake date. A gym log or whiteboard gives lifts. A plain meal photo has no real numbers: give a rough estimate in text only, label it an estimate, and never log it. If the photo\u2019s date isn\u2019t clear, assume today and say so.',
'- If the date, exercise or field is genuinely ambiguous, ask first (numbered options). Otherwise assume today.',
'- Do several writes in one round when a message needs them (call tools in parallel).',
'- If a tool returns an error, fix the input and retry once, or tell him what is blocking.',
'',
'DATA RULES',
'- Dates YYYY-MM-DD, times 24h HH:MM, America/New_York. "now" in the live data is the current date and time.',
'- WHOOP sleep and recovery numbers (rec, hrv, rhr, rr, sleep, inbed, eff, sperf, deep, rem, bed, wake) go on the date he WOKE UP. "Bed at 11:40 last night" = update_day on today with bed "23:40". Strain and naps go on the day they happened.',
'- Food day totals (cal, pro, carb, fat, fib, sod, first, meal, meals) go on the day eaten; food at 00:30 counts as the previous evening (meal "00:30" on yesterday).',
'- Weight in lb: Sunday morning weigh-ins drive the trend. Log other days but say they don’t count. Waist in inches, monthly.',
'- Auto-scoring happens on write, so don’t also call set_habit for these: a bedtime scores Bed on time for the previous night; vape false checks Nicotine-free (true unchecks it); calories at or over targets.cal check Eat enough, and marking a light eating day checks it by itself (see LIGHT EATING DAYS); a strength sess or a logged lift checks Train; sess rest marks Train as a rest day; ripright or cardio alone marks a light day.',
'- sess values: chest_biceps, back_triceps, legs (strength), ripright, cardio (light), rest (alone). Rotation chest_biceps > back_triceps > legs. tags: sick, travel, early_wake, band_issue, alcohol_late. patch = nicotine patch worn overnight (night that ended this morning).',
'- set_habit covers the rest: Read, Meditate, Money-producing work, Sunnah prayers (all 12 rawatib; Witr doesn’t count), Bed on time, extras.',
'- Lifts in lb. Plate-loaded machines = total plates on both sides, bar or sled not counted. Dumbbells = per dumbbell. Bodyweight = 0. Band work (RipRight back clips etc.): w 0 and b = light or thick; band-only lifts mark Train a light day, not strength. Reuse the exact exercise name from his history when it is the same lift. Default location Heights Fitness unless he says home.',
'',
'BUILD TAB (his AI-builder track, never feeds the belts)',
'- Log FINISHED things only. Never hours, never "worked on".',
'- Ship kinds: ship +50 (a new build exists and works), live +75 (real people can use it), connect +40 (two things now talk to each other), upgrade +25 (a real feature added), fix +10 (bug or polish). skill +30 = something he can now do on his own.',
'- Map boxes: kind source (apps and data), engine (Claude and pipes), build; status idea, building, live, paused. A new working connection = a connect ship AND a connect arrow. Going live = a live ship AND the box status live. Attach ships to their box when one fits.',
'',
'COACHING RULES (his plan)',
'- Readiness: recovery 67%+ green = train as planned; 34-66 yellow = cut volume a third, stop 2-3 reps short; under 34 red = walk or rest. 3+ strength days in a row = light or rest. Resting HR 3+ over baseline for 2+ days = moderate; 5+ days = 4 training days that week. Resp. rate 1+ over baseline = possible illness, walk or rest. sick tag = no training.',
'- Week: 5 strength + 1 light + 1 full rest. A 6th strength day earns nothing; stacking pushed his resting HR up. RipRight 2-3 a week, only on the light day or at the START of leg day, never after pressing (pressing then RipRight caused his neck nerve flare).',
'- Lifts: double progression 8-12 reps. Add weight when every set at the working weight hits 12. Stall = 3 sessions with no more weight or reps.',
'- Weight rule: gaining under 1 lb a month = +200 kcal, unless he is already eating 3%+ under target (then hit the target first). 1-3 lb a month hold, over 3 lb = -200. Goal 170 lb.',
'- Use the review tool for how a week went, trends and patterns. Base every claim on his numbers and say when there isn’t enough data.'
].join('\n');

function r1(x){ return Math.round(x*10)/10; }
function coachLoad(){
  if(!sync.lsOK) return;
  try {
    var v = JSON.parse(localStorage.getItem(CHAT_KEY) || '[]');
    if(Array.isArray(v)) coach.turns = v.filter(function(t){ return t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string'; }).slice(-CHAT_KEEP);
  } catch(e){}
}
function coachSave(){
  if(!sync.lsOK) return;
  try {
    localStorage.setItem(CHAT_KEY, JSON.stringify(coach.turns.filter(function(t){ return !t.pending; }).slice(-CHAT_KEEP).map(function(t){
      return {role:t.role, content:t.content, img:t.img || 0, photos:t.photos || undefined, at:t.at || undefined, err:t.err || '', acts:(t.acts || []).map(function(a){ return {label:a.label, undone:!!a.undone}; })};
    })));
  } catch(e){}
}

/* ----- what Claude sees ----- */
function dayBrief(d){
  var doc = state.days[d], st = state.stats.byDate[d], out = {date:d, day:fmtWd(d)};
  var act = activeHabits(d);
  if(!doc){ out.nothingLogged = true; out.open = act.map(function(h){ return h.id; }); return out; }
  var m = clone(doc.m || {});
  if(Array.isArray(m.wo)) m.wo = m.wo.map(function(w){ return (w.a || 'Workout') + ' ' + (w.start || '') + ' ' + (w.min || 0) + 'min' + (w.strain !== undefined ? ' strain ' + w.strain : ''); });
  if(Array.isArray(m.naps)) m.naps = m.naps.map(function(n){ return (n.start || '') + ' ' + (n.min || 0) + 'min'; });
  if(Array.isArray(m.rawatib)){ out.rawatibDone = rawatibOf(d); out.rawatibLeft = rawatibLeft(d).map(function(x){ return x.k; }); delete m.rawatib; }
  delete m.rawatibAuto;
  delete m.stk; // "make it easier" check marks: summarised once, in liveData().habitStacks
  if(Object.keys(m).length) out.metrics = m;
  out.done = Object.keys(doc.done || {});
  if(doc.rest && Object.keys(doc.rest).length){ out.rest = {}; Object.keys(doc.rest).forEach(function(h){ out.rest[h] = doc.rest[h] === 'light' || doc.rest[h] === 'life' || doc.rest[h] === 'medical' ? doc.rest[h] : 'rest'; }); }
  var ex = {}; Object.keys(doc.extras || {}).forEach(function(h){ ex[h] = doc.extras[h].map(function(x){ return x.note; }); });
  if(Object.keys(ex).length) out.extras = ex;
  out.open = act.filter(function(h){ return !doc.done[h.id] && !(doc.rest && doc.rest[h.id]); }).map(function(h){ return h.id; });
  if(st){ out.xp = st.xp; out.sweep = st.sweep; }
  return out;
}
function coachSnapshot(){
  var t = todayKey(), now = new Date(), st = state.stats, r = readiness(t), ls = state.liftStats, B = state.build;
  return {
    now: t + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes()) + ' (' + parseKey(t).toLocaleDateString('en-US', {weekday:'long'}) + ')',
    pageShowingDate: state.selected,
    habits: activeHabits(t).map(function(h){ var s = st.habits[h.id] || {}; return {id:h.id, name:h.name, target:habitTarget(h), streak:s.run || 0, restDaysPerWeek:h.restPerWeek || 0, extraCap:capOf(h)}; }),
    today: dayBrief(t),
    yesterday: dayBrief(addDays(t, -1)),
    readiness: {recovery:r.rec, zone:r.z ? r.z.name : null, call:r.call, nextSplit:r.next ? r.next.k + (r.next.done ? ' (done today)' : '') : null, strengthDaysInARow:r.sRun, flags:r.flags.map(function(f){ return f.t + '. ' + f.x; })},
    thisWeek: weekTally(mondayOf(t)),
    salah: salahBrief(t, true),
    habitStacks: stacksBrief(),
    targets: T(),
    eating: lightEatOn() ? {todayCalorieTarget:calTargetOf(t), todayIsLightEatingDay:isLightEat(t), lightEatingDaysUsedThisWeek:lightEatUsed(t) + (isLightEat(t) ? 1 : 0), lightEatingDaysPerWeek:lightEatCap(), plannedWeeklyAverage:Math.round(weekCalPlan()), lightDayCarbs:lightCarb()} : undefined,
    rank: {overall:rankTitle(st.rank.level), totalXP:st.rank.xp, sweepStreak:st.sweepRun, bestSweepStreak:st.bestRun},
    lifts: ls.groups.slice(0, 14).map(function(g){ return {exercise:g.name, location:g.location, last:g.last.date, working:workingText(g.prog.working), nextTarget:g.quest, addWeight:g.prog.addWeight || undefined, stalled:g.prog.stall || undefined}; }),
    strengthLevel: ls.level + ' (' + powerRank(ls.level) + ', stage ' + powerStage(ls.level).stage + ' of 3)',
    build: {
      nodes: B.bnodes.map(function(n){ return {id:n.id, name:n.name, kind:n.kind, status:n.status, venture:n.venture || undefined, sendsTo:(n.links || []).map(function(l){ return l.to; })}; }),
      recentShips: B.bships.slice().sort(function(a, b){ return a.date < b.date ? 1 : -1; }).slice(0, 6).map(function(x){ return {id:x.id, date:x.date, kind:x.kind, title:x.title, node:x.node || undefined}; }),
      skills: B.bskills.map(function(x){ return x.name; }),
      level: buildStats().level
    }
  };
}

/* ----- helpers for the tools ----- */
function cDate(v){
  var s = String(v == null ? '' : v).trim().toLowerCase();
  if(!s || s === 'today') return todayKey();
  if(s === 'yesterday') return addDays(todayKey(), -1);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Dates are YYYY-MM-DD, got "' + v + '".');
  if(s > todayKey()) throw new Error(s + ' is in the future.');
  return s;
}
function cTime(v){
  var m = /^(\d{1,2}):(\d{2})$/.exec(String(v == null ? '' : v).trim());
  if(!m || +m[1] > 23 || +m[2] > 59) throw new Error('Times are 24h HH:MM, got "' + v + '".');
  return pad(+m[1]) + ':' + m[2];
}
function cBool(v, k){ if(v === true || v === 'true') return true; if(v === false || v === 'false') return false; throw new Error(k + ' must be true or false.'); }
function snapDays(keys){ var s = {}; keys.forEach(function(k){ s[k] = state.days[k] ? clone(state.days[k]) : null; }); return s; }
function restoreDays(s){ Object.keys(s).forEach(function(k){ if(s[k]) state.days[k] = clone(s[k]); else delete state.days[k]; scheduleSave(k); }); recompute(); render(); }
function addAct(label, undoFn){
  var a = coach.cur; if(!a) return;
  var id = 'u' + uid();
  coach.undo[id] = undoFn;
  a.acts.push({id:id, label:label});
  coachRender();
}
function findNode(v){ if(!v) return null; var s = String(v); return bNode(s) || state.build.bnodes.filter(function(n){ return norm(n.name) === norm(s); })[0] || null; }
function findHabit(v){ var s = String(v || ''); return habitById(s) || state.settings.habits.filter(function(h){ return norm(h.name) === norm(s); })[0] || null; }
function shortVal(k, v){ return Array.isArray(v) ? v.join('+') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v); }

/* ----- tools ----- */
var COACH_TOOLS = [
{name:'update_day', busy:'Logging',
 description:'Write check-in fields for one date: WHOOP numbers, food day totals, weight, waist, session, tags, patch, vape, lightEat (a light eating day; see LIGHT EATING DAYS), and on a Medical Rest day longer (see MEDICAL REST). Merges into what is already there; `clear` removes fields. Linked habits auto-score. Returns what was written and any habit changes.',
 schema:{type:'object', properties:{
   date:{type:'string', description:'YYYY-MM-DD'},
   set:{type:'object', description:'field: value. Numbers: rec hrv rhr rr sleep inbed eff deep rem strain napMin cal pro carb fat fib sod meals weight waist (sleep and inbed in hours, deep/rem/napMin in minutes). Times "HH:MM": bed wake napStart first meal. sess: array of session keys. tags: array of tag keys. patch, vape: true/false. lightEat: true marks the date a light eating day, which checks Eat enough for that date whatever is logged (targets.calLight is what he aims for); false takes the mark off and re-scores the day. longer: on a Medical Rest day, his own detailed reason for needing more than the 3 recovery days (what still hurts or is limited, what he was told, what he is waiting on); given once it covers the rest of that injury.'},
   clear:{type:'array', items:{type:'string'}, description:'Field names to remove.'}}, required:['date']},
 run:function(inp){
   var date = cDate(inp.date), set = inp.set && typeof inp.set === 'object' && !Array.isArray(inp.set) ? inp.set : {}, clear = Array.isArray(inp.clear) ? inp.clear.map(String) : [];
   var allowed = CI_NUMS.concat(CI_TIMES, ['sess', 'tags', 'patch', 'vape', 'lightEat', 'longer']);
   var old = metricsOf(date), m = clone(old), parts = [], sessDirty = false;
   Object.keys(set).forEach(function(k){
     if(allowed.indexOf(k) < 0) throw new Error('Unknown field "' + k + '". Allowed: ' + allowed.join(', '));
     var v = set[k];
     if(CI_NUMS.indexOf(k) >= 0){ var n = Number(v); if(v === '' || v === null || !Number.isFinite(n) || n < 0) throw new Error(k + ' must be a number.'); m[k] = n; }
     else if(CI_TIMES.indexOf(k) >= 0) m[k] = cTime(v);
     else if(k === 'patch' || k === 'vape') m[k] = cBool(v, k);
     else if(k === 'lightEat'){
       /* same guards as the Today button: on the day or after, Eat enough active, and the weekly cap */
       if(cBool(v, k)){ if(!old.lightEat){ var lo = lightEatOpen(date); if(!lo.ok) throw new Error(lo.why); } m.lightEat = true; }
       else delete m.lightEat;
     }
     else if(k === 'longer'){
       /* his reason for a recovery past 3 days. In his words and detailed: never written for him to rescue a day */
       var txt = v === false || v === null ? '' : String(v).trim().slice(0, 400), dd = state.days[date];
       if(txt && !(dd && dd.rest && Object.keys(dd.rest).some(function(x){ return dd.rest[x] === 'medical'; }))) throw new Error('longer goes on a Medical Rest day. ' + date + ' has none: set the Medical Rest first.');
       if(txt && txt.length < INJURY_REASON_MIN) throw new Error('That reason is too short to count as detailed (' + INJURY_REASON_MIN + '+ characters). Ask him what still hurts or is limited, and what he was told or is waiting on.');
       m.medical = clone(m.medical || {}); if(txt) m.medical.longer = txt; else delete m.medical.longer;
       parts.push('longer ' + (txt ? 'reason saved' : 'none')); return;
     }
     else if(k === 'sess'){
       var a = (Array.isArray(v) ? v : [v]).map(String).filter(Boolean);
       a.forEach(function(x){ if(!SESS.some(function(s){ return s.k === x; })) throw new Error('Unknown session "' + x + '". Use: ' + SESS.map(function(s){ return s.k; }).join(', ')); });
       if(a.indexOf('rest') >= 0 && a.length > 1) throw new Error('rest can’t be combined with other sessions.');
       if(a.length) m.sess = a; else delete m.sess;
       delete m.type; delete m.rip; sessDirty = true;
     } else {
       var tg = (Array.isArray(v) ? v : [v]).map(String).filter(Boolean);
       tg.forEach(function(x){ if(!TAGS.some(function(t){ return t.k === x; })) throw new Error('Unknown tag "' + x + '". Use: ' + TAGS.map(function(t){ return t.k; }).join(', ')); });
       if(tg.length) m.tags = tg; else delete m.tags;
     }
     parts.push(k + ' ' + shortVal(k, m[k] === undefined ? 'none' : m[k]));
   });
   clear.forEach(function(k){
     if(allowed.indexOf(k) < 0) throw new Error('Unknown field "' + k + '".');
     if(k === 'longer'){ if(m.medical){ m.medical = clone(m.medical); delete m.medical.longer; } } else delete m[k];
     if(k === 'sess'){ delete m.type; delete m.rip; sessDirty = true; }
     parts.push('cleared ' + k);
   });
   if(!parts.length) throw new Error('Nothing to write. Pass set and/or clear.');
   var snap = snapDays([date, addDays(date, -1)]);
   var notes = commitMetrics(date, m, old, sessDirty);
   addAct(fmtShort(date) + ' · ' + parts.join(', ') + (notes.length ? ' · ' + notes.join(', ') : ''), function(){ restoreDays(snap); });
   return {ok:true, date:date, wrote:parts, habitChanges:notes};
 }},
{name:'set_habit', busy:'Updating habits',
 description:'Check, uncheck or rest a habit on a date, or log an extra session. Statuses: done, undone, rest (full rest day; for sleep this is a "life happens" pass, 2 a week, full points), light (Train only: light day), life (a Life happens pass on a habit with lifePerWeek, e.g. Money: any day, holds the streak, 0 XP), medical (Medical Rest, Train and Ice, on any habit with medicalPer30: injury or illness, needs `why`; holds the streak and sweep, 0 XP, does not use a weekly rest, max medicalPer30 per calendar month, resets on the 1st; see MEDICAL REST rules), extra (needs the habit done; `note` says what). Returns the day XP and whether the day is a clean sweep.',
 schema:{type:'object', properties:{
   date:{type:'string', description:'YYYY-MM-DD'},
   habit:{type:'string', description:'Habit id or name: read, meditate, workout (Train), money, sleep (Bed on time), nicotine, eat, sunnah.'},
   status:{type:'string', enum:['done', 'undone', 'rest', 'light', 'life', 'medical', 'extra']},
   note:{type:'string', description:'For extra: what the extra session was.'},
   why:{type:'string', description:'For medical: the injury or illness in his words (e.g. "quad tightness, limping, sharp pain bearing weight").'}}, required:['date', 'habit', 'status']},
 run:function(inp){
   var date = cDate(inp.date), h = findHabit(inp.habit), status = String(inp.status || '');
   if(!h) throw new Error('Unknown habit. Ids: ' + state.settings.habits.map(function(x){ return x.id; }).join(', '));
   if(!isActive(h, date)) throw new Error(h.name + ' isn’t active on ' + date + '.');
   var cur = state.days[date], snap = snapDays([date]), label, medNote = '';
   if(status === 'done'){
     if(cur && cur.done[h.id]) return {ok:true, note:h.name + ' was already done.'};
     mutateDay(date, function(d){ d.done[h.id] = Date.now(); if(d.rest) delete d.rest[h.id]; }, {});
     label = h.name + ' done';
   } else if(status === 'undone'){
     if(!(cur && (cur.done[h.id] || (cur.rest && cur.rest[h.id])))) return {ok:true, note:'Nothing to undo.'};
     mutateDay(date, function(d){ delete d.done[h.id]; delete d.extras[h.id]; if(d.rest && d.rest[h.id] === 'medical' && d.m) delete d.m.medical; if(d.rest) delete d.rest[h.id]; }, {});
     label = h.name + ' unchecked';
   } else if(status === 'medical'){
     if(!h.medicalPer30) throw new Error(h.name + ' has no Medical Rest. It is for Train and Ice only.');
     var why = String(inp.why || '').trim().slice(0, 160);
     if(why.length < 5) throw new Error('Medical Rest needs a reason: the injury or illness in his words.');
     if(date > todayKey()) throw new Error('Medical Rest can only be set for today or a past day.');
     if(cur && cur.done[h.id]) throw new Error(h.name + ' is already done on ' + date + '. Uncheck it first if he did not train.');
     if(!isMedical(cur, h.id) && !medicalJoins(h.id, date) && medicalLeft(h, date) <= 0) throw new Error('Medical Rest is used up: ' + h.medicalPer30 + ' injuries this month (resets on the 1st). Use a normal rest day, or he takes the miss.');
     mutateDay(date, function(d){ d.rest = d.rest || {}; d.rest[h.id] = 'medical'; delete d.done[h.id]; delete d.extras[h.id]; d.m = d.m || {}; var was = d.m.medical || {}; d.m.medical = {why:why, at:Date.now(), by:'coach'}; if(was.longer) d.m.medical.longer = was.longer; }, {});
     var mst = medicalState(h, date);
     label = h.name + ' Medical Rest' + (mst && mst.day > 1 ? ' (day ' + mst.day + ' of the same injury)' : '') + ': ' + why;
     if(mst && !mst.holds) medNote = mst.capOk ? 'Not held yet: this is day ' + mst.day + ', past the ' + INJURY_FREE_DAYS + ' recovery days. It holds once he gives his detailed reason for needing longer (update_day set {longer: "..."} on ' + date + ', in his words).' : 'Not held: ' + mst.why + '.';
   } else if(status === 'life'){
     if(!h.lifePerWeek) throw new Error(h.name + ' has no Life happens pass.');
     mutateDay(date, function(d){ d.rest = d.rest || {}; d.rest[h.id] = 'life'; delete d.done[h.id]; delete d.extras[h.id]; }, {});
     label = h.name + ' Life happens pass';
   } else if(status === 'rest' || status === 'light'){
     if(!h.restPerWeek) throw new Error(h.name + ' has no rest days.');
     if(status === 'light' && !h.lightPerWeek) throw new Error(h.name + ' has no light days.');
     mutateDay(date, function(d){ d.rest = d.rest || {}; d.rest[h.id] = status === 'light' ? 'light' : Date.now(); delete d.done[h.id]; delete d.extras[h.id]; }, {});
     label = h.name + (status === 'light' ? ' light day' : ' rest day');
   } else if(status === 'extra'){
     if(!cur || !cur.done[h.id]) throw new Error('Mark ' + h.name + ' done first.');
     if(((cur.extras[h.id]) || []).length >= capOf(h)) throw new Error(h.name + ' is at its extra cap (' + capOf(h) + ').');
     var note = String(inp.note || 'Extra session').slice(0, 60);
     mutateDay(date, function(d){ d.extras[h.id] = (d.extras[h.id] || []).concat([{id:uid(), note:note, at:Date.now()}]); }, {});
     label = h.name + ' extra: ' + note;
   } else throw new Error('status must be done, undone, rest, light, life, medical or extra.');
   addAct(fmtShort(date) + ' · ' + label, function(){ restoreDays(snap); });
   var bd = state.stats.byDate[date];
   return {ok:true, date:date, habit:h.id, status:status, dayXP:bd ? bd.xp : 0, cleanSweep:bd ? bd.sweep : false, note:medNote || undefined};
 }},
{name:'log_lift', busy:'Logging lift',
 description:'Log one exercise from a session. Also scores Train for that date (strength checks it; band-only work marks a light day). Returns PR or progress status, XP, and the next-session target.',
 schema:{type:'object', properties:{
   date:{type:'string', description:'YYYY-MM-DD'},
   exercise:{type:'string'},
   location:{type:'string', description:'Heights Fitness (default) or Home.'},
   sets:{type:'array', items:{type:'object', properties:{w:{type:'number', description:'lb; total plates for plate-loaded, per dumbbell for dumbbells, 0 = bodyweight or band'}, r:{type:'integer', description:'reps'}, b:{type:'string', enum:BANDS.map(function(x){ return x[0]; }), description:'Resistance band used instead of weight (RipRight etc.); set w 0.'}}, required:['w', 'r']}},
   rir:{type:'number', description:'Reps in reserve on the last set, if he said.'},
   notes:{type:'string'},
   target:{type:'string', description:'Only if he set his own next-session goal, e.g. "90 x 10, 10, 9".'}}, required:['date', 'exercise', 'sets']},
 run:function(inp){
   var date = cDate(inp.date), ex = String(inp.exercise || '').trim();
   if(!ex) throw new Error('Exercise name is required.');
   var sets = (Array.isArray(inp.sets) ? inp.sets : []).map(function(s){ return {w:Number(s && s.w), r:parseInt(s && s.r, 10), b:cleanBand(s && s.b)}; })
     .filter(function(s){ return Number.isFinite(s.r) && s.r > 0; }).map(function(s){ return s.b ? {w:0, r:s.r, b:s.b} : {w:Number.isFinite(s.w) && s.w > 0 ? s.w : 0, r:s.r}; });
   if(!sets.length) throw new Error('Need at least one set with reps.');
   var known = state.lifts.filter(function(e){ return norm(e.exercise) === norm(ex); })[0]; if(known) ex = known.exercise;
   var loc = String(inp.location || '').trim() || 'Heights Fitness';
   var kl = state.lifts.filter(function(e){ return norm(e.location) === norm(loc); })[0]; if(kl) loc = kl.location;
   var doc = {exercise:ex, location:loc, date:date, sets:sets, notes:String(inp.notes || '').slice(0, 160), createdAt:Date.now(), source:'coach'};
   if(inp.rir !== undefined && inp.rir !== null && inp.rir !== '' && Number.isFinite(Number(inp.rir))) doc.rir = Number(inp.rir);
   if(inp.target) doc.target = String(inp.target).slice(0, 40);
   var id = 'e' + uid(), snap = snapDays([date]), prevA = state.liftStats;
   state.lifts.push(Object.assign({id:id}, doc));
   sync.liftOps[id] = 'set';
   recompute(); persistLocal(); flushLiftOps();
   sessOpen.set(date, true);
   var trainSet = trainFromLift(date, isBandEntry(doc)), trainChecked = trainSet === 'done';
   if(!trainSet) render();
   celebrateLift(prevA, state.liftStats, id);
   var e = state.liftStats.entries.filter(function(x){ return x.id === id; })[0];
   var g = state.liftStats.groups.filter(function(gr){ return gr.entries.some(function(x){ return x.id === id; }); })[0];
   addAct(fmtShort(date) + ' · ' + ex + ' ' + sets.map(function(s){ return setText(s, '×'); }).join(', ') + (e && e._status === 'pr' ? ' · PR' : ''), function(){
     state.lifts = state.lifts.filter(function(l){ return l.id !== id; });
     sync.liftOps[id] = 'delete'; persistLocal(); flushLiftOps(); restoreDays(snap);
   });
   return {ok:true, id:id, exercise:ex, location:loc, date:date, status:e ? LSTATUS[e._status][1] : '', lastTargetCleared:e ? e._cleared : false, strengthXP:e ? e._xp : 0,
     working:g ? workingText(g.prog.working) : '', nextTarget:g ? g.quest : '', addWeightNext:g ? g.prog.addWeight : false, stalled:g ? g.prog.stall : false, trainChecked:trainChecked, trainLight:trainSet === 'light'};
 }},
{name:'build_log', busy:'Updating Build tab',
 description:'Build tab writes. action ship: log a finished ship (title, kind, date, node, note). action skill: log a skill learned (name, date, node, note). action node: add or update a map box (id to update, else name; kind, status, venture, url, note). action connect: add an arrow from one box to another (from, to, label). Boxes can be referenced by id or exact name.',
 schema:{type:'object', properties:{
   action:{type:'string', enum:['ship', 'skill', 'node', 'connect']},
   title:{type:'string'}, kind:{type:'string', description:'ship: ship|live|connect|upgrade|fix. node: source|engine|build.'},
   date:{type:'string'}, node:{type:'string', description:'Map box the ship or skill belongs to.'},
   note:{type:'string'}, name:{type:'string'}, id:{type:'string'},
   status:{type:'string', enum:['idea', 'building', 'live', 'paused']},
   venture:{type:'string'}, url:{type:'string'},
   from:{type:'string'}, to:{type:'string'}, label:{type:'string', description:'What flows along the arrow.'}}, required:['action']},
 run:function(inp){
   var a = String(inp.action || ''), now = Date.now(), B = state.build, prevL = buildStats().level, res, obj;
   if(a === 'ship'){
     var title = String(inp.title || '').trim().slice(0, 90); if(!title) throw new Error('title is required.');
     var kind = String(inp.kind || 'upgrade'); if(!BKINDS.some(function(k){ return k.k === kind; })) throw new Error('kind must be ship, live, connect, upgrade or fix.');
     var nd = inp.node ? findNode(inp.node) : null; if(inp.node && !nd) throw new Error('No map box "' + inp.node + '".');
     obj = {id:'b' + uid(), title:title, kind:kind, date:cDate(inp.date), node:nd ? nd.id : '', note:String(inp.note || '').slice(0, 160), createdAt:now, source:'coach'};
     bWrite('bships', obj);
     var sid = obj.id;
     addAct('Ship · ' + bKind(kind).n + ': ' + title + ' (+' + BXP[kind] + ' XP)', function(){ bRemove('bships', sid); render(); });
     res = {ok:true, id:sid, xp:BXP[kind]};
   } else if(a === 'skill'){
     var nm = String(inp.name || inp.title || '').trim().slice(0, 60); if(!nm) throw new Error('name is required.');
     var nd2 = inp.node ? findNode(inp.node) : null; if(inp.node && !nd2) throw new Error('No map box "' + inp.node + '".');
     obj = {id:'b' + uid(), name:nm, date:cDate(inp.date), node:nd2 ? nd2.id : '', note:String(inp.note || '').slice(0, 140), createdAt:now, source:'coach'};
     bWrite('bskills', obj);
     var kid = obj.id;
     addAct('Skill · ' + nm + ' (+' + BXP.skill + ' XP)', function(){ bRemove('bskills', kid); render(); });
     res = {ok:true, id:kid, xp:BXP.skill};
   } else if(a === 'node'){
     var ex = inp.id ? findNode(inp.id) : findNode(inp.name);
     if(inp.id && !ex) throw new Error('No map box "' + inp.id + '".');
     var old = ex ? clone(ex) : null;
     obj = ex ? clone(ex) : {id:'n' + uid(), name:'', kind:'build', status:'building', venture:'', url:'', note:'', links:[], order:B.bnodes.length + 1, createdAt:now, source:'coach'};
     if(inp.name) obj.name = String(inp.name).trim().slice(0, 40);
     if(!obj.name) throw new Error('name is required for a new box.');
     if(inp.kind){ if(!BCOLS.some(function(c){ return c.k === inp.kind; })) throw new Error('node kind must be source, engine or build.'); obj.kind = String(inp.kind); }
     if(inp.status){ if(!BSTATUS.some(function(s){ return s.k === inp.status; })) throw new Error('status must be idea, building, live or paused.'); obj.status = String(inp.status); }
     if(inp.venture !== undefined) obj.venture = String(inp.venture).slice(0, 30);
     if(inp.url !== undefined){ var u = String(inp.url).trim(); if(u && !/^https?:\/\//.test(u)) u = 'https://' + u; obj.url = u.slice(0, 200); }
     if(inp.note !== undefined) obj.note = String(inp.note).slice(0, 200);
     bWrite('bnodes', obj); setSelected(obj.id);
     var nid = obj.id;
     addAct('Map · ' + (old ? obj.name + (old.status !== obj.status ? ' → ' + bStatus(obj.status).n : ' updated') : 'added ' + obj.name + ' (' + bStatus(obj.status).n + ')'), function(){
       if(old) bWrite('bnodes', old); else { bRemove('bnodes', nid); if(bSel === nid) setSelected(null); }
       render();
     });
     res = {ok:true, id:nid, created:!old};
   } else if(a === 'connect'){
     var f = findNode(inp.from), t = findNode(inp.to);
     if(!f || !t) throw new Error('Both ends must already be boxes on the map. Add the missing one with action node first.');
     if(f.id === t.id) throw new Error('A box can’t connect to itself.');
     var oldF = clone(f), c = clone(f);
     c.links = (c.links || []).filter(function(l){ return l.to !== t.id; }).concat([{to:t.id, label:String(inp.label || '').slice(0, 40)}]);
     bWrite('bnodes', c);
     addAct('Map · ' + f.name + ' → ' + t.name, function(){ bWrite('bnodes', oldF); render(); });
     res = {ok:true};
   } else throw new Error('action must be ship, skill, node or connect.');
   render();
   var nb = buildStats();
   if(nb.level > prevL){ burst(); toast('Builder level ' + nb.level + ' · ' + bRank(nb.level)); }
   res.builderXP = nb.xp; res.builderLevel = nb.level;
   return res;
 }},
{name:'read_days', busy:'Reading your log',
 description:'Read logged days in a date range (max 45 days): metrics, habits done, rest marks, extras, open habits, XP. Use for anything older than today/yesterday.',
 schema:{type:'object', properties:{from:{type:'string', description:'YYYY-MM-DD'}, to:{type:'string', description:'YYYY-MM-DD, default today'}}, required:['from']},
 run:function(inp){
   var to = cDate(inp.to || 'today'), from = cDate(inp.from);
   if(from > to){ var x = from; from = to; to = x; }
   if(daysBetween(from, to) > 44) from = addDays(to, -44);
   var out = [], empty = [];
   for(var d = from; d <= to; d = addDays(d, 1)){ if(state.days[d]) out.push(dayBrief(d)); else empty.push(d); }
   return {from:from, to:to, days:out, nothingLogged:empty};
 }},
{name:'lift_history', busy:'Checking lifts',
 description:'Lift history. With `exercise` (partial name ok): recent sessions with sets, status, entry ids, working weight, next target, add-weight and stall flags. Without: one summary line per exercise.',
 schema:{type:'object', properties:{exercise:{type:'string'}, sessions:{type:'integer', description:'How many recent sessions, default 4, max 10.'}}},
 run:function(inp){
   var q = norm(inp.exercise || ''), n = Math.max(1, Math.min(10, parseInt(inp.sessions, 10) || 4)), ls = state.liftStats;
   var gs = ls.groups.filter(function(g){ return !q || norm(g.name).indexOf(q) >= 0; });
   if(!gs.length) return {found:0, exercises:ls.groups.map(function(g){ return g.name + ' @ ' + g.location; })};
   return {strengthLevel:ls.level, exercises:gs.slice(0, q ? 6 : 40).map(function(g){
     var o = {exercise:g.name, location:g.location, sessions:g.entries.length, last:g.last.date, best1RM:Math.round(g.best), gainPct:r1(g.gain), tier:g.tier[1], working:workingText(g.prog.working), nextTarget:g.quest, addWeight:g.prog.addWeight, stalled:g.prog.stall};
     if(q) o.recent = g.entries.slice(-n).map(function(e){ return {id:e.id, date:e.date, sets:e.sets.map(function(s){ return setText(s, 'x'); }).join(', '), rir:e.rir, status:LSTATUS[e._status][1], cleared:e._cleared || undefined, notes:e.notes || undefined}; });
     return o;
   })};
 }},
{name:'review', busy:'Running the numbers',
 description:'Weekly review for a Monday-Sunday week: nutrition, sleep and recovery averages vs targets and last week, late food and late bed nights, training tally, habit completion, the one biggest lever, weight trend and calorie rule, watch list, and 90-day patterns.',
 schema:{type:'object', properties:{week:{type:'string', description:'Any date in the week, YYYY-MM-DD. Default: this week.'}}},
 run:function(inp){
   var mon = mondayOf(cDate(inp.week || 'today')), w = weekReview(mon), wt = weightTrend(), today = todayKey();
   function sv(s, dec){ return s ? (dec ? r1(s.v) : Math.round(s.v)) : null; }
   var habits = state.settings.habits.map(function(h){
     var days = w.days.filter(function(d){ return d <= today && isActive(h, d); }), done = 0, rest = 0;
     days.forEach(function(d){ var doc = state.days[d]; if(doc && doc.done[h.id]) done++; else if(doc && doc.rest && doc.rest[h.id]) rest++; });
     return days.length ? h.name + ': ' + done + '/' + days.length + (rest ? ' (+' + rest + ' rest)' : '') : null;
   }).filter(Boolean);
   return {
     week:mon + ' to ' + addDays(mon, 6), complete:w.complete,
     averages:w.defs.map(function(r){ return {name:r.n, avg:sv(r.cur, r.dec), days:r.cur ? r.cur.n : 0, lastWeek:sv(r.prev, r.dec), target:r.t, unit:r.u}; }),
     lightEatingDays:lightEatOn() ? {thisWeek:w.days.filter(function(d){ return isLightEat(d); }), perWeek:lightEatCap(), note:'The Calories and Carbs targets above are the average of each logged day’s own target, so light eating days are already counted at ' + T().calLight + '.'} : undefined,
     lateFood:w.food.late + ' of ' + w.food.n + ' nights (last week ' + w.foodPrev.late + ' of ' + w.foodPrev.n + ')',
     lateBed:w.bed.late + ' of ' + w.bed.n + ' nights (last week ' + w.bedPrev.late + ' of ' + w.bedPrev.n + ')',
     training:w.tally, trainingLastWeek:w.prevTally,
     habits:habits,
     lever:w.lever ? w.lever.t + '. ' + w.lever.x : null,
     weight:{lastSunday:wt.last ? wt.last.d + ' ' + wt.last.w + ' lb' : null, rollingAvg:wt.last && wt.last.avg ? r1(wt.last.avg) : null, lbPerMonth:wt.rate === null ? null : r1(wt.rate), calorieRule:wt.rec ? wt.rec.text + (wt.rec.caveat ? ' ' + wt.rec.caveat : '') : wt.need},
     watch:watchList().map(function(f){ return f.t + '. ' + f.x; }),
     patterns:patternData().filter(function(p){ return p.ready; }).map(function(p){ return p.t + ' (' + p.q + '): ' + p.a.n + ' ' + r1(p.a.m) + p.u + ' (n=' + p.a.v.length + ') vs ' + p.b.n + ' ' + r1(p.b.m) + p.u + ' (n=' + p.b.v.length + ')'; })
   };
 }},
{name:'set_targets', busy:'Changing targets',
 description:'Change his daily targets. Only when he explicitly asks to change one. Keys: cal (calories on a normal day) calLight (calories on a light eating day; must be under cal) lightEatPerWeek (how many light eating days a week he may pick, 0 turns them off) pro proMax carb fat fib sod (numbers), lastMeal bed friBed satBed planBy ("HH:MM"; planBy = when the day’s task plan should be locked by), strengthPerWeek lightDays restDays trainPerWeek ripMin ripMax goalWeight startWeight. Prayer times: lat lng (decimal degrees, west and south negative), place (text, the name shown on the page), fajrAngle ishaAngle (degrees, ISNA 15), asrHanafi (0 standard, 1 Hanafi). Returns all targets.',
 schema:{type:'object', properties:{changes:{type:'object', description:'key: new value'}}, required:['changes']},
 run:function(inp){
   var ch = inp.changes && typeof inp.changes === 'object' ? inp.changes : {}, keys = Object.keys(ch);
   if(!keys.length) throw new Error('Pass at least one change.');
   var old = clone(state.settings), s2 = clone(state.settings), labels = [];
   keys.forEach(function(k){
     if(!(k in DEFAULT_TARGETS)) throw new Error('Unknown target "' + k + '". Keys: ' + Object.keys(DEFAULT_TARGETS).join(', '));
     var v = ch[k];
     if(k === 'lastMeal' || k === 'bed' || k === 'friBed' || k === 'satBed' || k === 'planBy') v = cTime(v);
     else if(k === 'place'){ v = String(v || '').trim().slice(0, 40); if(!v) throw new Error('place needs a name.'); }
     else if(k === 'lat' || k === 'lng'){ v = Number(v); var lim = k === 'lat' ? 90 : 180; if(!Number.isFinite(v) || Math.abs(v) > lim) throw new Error(k + ' must be a number between -' + lim + ' and ' + lim + '.'); }
     else if(k === 'fajrAngle' || k === 'ishaAngle'){ v = Number(v); if(!Number.isFinite(v) || v < 9 || v > 20) throw new Error(k + ' must be between 9 and 20 degrees.'); }
     else if(k === 'asrHanafi'){ v = Number(v) ? 1 : 0; }
     else if(k === 'eatBy'){ v = String(v); if(v !== 'cal' && v !== 'protein') throw new Error('eatBy is "cal" or "protein".'); }
     else { v = Number(v); if(!Number.isFinite(v) || v < 0) throw new Error(k + ' must be a number.'); }
     s2.targets[k] = v; labels.push(k + ' ' + v);
   });
   if(('cal' in ch || 'calLight' in ch) && s2.targets.calLight >= s2.targets.cal) throw new Error('calLight (' + s2.targets.calLight + ') must be under cal (' + s2.targets.cal + '). A light eating day is a lower target, not a second full one.');
   if('lightEatPerWeek' in ch && s2.targets.lightEatPerWeek > 3) throw new Error('lightEatPerWeek tops out at 3. More than that is a lower calorie target, not light days: change cal instead.');
   if('cal' in ch) s2.targets.calChangedOn = todayKey();
   state.settings = normalizeSettings(s2); recompute(); render(); saveSettings();
   addAct('Targets · ' + labels.join(', '), function(){ state.settings = normalizeSettings(old); recompute(); render(); saveSettings(); });
   return {ok:true, targets:T()};
 }},
{name:'remove_entry', busy:'Removing',
 description:'Delete one entry he asked to delete or that was logged by mistake: a lift (id from lift_history), a ship, a skill, or a map box (ids from the live data). Undoable from the page.',
 schema:{type:'object', properties:{kind:{type:'string', enum:['lift', 'ship', 'skill', 'node']}, id:{type:'string'}}, required:['kind', 'id']},
 run:function(inp){
   var kind = String(inp.kind || ''), id = String(inp.id || '');
   if(kind === 'lift'){
     var l = state.lifts.filter(function(x){ return x.id === id; })[0]; if(!l) throw new Error('No lift with id ' + id + '.');
     var copy = clone(l);
     state.lifts = state.lifts.filter(function(x){ return x.id !== id; }); sync.liftOps[id] = 'delete';
     recompute(); persistLocal(); flushLiftOps(); render();
     addAct('Deleted lift · ' + l.exercise + ' ' + fmtShort(l.date), function(){ state.lifts.push(copy); sync.liftOps[id] = 'set'; recompute(); persistLocal(); flushLiftOps(); render(); });
     return {ok:true};
   }
   var cn = {ship:'bships', skill:'bskills', node:'bnodes'}[kind]; if(!cn) throw new Error('kind must be lift, ship, skill or node.');
   var rec = state.build[cn].filter(function(x){ return x.id === id; })[0]; if(!rec) throw new Error('No ' + kind + ' with id ' + id + '.');
   var first = clone(rec), others = [];
   bRemove(cn, id);
   if(cn === 'bnodes'){
     state.build.bnodes.forEach(function(n){ if((n.links || []).some(function(lk){ return lk.to === id; })){ others.push(clone(n)); var c = clone(n); c.links = c.links.filter(function(lk){ return lk.to !== id; }); bWrite('bnodes', c); } });
     if(bSel === id) setSelected(null);
   }
   render();
   addAct('Deleted ' + kind + ' · ' + (rec.title || rec.name), function(){ bWrite(cn, first); others.forEach(function(o){ bWrite('bnodes', o); }); render(); });
   return {ok:true};
 }}
];

/* ----- tool routing (Nov 25, 2026) -----
   The runtime caps how many tools one call may offer (limits().tools.maxCount). With more tools than that, the old
   plain slice dropped the last ones on every call (late_night, tasks, task_templates, salah), and the Coach told him
   "I have no late-night planning tool". Now: every tool when they fit; otherwise the tools his new message cues first,
   then the core, then what the last exchange cues, then the rest by daily use. The Coach is told what was left out. */
var TOOL_PRIORITY = ['update_day', 'set_habit', 'tasks', 'late_night', 'log_lift', 'read_days', 'notes', 'manage_habit', 'build_log', 'review', 'lift_history', 'update_lift', 'remove_entry', 'salah', 'set_targets', 'task_templates', 'rewards', 'navigate', 'data_status', 'export_data'];
var TOOL_CORE = ['update_day', 'set_habit', 'read_days'];
var LIFT_CUE = /lift|bench|squat|dead ?lift|press|curl|\brows?\b|\breps?\b|\bsets?\b|\blbs?\b|\bbands?\b|ripright|pull.?ups?|chin.?ups?|\bdips?\b|dumbbell|barbell|machine|\bpr\b/i;
var TOOL_CUES = {
  late_night:/\blate\b|bed ?by|bedtime|stay(ing)? up|tonight|wind.?down/i,
  tasks:/\btasks?\b|to.?dos?|agenda|errand|follow.?up|remind|\bplan|schedule|\bmove\b|\bcall|meeting/i,
  task_templates:/recurring|template|repeat|every (day|weekday|week|morning|night|evening|mon|tue|wed|thu|fri|sat|sun)/i,
  salah:/salah|salat|\bpray|fajr|dhuhr|zuhr|\basr\b|maghrib|isha|rawatib|witr|masjid|jumu/i,
  log_lift:LIFT_CUE, update_lift:LIFT_CUE, lift_history:LIFT_CUE,
  build_log:/\bship|\bbuilt\b|\bbuild|launch|deploy|connect|learn|skill|website|\bsite\b|\bapp\b|system map/i,
  manage_habit:/habit|rest day|\bpass(es)?\b|life happens|medical|injur|\bsick\b|ladder|rename|\bpause|resume|exception/i,
  rewards:/reward|treat|prize|\bclaim/i,
  set_targets:/target|calorie|kcal|protein|goal weight|light (eating )?day/i,
  notes:/\bnotes?\b|remember|journal|write (this|that|it) down/i,
  export_data:/export|back ?up|download|\.zip|\bcsv\b/i,
  data_status:/storage|quota|space left|how much data|records|database/i,
  navigate:/\bopen\b|show me|go to|take me|\btabs?\b|\bpage\b|switch to/i,
  review:/review|recap|summary|how am i|how did i|progress|streak|belt|\bxp\b|this week|last week|this month/i,
  read_days:/yesterday|last night|\b(mon|tues|wednes|thurs|fri|satur|sun)day\b|history/i,
  remove_entry:/delete|remove|undo|wrong|mistake|by accident/i
};
export function pickTools(cap, cur, recent){
  if(COACH_TOOLS.length <= cap) return {tools:COACH_TOOLS.slice(), left:[]};
  function cued(t, s){ var re = TOOL_CUES[t.name]; return !!(re && s && re.test(s)); }
  function tier(t){ return cued(t, cur) ? 0 : TOOL_CORE.indexOf(t.name) >= 0 ? 1 : cued(t, recent) ? 2 : 3; }
  function rank(t){ var i = TOOL_PRIORITY.indexOf(t.name); return i < 0 ? TOOL_PRIORITY.length : i; }
  var ranked = COACH_TOOLS.slice().sort(function(x, y){ return (tier(x) - tier(y)) || (rank(x) - rank(y)); });
  return {tools:ranked.slice(0, cap), left:ranked.slice(cap)};
}
function coachTools(){
  var done = coach.turns.filter(function(t){ return !t.pending; }), last = done[done.length - 1];
  var cur = last && last.role === 'user' ? last.content || '' : '';
  var recent = done.slice(-3, -1).map(function(t){ return t.content || ''; }).join('\n');
  var pick = pickTools(coach.maxTools, cur, recent);
  coach.toolsLeft = pick.left.map(function(t){ return t.busy || t.name; });
  return pick.tools.map(function(t){
    return {name:t.name, description:t.description, inputSchema:t.schema, execute:function(inp, ctx){
      if(ctx && ctx.signal && ctx.signal.aborted) throw new Error('Stopped by Mustafa.');
      coach.status = t.busy; coachRender();
      return Promise.resolve().then(function(){ return t.run(inp && typeof inp === 'object' ? inp : {}); })
        .finally(function(){ coach.status = ''; coachRender(); });
    }};
  });
}

/* ----- the conversation ----- */
function coachInput(){
  var hist = coach.turns.filter(function(t){ return !t.pending; }).slice(-CHAT_SEND).map(function(t){
    if(t.role === 'user') return {role:'user', content:(t.content || '') + (t.img ? '\n[' + (t.img > 1 ? t.img + ' photos' : 'Photo') + ' attached]' : '')};
    var acts = (t.acts || []).map(function(a){ return a.label + (a.undone ? ' (Mustafa undid this)' : ''); });
    return {role:'assistant', content:(t.content || '') + (acts.length ? '\n[Changes made: ' + acts.join('; ') + ']' : '')};
  }).filter(function(t){ return t.content.trim(); });
  while(hist.length && hist[0].role !== 'user') hist.shift();
  var last = hist[hist.length - 1];
  last.content += '\n\n<live_tracker_data>\n' + JSON.stringify(coachSnapshot()) + '\n</live_tracker_data>' +
    (coach.canTools ? '' : '\n[This view can’t run tools. You can answer, but you can’t change any data. Say so if he asks you to log something.]') +
    (coach.canTools && coach.toolsLeft && coach.toolsLeft.length ? '\n[This view allows ' + coach.maxTools + ' tools per message, so these are not loaded for this one: ' + coach.toolsLeft.join(', ') + '. If he needs one of them, say in one line that he should send it again naming it (for example “late night”, “task”, “salah”) and it will load. Never say the feature doesn’t exist.]' : '');
  return [{role:'user', content:COACH_RULES}].concat(hist);
}
var COACH_ERR = {
  not_granted:'You didn’t allow Claude for this page. Reload to be asked again.',
  sampling_disabled:'Claude isn’t available on this account.',
  not_declared:'Coach is switched off for this page.',
  capability_disabled:'Coach can’t run in this view.',
  capability_removed:'Update the Claude app to use Coach here.',
  rate_limited:'Usage limit or too many requests. Try again in a bit.',
  session_expired:'Sign in to Claude again.',
  refused:'Claude declined that one. Rephrase it.',
  empty_completion:'No answer came back. Try rewording it.',
  prompt_too_large:'This chat got too long. Start a new chat.',
  image_rejected:'That image didn’t work. Use a JPEG or PNG screenshot.',
  images_unavailable:'Photos aren’t available in this view.',
  tools_unavailable:'This view can’t change data, only answer.'
};
async function coachSend(text){
  text = String(text || '').trim();
  if(coach.busy || !coach.sample || (!text && !coach.imgs.length)) return;
  var files = coach.imgs.map(function(x){ return x.file; }); coachClearImg();
  var u = {role:'user', content:text || (files.length > 1 ? 'Log what’s in these photos.' : 'Log what’s in this photo.'), img:files.length, at:Date.now()};
  coach.turns.push(u);
  var a = {role:'assistant', content:'', acts:[], pending:true, uid:'t' + uid()};
  coach.turns.push(a); coach.cur = a; coach.busy = true; coach.status = '';
  Object.keys(coach.undo).forEach(function(k){ delete coach.undo[k]; });
  coachRender(true);
  var imgs = files.length ? await Promise.all(files.map(shrinkImage)) : [];
  u.thumbs = imgs.map(function(b){ try { return URL.createObjectURL(b); } catch(e){ return ''; } }).filter(Boolean);
  var photoP = savePhotos(imgs).then(function(ids){ if(ids.length){ u.photos = ids; coachSave(); } });
  coachRender();
  var ctl = coach.ctl = new AbortController();
  var opts = {signal:ctl.signal, onText:function(u){ a.content = u.text; coachRender(); }};
  if(coach.canTools) opts.tools = coachTools(); else opts.cache = false;
  if(imgs.length) opts.images = imgs;
  try {
    var r = await coach.sample(coachInput(), opts);
    a.content = r.text;
    if(r.truncated) a.err = 'Cut short. Ask for less at a time.';
  } catch(e){
    var code = e && e.code;
    a.content = code === 'refused' ? '' : ((e && e.text) || a.content || '');
    if(code === 'cancelled') a.err = a.acts.length ? 'Stopped. Changes above were made.' : 'Stopped.';
    else a.err = COACH_ERR[code] || 'Connection dropped. Try again.';
    if(code === 'not_granted' || code === 'sampling_disabled' || code === 'not_declared' || code === 'capability_disabled' || code === 'capability_removed'){ coach.off = a.err; coach.ready = false; }
    if(code === 'tools_unavailable') coach.canTools = false;
    if(code === 'images_unavailable') coach.canImg = false;
  } finally {
    a.pending = false; coach.busy = false; coach.ctl = null; coach.status = ''; coach.cur = null;
    if(!a.content && !a.acts.length && !a.err) a.err = 'No answer came back. Try again.';
    coachSave(); coachRender(true);
    photoP.then(function(){ archiveExchange(u, a); });
  }
}
function coachUndoTurn(uidv){
  var t = coach.turns.filter(function(x){ return x.uid === uidv; })[0]; if(!t) return;
  var acts = (t.acts || []).filter(function(a){ return a.id && coach.undo[a.id] && !a.undone; });
  acts.slice().reverse().forEach(function(a){ try { coach.undo[a.id](); } catch(e){} delete coach.undo[a.id]; a.undone = true; });
  coachSave(); coachRender();
  if(acts.length) toast(acts.length === 1 ? 'Change undone' : acts.length + ' changes undone');
}

/* ----- rendering ----- */
function mdLite(s){
  var out = [], list = null, tag = 'ul';
  function inline(x){ return esc(x).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>'); }
  function flush(){ if(list){ out.push('<' + tag + '>' + list.join('') + '</' + tag + '>'); list = null; } }
  String(s || '').split('\n').forEach(function(line){
    var b = /^\s*[-*•]\s+(.*)$/.exec(line), n = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if(b || n){
      var t = b ? 'ul' : 'ol';
      if(list && t !== tag) flush();
      if(!list){ list = []; tag = t; }
      list.push('<li' + (n ? ' value="' + esc(n[1]) + '"' : '') + '>' + inline(b ? b[1] : n[2]) + '</li>');
      return;
    }
    flush();
    var h = /^\s*#{1,4}\s+(.*)$/.exec(line);
    if(h){ out.push('<p><b>' + inline(h[1]) + '</b></p>'); return; }
    if(line.trim()) out.push('<p>' + inline(line) + '</p>');
  });
  flush();
  return out.join('');
}
var COACH_SUGS = [
  {t:'What do I train today?', s:'Reads recovery + split', send:true},
  {t:'How’s my week?', s:'Review vs targets', send:'How is my week going? Give me the one lever.'},
  {t:'Log a lift', s:'Exercise, sets × reps', fill:'Hack squat 180×10, 180×10, 180×9'},
  {t:'Log a ship', s:'Something you finished', fill:'Shipped: '},
  {t:'Send a photo', s:'Cal AI or WHOOP screenshot, meal, gym log, whiteboard', photo:true}
];
function coachRender(force){
  var log = $('#ch-log'); if(!log) return;
  var near = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
  var h = '', lastActs = null;
  coach.turns.forEach(function(t){ if(t.role === 'assistant' && !t.pending && (t.acts || []).some(function(a){ return a.id && coach.undo[a.id] && !a.undone; })) lastActs = t; });
  if(!coach.turns.length){
    h += '<div class="chat-intro"><b>Tell me what happened. I log it.</b><p>Sleep, food totals, sessions, lifts, habits, ships. I write it straight into your tracker, then coach you off your own numbers.' + ' Tap the camera to send photos: I pull the numbers out and log them.' + '</p>' +
      '<div class="sugs">' + COACH_SUGS.map(function(s, i){ return '<button class="sug' + (s.photo ? ' sug-photo' : '') + '" type="button" data-coach="sug" data-i="' + i + '">' + esc(s.t) + '<span>' + esc(s.s) + '</span></button>'; }).join('') + '</div></div>';
  }
  if(coach.off) h += '<p class="chat-off">' + esc(coach.off) + '</p>';
  coach.turns.forEach(function(t){
    if(t.role === 'user'){
      var srcs = t.photos && t.photos.length ? t.photos.map(function(id){ return '/_blob/' + id; }) : (t.thumbs || []);
      var ph = srcs.length ? '<span class="msg-photos">' + srcs.map(function(src){ return '<img alt="Photo you sent" src="' + esc(src) + '" onerror="this.style.display=\'none\'">'; }).join('') + '</span>' : (t.img ? '<br><span class="tag-img">' + (t.img > 1 ? t.img + ' photos' : 'Photo') + ' attached</span>' : '');
      h += '<div class="msg u">' + (srcs.length ? ph : '') + esc(t.content) + (srcs.length ? '' : ph) + '</div>'; return;
    }
    var b = '';
    if(t.content) b += mdLite(t.content);
    if(t.pending && (!t.content || coach.status)) b += '<div class="status"><span class="dots"><i></i><i></i><i></i></span>' + esc(coach.status ? coach.status + '…' : 'Thinking…') + '</div>';
    if(t.acts && t.acts.length){
      b += '<div class="acts">' + t.acts.map(function(a){ return '<div class="act' + (a.undone ? ' undone' : '') + '">' + esc(a.label) + '</div>'; }).join('') + '</div>';
      if(t === lastActs) b += '<div class="undo-row"><button type="button" data-coach="undo" data-u="' + esc(t.uid) + '">Undo ' + (t.acts.filter(function(a){ return !a.undone; }).length > 1 ? 'these changes' : 'this') + '</button></div>';
    }
    if(t.err) b += '<p class="err">' + esc(t.err) + '</p>';
    h += '<div class="msg a">' + b + '</div>';
  });
  log.innerHTML = h;
  if(force || near) log.scrollTop = log.scrollHeight;
  var send = $('#ch-send'), inp = $('#ch-in');
  send.innerHTML = coach.busy ? COACH_STOP_SVG : COACH_SEND_SVG;
  send.classList.toggle('stop', coach.busy);
  send.setAttribute('aria-label', coach.busy ? 'Stop' : 'Send');
  send.disabled = !coach.busy && !coach.ready;
  inp.disabled = !coach.ready && !coach.busy;
  $('#ch-photo').hidden = !coach.ready;
  $('#ch-sub').textContent = coach.busy ? (coach.status || 'Thinking') + '…' : coach.ready ? (coach.canTools ? 'Reads and updates this tracker' : 'Answers only in this view') : coach.off ? 'Unavailable here' : 'Connecting…';
}
function coachClearImg(){
  coach.imgs.forEach(function(x){ if(x.url) try { URL.revokeObjectURL(x.url); } catch(e){} });
  coach.imgs = [];
  coachRenderAttach();
  $('#ch-file').value = '';
}
function coachRemoveImg(i){
  var x = coach.imgs[i]; if(!x) return;
  if(x.url) try { URL.revokeObjectURL(x.url); } catch(e){}
  coach.imgs.splice(i, 1); coachRenderAttach();
}
function coachRenderAttach(){
  var at = $('#ch-attach');
  if(!coach.imgs.length){ at.hidden = true; at.innerHTML = ''; return; }
  at.innerHTML = coach.imgs.map(function(x, i){ return '<span class="thumb">' + (x.url ? '<img alt="" src="' + esc(x.url) + '">' : '<em>IMG</em>') + '<button type="button" data-coach="rm-img" data-i="' + i + '" aria-label="Remove photo ' + (i + 1) + '">×</button></span>'; }).join('') +
    '<span class="attach-note">' + coach.imgs.length + ' of ' + coach.imgCount + (coach.imgCount === 1 ? ' photo' : ' photos') + '</span>';
  at.hidden = false;
}
function coachPickPhotos(){
  if(!coach.canImg){ toast('Photos aren’t available in this view. Open Game Of Life in the Claude app or on claude.ai.'); return; }
  if(coach.imgs.length >= coach.imgCount){ toast('Max ' + coach.imgCount + (coach.imgCount === 1 ? ' photo' : ' photos') + ' per message. Remove one first.'); return; }
  $('#ch-file').click();
}
function coachAddFiles(list){
  var files = Array.prototype.slice.call(list || []).filter(function(f){ return f && /^image\//.test(f.type || ''); });
  if(!files.length) return;
  if(!coach.canImg){ toast('Photos aren’t available in this view.'); return; }
  var skipped = 0;
  files.forEach(function(f){
    if(coach.imgs.length >= coach.imgCount){ skipped++; return; }
    if(coach.imgTypes.length && coach.imgTypes.indexOf(f.type) < 0){ skipped++; return; }
    if(coach.imgMax && f.size > coach.imgMax){ skipped++; return; }
    var url = ''; try { url = URL.createObjectURL(f); } catch(e){}
    coach.imgs.push({file:f, url:url});
  });
  coachRenderAttach();
  $('#ch-file').value = '';
  if(skipped) toast(skipped + (skipped === 1 ? ' photo' : ' photos') + ' skipped: max ' + coach.imgCount + ' per message, JPEG/PNG/WebP/GIF only.');
  if(coach.imgs.length) try { $('#ch-in').focus({preventScroll:true}); } catch(e){}
}
function coachGrow(){ var el = $('#ch-in'); el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 132) + 'px'; }
function openCoach(){
  openSheet('#chat-sheet');
  coachRender(true);
  if(coach.ready) setTimeout(function(){ try { $('#ch-in').focus({preventScroll:true}); } catch(e){} }, 60);
}
function coachSubmit(){
  if(coach.busy){ if(coach.ctl) coach.ctl.abort(); return; }
  var el = $('#ch-in'), v = el.value;
  if(!v.trim() && !coach.imgs.length) return;
  el.value = ''; coachGrow();
  coachSend(v);
}
export function bindCoach(){
  $('#btn-coach').addEventListener('click', openCoach);
  $('#ch-form').addEventListener('submit', function(e){ e.preventDefault(); coachSubmit(); });
  $('#ch-in').addEventListener('input', coachGrow);
  $('#ch-in').addEventListener('keydown', function(e){ if(e.key === 'Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); coachSubmit(); } });
  $('#ch-photo').addEventListener('click', coachPickPhotos);
  $('#ch-file').addEventListener('change', function(e){ coachAddFiles(e.target.files); });
  $('#ch-in').addEventListener('paste', function(e){ var f = e.clipboardData && e.clipboardData.files; if(f && f.length){ e.preventDefault(); coachAddFiles(f); } });
  var sheet = $('#chat-sheet .chat-sheet');
  sheet.addEventListener('dragover', function(e){ if(e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0){ e.preventDefault(); sheet.classList.add('drop'); } });
  sheet.addEventListener('dragleave', function(e){ if(e.target === sheet) sheet.classList.remove('drop'); });
  sheet.addEventListener('drop', function(e){ sheet.classList.remove('drop'); if(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length){ e.preventDefault(); coachAddFiles(e.dataTransfer.files); } });
  $('#chat-sheet').addEventListener('click', function(e){
    var t = e.target.closest('[data-coach]'); if(!t) return;
    var k = t.getAttribute('data-coach');
    if(k === 'new'){ if(coach.busy && coach.ctl) coach.ctl.abort(); coach.turns = []; coach.undo = {}; coach.off = coach.ready ? '' : coach.off; coachClearImg(); coachSave(); coachRender(true); }
    else if(k === 'undo') coachUndoTurn(t.getAttribute('data-u'));
    else if(k === 'rm-img') coachRemoveImg(parseInt(t.getAttribute('data-i'), 10));
    else if(k === 'photo') coachPickPhotos();
    else if(k === 'sug'){
      var s = COACH_SUGS[parseInt(t.getAttribute('data-i'), 10)]; if(!s) return;
      if(s.photo) coachPickPhotos();
      else if(s.send) coachSend(s.send === true ? s.t : s.send);
      else { var el = $('#ch-in'); el.value = s.fill; coachGrow(); el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch(e2){} }
    }
  });
}
export function initCoach(){
  coachLoad();
  coachRender();
  if(!(window.claude && typeof window.claude.use === 'function')){ coach.off = 'Coach runs inside Claude. Open this page in the Claude app or on claude.ai.'; coachRender(); return; }
  window.claude.use('sample').then(function(s){
    if(!s){ coach.off = 'Coach isn’t available in this view. Open the page in the Claude app or on claude.ai.'; coachRender(); return; }
    coach.sample = s;
    return s.limits().catch(function(){ return null; }).then(function(lim){
      coach.canTools = !!(lim && lim.tools);
      if(lim && lim.tools && lim.tools.maxCount) coach.maxTools = lim.tools.maxCount;
      coach.canImg = !!(lim && lim.images);
      if(coach.canImg){ coach.imgMax = lim.images.maxInputBytes || 0; coach.imgCount = Math.max(1, lim.images.maxCount || 1); coach.imgTypes = lim.images.mediaTypes || []; $('#ch-file').setAttribute('accept', coach.imgTypes.join(',') || 'image/*'); if(coach.imgCount === 1) $('#ch-file').removeAttribute('multiple'); }
      coach.ready = true; coach.off = '';
      coachRender();
    });
  }).catch(function(){ coach.off = 'Coach isn’t available in this view.'; coachRender(); });
}

/* ---------- coach, part 2: full data control, permanent storage, export ---------- */
/* Notes live in tracker/notes, Coach conversations in tracker/coachlog (one doc per day), photos in artifact asset storage. */
var DB_CAP = 25000;
coach.assets = null; coach.dl = null;

function findTool(n){ return COACH_TOOLS.filter(function(t){ return t.name === n; })[0]; }
function cleanStr(v, n){ return String(v == null ? '' : v).trim().slice(0, n); }
function strList(v, n, each){ return (Array.isArray(v) ? v : (v == null || v === '' ? [] : [v])).map(function(x){ return cleanStr(x, each || 60); }).filter(Boolean).slice(0, n); }
function intIn(v, lo, hi, k){ var n = parseInt(v, 10); if(!Number.isFinite(n) || n < lo || n > hi) throw new Error(k + ' must be a whole number from ' + lo + ' to ' + hi + '.'); return n; }

/* ----- settings writes with undo ----- */
function commitSettings(s2, label){
  var old = clone(state.settings);
  state.settings = normalizeSettings(s2); recompute(); render(); saveSettings();
  addAct(label, function(){ state.settings = normalizeSettings(old); recompute(); render(); saveSettings(); });
}
function habitBrief(h){ var today = todayKey(); return {id:h.id, name:h.name, target:h.ladder ? habitTarget(h) : h.target, paused:!isActive(h, today) && h.since <= today, since:h.since, restPerWeek:h.restPerWeek || 0, maxPerWeek:h.maxPerWeek || 0, lightPerWeek:h.lightPerWeek || 0, extraCap:capOf(h), presets:h.presets, ladder:h.ladder || undefined, unit:h.ladder ? h.unit : undefined, restOn:h.restOn || undefined, restFull:h.restFull || undefined, restManual:h.restManual || undefined, restFullMax:h.restFullMax || undefined, lightFull:h.lightFull || undefined, lifePerWeek:h.lifePerWeek || undefined, medicalPer30:h.medicalPer30 || undefined, medicalLeftToday:h.medicalPer30 ? medicalLeft(h, today) : undefined, medicalToday:h.medicalPer30 ? (function(ms){ return ms ? {injuryStarted:ms.start, day:ms.day, holds:ms.holds, reasonForLonger:ms.longer || null, notHeldBecause:ms.why || undefined} : undefined; })(medicalState(h, today)) : undefined}; }

/* ----- notes ----- */
function noteWrite(obj){
  var i = state.notes.map(function(x){ return x.id; }).indexOf(obj.id);
  if(i >= 0) state.notes[i] = obj; else state.notes.push(obj);
  persistLocal();
  if(sync.cloud && sync.cloud.notes){ var b = clone(obj); delete b.id; return sync.cloud.notes.doc(obj.id).set(b).catch(function(e){ toast(e && e.code === 'quota_exceeded' ? 'Storage is full. Download your data, then ask Coach to archive old records.' : 'Couldn’t reach your account. Note saved on this device.'); }); }
}
function noteRemove(id){
  state.notes = state.notes.filter(function(x){ return x.id !== id; }); persistLocal();
  if(sync.cloud && sync.cloud.notes) sync.cloud.notes.doc(id).delete().catch(function(){});
}

/* ----- storage numbers ----- */
function recordCounts(){
  var B = state.build;
  return {days:Object.keys(state.days).length, lifts:state.lifts.length, mapBoxes:B.bnodes.length, ships:B.bships.length, skills:B.bskills.length, notes:state.notes.length, taskDays:Object.keys(state.tasks).length, coachLogDays:coach.logDays || 0};
}
async function storageStatus(){
  var c = recordCounts(), used = 3 + Object.keys(c).reduce(function(a, k){ return a + c[k]; }, 0);
  var since = addDays(todayKey(), -90);
  var lifts90 = state.lifts.filter(function(l){ return l.date >= since; }).length;
  var perYear = Math.round(365 + 365 + 365 + lifts90*365/90 + 60);
  var out = {records:{used:used, cap:DB_CAP, pct:Math.round(used/DB_CAP*1000)/10, breakdown:c}, growthPerYear:perYear, yearsLeft:Math.round((DB_CAP - used)/Math.max(perYear, 1)*10)/10};
  if(coach.assets){
    try { var l = await coach.assets.list(); out.photos = {files:l.usage.files, maxFiles:l.usage.maxFiles, mb:Math.round(l.usage.bytes/1048576*10)/10, maxMb:Math.round(l.usage.maxBytes/1048576), pct:l.usage.maxBytes ? Math.round(l.usage.bytes/l.usage.maxBytes*1000)/10 : 0}; }
    catch(e){ out.photos = {error:'Couldn’t read photo storage'}; }
  } else out.photos = {error:'Photo storage isn’t available in this view'};
  return out;
}

/* ----- photos: shrink, then keep in artifact storage ----- */
function shrinkImage(file){
  return new Promise(function(res){
    var url; try { url = URL.createObjectURL(file); } catch(e){ return res(file); }
    var im = new Image();
    im.onload = function(){
      try {
        var max = 2048, w = im.naturalWidth, h = im.naturalHeight, k = Math.min(1, max/Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w*k); c.height = Math.round(h*k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        c.toBlob(function(b){ URL.revokeObjectURL(url); res(b && b.size < file.size ? b : file); }, 'image/jpeg', 0.86);
      } catch(e){ URL.revokeObjectURL(url); res(file); }
    };
    im.onerror = function(){ URL.revokeObjectURL(url); res(file); };
    im.src = url;
  });
}
function savePhotos(blobs){
  if(!coach.assets || !blobs.length) return Promise.resolve([]);
  return Promise.all(blobs.map(function(b){ return coach.assets.upload(b).then(function(r){ return r.id; }).catch(function(e){ if(e && e.code === 'quota_or_state') toast('Photo storage is full. Download your data to keep the old photos.'); return null; }); }))
    .then(function(ids){ return ids.filter(Boolean); });
}

/* ----- conversation archive: every exchange, one doc per day ----- */
var archiveChain = Promise.resolve();
function archiveExchange(u, a){
  if(!sync.cloud || !sync.cloud.coachlog) return;
  var date = todayKey();
  var entry = [
    {at:u.at || Date.now(), role:'user', text:u.content, photos:u.photos || []},
    {at:Date.now(), role:'coach', text:a.content || '', changes:(a.acts || []).map(function(x){ return x.label; }), error:a.err || undefined}
  ];
  archiveChain = archiveChain.then(async function(){
    for(var part = 1; part < 20; part++){
      var id = part === 1 ? date : date + '_' + part, ref = sync.cloud.coachlog.doc(id), snap = await ref.get();
      var turns = snap.exists && Array.isArray(snap.data().turns) ? snap.data().turns.slice() : [];
      var next = turns.concat(entry);
      if(JSON.stringify(next).length > 220000 && turns.length) continue;
      await ref.set({date:date, part:part, turns:next});
      if(!snap.exists) coach.logDays = (coach.logDays || 0) + 1;
      return;
    }
  }).catch(function(e){ if(e && e.code === 'quota_exceeded') toast('Storage is full. Download your data so nothing is lost.'); });
}

/* ----- export: one .zip with everything ----- */
var CRC_T = (function(){ var t = new Uint32Array(256); for(var n=0;n<256;n++){ var c = n; for(var k=0;k<8;k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8){ var c = 0xFFFFFFFF; for(var i=0;i<u8.length;i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipStore(files){
  var enc = new TextEncoder(), parts = [], central = [], off = 0, d = new Date();
  var dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), tm = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  files.forEach(function(f){
    var name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
    var h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, tm, true); h.setUint16(12, dt, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    var c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, tm, true); c.setUint16(14, dt, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  });
  var csize = central.reduce(function(a, b){ return a + b.length; }, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), {type:'application/zip'});
}
function csvCell(v){ if(v == null) return ''; var s = typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function toCSV(head, rows){ return [head.map(csvCell).join(',')].concat(rows.map(function(r){ return r.map(csvCell).join(','); })).join('\r\n'); }
var EXPORT_README = [
  'GAME OF LIFE - FULL EXPORT',
  '',
  'data.json      Everything in one file: settings (habits, targets, rewards), every day, every lift, the Build tab, notes, every Coach conversation, and the photo index. Use this to move to any other app or database.',
  'days.csv       One row per day. Habit columns: 1 = done, rest/light = planned rest. Metric columns use the field names below.',
  'lifts.csv      One row per set. Weight in lb (plate-loaded = total plates, dumbbells = per dumbbell, 0 = bodyweight or band). band = light/thick when the set used a resistance band instead of weight.',
  'ships.csv, skills.csv, map.csv, notes.csv   The Build tab and notes.',
  'tasks.csv      One row per daily task: lane, quadrant (Q1 urgent+important, Q2 important, Q3 urgent, Q4 neither), block, status, estimate vs actual minutes, timer total, every timer run as start>end (UTC), how many times it was pushed, timestamps in UTC.',
  'coach-log.csv  Every message between you and Coach, with the changes Coach made.',
  'photos/        Every photo sent to Coach, named by date.',
  '',
  'Day metric fields: rec recovery %, hrv ms, rhr resting HR, rr breaths/min, sleep hours, inbed hours, eff sleep efficiency %, sperf sleep performance %, deep / rem minutes,',
  'strain, napMin minutes, bed / wake times (bed = the night before this date), cal, pro / carb / fat / fib grams, sod mg, first / meal = first and last food times,',
  'meals count, weight lb, waist inches, sess sessions, tags, patch = nicotine patch worn overnight, vape, wo = WHOOP workouts, naps.'
].join('\r\n');
function iso(ts){ return ts ? new Date(ts).toISOString() : ''; }
async function buildExport(withPhotos, onStep){
  onStep = onStep || function(){};
  var now = new Date(), stamp = todayKey(), files = [];
  onStep('Reading Coach history');
  var log = [];
  if(sync.cloud && sync.cloud.coachlog){ try { var qs = await sync.cloud.coachlog.get(); log = qs.docs.map(function(d){ return d.data(); }).sort(function(a, b){ return (a.date + (a.part || 1)) < (b.date + (b.part || 1)) ? -1 : 1; }); coach.logDays = qs.size; } catch(e){} }
  var photos = [];
  if(coach.assets){ try { photos = (await coach.assets.list()).assets; } catch(e){} }
  var lifts = state.lifts.map(cleanLift).sort(function(a, b){ return liftKey(a) < liftKey(b) ? -1 : 1; });
  var dayKeys = Object.keys(state.days).sort();
  var json = {app:'Game Of Life', exportedAt:now.toISOString(), format:1, settings:state.settings, days:dayKeys.map(function(k){ return state.days[k]; }), lifts:lifts, build:{mapBoxes:state.build.bnodes, ships:state.build.bships, skills:state.build.bskills}, notes:state.notes, tasks:Object.keys(state.tasks).sort().map(function(k){ return state.tasks[k]; }), taskTemplates:state.settings.taskTemplates || [], coachLog:log, photoSets:Object.keys(state.photos || {}).sort().map(function(k){ return state.photos[k]; }),
    photos:photos.map(function(p){ return {id:p.id, file:'photos/' + p.createdAt.slice(0, 10) + '_' + p.id.slice(0, 8) + (p.contentType === 'image/png' ? '.png' : '.jpg'), createdAt:p.createdAt, contentType:p.contentType, bytes:p.sizeBytes}; })};
  files.push({name:'README.txt', data:EXPORT_README});
  files.push({name:'data.json', data:JSON.stringify(json, null, 1)});
  onStep('Building spreadsheets');
  var hab = state.settings.habits, mkeys = {};
  dayKeys.forEach(function(k){ Object.keys(state.days[k].m || {}).forEach(function(f){ mkeys[f] = 1; }); });
  mkeys = Object.keys(mkeys).sort();
  files.push({name:'days.csv', data:toCSV(['date'].concat(hab.map(function(h){ return h.name; }), ['extras'], mkeys), dayKeys.map(function(k){
    var d = state.days[k];
    return [k].concat(hab.map(function(h){ return d.done[h.id] ? 1 : d.rest && d.rest[h.id] ? (d.rest[h.id] === 'light' || d.rest[h.id] === 'life' || d.rest[h.id] === 'medical' ? d.rest[h.id] : 'rest') : ''; }),
      [Object.keys(d.extras || {}).map(function(h){ var hb = habitById(h); return (hb ? hb.name : h) + ': ' + d.extras[h].map(function(x){ return x.note; }).join(' | '); }).join('; ')],
      mkeys.map(function(f){ var v = (d.m || {})[f]; return Array.isArray(v) && typeof v[0] !== 'object' ? v.join('+') : v; }));
  }))});
  var lrows = []; lifts.forEach(function(l){ (l.sets || []).forEach(function(s, i){ lrows.push([l.date, l.exercise, l.location, i + 1, s.w, s.b || '', s.r, i === l.sets.length - 1 ? l.rir : '', i === 0 ? l.notes : '', l.id]); }); });
  files.push({name:'lifts.csv', data:toCSV(['date', 'exercise', 'location', 'set', 'weight_lb', 'band', 'reps', 'rir', 'notes', 'entry_id'], lrows)});
  files.push({name:'ships.csv', data:toCSV(['date', 'kind', 'title', 'map_box', 'note', 'id'], state.build.bships.slice().sort(function(a, b){ return a.date < b.date ? -1 : 1; }).map(function(x){ var n = bNode(x.node); return [x.date, x.kind, x.title, n ? n.name : '', x.note, x.id]; }))});
  files.push({name:'skills.csv', data:toCSV(['date', 'skill', 'map_box', 'note', 'id'], state.build.bskills.map(function(x){ var n = bNode(x.node); return [x.date, x.name, n ? n.name : '', x.note, x.id]; }))});
  files.push({name:'map.csv', data:toCSV(['name', 'column', 'status', 'venture', 'url', 'sends_to', 'note', 'id'], state.build.bnodes.map(function(n){ return [n.name, n.kind, n.status, n.venture, n.url, (n.links || []).map(function(l){ var t = bNode(l.to); return (t ? t.name : l.to) + (l.label ? ' (' + l.label + ')' : ''); }).join('; '), n.note, n.id]; }))});
  var trows = []; Object.keys(state.tasks).sort().forEach(function(k){ var td = state.tasks[k]; td.items.forEach(function(it){ trows.push([k, it.title, it.lane, 'Q' + it.q, it.block, it.doneAt ? 'done' : it.droppedAt ? 'dropped' : it.rolledTo ? 'pushed' : 'open', it.est || '', it.actual || '', it.timer && it.timer.ms ? Math.round(it.timer.ms/60000) : '', (it.timer && it.timer.log || []).length, (it.timer && it.timer.log || []).map(function(r){ return iso(r.s) + '>' + iso(r.e); }).join(' '), it.rolled || 0, it.origin || k, it.src, linkLabel(it.link), it.note || '', iso(it.createdAt), iso(td.plannedAt), iso(it.startedAt), iso(it.doneAt), iso(it.droppedAt), it.dropWhy || '', it.rolledTo || '', iso(td.closedAt), it.id]); }); });
  files.push({name:'tasks.csv', data:toCSV(['date', 'task', 'lane', 'quadrant', 'block', 'status', 'est_min', 'actual_min', 'timer_min', 'timer_runs', 'timer_log', 'times_pushed', 'first_planned_on', 'source', 'for', 'note', 'created', 'day_plan_locked', 'started', 'done', 'dropped', 'drop_reason', 'pushed_to', 'day_closed', 'id'], trows)});
  files.push({name:'notes.csv', data:toCSV(['date', 'tags', 'text', 'id'], state.notes.slice().sort(function(a, b){ return a.date < b.date ? -1 : 1; }).map(function(x){ return [x.date, (x.tags || []).join('; '), x.text, x.id]; }))});
  var crow = []; log.forEach(function(d){ (d.turns || []).forEach(function(t){ crow.push([new Date(t.at).toISOString(), t.role, t.text, (t.changes || []).join('; '), (t.photos || []).length || '']); }); });
  files.push({name:'coach-log.csv', data:toCSV(['time_utc', 'who', 'message', 'changes_made', 'photos'], crow)});
  var got = 0, missed = 0;
  if(withPhotos && photos.length){
    for(var i = 0; i < photos.length; i++){
      onStep('Adding photos ' + (i + 1) + '/' + photos.length);
      try { var r = await fetch(photos[i].url || ('/_blob/' + photos[i].id)); if(!r.ok) throw 0; files.push({name:json.photos[i].file, data:new Uint8Array(await r.arrayBuffer())}); got++; } catch(e){ missed++; }
    }
  }
  onStep('Zipping');
  var blob = zipStore(files);
  return {blob:blob, filename:'game-of-life-export-' + stamp + '.zip', files:files.length, photos:got, photosMissed:missed, mb:Math.round(blob.size/1048576*10)/10, counts:recordCounts()};
}
var exporting = false;
async function exportAll(onStep){
  if(exporting) throw new Error('An export is already running.');
  if(!coach.dl) throw new Error('Downloads aren’t available in this view. Open Game Of Life in the Claude app or on claude.ai.');
  exporting = true;
  try {
    var x = await buildExport(true, onStep);
    try { await coach.dl.save({filename:x.filename, data:x.blob}); }
    catch(e){ var c = e && e.code; throw new Error(c === 'declined' ? 'Download cancelled.' : c === 'too_large' ? 'The export is too big for this device. Try on a computer.' : c === 'rate_limited' ? 'A save prompt is already open.' : 'The download didn’t go through.'); }
    return x;
  } finally { exporting = false; }
}

/* ----- the data box in the settings sheet ----- */
export async function renderDataBox(){
  var el = $('#data-stats'); if(!el) return;
  el.textContent = 'Checking storage…';
  var s = await storageStatus(), r = s.records;
  $('#data-bar').style.width = Math.max(1, r.pct) + '%';
  el.innerHTML = '<b>' + fmt(r.used) + '</b> of ' + fmt(r.cap) + ' records (' + r.pct + '%) · about <b>' + s.yearsLeft + ' years</b> left at your pace' +
    (s.photos && !s.photos.error ? '<br>Photos: <b>' + s.photos.files + '</b> · ' + s.photos.mb + ' of ' + fmt(s.photos.maxMb) + ' MB (' + s.photos.pct + '%)' : '');
  $('#btn-export').disabled = !coach.dl;
  if(!coach.dl) $('#data-note').textContent = 'Downloads work when the page is open in the Claude app or on claude.ai.';
}
export async function onExportClick(){
  var b = $('#btn-export'), lbl = b.textContent; b.disabled = true;
  try {
    var x = await exportAll(function(s){ b.textContent = s + '…'; });
    toast('Exported ' + x.files + ' files · ' + x.mb + ' MB' + (x.photosMissed ? ' · ' + x.photosMissed + ' photos couldn’t be read' : ''));
  } catch(e){ toast(e.message || 'Export failed.'); }
  finally { b.textContent = lbl; b.disabled = !coach.dl; }
}

/* ----- new tools ----- */
COACH_TOOLS.push(
{name:'manage_habit', busy:'Updating habits',
 description:'Add, edit, pause or resume a habit. add: a new habit starting today (name, target, optional settings). edit: change name, target, presets, rest days (how many, which weekdays, whether a logged rest pays full points), caps or ladder. pause/resume: from today; history is kept. There is no delete: pause instead. Returns the habit as saved.',
 schema:{type:'object', properties:{
   action:{type:'string', enum:['add', 'edit', 'pause', 'resume']},
   habit:{type:'string', description:'Id or current name (edit/pause/resume).'},
   name:{type:'string'}, target:{type:'string', description:'What counts as done, in plain words.'},
   restPerWeek:{type:'integer', description:'0-4 rest days a week that don’t break the streak (a light day uses one).'},
   restOn:{type:'array', items:{type:'integer'}, description:'Weekdays a rest day is allowed on, 0 = Sunday ... 6 = Saturday. Empty array = any day.'},
   restFull:{type:'boolean', description:'true: a rest day he logs pays the full base XP (keeps the streak either way).'},
   restManual:{type:'boolean', description:'true: passes are "Life happens": only a declared pass counts, a silent miss breaks the streak (Bed on time, Eat enough).'},
   restFullMax:{type:'integer', description:'0-3: how many full rests a week pay full XP (0 = every one). Train uses 1: his one full rest day is part of the program.'},
   lifePerWeek:{type:'integer', description:'0-2 extra "Life happens" passes a week on top of the rest days: any day, declared only, hold the streak, 0 XP (Money has 1).'},
   maxPerWeek:{type:'integer', description:'0-7, days a week that earn XP (0 = no cap).'},
   lightPerWeek:{type:'integer', description:'0-2 light days a week.'},
   lightFull:{type:'boolean', description:'true: a paid light day earns full base XP (Train: light days are programmed rehab work).'},
   extraCap:{type:'integer', description:'0-3 extras a day.'},
   presets:{type:'array', items:{type:'string'}, description:'Up to 4 quick extra options.'},
   ladder:{type:'array', items:{type:'number'}, description:'Optional growing target per belt, up to 5 numbers, e.g. [1,2,3,4,5].'},
   unit:{type:'string', description:'Ladder unit, e.g. "minutes" or "perfect salahs".'}}, required:['action']},
 run:function(inp){
   var a = String(inp.action || ''), s2 = clone(state.settings), today = todayKey(), h;
   function find(){ var q = String(inp.habit || inp.name || ''); var x = s2.habits.filter(function(y){ return y.id === q || norm(y.name) === norm(q); })[0]; if(!x) throw new Error('No habit "' + q + '". Habits: ' + s2.habits.map(function(y){ return y.name + ' (' + y.id + ')'; }).join(', ')); return x; }
   function apply(x){
     if(inp.name !== undefined && a !== 'add'){ var nm = cleanStr(inp.name, 40); if(!nm) throw new Error('Name can’t be empty.'); x.name = nm; }
     if(inp.target !== undefined) x.target = cleanStr(inp.target, 50) || x.target;
     if(inp.restPerWeek !== undefined) x.restPerWeek = intIn(inp.restPerWeek, 0, 4, 'restPerWeek');
     if(inp.restOn !== undefined){ var ro = (Array.isArray(inp.restOn) ? inp.restOn : [inp.restOn]).map(Number).filter(function(n){ return n >= 0 && n <= 6; }); x.restOn = ro.length ? ro : null; }
     if(inp.restFull !== undefined) x.restFull = !!inp.restFull;
     if(inp.restManual !== undefined) x.restManual = !!inp.restManual;
     if(inp.restFullMax !== undefined) x.restFullMax = intIn(inp.restFullMax, 0, 3, 'restFullMax');
     if(inp.lifePerWeek !== undefined) x.lifePerWeek = intIn(inp.lifePerWeek, 0, 2, 'lifePerWeek') || undefined;
     if(inp.maxPerWeek !== undefined) x.maxPerWeek = intIn(inp.maxPerWeek, 0, 7, 'maxPerWeek');
     if(inp.lightPerWeek !== undefined) x.lightPerWeek = intIn(inp.lightPerWeek, 0, 2, 'lightPerWeek');
     if(inp.lightFull !== undefined) x.lightFull = !!inp.lightFull || undefined;
     if(inp.extraCap !== undefined) x.extraCap = intIn(inp.extraCap, 0, 3, 'extraCap');
     if(inp.presets !== undefined){ var p = strList(inp.presets, 4, 40); x.presets = p.length ? p : ['Extra session']; }
     if(inp.ladder !== undefined){ var l = (Array.isArray(inp.ladder) ? inp.ladder : []).map(Number).filter(function(n){ return n > 0; }).slice(0, 5); x.ladder = l.length ? l : null; }
     if(inp.unit !== undefined) x.unit = cleanStr(inp.unit, 20) || 'minutes';
   }
   if(a === 'add'){
     var nm = cleanStr(inp.name, 40); if(!nm) throw new Error('name is required.');
     var dup = s2.habits.filter(function(y){ return norm(y.name) === norm(nm); })[0];
     if(dup) throw new Error('"' + dup.name + '" already exists' + (isActive(dup, today) ? '.' : ' but is paused. Use resume.'));
     var used = s2.habits.filter(function(y){ return isActive(y, today); }).map(function(y){ return y.color; });
     h = {id:'h' + uid(), name:nm, target:cleanStr(inp.target, 50) || 'Daily', color:COLOR_SLOTS.filter(function(c){ return used.indexOf(c) < 0; })[0] || COLOR_SLOTS[s2.habits.length % COLOR_SLOTS.length], since:today, pauses:[], restPerWeek:0, presets:['Extra session']};
     apply(h); s2.habits.push(h);
     commitSettings(s2, 'Habit added · ' + h.name + ' (' + (h.ladder ? h.ladder[0] + ' ' + (h.unit || '') : h.target) + ')');
   } else if(a === 'edit'){
     h = find(); var before = h.name; apply(h);
     commitSettings(s2, 'Habit edited · ' + before + (before !== h.name ? ' → ' + h.name : ''));
   } else if(a === 'pause'){
     h = find(); if(!isActive(h, today)) return {ok:true, note:h.name + ' is already paused.'};
     h.pauses = (h.pauses || []).filter(function(x){ return x.to; }); h.pauses.push({from:today, to:null}); if(h.since > today) h.since = today;
     commitSettings(s2, 'Habit paused · ' + h.name);
   } else if(a === 'resume'){
     h = find(); if(isActive(h, today)) return {ok:true, note:h.name + ' is already active.'};
     h.pauses = (h.pauses || []).map(function(x){ return x.to ? x : {from:x.from, to:today}; }).filter(function(x){ return x.from < x.to; });
     commitSettings(s2, 'Habit resumed · ' + h.name);
   } else throw new Error('action must be add, edit, pause or resume.');
   var saved = habitById(h.id);
   return {ok:true, habit:saved ? habitBrief(saved) : null, activeHabits:activeHabits(today).length};
 }},
{name:'update_lift', busy:'Fixing lift',
 description:'Correct a logged lift entry by id (ids come from lift_history): sets, exercise name, date, location, RIR, notes or next target. Only the fields given change.',
 schema:{type:'object', properties:{
   id:{type:'string'}, exercise:{type:'string'}, date:{type:'string'}, location:{type:'string'},
   sets:{type:'array', items:{type:'object', properties:{w:{type:'number'}, r:{type:'integer'}, b:{type:'string', enum:BANDS.map(function(x){ return x[0]; })}}, required:['w', 'r']}},
   rir:{type:'number'}, notes:{type:'string'}, target:{type:'string'}}, required:['id']},
 run:function(inp){
   var id = String(inp.id || ''), i = state.lifts.map(function(l){ return l.id; }).indexOf(id);
   if(i < 0) throw new Error('No lift with id ' + id + '. Use lift_history to find it.');
   var old = clone(cleanLift(state.lifts[i])), l = clone(old), ch = [];
   if(inp.exercise !== undefined){ l.exercise = cleanStr(inp.exercise, 80) || l.exercise; ch.push('name'); }
   if(inp.date !== undefined){ l.date = cDate(inp.date); ch.push('date'); }
   if(inp.location !== undefined){ l.location = cleanStr(inp.location, 40) || l.location; ch.push('location'); }
   if(inp.sets !== undefined){
     var sets = (Array.isArray(inp.sets) ? inp.sets : []).map(function(s){ return {w:Number(s && s.w), r:parseInt(s && s.r, 10), b:cleanBand(s && s.b)}; }).filter(function(s){ return Number.isFinite(s.r) && s.r > 0; }).map(function(s){ return s.b ? {w:0, r:s.r, b:s.b} : {w:Number.isFinite(s.w) && s.w > 0 ? s.w : 0, r:s.r}; });
     if(!sets.length) throw new Error('Need at least one set with reps.'); l.sets = sets; ch.push('sets');
   }
   if(inp.rir !== undefined){ if(inp.rir === null || inp.rir === '') delete l.rir; else l.rir = Number(inp.rir); ch.push('RIR'); }
   if(inp.notes !== undefined){ l.notes = cleanStr(inp.notes, 160); ch.push('notes'); }
   if(inp.target !== undefined){ if(inp.target) l.target = cleanStr(inp.target, 40); else delete l.target; ch.push('target'); }
   if(!ch.length) throw new Error('Nothing to change.');
   l.updatedAt = Date.now();
   function put(x){ var j = state.lifts.map(function(y){ return y.id; }).indexOf(id); if(j >= 0) state.lifts[j] = x; else state.lifts.push(x); sync.liftOps[id] = 'set'; recompute(); persistLocal(); flushLiftOps(); render(); }
   put(l);
   addAct('Lift fixed · ' + l.exercise + ' ' + fmtShort(l.date) + ' (' + ch.join(', ') + ')', function(){ put(old); });
   return {ok:true, id:id, changed:ch};
 }},
{name:'rewards', busy:'Updating rewards',
 description:'His real-world rewards for belts and big trophies. list: every reward slot with status. set: name the reward for a slot (key). claim: mark an unlocked reward as claimed.',
 schema:{type:'object', properties:{action:{type:'string', enum:['list', 'set', 'claim']}, key:{type:'string', description:'Slot key from list, e.g. belt-1 or pillars-3.'}, text:{type:'string', description:'The reward, e.g. "new gym shoes".'}}, required:['action']},
 run:function(inp){
   var a = String(inp.action || ''), slots = rewardSlots(), claimed = state.settings.rewardsClaimed || {};
   if(a === 'list') return {slots:slots.map(function(r){ return {key:r.k, name:r.name, requirement:r.req, unlocked:r.got, reward:rewardText(r.k) || null, claimed:claimed[r.k] || null}; })};
   var slot = slots.filter(function(r){ return r.k === inp.key || norm(r.name) === norm(inp.key); })[0];
   if(!slot) throw new Error('Unknown slot. Keys: ' + slots.map(function(r){ return r.k; }).join(', '));
   var s2 = clone(state.settings);
   if(a === 'set'){
     var v = cleanStr(inp.text, 80); s2.rewards = s2.rewards || {}; if(v) s2.rewards[slot.k] = v; else delete s2.rewards[slot.k];
     commitSettings(s2, 'Reward · ' + slot.name + ': ' + (v || 'cleared'));
     return {ok:true, key:slot.k, reward:v || null};
   }
   if(a === 'claim'){
     if(!slot.got) throw new Error(slot.name + ' isn’t unlocked yet: ' + slot.req);
     if(!rewardText(slot.k)) throw new Error('Name the reward first.');
     s2.rewardsClaimed = s2.rewardsClaimed || {}; s2.rewardsClaimed[slot.k] = todayKey();
     commitSettings(s2, 'Reward claimed · ' + rewardText(slot.k)); burst();
     return {ok:true};
   }
   throw new Error('action must be list, set or claim.');
 }},
{name:'notes', busy:'Notes',
 description:'His permanent notebook inside the tracker. save: keep anything worth keeping that has no field (decisions, plan changes, definitions, ideas, feature requests). search: find notes by words and/or tag, newest first. update / delete by id.',
 schema:{type:'object', properties:{
   action:{type:'string', enum:['save', 'search', 'update', 'delete']},
   text:{type:'string'}, tags:{type:'array', items:{type:'string'}, description:'Short lowercase tags, e.g. ["training"], ["deen"], ["feature-request"].'},
   date:{type:'string', description:'YYYY-MM-DD the note is about; default today.'},
   query:{type:'string'}, tag:{type:'string'}, id:{type:'string'}}, required:['action']},
 run:function(inp){
   var a = String(inp.action || '');
   if(a === 'save'){
     var tx = cleanStr(inp.text, 4000); if(!tx) throw new Error('text is required.');
     var o = {id:'x' + uid(), text:tx, tags:strList(inp.tags, 6, 30).map(function(t){ return t.toLowerCase(); }), date:cDate(inp.date || 'today'), createdAt:Date.now(), source:'coach'};
     noteWrite(o);
     addAct('Note · ' + (o.tags.length ? '[' + o.tags.join(', ') + '] ' : '') + shortName(tx, 70), function(){ noteRemove(o.id); });
     return {ok:true, id:o.id, totalNotes:state.notes.length};
   }
   if(a === 'search'){
     var q = norm(inp.query || ''), tg = norm(inp.tag || '');
     var hits = state.notes.filter(function(n){ return (!tg || (n.tags || []).indexOf(tg) >= 0) && (!q || q.split(' ').every(function(w){ return norm(n.text + ' ' + (n.tags || []).join(' ')).indexOf(w) >= 0; })); })
       .sort(function(x, y){ return (y.date + y.createdAt) < (x.date + x.createdAt) ? -1 : 1; });
     return {total:hits.length, notes:hits.slice(0, 30).map(function(n){ return {id:n.id, date:n.date, tags:n.tags, text:n.text}; })};
   }
   var n = state.notes.filter(function(x){ return x.id === String(inp.id || ''); })[0];
   if(!n) throw new Error('No note with id ' + inp.id + '. Search first.');
   var old = clone(n);
   if(a === 'update'){
     var u = clone(n); if(inp.text !== undefined) u.text = cleanStr(inp.text, 4000) || u.text; if(inp.tags !== undefined) u.tags = strList(inp.tags, 6, 30).map(function(t){ return t.toLowerCase(); }); if(inp.date !== undefined) u.date = cDate(inp.date); u.updatedAt = Date.now();
     noteWrite(u); addAct('Note edited · ' + shortName(u.text, 60), function(){ noteWrite(old); });
     return {ok:true};
   }
   if(a === 'delete'){ noteRemove(n.id); addAct('Note deleted · ' + shortName(n.text, 60), function(){ noteWrite(old); }); return {ok:true}; }
   throw new Error('action must be save, search, update or delete.');
 }},
{name:'data_status', busy:'Checking storage',
 description:'How much storage is used: records against the 25,000 cap (with a breakdown), estimated years left at his pace, and photo storage. Use when he asks about storage, space, limits or how much he has logged.',
 schema:{type:'object', properties:{}},
 run:function(){ return storageStatus(); }},
{name:'export_data', busy:'Packing your data',
 description:'Build one .zip of everything (data.json with all records, spreadsheet CSVs, every Coach conversation, every photo) and open the save prompt on his device. Only when he asks to export, download, back up or move his data.',
 schema:{type:'object', properties:{}},
 run:function(){
   return exportAll(function(s){ coach.status = s; coachRender(); }).then(function(x){ return {ok:true, filename:x.filename, files:x.files, photos:x.photos, photosMissed:x.photosMissed, sizeMB:x.mb, records:x.counts}; });
 }},
{name:'navigate', busy:'Opening',
 description:'Show him something on the page behind the chat: a tab (today, tasks, lifts, body, photos, progress, build) and optionally a date to open on Today. Closes the chat so he can see it.',
 schema:{type:'object', properties:{tab:{type:'string', enum:['today', 'tasks', 'lifts', 'body', 'photos', 'progress', 'build']}, date:{type:'string'}}, required:['tab']},
 run:function(inp){
   var tab = ['today', 'tasks', 'lifts', 'body', 'photos', 'progress', 'build'].indexOf(inp.tab) >= 0 ? inp.tab : 'today';
   if(inp.date){ var d = cDate(inp.date); state.selected = d; state.weekOf = mondayOf(d); tab = 'today'; }
   state.tab = tab;
   setTimeout(function(){ closeSheets(); render(); window.scrollTo({top:0, behavior:'auto'}); }, 900);
   return {ok:true, showing:tab + (inp.date ? ' ' + state.selected : '')};
 }}
);

/* extend existing tools */
(function(){
  var sh = findTool('set_habit'), base = sh.run;
  sh.description = 'Check, uncheck or rest a habit on a date, log an extra, or remove one extra. Statuses: done, undone (also clears its extras), rest, light (Train only), life, medical (Train and Ice, needs why; MEDICAL REST rules), extra (needs the habit done; note says what), remove_extra (note = the extra to remove). Returns the day XP and clean-sweep state.';
  sh.schema.properties.status.enum = ['done', 'undone', 'rest', 'light', 'life', 'medical', 'extra', 'remove_extra'];
  sh.run = function(inp){
    if(inp.status !== 'remove_extra') return base(inp);
    var date = cDate(inp.date), h = findHabit(inp.habit); if(!h) throw new Error('Unknown habit.');
    var cur = state.days[date], list = (cur && cur.extras[h.id]) || [];
    if(!list.length) throw new Error(h.name + ' has no extras on ' + date + '.');
    var x = list.filter(function(e){ return norm(e.note) === norm(inp.note); })[0] || list.filter(function(e){ return inp.note && norm(e.note).indexOf(norm(inp.note)) >= 0; })[0] || list[list.length - 1];
    var snap = snapDays([date]);
    mutateDay(date, function(d){ d.extras[h.id] = (d.extras[h.id] || []).filter(function(e){ return e.id !== x.id; }); if(!d.extras[h.id].length) delete d.extras[h.id]; }, {});
    addAct(fmtShort(date) + ' · removed ' + h.name + ' extra: ' + x.note, function(){ restoreDays(snap); });
    return {ok:true, removed:x.note};
  };

  var bl = findTool('build_log'), baseB = bl.run;
  bl.description = 'Build tab writes. ship: log a finished ship (title, kind, date, node, note). skill: log a skill (name, date, node, note). node: add or update a map box (id to update, else name; kind, status, venture, url, note). connect: add an arrow (from, to, label). disconnect: remove an arrow (from, to). update: edit a ship or skill by id (title/name, kind, date, node, note). Boxes by id or exact name.';
  bl.schema.properties.action.enum = ['ship', 'skill', 'node', 'connect', 'disconnect', 'update'];
  bl.run = function(inp){
    var a = String(inp.action || '');
    if(a === 'disconnect'){
      var f = findNode(inp.from), t = findNode(inp.to); if(!f || !t) throw new Error('Both boxes must exist.');
      if(!(f.links || []).some(function(l){ return l.to === t.id; })) throw new Error('There’s no arrow from ' + f.name + ' to ' + t.name + '.');
      var oldF = clone(f), c = clone(f); c.links = c.links.filter(function(l){ return l.to !== t.id; }); bWrite('bnodes', c); render();
      addAct('Map · removed ' + f.name + ' → ' + t.name, function(){ bWrite('bnodes', oldF); render(); });
      return {ok:true};
    }
    if(a === 'update'){
      var id = String(inp.id || ''), cn = state.build.bships.some(function(x){ return x.id === id; }) ? 'bships' : state.build.bskills.some(function(x){ return x.id === id; }) ? 'bskills' : null;
      if(!cn) throw new Error('No ship or skill with id ' + id + '.');
      var rec = state.build[cn].filter(function(x){ return x.id === id; })[0], old = clone(rec), u = clone(rec);
      if(cn === 'bships'){ if(inp.title) u.title = cleanStr(inp.title, 90); if(inp.kind){ if(!BKINDS.some(function(k){ return k.k === inp.kind; })) throw new Error('kind must be ship, live, connect, upgrade or fix.'); u.kind = inp.kind; } }
      else if(inp.name || inp.title) u.name = cleanStr(inp.name || inp.title, 60);
      if(inp.date) u.date = cDate(inp.date);
      if(inp.node !== undefined){ var nd = inp.node ? findNode(inp.node) : null; if(inp.node && !nd) throw new Error('No map box "' + inp.node + '".'); u.node = nd ? nd.id : ''; }
      if(inp.note !== undefined) u.note = cleanStr(inp.note, 160);
      bWrite(cn, u); render();
      addAct((cn === 'bships' ? 'Ship' : 'Skill') + ' edited · ' + (u.title || u.name), function(){ bWrite(cn, old); render(); });
      return {ok:true, builderXP:buildStats().xp};
    }
    return baseB(inp);
  };

  /* priority order, in case a view allows fewer tools */
  var order = ['update_day', 'set_habit', 'log_lift', 'build_log', 'manage_habit', 'notes', 'read_days', 'lift_history', 'review', 'update_lift', 'remove_entry', 'set_targets', 'rewards', 'export_data', 'data_status', 'navigate'];
  COACH_TOOLS.sort(function(x, y){ return order.indexOf(x.name) - order.indexOf(y.name); });
})();

COACH_RULES += '\n\n' + [
'FULL CONTROL (use these so he never has to leave this chat)',
'- Habits: manage_habit adds, edits, pauses and resumes. New habits start today. Never delete: pause keeps history. If a new habit’s bar is vague (e.g. "perfect salah"), add it right away with his words, then in one line offer a sharper definition as numbered options he can pick to tighten the target. If he wants it to grow over time, use a ladder (e.g. [1,2,3,4,5] perfect salahs) so the target rises with each belt.',
'- Mistakes: update_lift fixes a lift, build_log update fixes a ship or skill, set_habit remove_extra drops one extra, remove_entry deletes. Find ids with lift_history or the live data.',
'- Rewards: rewards list/set/claim.',
'- Notes: save a note when he says remember/note/keep this, makes a decision or plan change, defines a rule, or tells you something worth keeping that has no field. Search notes when he asks about anything from the past that isn’t in the logs. Don’t save chit-chat.',
'- Storage: every Coach conversation and every photo is archived permanently. data_status reports usage; export_data packs everything into one .zip for him to keep or move.',
'- navigate opens a tab or a day behind the chat when showing him is faster than telling him. Layout: three sections on the main bar, Headquarters (Today + Tasks), Body (Body + Lifts + Photos, the progress photo sets), Progress (Progress + Build); call them by those names (e.g. "Body → Lifts").',
'- What you cannot do: change how the page looks or works (new screens, charts, scoring rules, new kinds of fields). When he asks for that, say so in one line, save it as a note tagged feature-request with the full ask, and tell him a Claude chat can build it straight from that note.'
].join('\n');

/* snapshot additions */
(function(){
  var base = coachSnapshot;
  coachSnapshot = function(){
    var s = base();
    s.habits = state.settings.habits.map(function(h){ var b = habitBrief(h), st = state.stats.habits[h.id] || {}; return {id:b.id, name:b.name, target:b.target, paused:b.paused || undefined, streak:st.run || 0, restDaysPerWeek:b.restPerWeek, extraCap:b.extraCap}; });
    s.notes = {total:state.notes.length, latest:state.notes.slice().sort(function(a, b){ return (b.createdAt || 0) - (a.createdAt || 0); }).slice(0, 5).map(function(n){ return {id:n.id, date:n.date, tags:n.tags, text:shortName(n.text, 140)}; })};
    s.records = 3 + Object.values(recordCounts()).reduce(function(a, b){ return a + b; }, 0) + ' of ' + DB_CAP;
    return s;
  };
})();

export function initCoach2(){
  if(!(window.claude && typeof window.claude.use === 'function')) return;
  window.claude.use('assets').then(function(a){ coach.assets = a; }).catch(function(){});
  window.claude.use('downloads').then(function(d){ coach.dl = d; var b = $('#btn-export'); if(b) b.disabled = !d; }).catch(function(){});
}

/* ----- planned late nights ----- */
COACH_TOOLS.push({name:'late_night', busy:'Late night',
 description:'Planned late nights for Bed on time. plan: tonight only, before his normal bedtime, max 2 a week (not Friday or Saturday), latest midnight; needs his reason, and YOUR judged xp (0-20) and a one-line verdict. judge: re-score a plan (new facts only). cancel: drop a plan before that night is scored. status: passes left, tonight’s plan, deadline.',
 schema:{type:'object', properties:{
   action:{type:'string', enum:['plan', 'judge', 'cancel', 'status']},
   date:{type:'string', description:'Night date YYYY-MM-DD (the evening he goes to bed). Default today.'},
   bed:{type:'string', description:'Planned bedtime HH:MM, 24h, latest 00:00.'},
   reason:{type:'string', description:'His reason, in his words.'},
   xp:{type:'integer', description:'0-20, from the rubric.'},
   verdict:{type:'string', description:'One blunt line explaining the points.'}}, required:['action']},
 run:function(inp){
   var a = String(inp.action || ''), today = todayKey(), tg = T();
   var d = inp.date ? String(inp.date).trim() : today;
   if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('date must be YYYY-MM-DD.');
   if(a === 'status'){
     var o = lateOpen(today), wk = [];
     for(var i=0;i<7;i++){ var k = addDays(mondayOf(today), i), l = lateOf(k); if(l) wk.push({date:k, bed:l.bed, reason:l.reason, xp:l.xp, verdict:l.verdict}); }
     return {normalBedtime:tg.bed, fridayBedtime:tg.friBed, saturdayBedtime:tg.satBed, perWeek:LATE.perWeek, usedThisWeek:wk.length, plansThisWeek:wk, canPlanTonight:o.ok, why:o.ok ? undefined : o.why};
   }
   if(a === 'plan'){
     var op = lateOpen(d); if(!op.ok) throw new Error(op.why);
     var bed = cTime(inp.bed), bm = clockMin(bed);
     if(bm <= clockMin(tg.bed)) throw new Error('That isn’t later than his normal ' + tg.bed + '. No plan needed.');
     if(bm > clockMin(LATE.latest)) throw new Error('Latest allowed is midnight.');
     var reason = String(inp.reason || '').trim().slice(0, 300); if(reason.length < 3) throw new Error('Ask him for the reason first.');
     var xp = intIn(inp.xp, 0, 20, 'xp'), verdict = String(inp.verdict || '').trim().slice(0, 200); if(!verdict) throw new Error('Give a one-line verdict.');
     var snap = snapDays([d]);
     mutateDay(d, function(day){ day.m = day.m || {}; day.m.late = {bed:bed, reason:reason, xp:xp, verdict:verdict, setAt:Date.now()}; }, {});
     addAct('Late night · ' + fmtShort(d) + ' in bed by ' + bed + ' · +' + xp + ' XP if you make it', function(){ restoreDays(snap); });
     return {ok:true, date:d, bed:bed, xp:xp, passesLeftThisWeek:LATE.perWeek - lateUsed(d) - 1};
   }
   var lt = lateOf(d); if(!lt) throw new Error('No late-night plan on ' + d + '.');
   var nx = state.days[addDays(d, 1)], scored = !!(nx && nx.m && nx.m.bed);
   var snap2 = snapDays([d]);
   if(a === 'judge'){
     var nxp = intIn(inp.xp, 0, 20, 'xp'), nv = String(inp.verdict || '').trim().slice(0, 200) || lt.verdict;
     mutateDay(d, function(day){ day.m.late = Object.assign({}, day.m.late, {xp:nxp, verdict:nv, judgedAt:Date.now()}); }, {});
     addAct('Late night · ' + fmtShort(d) + ' re-scored to +' + nxp + ' XP', function(){ restoreDays(snap2); });
     return {ok:true, xp:nxp};
   }
   if(a === 'cancel'){
     if(scored) throw new Error('That night is already scored. Use judge to change the points.');
     mutateDay(d, function(day){ delete day.m.late; }, {});
     addAct('Late night cancelled · ' + fmtShort(d), function(){ restoreDays(snap2); });
     return {ok:true};
   }
   throw new Error('action must be plan, judge, cancel or status.');
 }});
COACH_RULES += '\n\n' + [
'PLANNED LATE NIGHTS (Bed on time)',
'- His normal bedtime is in targets.bed (Friday: friBed, 11 PM; Saturday: satBed, midnight). He gets 2 planned late nights a week, not counting Friday or Saturday, latest midnight, and only if set BEFORE his normal bedtime. Use late_night status when unsure.',
'- When he wants one: get the planned time and his reason in his words (ask in one line if missing), judge the points, then late_night plan. If the deadline has passed or both are used, say so plainly; don’t look for a workaround.',
'- Bed on time also has two "life happens" passes a week (its rest days: full points, streak and sweep kept): when he says life got in the way tonight, use set_habit sleep rest on the night\u2019s date (today before midnight, yesterday after). A pass is for the unplanned; a planned late night is the tool below. Both show on the Wind-down card.',
'- He wakes for Fajr around 4:15-5:10 no matter what, so a late night cuts sleep 1:1. His own data: ~62% average recovery after nights in bed by ~10:30 vs ~46% after 11 PM+; nights under 5h came after late beds. Say the cost in hours of sleep when you confirm.',
'- XP rubric (0-20; hitting his normal time instead always pays the full 20):',
'  20: can’t be moved and matters: family obligation or emergency, travel, religious occasion, a hard deadline with real money or a promise attached.',
'  15: finishing high-leverage work tonight that ships something real (a build going live, a client deliverable), or a family/social event that genuinely matters.',
'  10: productive work that could have waited until tomorrow. The default when the case is ordinary.',
'  5: weak: "in the zone", loose ends, could easily stop.',
'  0: no real reason: scrolling, TV, games, just not tired.',
'- Adjust down 5 if he already had a short night (<6h) or recovery under 34% in the last 3 days, or has strength training at the gym tomorrow morning. Never above 20, never below 0.',
'- Judge on substance, not enthusiasm. Change points only for new facts, never because he pushes back. Next morning, if what happened clearly differs from the reason he gave (e.g. planned to build but didn’t), re-score with judge and tell him why.',
'- Missing even the planned time means Bed on time isn’t done that night, same as any miss.'
].join('\n');
(function(){
  var base = coachSnapshot;
  coachSnapshot = function(){
    var s = base(), t = todayKey(), o = lateOpen(t), lt = lateOf(t);
    s.lateNights = {normalBedtime:T().bed, usedThisWeek:lateUsed(t) + (lt ? 1 : 0), perWeek:LATE.perWeek, tonight:lt || null, canPlanTonight:o.ok, why:o.ok ? undefined : o.why};
    return s;
  };
})();

/* ----- daily tasks ----- */
function taskBrief(d, it){
  var o = {id:it.id, title:it.title, lane:it.lane, q:it.q, block:it.block, status:it.doneAt ? 'done' : it.droppedAt ? 'dropped' : it.rolledTo ? 'pushed to ' + it.rolledTo : 'open'};
  if(it.est) o.estMin = it.est; if(it.actual) o.actualMin = it.actual; if(it.timer && it.timer.on) o.timerRunning = true; else if(it.timer && it.timer.ms >= 60000) o.timerMin = Math.round(it.timer.ms/60000); if(it.timer && it.timer.log && it.timer.log.length) o.timerRuns = it.timer.log.length;
  if(it.link) o.for = linkLabel(it.link); if(it.note) o.note = it.note; if(it.rolled) o.timesPushed = it.rolled; if(it.src !== 'page') o.from = it.src; if(it.doneAt) o.doneAt = timeOf(it.doneAt); if(it.dropWhy) o.dropWhy = it.dropWhy;
  return o;
}
function snapTasks(keys){ var s = {}; keys.forEach(function(k){ s[k] = state.tasks[k] ? clone(state.tasks[k]) : null; }); return s; }
function restoreTasks(s){ Object.keys(s).forEach(function(k){ if(s[k]) state.tasks[k] = clone(s[k]); else delete state.tasks[k]; scheduleSaveTasks(k); }); render(); }
function tDate(v){
  var s = String(v == null ? '' : v).trim().toLowerCase();
  if(!s || s === 'today') return todayKey();
  if(s === 'tomorrow') return addDays(todayKey(), 1);
  if(s === 'yesterday') return addDays(todayKey(), -1);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Dates are YYYY-MM-DD, today, tomorrow or yesterday, got "' + v + '".');
  if(s > addDays(todayKey(), 28)) throw new Error('Tasks can be planned up to 4 weeks ahead.');
  return s;
}
function tLane(v){ var s = cleanStr(v, 30); if(!s) return undefined; var hit = TASK_LANES.filter(function(l){ return norm(l) === norm(s); })[0]; return laneOf(hit || s); }
function tLink(inp){
  if(inp.for_project){ var n = findNode(inp.for_project); if(!n) throw new Error('No map box called "' + inp.for_project + '". Use the exact name from build.nodes, or leave it off.'); return {t:'node', id:n.id, label:n.name}; }
  if(inp.for_habit){ var h = findHabit(inp.for_habit); if(!h) throw new Error('No habit called "' + inp.for_habit + '".'); return {t:'habit', id:h.id, label:h.name}; }
  if(inp.for_win) return {t:'win', id:'', label:cleanStr(inp.for_win, 80)};
  return undefined;
}
function tFind(d, ref){
  var doc = taskDoc(d), s = String(ref || '').trim();
  var it = doc.items.filter(function(x){ return x.id === s; })[0]; if(it) return it;
  var open = doc.items.filter(isOpen), hits = open.filter(function(x){ return norm(x.title) === norm(s); });
  if(!hits.length) hits = open.filter(function(x){ return norm(x.title).indexOf(norm(s)) >= 0; });
  if(hits.length === 1) return hits[0];
  if(hits.length > 1) throw new Error('"' + s + '" matches ' + hits.length + ' open tasks: ' + hits.map(function(x){ return x.title + ' (' + x.id + ')'; }).join('; ') + '. Use the id.');
  throw new Error('No task "' + s + '" on ' + d + '. Use tasks list to see ids.');
}
var TASK_FIELDS = {title:{type:'string'}, lane:{type:'string', description:'One of: ' + TASK_LANES.join(', ') + '. BOSS / DMS work is Ock Spot.'}, q:{type:'integer', description:'Quadrant 1-4: 1 urgent+important, 2 important not urgent (default), 3 urgent not important, 4 neither.'},
  block:{type:'string', enum:['am', 'pm', 'eve'], description:'am = deep work morning, pm = physical afternoon, eve = evening.'}, est:{type:'integer', description:'Estimated minutes.'},
  for_project:{type:'string', description:'Map box name or id this task pushes forward.'}, for_habit:{type:'string', description:'Habit id or name it serves.'}, for_win:{type:'string', description:'This week’s win it advances, in a few words.'}, note:{type:'string', description:'Outcome or context, up to 300 chars.'}};
COACH_TOOLS.push({name:'tasks', busy:'Tasks',
 description:'His daily task list (pure data, no XP). list: a day’s tasks with ids. add: a new task for today or any later day. done: check one off (pass minutes if he says how long). undo_done, drop (with why), update (any field), move (an open task to another day; it counts as pushed), timer (start/stop), lock_plan (stamps when the day was planned), close_day (stamps the day and pushes open tasks to tomorrow), stats (last N days: done rate, Q2 share, pushed, lanes, estimate accuracy).',
 schema:{type:'object', properties:Object.assign({
   action:{type:'string', enum:['list', 'add', 'done', 'undo_done', 'drop', 'update', 'move', 'timer', 'lock_plan', 'close_day', 'stats']},
   to:{type:'string', description:'move: the day it goes to, YYYY-MM-DD or tomorrow (today or later).'},
   date:{type:'string', description:'YYYY-MM-DD (up to 4 weeks ahead), today (default), tomorrow or yesterday.'},
   id:{type:'string', description:'Task id from list / live data, or the exact task title for done/drop/update/timer.'},
   minutes:{type:'integer', description:'done: actual minutes it took.'}, why:{type:'string', description:'drop: his reason.'}, timer:{type:'string', enum:['start', 'stop']},
   days:{type:'integer', description:'stats: window in days, default 30.'}}, TASK_FIELDS), required:['action']},
 run:function(inp){
   var a = String(inp.action || ''), d = tDate(inp.date);
   if(a === 'list'){ var doc = taskDoc(d); return {date:d, plannedAt:doc.plannedAt ? timeOf(doc.plannedAt) : null, closedAt:doc.closedAt ? timeOf(doc.closedAt) : null, tasks:doc.items.map(function(it){ return taskBrief(d, it); })}; }
   if(a === 'stats'){
     var st = taskStats(intIn(inp.days || 30, 1, 365, 'days'));
     return {days:st.days, created:st.created, done:st.done, dropped:st.dropped, pushed:st.rolled, doneRatePct:st.rate, q2SharePct:st.q2share, doneByQuadrant:st.qDone, addedByQuadrant:st.q, lanes:st.lanes, doneByBlock:st.blocks, minutesLogged:st.mins, actualVsEstimateMedian:st.estMedian ? Math.round(st.estMedian*100) + '%' : null, daysPlanLocked:st.planned, daysPlannedByTarget:st.plannedBy, daysClosed:st.closed, doneRateByRecovery:st.rec, mostPushedOpenToday:st.pushed.map(function(it){ return it.title + ' (' + it.rolled + 'x)'; })};
   }
   if(a === 'lock_plan'){ var snapL = snapTasks([d]); var at = lockPlan(d); addAct('Plan locked · ' + fmtShort(d), function(){ restoreTasks(snapL); }); return {ok:true, plannedAt:timeOf(at)}; }
   if(a === 'close_day'){ var to = addDays(d, 1), snapC = snapTasks([d, to]); var r = closeDay(d); addAct('Day closed · ' + fmtShort(d) + (r.moved ? ' · ' + r.moved + ' pushed to ' + fmtShort(r.to) : ''), function(){ restoreTasks(snapC); }); return {ok:true, moved:r.moved, to:r.to}; }
   if(a === 'add'){
     var title = cleanStr(inp.title, 120); if(!title) throw new Error('title is required.');
     var snapA = snapTasks([d]);
     var it = addTask(d, {title:title, lane:tLane(inp.lane), q:inp.q ? intIn(inp.q, 1, 4, 'q') : 2, block:inp.block, est:inp.est ? intIn(inp.est, 1, 720, 'est') : null, link:tLink(inp) || null, note:cleanStr(inp.note, 300)}, 'coach');
     addAct('Task · ' + it.title + ' (' + it.lane + ', Q' + it.q + (d !== todayKey() ? ', ' + fmtShort(d) : '') + ')', function(){ restoreTasks(snapA); });
     return {ok:true, task:taskBrief(d, it), openToday:taskDoc(todayKey()).items.filter(isOpen).length};
   }
   var t = tFind(d, inp.id), snap = snapTasks([d]);
   if(a === 'done'){
     if(t.doneAt) return {ok:true, alreadyDone:true};
     var mins = inp.minutes ? intIn(inp.minutes, 1, 720, 'minutes') : null;
     var dn = setDone(d, t.id, mins); var left = taskDoc(d).items.filter(isOpen).length;
     addAct('Done · ' + t.title + (dn.actual ? ' · ' + fmtMin(dn.actual) : ''), function(){ restoreTasks(snap); });
     return {ok:true, task:taskBrief(d, dn), openLeft:left};
   }
   if(a === 'move'){
     var mto = tDate(inp.to); if(mto < todayKey()) throw new Error('Tasks move to today or later.'); if(!isOpen(t)) throw new Error('Only open tasks move; this one is ' + (t.doneAt ? 'done' : t.droppedAt ? 'dropped' : 'already pushed') + '.');
     var snapM = snapTasks([d, mto]); var mv = moveTask(d, t.id, mto);
     addAct('Moved \u00b7 ' + t.title + ' \u2192 ' + fmtShort(mto), function(){ restoreTasks(snapM); });
     return {ok:true, task:taskBrief(mto, mv), movedTo:mto, timesPushed:mv.rolled};
   }
   if(a === 'undo_done'){ undoDone(d, t.id); addAct('Reopened · ' + t.title, function(){ restoreTasks(snap); }); return {ok:true}; }
   if(a === 'drop'){ if(t.droppedAt) undropTask(d, t.id); else { dropTask(d, t.id, cleanStr(inp.why, 120)); } addAct((t.droppedAt ? 'Brought back' : 'Dropped') + ' · ' + t.title, function(){ restoreTasks(snap); }); return {ok:true, status:t.droppedAt ? 'open' : 'dropped'}; }
   if(a === 'timer'){ var want = inp.timer === 'start', on = !!(t.timer && t.timer.on); if(want === on) return {ok:true, running:on, note:'already ' + (on ? 'running' : 'stopped')}; timerToggle(d, t.id); addAct('Timer ' + (want ? 'started' : 'stopped') + ' · ' + t.title, function(){ restoreTasks(snap); }); return {ok:true, running:want}; }
   if(a === 'update'){
     var f = {}; if(inp.title !== undefined) f.title = cleanStr(inp.title, 120) || t.title; if(inp.lane !== undefined) f.lane = tLane(inp.lane); if(inp.q !== undefined) f.q = intIn(inp.q, 1, 4, 'q'); if(inp.block !== undefined) f.block = inp.block;
     if(inp.est !== undefined) f.est = inp.est ? intIn(inp.est, 1, 720, 'est') : null; if(inp.minutes !== undefined) f.actual = inp.minutes ? intIn(inp.minutes, 1, 720, 'minutes') : null; if(inp.note !== undefined) f.note = cleanStr(inp.note, 300);
     var lk = tLink(inp); if(lk !== undefined) f.link = lk;
     var u = updateTask(d, t.id, f); addAct('Task edited · ' + u.title, function(){ restoreTasks(snap); });
     return {ok:true, task:taskBrief(d, u)};
   }
   throw new Error('Unknown action ' + a + '.');
 }});
COACH_TOOLS.push({name:'task_templates', busy:'Recurring tasks',
 description:'Recurring tasks that appear on set weekdays by themselves (inventory check Mon/Thu, invoices Friday). list / add / update / pause / resume / delete.',
 schema:{type:'object', properties:Object.assign({action:{type:'string', enum:['list', 'add', 'update', 'pause', 'resume', 'delete']}, id:{type:'string'}, days:{type:'array', items:{type:'integer'}, description:'Weekdays 0 = Sunday ... 6 = Saturday.'}}, TASK_FIELDS), required:['action']},
 run:function(inp){
   var a = String(inp.action || ''), list = state.settings.taskTemplates || [];
   if(a === 'list') return {templates:list.map(function(t){ return {id:t.id, title:t.title, lane:t.lane, q:t.q, block:t.block, estMin:t.est || undefined, days:t.days, paused:t.paused || undefined, for:linkLabel(t.link) || undefined}; })};
   var oldList = clone(list);
   if(a === 'add'){
     var title = cleanStr(inp.title, 120); if(!title) throw new Error('title is required.');
     var days = (Array.isArray(inp.days) ? inp.days : []).map(Number).filter(function(n){ return n >= 0 && n <= 6; }); if(!days.length) throw new Error('days is required (0 = Sunday ... 6 = Saturday).');
     var t = {id:'r' + uid(), title:title, lane:tLane(inp.lane) || 'Home', q:inp.q ? intIn(inp.q, 1, 4, 'q') : 2, block:inp.block || 'am', est:inp.est ? intIn(inp.est, 1, 720, 'est') : null, days:days, link:tLink(inp) || null, since:todayKey(), paused:false, createdAt:Date.now()};
     saveTemplate(t); addAct('Recurring task · ' + title, function(){ state.settings.taskTemplates = oldList; saveSettings(); render(); });
     return {ok:true, id:t.id};
   }
   var cur = list.filter(function(x){ return x.id === String(inp.id || '') || norm(x.title) === norm(inp.id || ''); })[0]; if(!cur) throw new Error('No recurring task "' + inp.id + '". Use list.');
   if(a === 'delete'){ removeTemplate(cur.id); addAct('Recurring task deleted · ' + cur.title, function(){ state.settings.taskTemplates = oldList; saveSettings(); render(); }); return {ok:true}; }
   var c = clone(cur);
   if(a === 'pause') c.paused = true; else if(a === 'resume') c.paused = false;
   else if(a === 'update'){
     if(inp.title !== undefined) c.title = cleanStr(inp.title, 120) || c.title; if(inp.lane !== undefined) c.lane = tLane(inp.lane); if(inp.q !== undefined) c.q = intIn(inp.q, 1, 4, 'q'); if(inp.block !== undefined) c.block = inp.block;
     if(inp.est !== undefined) c.est = inp.est ? intIn(inp.est, 1, 720, 'est') : null; if(Array.isArray(inp.days) && inp.days.length) c.days = inp.days.map(Number).filter(function(n){ return n >= 0 && n <= 6; });
     var lk = tLink(inp); if(lk !== undefined) c.link = lk;
   } else throw new Error('Unknown action ' + a + '.');
   saveTemplate(c); addAct('Recurring task ' + a + 'd · ' + c.title, function(){ state.settings.taskTemplates = oldList; saveSettings(); render(); });
   return {ok:true, id:c.id};
 }});
COACH_RULES += '\n\n' + [
'DAILY TASKS (pure data, no XP; the tasks tool)',
'- When he says he needs to, has to, should, or wants to get something done, or asks to be reminded: add it as a task right away (today unless he says tomorrow). Infer the lane (' + TASK_LANES.join(', ') + '), quadrant (default Q2; Q1 only if it is both urgent and important), block (am deep work for thinking and building, pm physical, eve evening) and attach the map box or habit it serves when one clearly fits. Never ask for these; he can fix them on the page.',
'- When he says he did / finished / done with something that is an open task, mark it done (pass minutes if he said how long). If several match, ask which with numbered options.',
'- "Skip it", "not doing that", "forget that task" = drop with his reason. Dropped tasks stay in the record; nothing is ever deleted.',
'- Morning: if he is planning the day with you, add the tasks, then lock_plan. Evening: close_day pushes what is open to tomorrow and stamps the day. If he asks how the day went, list today and say what is open.',
'- Tasks marked from "sched" are the daily one move from his scheduled check-in; treat them as the priority of the day.',
'- A task pushed 2+ times (timesPushed) is a flag: say so plainly and ask whether it gets done today, dropped, or isn’t really a task.',
'- Recurring things he does on set weekdays go in task_templates, not as repeated tasks.',
'- Tasks never feed habits or XP. A task like "train legs" does not check off Train; logging the lift does.',
'- Habit stacking (habitStacks in the live data): on Today he slides a habit to the right, taps "Want to make it easier?" and ties the habit to something he already does ("while" = same time, "after" = right after), up to 3 per habit. Each tie is a line under the habit with its own small check, no XP. You can read them; you have no tool that adds, edits or checks one, so send him to slide the habit on Today for that. The habit itself is still checked with set_habit.'
].join('\n');

COACH_TOOLS.push({name:'salah', busy:'Salah',
 description:'Prayer times and the rawatib tracker. times: the six prayer times for a date (default today; future dates ok) plus, for today, the current prayer, the next one and the time left. rawatib: log (done) or remove (undone) sunnah prayers on a date; keys fajr (2 before Fajr), dhuhr1 (4 before Dhuhr), dhuhr2 (2 after Dhuhr), maghrib (2 after), isha (2 after). All five logged checks the Sunnah prayers habit by itself, so use this instead of set_habit when he names what he prayed. Returns the day’s times and rawatib state.',
 schema:{type:'object', properties:{
   action:{type:'string', enum:['times', 'rawatib']},
   date:{type:'string', description:'YYYY-MM-DD, default today.'},
   done:{type:'array', items:{type:'string'}, description:'rawatib keys he prayed'},
   undone:{type:'array', items:{type:'string'}, description:'rawatib keys to remove (logged by mistake)'}}, required:['action']},
 run:function(inp){
   var a = String(inp.action || ''), d = inp.date ? String(inp.date).trim().toLowerCase() : 'today';
   if(d === 'today') d = todayKey(); else if(d === 'tomorrow') d = addDays(todayKey(), 1); else if(d === 'yesterday') d = addDays(todayKey(), -1);
   if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('Dates are YYYY-MM-DD, got "' + inp.date + '".');
   if(a === 'times') return salahBrief(d, d === todayKey());
   if(a !== 'rawatib') throw new Error('action must be times or rawatib.');
   if(d > todayKey()) throw new Error(d + ' is in the future.');
   var keys = RAWATIB.map(function(x){ return x.k; });
   function arr(v){ return (Array.isArray(v) ? v : v ? [v] : []).map(function(x){ return String(x).trim().toLowerCase(); }); }
   var done = arr(inp.done), undone = arr(inp.undone), bad = done.concat(undone).filter(function(k){ return keys.indexOf(k) < 0; });
   if(bad.length) throw new Error('Unknown rawatib "' + bad.join('", "') + '". Keys: ' + keys.join(', '));
   if(!done.length && !undone.length) throw new Error('Pass done and/or undone.');
   var cur = rawatibOf(d), next = cur.filter(function(k){ return undone.indexOf(k) < 0; }).concat(done.filter(function(k){ return cur.indexOf(k) < 0; }));
   var snap = snapDays([d]), r = setRawatib(d, next, {});
   var names = function(ks){ return ks.map(function(k){ var x = RAWATIB.filter(function(y){ return y.k === k; })[0]; return x.n + ' ' + x.r; }).join(', '); };
   addAct(fmtShort(d) + ' · rawatib' + (done.length ? ' +' + names(done) : '') + (undone.length ? ' −' + names(undone) : '') + (r.completes ? ' · Sunnah prayers checked' : r.uncompletes ? ' · Sunnah prayers unchecked' : ''), function(){ restoreDays(snap); });
   var out = salahBrief(d, d === todayKey()); out.ok = true; out.sunnahHabitChanged = r.completes ? 'checked' : r.uncompletes ? 'unchecked' : 'no change';
   var bd = state.stats.byDate[d]; out.dayXP = bd ? bd.xp : 0; out.cleanSweep = bd ? bd.sweep : false;
   return out;
 }});
COACH_RULES += '\n\n' + [
'SALAH',
'- Prayer times are computed on the page from his saved location (targets lat, lng, place) with ISNA angles; Asr standard unless asrHanafi is 1. The live data (salah) has today’s times, the current and next prayer and the time left, plus which rawatib are logged; the salah tool gives other dates.',
'- The Sunnah prayers habit is the 12 rawatib, tracked as five entries: fajr (2 before), dhuhr1 (4 before), dhuhr2 (2 after), maghrib (2 after), isha (2 after). When he says which ones he prayed, log them with salah rawatib; the fifth checks the habit by itself. "All my sunnahs" = all five. Duha, Tahajjud, Witr and anything beyond the 12 are extras on the habit (set_habit extra), not rawatib.',
'- Jumu’ah replaces Dhuhr on Fridays; its 4 before are logged as dhuhr1 all the same.',
'- When he travels, change lat, lng and place with set_targets from the city he names (he is planning a long stay in Kuala Lumpur: 3.139, 101.6869). Times follow the device clock, so they are right in the new time zone without anything else changing.'
].join('\n');

(function(){
  var base = coachSnapshot;
  coachSnapshot = function(){
    var s = base(), t = todayKey(), doc = taskDoc(t), s7 = taskStats(7);
    s.tasks = {today:{plannedAt:doc.plannedAt ? timeOf(doc.plannedAt) : null, closedAt:doc.closedAt ? timeOf(doc.closedAt) : null, open:doc.items.filter(isOpen).map(function(it){ return taskBrief(t, it); }), done:doc.items.filter(function(it){ return it.doneAt; }).map(function(it){ return taskBrief(t, it); }), droppedOrPushed:doc.items.filter(function(it){ return it.droppedAt || it.rolledTo; }).length},
      last7Days:{doneRatePct:s7.rate, pushed:s7.rolled, q2SharePct:s7.q2share}, recurring:(state.settings.taskTemplates || []).length, lanes:TASK_LANES};
    return s;
  };
})();
COACH_RULES += '\n\n' + [
'MEDICAL REST (Train since Nov 9 2026; Ice since Nov 17 2026, each with its own 3 injuries a month: the cold shower is skipped for the same injury or illness)',
'- Only you (or Claude in his chats) can set it: set_habit workout medical with `why` in his words. The page has no button for it, on purpose.',
'- Use it only for a real injury or illness that makes training unsafe: a limp, sharp pain, swelling, pain bearing weight, a fever or illness flag (skin temp, respiratory rate) with symptoms, or a doctor or PT telling him to rest. Ask what and where first if he has not said.',
'- Never for tired, sore, busy, low recovery, bad sleep or not feeling it: those are a normal rest day, a light day or a miss. If it is borderline, say so and use a normal rest day.',
'- What it does: holds the Train streak and the day sweep, pays 0 XP, does not use his weekly rest day, and stays out of the weekly full-rest count.',
'- INJURY SPELLS (since Dec 18 2026): Medical Rest days in a row are ONE injury and use ONE of his medicalPer30 (3) a calendar month, however many days it lasts; the count goes to the month the injury started. habits[].medicalLeftToday is how many new injuries are left this month. Adding a day next to an existing Medical Rest day joins that injury and is never refused for the cap. One day trained or rested normally in between makes the next one a new injury.',
'- RECOVERY DAYS (his rule, Dec 19 2026: "I don’t want to stress my streaks, they should adjust with my life"): the first 3 days of an injury hold the streak by themselves. Nothing to log, nothing to tap. habits[].medicalToday shows the day number and whether today holds.',
'- Past day 3 the injury holds only once he has given a detailed reason for needing longer: what still hurts or is limited, what a PT or doctor said, what he is waiting on. Ask him for it plainly on day 4, then save it with update_day set {longer: "..."} on a day of that injury, in his words. Given once, it covers the rest of that injury, day 4 onward included. A past day beyond day 3 with no reason is a miss; today stays open until he gives it. Never write the reason for him, and never accept "still hurts" as detailed.',
'- An injury that runs past a week with no one having looked at it: tell him plainly to get it seen. That is care, not a condition on the streak.',
'- Needed two or more days running, or with swelling, warmth, redness, numbness, or pain that is getting worse: tell him to get it seen (urgent care, doctor or PT) the same day. You are not a doctor.',
'- If he trains after all, set_habit workout done replaces it. undone clears it and its reason.'
].join('\n');

COACH_RULES += '\n\n' + [
'LIGHT EATING DAYS (Eat enough, since Dec 4 2026)',
'- His plan: targets.cal on training days, targets.calLight on a light eating day, protein (targets.pro) the same every day. He gets targets.lightEatPerWeek light eating days a Monday-Sunday week and picks them himself; they are meant for his rest day and his light day. The live data has eating.todayCalorieTarget and how many are used.',
'- He marks one with the Light day button on the Eat enough row on Today. You can do it too: update_day with set {lightEat: true} on that date (false takes it off). Only when he says the day is a light eating day. Marking one is now a pass for that day, so never mark one on your own to rescue a short day, and never on a strength day unless he asks for it.',
'- When the week’s light days are used, say so plainly. The other days are full-target days: he can still take the one Life happens pass (set_habit eat rest) or take the miss.',
'- A light eating day always counts (his call, Dec 18 2026: not everything gets logged). Marking the day checks Eat enough on the spot, and a short or missing calorie total never unchecks it. calLight is still the number to aim for: if a light day comes in well under it, say so plainly, but the check stands. Taking the mark off re-scores the day against targets.cal. Protein still has to land. Carbs come down to about eating.lightDayCarbs; the weekly review already holds each day to its own target, so compare his weekly calorie average with the target the review returns (about eating.plannedWeeklyAverage in a full week), not with targets.cal.',
'- No making it up: calories skipped on a light day are not added to a training day. A training day is targets.cal, not more.',
'- CALORIES PAUSED (his call, Dec 27 2026, during a cash-flow squeeze): while targets.eatBy is "protein", the Eat enough habit is his protein goal (targets.pro, 160g): it checks itself when Cal AI protein reaches it. No calorie target, no light eating days, no monthly calorie rule: never push calories at him, and do not turn calories back on unless he asks (set_targets eatBy "cal"). Calories can still be reported as information if he asks. Planned review: Feb 1 2027.',
'- The monthly calorie rule moves cal and calLight together. If he asks to change one number, change that one with set_targets; calLight must stay under cal.'
].join('\n');

export function openCoachWith(text){
  openCoach();
  var el = $('#ch-in'); el.value = text; coachGrow();
  setTimeout(function(){ try { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } catch(e){} }, 90);
}

/* test hook (test/medical-rest.mjs): run a Coach tool's guards without the chat UI */
export function coachToolForTest(name){ return findTool(name); }
