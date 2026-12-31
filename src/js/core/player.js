// Player stats (Dec 31 2026): six stats built from what he does, shown as the hexagon on the 2027 look.
// The rule he asked for: move past streaks as the measure. So a stat is a running total that only ever goes up.
// A day with nothing done adds nothing and takes nothing away. Everything here is derived on every render from
// the days, the daily tasks, the ship log and the skills; nothing is stored, so the formula can change any time
// and the whole history is re-scored with it.
import { SEASON, STATS, STAT_KEYS } from './config.js';
import { addDays, esc, fmt, fmtShort, parseKey, reduceMotion, todayKey } from './utils.js';
import { capOf, isActive, state } from './state.js';
import { powerUp } from './effects.js';

/* ---------- the rules ---------- */
/* A full day is worth about 20 points in each stat; DAY_CAP stops one heavy day from running away with it.
   Level L needs CURVE_A x (L - 1)^CURVE_P points in all: quick at the start, about 4 to 5 full days a level
   around 45, about two weeks a level near 90. 99 is the top. */
export var DAY_CAP = 24, LVL_MAX = 99;
var CURVE_A = 0.125, CURVE_P = 2.5;
var HABIT_STAT = {workout:'body', eat:'body', sleep:'body', nicotine:'body', ice:'body', sunnah:'spirit', read:'mind', meditate:'mind', money:'money'};
var HABIT_PTS = {workout:8, eat:4, sleep:3, nicotine:3, ice:2, sunnah:12, read:12, meditate:8, money:14};
var HABIT_DEFAULT_PTS = 8, EXTRA_PTS = 2;
/* a habit he added himself: its name decides, until he picks a stat for it in the habits sheet */
var NAME_RULES = [
  [/dhikr|zikr|qur.?an|salah|salat|pray|sunnah|fajr|witr|tahajjud|masjid|fasting|sadaqa|du.?a\b/i, 'spirit'],
  [/family|mother|father|sister|brother|wife|friend|nephew|parents|kin\b|love/i, 'love'],
  [/read|book|study|learn|meditat|journal|course|language/i, 'mind'],
  [/money|income|sales|outreach|revenue|deal|invest/i, 'money'],
  [/build|ship|code|automation/i, 'build'],
  [/train|gym|lift|run|walk|protein|eat|sleep|bed|water|stretch|cold|ice|vap|nicotine|cardio/i, 'body']
];
var LANE_STAT = {Body:'body', Islam:'spirit', Family:'love', Money:'money', 'Ock Spot':'money', Upsurge:'money', Build:'build'};
var LANE_PTS = {Family:10}, TASK_PTS = 3;
var SHIP_PTS = {ship:6, live:8, launch:8, connect:5, upgrade:4, fix:2}, SHIP_DEFAULT_PTS = 2, SKILL_PTS = 10;

export function habitStat(h){
  if(h && STAT_KEYS.indexOf(h.stat) >= 0) return h.stat;
  if(h && HABIT_STAT[h.id]) return HABIT_STAT[h.id];
  var name = String((h && h.name) || '');
  for(var i = 0; i < NAME_RULES.length; i++){ if(NAME_RULES[i][0].test(name)) return NAME_RULES[i][1]; }
  return 'mind';
}
export function habitPts(h){ return (h && HABIT_PTS[h.id]) || HABIT_DEFAULT_PTS; }
export function statName(k){ var s = STATS.filter(function(x){ return x.k === k; })[0]; return s ? s.n : k; }
function needFor(L){ return L <= 1 ? 0 : CURVE_A*Math.pow(L - 1, CURVE_P); }
export function levelOf(pts){
  pts = Math.max(0, Number(pts) || 0);
  var L = Math.min(LVL_MAX, Math.floor(1 + Math.pow(pts/CURVE_A, 1/CURVE_P) + 1e-9));
  var lo = needFor(L), hi = needFor(L + 1);
  return {lvl:L, pts:pts, into:pts - lo, need:hi - lo, frac:L >= LVL_MAX ? 0 : Math.max(0, Math.min(.999, (pts - lo)/(hi - lo)))};
}
function zero(){ var o = {}; STAT_KEYS.forEach(function(k){ o[k] = 0; }); return o; }

/* everything that earned points on day d: [{k: stat, p: points, t: what}] */
function dayLog(d, ships, skills){
  var log = [], doc = state.days[d];
  if(doc) state.settings.habits.forEach(function(h){
    var k = habitStat(h);
    if(doc.done && doc.done[h.id]){
      log.push({k:k, p:habitPts(h), t:h.name});
      var ex = Math.min(((doc.extras && doc.extras[h.id]) || []).length, capOf(h));
      if(ex) log.push({k:k, p:EXTRA_PTS*ex, t:h.name + (ex === 1 ? ' · extra' : ' · ' + ex + ' extras')});
    } else if(doc.rest && doc.rest[h.id] === 'light'){
      log.push({k:k, p:Math.round(habitPts(h)/2), t:h.name + ' · light day'});
    }
  });
  var td = state.tasks[d];
  if(td && Array.isArray(td.items)) td.items.forEach(function(it){
    if(!it.doneAt) return;
    var k = LANE_STAT[it.lane]; if(!k) return;
    log.push({k:k, p:LANE_PTS[it.lane] || TASK_PTS, t:it.title});
  });
  (ships[d] || []).forEach(function(s){ log.push({k:'build', p:SHIP_PTS[s.kind] || SHIP_DEFAULT_PTS, t:s.title || 'Ship'}); });
  (skills[d] || []).forEach(function(s){ log.push({k:'mind', p:SKILL_PTS, t:'Skill: ' + (s.name || '')}); });
  return log;
}
function snapshot(c){
  var lv = {}, sum = 0;
  STAT_KEYS.forEach(function(k){ lv[k] = levelOf(c[k]); sum += lv[k].lvl + lv[k].frac; });
  var m = sum/STAT_KEYS.length;
  return {pts:c, lv:lv, ovrF:m, ovr:Math.floor(m + 1e-9), vals:STAT_KEYS.map(function(k){ return lv[k].lvl + lv[k].frac; })};
}
var isKey = /^\d{4}-\d\d-\d\d$/;
export function computePlayer(today){
  today = today || todayKey();
  var ships = {}, skills = {}, dates = {};
  ((state.build && state.build.bships) || []).forEach(function(s){ if(s && isKey.test(s.date)){ (ships[s.date] = ships[s.date] || []).push(s); dates[s.date] = 1; } });
  ((state.build && state.build.bskills) || []).forEach(function(s){ if(s && isKey.test(s.date)){ (skills[s.date] = skills[s.date] || []).push(s); dates[s.date] = 1; } });
  Object.keys(state.days).forEach(function(k){ dates[k] = 1; });
  Object.keys(state.tasks).forEach(function(k){ dates[k] = 1; });
  var keys = Object.keys(dates).filter(function(k){ return isKey.test(k) && k <= today; }).sort();
  var cum = zero(), line = [], byDay = {};
  keys.forEach(function(d){
    var log = dayLog(d, ships, skills); if(!log.length) return;
    var raw = zero(), got = zero();
    log.forEach(function(e){ raw[e.k] += e.p; });
    STAT_KEYS.forEach(function(k){ got[k] = Math.min(DAY_CAP, raw[k]); cum[k] += got[k]; });
    var c = {}; STAT_KEYS.forEach(function(k){ c[k] = cum[k]; });
    line.push({d:d, cum:c});
    byDay[d] = {got:got, raw:raw, log:log};
  });
  function at(d){ for(var i = line.length - 1; i >= 0; i--){ if(line[i].d <= d) return snapshot(line[i].cum); } return snapshot(zero()); }
  function day(d){ return byDay[d] || {got:zero(), raw:zero(), log:[]}; }
  return {now:snapshot(cum), at:at, day:day, today:day(today), start:line.length ? line[0].d : today, date:today};
}
function daysBetween(a, b){ return Math.round((parseKey(b) - parseKey(a))/86400000); }
export function seasonOf(pl){
  var t = pl.date;
  if(t < SEASON.start) return {pre:true, to:daysBetween(t, SEASON.start)};
  var day = daysBetween(SEASON.start, t) + 1, base = pl.at(addDays(SEASON.start, -1));
  return {pre:false, day:day, over:day > SEASON.days, gain:pl.now.ovr - base.ovr, base:base};
}

/* ---------- the hexagon ---------- */
var CX = 160, CY = 134, R = 98, BACK = 61;   // BACK: how many days back the opening animation starts from (two months)
function xy(i, v, r){ var a = (-90 + 60*i)*Math.PI/180, q = (r === undefined ? R : r)*Math.max(0, Math.min(1, v/LVL_MAX)); return [CX + q*Math.cos(a), CY + q*Math.sin(a)]; }
function pointsOf(vals){ return vals.map(function(v, i){ var p = xy(i, v); return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' '); }
function ring(f){ return STAT_KEYS.map(function(k, i){ var p = xy(i, LVL_MAX*f); return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' '); }
function mean(a){ return a.reduce(function(x, y){ return x + y; }, 0)/a.length; }

/* what is on screen right now (fractional levels, one per stat), and where it is heading */
var cur = null, target = null, anim = null, raf = 0;
var lastLv = null, lastOvr = null, lastGot = null, bumps = {}, lastTap = 0;
if(typeof document !== 'undefined') document.addEventListener('pointerdown', function(){ lastTap = Date.now(); }, true);
function calm(){ return reduceMotion || document.documentElement.getAttribute('data-motion') === 'calm'; }
function draw(vals){
  var poly = document.getElementById('pc-poly'); if(poly) poly.setAttribute('points', pointsOf(vals));
  var o = document.getElementById('pc-ovr'); if(o) o.textContent = Math.floor(mean(vals) + 1e-9);
  vals.forEach(function(v, i){ var n = document.getElementById('pc-n-' + i); if(n) n.textContent = Math.floor(v + 1e-9); });
}
function tick(t){
  if(!anim) return;
  var k = Math.max(0, Math.min(1, (t - anim.t0)/anim.dur)), e = 1 - Math.pow(1 - k, 3);
  cur = anim.from.map(function(f, i){ return f + (anim.to[i] - f)*e; });
  draw(cur);
  if(k < 1) raf = requestAnimationFrame(tick); else { anim = null; cur = target.slice(); draw(cur); }
}
function go(to, from, dur, delay){
  target = to.slice();
  cancelAnimationFrame(raf);
  if(reduceMotion){ anim = null; cur = to.slice(); draw(cur); return; }
  anim = {from:(from || cur || to).slice(), to:to.slice(), t0:performance.now() + (delay || 0), dur:dur};
  cur = anim.from.slice(); draw(cur);
  raf = requestAnimationFrame(tick);
}
function same(a, b){ return !!a && !!b && a.length === b.length && a.every(function(v, i){ return Math.abs(v - b[i]) < 1e-6; }); }
/* the opening run again, from two months back to today */
export function replayPlayer(){
  var pl = computePlayer();
  go(pl.now.vals, pl.at(addDays(pl.date, -BACK)).vals, 2200, 120);
}

function radarSVG(vals, ovr){
  var lab = STATS.map(function(s, i){
    var p = xy(i, LVL_MAX, R + 15), anchor = i === 0 || i === 3 ? 'middle' : i < 3 ? 'start' : 'end';
    var dy = i === 0 ? -2 : i === 3 ? 12 : 4;
    return '<text x="' + p[0].toFixed(1) + '" y="' + (p[1] + dy).toFixed(1) + '" text-anchor="' + anchor + '" class="pc-ax" style="fill:var(--s-' + s.k + ')">' + esc(s.n) + '</text>';
  }).join('');
  var spokes = STAT_KEYS.map(function(k, i){ var p = xy(i, LVL_MAX); return '<line x1="' + CX + '" y1="' + CY + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '"/>'; }).join('');
  return '<svg class="pc-radar" viewBox="0 0 320 268" role="img" aria-label="' + esc('Overall ' + ovr + '. ' + STATS.map(function(s, i){ return s.n + ' ' + Math.floor(vals[i]); }).join(', ')) + '">' +
    '<g class="pc-web"><polygon points="' + ring(1) + '"/><polygon points="' + ring(2/3) + '"/><polygon points="' + ring(1/3) + '"/>' + spokes + '</g>' +
    '<polygon id="pc-poly" class="pc-shape" points="' + pointsOf(vals) + '"/>' +
    '<text id="pc-ovr" class="pc-num" x="' + CX + '" y="' + (CY + 15) + '" text-anchor="middle">' + Math.floor(mean(vals) + 1e-9) + '</text>' + lab + '</svg>';
}
function seasonLine(pl){
  var s = seasonOf(pl), n = 'Season ' + SEASON.year;
  if(s.pre) return '<span class="pc-season">' + n + '<b>' + (s.to === 1 ? 'starts tomorrow' : 'starts in ' + s.to + ' days') + '</b></span>';
  if(s.over) return '<span class="pc-season">' + n + '<b>complete · ' + (s.gain >= 0 ? '+' : '') + s.gain + ' overall</b></span>';
  return '<span class="pc-season">' + n + '<b>day ' + String(s.day).padStart(3, '0') + ' of ' + SEASON.days + (s.gain > 0 ? ' · +' + s.gain + ' overall' : '') + '</b></span>';
}
/* render(): the player card goes where the belt card is. full = the Today view; elsewhere it is one compact row */
export function renderPlayer(el, full){
  var pl = computePlayer(), now = pl.now, got = pl.today.got, t = Date.now();
  /* points landed since the last render: the tile answers once */
  if(lastGot) STAT_KEYS.forEach(function(k){ if(got[k] > lastGot[k]) bumps[k] = {d:got[k] - lastGot[k], t:t}; });
  var first = cur === null, vals = now.vals;
  if(first){ cur = calm() ? vals.slice() : pl.at(addDays(pl.date, -BACK)).vals; }
  var shown = cur;
  var h;
  if(full){
    var past = pl.at(addDays(pl.date, -BACK));
    h = '<div class="pc-top">' + seasonLine(pl) + '<span class="pc-tag">Overall</span></div>' + radarSVG(shown, now.ovr) + '<div class="pc-grid">' +
      STATS.map(function(s, i){
        var lv = now.lv[s.k], g = got[s.k], b = bumps[s.k], pop = b && t - b.t < 1400, up = lv.lvl > pl.at(addDays(pl.date, -1)).lv[s.k].lvl;
        return '<button class="pc-tile' + (pop ? ' gain' : '') + (g ? ' on' : '') + '" type="button" data-act="pc-stat" data-k="' + s.k + '" style="--sc:var(--s-' + s.k + ')" aria-label="' + esc(s.n + ' level ' + lv.lvl + (g ? ', plus ' + g + ' today' : '')) + '">' +
          '<span class="pc-l">' + esc(s.n) + (up ? '<u aria-label="levelled up today">▲</u>' : '') + '</span><b id="pc-n-' + i + '">' + Math.floor(shown[i] + 1e-9) + '</b>' +
          '<i class="pc-bar"><s style="width:' + (lv.frac*100).toFixed(1) + '%"></s></i>' +
          '<em>' + (g ? '+' + g + (g >= DAY_CAP ? ' max' : ' today') : '—') + '</em>' + (pop ? '<q aria-hidden="true">+' + b.d + '</q>' : '') + '</button>';
      }).join('') + '</div>' +
      '<div class="pc-foot"><button class="pc-replay" type="button" data-act="pc-replay" aria-label="Replay the last two months">' + esc(fmtShort(addDays(pl.date, -BACK))) + ' <b>' + past.ovr + '</b><span aria-hidden="true">→</span>today <b>' + now.ovr + '</b><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg></button>' +
      '<button class="link-btn" type="button" data-act="open-rank" data-h="overall">Belts and ranks</button></div>';
  } else {
    h = '<button class="pc-min" type="button" data-tab="today" aria-label="' + esc('Overall ' + now.ovr + '. Open Headquarters') + '"><span class="pc-min-o"><small>Overall</small><b id="pc-ovr">' + Math.floor(mean(shown) + 1e-9) + '</b></span>' +
      STATS.map(function(s, i){ return '<span class="pc-min-s" style="--sc:var(--s-' + s.k + ')"><small>' + esc(s.n) + '</small><b id="pc-n-' + i + '">' + Math.floor(shown[i] + 1e-9) + '</b></span>'; }).join('') + '</button>';
  }
  el.innerHTML = h;
  if(first && !same(cur, vals)) go(vals, cur, 2200, 600);
  else if(!same(target || cur, vals)){ if(anim){ anim.to = vals.slice(); target = vals.slice(); } else go(vals, cur, 700, 0); }
  else if(anim) draw(cur);
  /* a level gained by something he just did: say so once */
  if(lastLv && t - lastTap < 2500){
    var ups = STATS.filter(function(s){ return now.lv[s.k].lvl > lastLv[s.k]; });
    if(now.ovr > lastOvr) powerUp('Overall up', String(now.ovr));
    else if(ups.length) powerUp('Level up', ups[0].n + ' ' + now.lv[ups[0].k].lvl);
  }
  lastLv = {}; STAT_KEYS.forEach(function(k){ lastLv[k] = now.lv[k].lvl; }); lastOvr = now.ovr;
  lastGot = {}; STAT_KEYS.forEach(function(k){ lastGot[k] = got[k]; });
}

/* ---------- the day card: what a day paid into the stats ---------- */
export function dayGainsHTML(d){
  var g = computePlayer().day(d), sum = 0;
  STAT_KEYS.forEach(function(k){ sum += g.got[k]; });
  if(!sum) return '<div class="day-gains"><p class="dg-h">Stat points<b>0</b></p><p class="dg-none">' + (d === todayKey() ? 'Nothing banked yet today. Every check feeds a stat.' : 'Nothing banked this day.') + '</p></div>';
  return '<div class="day-gains"><p class="dg-h">Stat points<b>+' + fmt(sum) + '</b></p><div class="dg-row">' +
    STATS.filter(function(s){ return g.got[s.k] > 0; }).map(function(s){ return '<span style="--sc:var(--s-' + s.k + ')">' + esc(s.n) + '<b>+' + g.got[s.k] + '</b></span>'; }).join('') + '</div></div>';
}

/* ---------- one stat, opened: where it stands, what fed it today, what raises it ---------- */
export function statSheetHTML(k){
  if(STAT_KEYS.indexOf(k) < 0) return '';
  var pl = computePlayer(), lv = pl.now.lv[k], td = pl.today, today = pl.date;
  var mine = td.log.filter(function(e){ return e.k === k; });
  var habits = state.settings.habits.filter(function(h){ return habitStat(h) === k && isActive(h, today); });
  var lanes = Object.keys(LANE_STAT).filter(function(l){ return LANE_STAT[l] === k; });
  var src = habits.map(function(h){ return [h.name, '+' + habitPts(h) + (capOf(h) ? ' · extras +' + EXTRA_PTS : '')]; });
  lanes.forEach(function(l){ src.push(['A finished ' + l + ' task', '+' + (LANE_PTS[l] || TASK_PTS)]); });
  if(k === 'build') src.push(['Ship log', 'ship +6 · live +8 · connect +5 · upgrade +4 · fix +2']);
  if(k === 'mind') src.push(['A skill learned (Build tab)', '+' + SKILL_PTS]);
  var row = function(a, b){ return '<div class="pc-row"><span>' + esc(a) + '</span><b>' + esc(b) + '</b></div>'; };
  return '<div class="rk-head"><div><p class="eyebrow" style="color:var(--s-' + k + ')">Player stat</p><h3 id="rk-title">' + esc(statName(k)) + ' ' + lv.lvl + '</h3>' +
    '<p class="rank-sub">' + (lv.lvl >= LVL_MAX ? 'Maxed' : fmt(lv.into) + ' of ' + fmt(lv.need) + ' points to level ' + (lv.lvl + 1)) + ' · ' + fmt(lv.pts) + ' banked in all</p></div></div>' +
    '<div class="bar pc-sheet-bar"><span style="width:' + (lv.frac*100).toFixed(1) + '%;background:var(--s-' + k + ')"></span></div>' +
    '<p class="eyebrow">Today · +' + td.got[k] + ' of ' + DAY_CAP + '</p>' +
    (mine.length ? '<div class="pc-rows">' + mine.map(function(e){ return row(e.t, '+' + e.p); }).join('') + '</div>' : '<p class="test-d">Nothing yet today.</p>') +
    '<p class="eyebrow">What raises it</p>' +
    (src.length ? '<div class="pc-rows">' + src.map(function(x){ return row(x[0], x[1]); }).join('') + '</div>' : '') +
    (!habits.length ? '<p class="test-d">No habit feeds ' + esc(statName(k)) + ' yet. Add one from the sliders button at the top and set it to feed ' + esc(statName(k)) + '.</p>' : '') +
    '<p class="test-d">Stats only go up. A day off adds nothing and takes nothing away. Up to ' + DAY_CAP + ' points a stat a day.</p>';
}
