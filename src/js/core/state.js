// The one state object, the normalizers that keep stored data well-formed, and the habit activity rules.
import { BASE_XP, COLOR_SLOTS, DEFAULT_SETTINGS, DEFAULT_TARGETS, EXTRA_CAP, INJURY_FREE_DAYS, LIGHT_XP, MEDICAL_WINDOW, STAT_KEYS, TASK_LANE_ALIASES } from './config.js';
import { addDays, clone, fmt, mondayOf, todayKey, uid } from './utils.js';
import { beltOf } from './xp.js';

/* ---------- state ---------- */
export var state = {
  settings: null,
  days: {},
  lifts: [],
  build: {bnodes:[], bships:[], bskills:[]},
  notes: [],
  tasks: {},
  liftStats: null,
  tab: 'today',
  selected: todayKey(),
  weekOf: mondayOf(todayKey()),
  mode: 'memory',
  stats: null,
  lastToday: todayKey()
};
export var ui = {popSeg:null}; // set by the Today tab, cleared by render()

export function normalizeSettings(s){
  var out = {version:1, habits:[], targets:Object.assign({}, DEFAULT_TARGETS, (s && s.targets) || {})};
  var list = (s && Array.isArray(s.habits)) ? s.habits : [];
  list.forEach(function(h, i){
    if(!h || !h.id || !h.name) return;
    /* Bed on time grew two "life happens" passes a week (Oct 2026): a saved doc from before has neither flag, so give it both once;
       after that the settings sheet owns the number (restFull stays as the marker) */
    if(String(h.id) === 'sleep' && !h.restFull && !(parseInt(h.restPerWeek, 10) > 0)){ h = Object.assign({}, h, {restPerWeek:2, restFull:true, restManual:true}); }
    if(String(h.id) === 'sleep' && h.restFull && h.restManual === undefined){ h = Object.assign({}, h, {restManual:true}); }
    out.habits.push({
      id: String(h.id), name: String(h.name), target: String(h.target || ''),
      color: COLOR_SLOTS.indexOf(h.color) >= 0 ? h.color : COLOR_SLOTS[i % COLOR_SLOTS.length],
      since: h.since || '2000-01-01',
      pauses: Array.isArray(h.pauses) ? h.pauses.filter(function(p){ return p && p.from; }).map(function(p){ return {from:p.from, to:p.to || null}; }) : [],
      restPerWeek: Math.max(0, Math.min(4, parseInt(h.restPerWeek, 10) || 0)), // 4 since Dec 27 2026: 3 full-body days + 1 light + 3 rest
      maxPerWeek: Math.max(0, Math.min(7, parseInt(h.maxPerWeek, 10) || 0)),
      lightPerWeek: h.lightPerWeek === undefined || h.lightPerWeek === null ? (String(h.id) === 'workout' ? 1 : 0) : Math.max(0, Math.min(2, parseInt(h.lightPerWeek, 10) || 0)),
      ladder: Array.isArray(h.ladder) ? h.ladder.map(Number).filter(function(n){ return n > 0; }).slice(0, 5) : null,
      unit: h.unit ? String(h.unit) : 'minutes',
      extraCap: h.extraCap === undefined || h.extraCap === null ? EXTRA_CAP : Math.max(0, Math.min(3, parseInt(h.extraCap, 10) || 0)),
      presets: Array.isArray(h.presets) && h.presets.length ? h.presets.slice(0,4).map(String) : ['Extra session'],
      restOn: Array.isArray(h.restOn) && h.restOn.length ? h.restOn.map(Number).filter(function(n){ return n >= 0 && n <= 6; }) : null,
      restFull: !!h.restFull,
      restFullMax: Math.max(0, Math.min(3, parseInt(h.restFullMax, 10) || 0)) || undefined, // full-points rests per week; unset = every marked rest pays
      lightFull: h.lightFull ? true : undefined, // a paid light day earns full base XP instead of LIGHT_XP
      levelFloor: parseInt(h.levelFloor, 10) > 0 ? parseInt(h.levelFloor, 10) : undefined, // a belt kept through a ladder rebalance
      restManual: !!h.restManual,
      stat: STAT_KEYS.indexOf(h.stat) >= 0 ? h.stat : undefined, // which player stat this habit feeds (Dec 31 2026); unset = the default for its id or name (core/player.js)
      lifePerWeek: Math.max(0, Math.min(2, parseInt(h.lifePerWeek, 10) || 0)) || undefined, // extra declared-only "Life happens" passes, any day, 0 XP, on top of the rest days (Money, Nov 6 2026)
      /* Medical Rest (Nov 9 2026): injury/illness days set only by Claude or the Coach, never a page button. Holds the streak and the sweep,
         pays 0 XP, doesn't spend a weekly rest; capped per calendar month (resets on the 1st, changed Nov 17 2026). Train gets 3 unless the saved doc says otherwise */
      medicalPer30: h.medicalPer30 === undefined || h.medicalPer30 === null ? (String(h.id) === 'workout' ? 3 : undefined) : (Math.max(0, Math.min(5, parseInt(h.medicalPer30, 10) || 0)) || undefined)
    });
  });
  if(!out.habits.length){ var dflt = clone(DEFAULT_SETTINGS); dflt.targets = out.targets; return normalizeSettings(dflt); }
  /* Headquarters habit order (Nov 2026): habit ids, top to bottom. Only the Today list follows it; habits not in it go last */
  if(s && Array.isArray(s.hqOrder) && s.hqOrder.length){ var seen = {}; out.hqOrder = s.hqOrder.map(String).filter(function(id){ if(seen[id]) return false; seen[id] = 1; return true; }); }
  out.taskTemplates = Array.isArray(s && s.taskTemplates) ? s.taskTemplates.map(normalizeTemplate).filter(Boolean) : [];
  /* Habit stacks (Dec 2026): chains built on Today. The field is only there once he has built one */
  var sks = Array.isArray(s && s.stacks) ? s.stacks.map(normalizeStack).filter(Boolean) : []; if(sks.length) out.stacks = sks;
  out.rewards = {}; out.rewardsClaimed = {};
  if(s && s.rewards && typeof s.rewards === 'object') Object.keys(s.rewards).forEach(function(k){ var v = String(s.rewards[k] || '').trim().slice(0, 80); if(v) out.rewards[k] = v; });
  if(s && s.rewardsClaimed && typeof s.rewardsClaimed === 'object') Object.keys(s.rewardsClaimed).forEach(function(k){ if(s.rewardsClaimed[k]) out.rewardsClaimed[k] = String(s.rewardsClaimed[k]); });
  return out;
}
export function normalizeDay(d, k){
  var out = {date:k, done:{}, extras:{}, rest:{}};
  if(d && d.m && typeof d.m === 'object'){ var mm = {}; Object.keys(d.m).forEach(function(f){ var v = d.m[f]; if(v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return; mm[f] = v; }); if(Object.keys(mm).length) out.m = mm; }
  if(d && d.done && typeof d.done === 'object'){ Object.keys(d.done).forEach(function(h){ if(d.done[h]) out.done[h] = d.done[h]; }); }
  if(d && d.rest && typeof d.rest === 'object'){ Object.keys(d.rest).forEach(function(h){ if(d.rest[h] && !out.done[h]) out.rest[h] = d.rest[h]; }); }
  if(d && d.extras && typeof d.extras === 'object'){
    Object.keys(d.extras).forEach(function(h){
      if(Array.isArray(d.extras[h]) && d.extras[h].length) out.extras[h] = d.extras[h].filter(Boolean).map(function(x){ return {id: String(x.id || uid()), note: String(x.note || 'Extra session'), at: x.at || 0}; });
    });
  }
  return out;
}
/* ---------- habit stacks (Dec 5 2026) ---------- */
/* A stack is a chain kept in the settings doc (settings.stacks). nodes[0] is the anchor: something he already does.
   Every later node hangs off the node before it: mode 'while' = at the same time (same step), 'after' = the next step.
   A node is a tracked habit (t 'habit', ref = habit id: its check IS the habit's check) or a plain action (t 'act', label:
   its check lives on the day doc as m.stk[nodeId] = timestamp). `since` is the day a stack or a node joined, so adding a
   link never rewrites the days before it. No XP: a stack only has a streak (features/stacks.js). */
export var STACK_MAX = 12, STACK_NODES_MAX = 8;
export function normalizeStack(s){
  if(!s || !s.id || !Array.isArray(s.nodes)) return null;
  var isDate = function(v){ return /^\d{4}-\d\d-\d\d$/.test(String(v || '')); };
  var since = isDate(s.since) ? String(s.since) : todayKey(), seen = {}, nodes = [];
  s.nodes.forEach(function(n){
    if(!n || !n.id || seen[n.id] || nodes.length >= STACK_NODES_MAX) return;
    var habit = n.t === 'habit', ref = habit ? String(n.ref || '') : '', label = habit ? '' : String(n.label || '').trim().slice(0, 60);
    if(habit ? !ref : !label) return;
    seen[n.id] = 1;
    var o = {id:String(n.id), t:habit ? 'habit' : 'act', mode:nodes.length ? (n.mode === 'while' ? 'while' : 'after') : null, since:isDate(n.since) ? String(n.since) : since};
    if(habit) o.ref = ref; else o.label = label;
    nodes.push(o);
  });
  if(nodes.length < 2) return null; // a stack is at least an anchor and one thing hung on it
  return {id:String(s.id), name:String(s.name || '').trim().slice(0, 40), since:since, createdAt:Number(s.createdAt) || 0, nodes:nodes};
}
/* ---------- daily tasks: one doc per day, tracker/tasks/YYYY-MM-DD ---------- */
export function normalizeTask(x){
  if(!x || !x.id || !x.title) return null;
  var o = {id:String(x.id), title:String(x.title).slice(0, 120), lane:laneOf(x.lane), q:[1,2,3,4].indexOf(Number(x.q)) >= 0 ? Number(x.q) : 2,
    block:['am','pm','eve'].indexOf(x.block) >= 0 ? x.block : 'am', est:Number.isFinite(Number(x.est)) && Number(x.est) > 0 ? Math.round(Number(x.est)) : null,
    actual:Number.isFinite(Number(x.actual)) && Number(x.actual) > 0 ? Math.round(Number(x.actual)) : null,
    link:x.link && x.link.t && x.link.t !== 'none' ? {t:String(x.link.t), id:String(x.link.id || ''), label:String(x.link.label || '').slice(0, 80)} : null,
    note:String(x.note || '').slice(0, 300), src:String(x.src || 'page'), tpl:x.tpl ? String(x.tpl) : null, origin:String(x.origin || ''), rolled:Math.max(0, parseInt(x.rolled, 10) || 0),
    createdAt:Number(x.createdAt) || 0, doneAt:Number(x.doneAt) || null, droppedAt:Number(x.droppedAt) || null, dropWhy:x.dropWhy ? String(x.dropWhy).slice(0, 120) : null,
    rolledTo:x.rolledTo ? String(x.rolledTo) : null, startedAt:Number(x.startedAt) || null, updatedAt:Number(x.updatedAt) || null, sortedBy:x.sortedBy ? String(x.sortedBy) : null, cal:x.cal ? String(x.cal).slice(0, 120) : null,
    timer:{on:Number(x.timer && x.timer.on) || null, ms:Math.max(0, Number(x.timer && x.timer.ms) || 0), log:Array.isArray(x.timer && x.timer.log) ? x.timer.log.filter(function(r){ return r && Number(r.s) > 0; }).map(function(r){ return {s:Number(r.s), e:Number(r.e) || null}; }) : []}};
  return o;
}
/* lanes that were merged keep resolving to the lane that absorbed them */
export function laneOf(v){ var s = String(v || 'Home').slice(0, 30); return TASK_LANE_ALIASES[s] || s; }
export function normalizeTaskDoc(d, k){
  var out = {date:k, schema:1, items:[]};
  if(d && d.plannedAt) out.plannedAt = Number(d.plannedAt) || null;
  if(d && d.closedAt) out.closedAt = Number(d.closedAt) || null;
  if(d && Array.isArray(d.items)) out.items = d.items.map(normalizeTask).filter(Boolean);
  return out;
}
export function normalizeTemplate(t){
  if(!t || !t.id || !t.title) return null;
  return {id:String(t.id), title:String(t.title).slice(0, 120), lane:laneOf(t.lane), q:[1,2,3,4].indexOf(Number(t.q)) >= 0 ? Number(t.q) : 2,
    block:['am','pm','eve'].indexOf(t.block) >= 0 ? t.block : 'am', est:Number.isFinite(Number(t.est)) && Number(t.est) > 0 ? Math.round(Number(t.est)) : null,
    days:Array.isArray(t.days) ? t.days.map(Number).filter(function(n){ return n >= 0 && n <= 6; }) : [1,2,3,4,5], link:t.link && t.link.t && t.link.t !== 'none' ? {t:String(t.link.t), id:String(t.link.id || ''), label:String(t.link.label || '').slice(0, 80)} : null,
    since:t.since || '2000-01-01', paused:!!t.paused, createdAt:Number(t.createdAt) || 0};
}
export function isEmptyTaskDoc(d){ return !d || (!d.items.length && !d.plannedAt && !d.closedAt); }
export function hasHabitData(d){ return !!d && (Object.keys(d.done||{}).length > 0 || Object.keys(d.extras||{}).length > 0 || Object.keys(d.rest||{}).length > 0); }
/* Medical Rest: days marked rest[hid] = 'medical'. Capped per calendar month (Nov 17 2026, was a rolling 30 days).
   Injury spells (Dec 18 2026): days in a row are one spell, and the cap counts spells, in the month a spell starts.
   medicalSpells(hid) = every spell, oldest first. medicalJoins(hid, d) = d would extend a spell (the day before or after is medical).
   medicalLeft(h, d) = new spells still open in d's month, not counting the spell d is in.
   medicalState(h, d) = how a marked day stands: its day number in the spell, and whether it holds (the cap, then 3 recovery days, then his reason for longer) */
export function isMedical(doc, hid){ return !!(doc && doc.rest && doc.rest[hid] === 'medical'); }
export function medicalSpells(hid){
  var out = [], cur = null;
  Object.keys(state.days).filter(function(k){ return isMedical(state.days[k], hid); }).sort().forEach(function(k){
    if(cur && addDays(cur.end, 1) === k){ cur.end = k; cur.days.push(k); } else { cur = {start:k, end:k, days:[k]}; out.push(cur); }
  });
  return out;
}
export function medicalJoins(hid, d){ return isMedical(state.days[addDays(d, -1)], hid) || isMedical(state.days[addDays(d, 1)], hid); }
export function medicalLeft(h, d){
  var cap = (h && h.medicalPer30) || 0; if(!cap) return 0;
  var mo = String(d).slice(0, 7);
  var n = medicalSpells(h.id).filter(function(s){ return s.start.slice(0, 7) === mo && !(s.start <= d && d <= s.end); }).length;
  return Math.max(0, cap - n);
}
export function medicalState(h, d){
  if(!h || !h.medicalPer30 || !isMedical(state.days[d], h.id)) return null;
  var all = medicalSpells(h.id), sp = all.filter(function(s){ return s.start <= d && d <= s.end; })[0];
  var mo = sp.start.slice(0, 7), day = sp.days.indexOf(d) + 1;
  var capOk = all.filter(function(s){ return s.start.slice(0, 7) === mo && s.start < sp.start; }).length < h.medicalPer30;
  /* his reason for needing more than the 3 recovery days: given once, on any day of the spell, it covers the whole spell */
  var longer = ''; sp.days.forEach(function(k){ var m = state.days[k].m; if(m && m.medical && m.medical.longer) longer = String(m.medical.longer); });
  var holds = capOk && (day <= INJURY_FREE_DAYS || !!longer);
  return {start:sp.start, day:day, capOk:capOk, longer:longer, holds:holds,
    why: holds ? '' : !capOk ? h.medicalPer30 + ' injuries already used this month' : 'past ' + INJURY_FREE_DAYS + ' recovery days: needs his reason for the longer recovery'};
}
export function isEmptyDay(d){ return !d || (!hasHabitData(d) && !Object.keys(d.m||{}).length); }
export function ladderStep(h, level){ if(!h || !h.ladder || !h.ladder.length) return null; var b = beltOf(level || 0).b; return h.ladder[Math.min(b, h.ladder.length - 1)]; }
export function habitTarget(h, d){
  if(h && h.id === 'eat' && eatByProtein()) return fmt(T().pro) + 'g+ protein in Cal AI';
  if(h && h.id === 'eat'){ var dk = d || todayKey(); return isLightEat(dk) ? 'Light eating day: counts as done \u00b7 aim for ' + fmt(calTargetOf(dk)) + '+ calories' : fmt(calTargetOf(dk)) + '+ calories in Cal AI'; }
  if(!h || !h.ladder || !h.ladder.length) return h ? h.target : '';
  var hs = state.stats && state.stats.habits && state.stats.habits[h.id];
  var lv = hs && hs.rank ? hs.rank.level : 0;
  var st = ladderStep(h, lv), un = h.unit || '';
  if(st === 1 && /s$/.test(un) && !/ss$/.test(un)) un = un.slice(0, -1);
  return st + ' ' + un;
}
export function capOf(h){ return h ? (h.extraCap === undefined ? EXTRA_CAP : h.extraCap) : EXTRA_CAP; }
export function isActive(h, d){
  if(h.since && d < h.since) return false;
  var ps = h.pauses || [];
  for(var i=0;i<ps.length;i++){ if(d >= ps[i].from && (!ps[i].to || d < ps[i].to)) return false; }
  return true;
}
export function activeHabits(d){ return state.settings.habits.filter(function(h){ return isActive(h, d); }); }
export function T(){ return state.settings.targets || DEFAULT_TARGETS; }
export function eatByProtein(){ return T().eatBy === 'protein'; } // calories paused: Eat enough = protein goal
/* what a paid light day earns for this habit: full base XP when lightFull is on (Train: light days are programmed rehab work) */
export function lightXPOf(h){ return h && h.lightFull ? BASE_XP : LIGHT_XP; }
export function habitById(id){ return state.settings.habits.filter(function(h){ return h.id === id; })[0]; }

/* ---------- light eating days (Eat enough) ---------- */
/* A day he marks as a light eating day (day.m.lightEat = true) is scored against targets.calLight instead of targets.cal.
   He picks the days himself, up to targets.lightEatPerWeek a Monday-Sunday week. Protein is the same every day.
   calTargetOf(d) is the one place that answers "what was the calorie target on d". */
export function isLightEat(d){ var doc = state.days[d]; return !!(doc && doc.m && doc.m.lightEat); }
export function lightEatCap(){ var n = Number(T().lightEatPerWeek); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0; }
export function lightEatOn(){ var tg = T(); return !eatByProtein() && lightEatCap() > 0 && Number.isFinite(Number(tg.calLight)) && tg.calLight > 0 && tg.calLight < tg.cal; }
export function lightEatUsed(d){ var mon = mondayOf(d), n = 0; for(var i=0;i<7;i++){ var k = addDays(mon, i); if(k !== d && isLightEat(k)) n++; } return n; }
export function calTargetOf(d){ var tg = T(); return isLightEat(d) && lightEatOn() ? tg.calLight : tg.cal; }
/* carbs on a light eating day: protein is fixed, so the calories that come off come off carbs and fat in proportion.
   430g x (2,700 - 760) / (3,274 - 760) = about 330g. Used by the weekly review so a light day is not read as "carbs short". */
export function lightCarb(){
  var tg = T(), rest = tg.cal - tg.pro*4, restLight = tg.calLight - tg.pro*4;
  return lightEatOn() && rest > 0 && restLight > 0 ? Math.round(tg.carb*restLight/rest/5)*5 : tg.carb;
}
export function carbTargetOf(d){ return isLightEat(d) && lightEatOn() ? lightCarb() : T().carb; }
/* the planned weekly average when every light eating day is used: (5 x 3,274 + 2 x 2,700) / 7 = 3,110 */
export function weekCalPlan(){ var tg = T(), n = lightEatOn() ? Math.min(lightEatCap(), 7) : 0; return (tg.cal*(7 - n) + (n ? tg.calLight*n : 0))/7; }

/* ---------- planned late nights (Bed on time) ---------- */
/* A night can carry a planned bedtime (day.m.late on the night's date): up to 2 a week, never on Friday or Saturday,
   no later than midnight, set before the normal bedtime. Hitting it keeps the habit done; the coach judges its XP (0-20). */
export var LATE = {perWeek:2, latest:'00:00', pendingXP:10, grandfather:'2026-10-09'};
export function clockMin(t){ var p = String(t || '').split(':').map(Number); if(p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null; var m = p[0]*60 + p[1]; return m < 720 ? m + 1440 : m; }
export function lateOf(d){ var doc = state.days[d], l = doc && doc.m && doc.m.late; return l && l.bed ? l : null; }
export function lateUsed(d){ var mon = mondayOf(d), n = 0; for(var i=0;i<7;i++){ var k = addDays(mon, i); if(k !== d && lateOf(k)) n++; } return n; }
export function lateXP(d){
  var lt = lateOf(d); if(!lt) return null;
  var nx = state.days[addDays(d, 1)], nb = nx && nx.m ? nx.m.bed : null, tg = T();
  if(nb && clockMin(nb) !== null && clockMin(nb) <= clockMin(tg.bed)) return null;
  return Number.isFinite(lt.xp) ? Math.max(0, Math.min(BASE_XP, Math.round(lt.xp))) : LATE.pendingXP;
}


