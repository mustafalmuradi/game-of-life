// "Want to make it easier?" (habit stacking, on the habit row itself): slide a habit to the right and tie it to something
// he already does. Each tie is a line under the habit ("While · Shower") with its own small check. No XP, no card of its own.
import { $, clone, esc, todayKey, uid } from '../core/utils.js';
import { activeHabits, habitById, normalizeStack, state } from '../core/state.js';
import { saveSettings } from '../core/store.js';
import { toast } from '../core/effects.js';
import { ICON } from '../core/svg.js';
import { render } from '../core/render.js';
import { closeSheets, openSheet } from '../core/sheets.js';
import { mutateDay } from './today.js';

export var EASIER_MAX = 3;   // ties per habit
var SLIDE = 176;             // px a row slides to show the button (css/stacks.css --sw)

/* ---------- reading ---------- */
/* A habit's ties live in settings.stacks as one stack whose anchor (nodes[0]) is that habit; the nodes after it are the
   ties: {t:'act', label, mode:'while'|'after', since}. Stacks of any other shape are left alone and not shown. */
export function stacksOf(){ return state.settings.stacks || []; }
function stackFor(hid){ return stacksOf().filter(function(s){ return s.nodes[0] && s.nodes[0].t === 'habit' && s.nodes[0].ref === hid; })[0] || null; }
function tiesOf(sk){ return sk ? sk.nodes.slice(1).filter(function(n){ return n.t === 'act'; }).slice(0, EASIER_MAX) : []; }
export function tiesFor(hid, d){ return tiesOf(stackFor(hid)).filter(function(n){ return !d || n.since <= d; }); }
function tieDone(n, d){ var doc = state.days[d]; return !!(doc && doc.m && doc.m.stk && doc.m.stk[n.id]); }
function modeWord(n){ return n.mode === 'after' ? 'After' : 'While'; }
/* for the Coach's live data: read-only */
export function stacksBrief(){
  var t = todayKey(), out = [];
  activeHabits(t).forEach(function(h){
    var ties = tiesFor(h.id, t); if(!ties.length) return;
    out.push({habit:h.id, name:h.name, madeEasierBy:ties.map(function(n){ return {when:n.mode === 'after' ? 'after' : 'while', what:n.label, checkedToday:tieDone(n, t)}; })});
  });
  return out.length ? out : undefined;
}

/* ---------- the habit row (features/today.js calls these) ---------- */
/* the lines under a habit: one small check per tie */
export function easierLines(hb, d){
  var ties = tiesFor(hb.id, d); if(!ties.length) return '';
  return '<div class="hstk">' + ties.map(function(n){
    var on = tieDone(n, d);
    return '<button class="hstk-li' + (on ? ' is-done' : '') + '" type="button" data-act="sk-check" data-h="' + esc(hb.id) + '" data-n="' + esc(n.id) + '" aria-pressed="' + on + '" aria-label="' + esc((on ? 'Undo: ' : 'Mark done: ') + modeWord(n) + ' ' + n.label) + '">' +
      '<span class="hstk-ck" aria-hidden="true"><svg viewBox="0 0 24 24">' + ICON.check + '</svg></span><span class="hstk-mode">' + modeWord(n) + '</span><span class="hstk-what">' + esc(n.label) + '</span></button>';
  }).join('') + '</div>';
}
/* the button a slide to the right uncovers. It sits off the row's left edge until the row moves */
export function swipeBtn(hb){ return '<button class="hsw" type="button" data-act="sk-easier" data-h="' + esc(hb.id) + '">Want to make it easier?</button>'; }
export function swipedId(){ return swipeOpen; }
export function stackCheck(hid, nid, anchor){
  var d = state.selected; if(d > todayKey()) return;
  var n = tiesFor(hid, d).filter(function(x){ return x.id === nid; })[0]; if(!n) return;
  var was = tieDone(n, d);
  mutateDay(d, function(day){
    day.m = day.m || {}; var k = day.m.stk ? clone(day.m.stk) : {};
    if(was) delete k[nid]; else k[nid] = Date.now();
    if(Object.keys(k).length) day.m.stk = k; else delete day.m.stk;
    if(!Object.keys(day.m).length) delete day.m;
  }, {anchor: was ? null : anchor, undo: was ? modeWord(n) + ' ' + n.label + ' unchecked' : null});
}

/* ---------- the slide ---------- */
var swipeOpen = null, g = null, eatUntil = 0;
function rowOf(t){ return t && t.closest ? t.closest('#habits .habit[data-hid]') : null; }
function setSwipe(id){
  swipeOpen = id || null;
  document.querySelectorAll('#habits .habit[data-hid]').forEach(function(el){ el.classList.toggle('is-swiped', !!id && el.getAttribute('data-hid') === id); });
}
function bindSwipe(){
  document.addEventListener('pointerdown', function(e){
    var el = rowOf(e.target);
    if(swipeOpen && (!el || el.getAttribute('data-hid') !== swipeOpen)) setSwipe(null); // a touch anywhere else puts the open row back
    if(!el || (e.button !== undefined && e.button !== 0)) return;
    g = {el:el, id:el.getAttribute('data-hid'), pid:e.pointerId, x:e.clientX, y:e.clientY, base:el.classList.contains('is-swiped') ? SLIDE : 0, on:false, at:0, btn:!!(e.target.closest && e.target.closest('.hsw'))};
  }, true);
  window.addEventListener('pointermove', function(e){
    if(!g || e.pointerId !== g.pid) return;
    if(!g.el.isConnected){ g = null; return; } // the list was rebuilt under the finger: let it go
    var dx = e.clientX - g.x, dy = e.clientY - g.y;
    if(!g.on){
      if(Math.abs(dx) < 10){ if(Math.abs(dy) > 12) g = null; return; }
      if(Math.abs(dy) > Math.abs(dx)){ g = null; return; } // a scroll, not a slide
      g.on = true; g.el.classList.add('is-swiping');
    }
    var x = Math.max(0, g.base + dx); if(x > SLIDE) x = SLIDE + (x - SLIDE)*0.3; // a little give past the stop
    g.at = x; g.el.style.transform = 'translateX(' + x.toFixed(1) + 'px)';
  });
  function end(e, cancelled){
    if(!g || (e && e.pointerId !== g.pid)) return;
    var s = g; g = null;
    if(!s.on){ // a plain tap on an open row (not on its button) closes it and does nothing else
      if(!cancelled && s.base && !s.btn){ setSwipe(null); eatUntil = performance.now() + 400; }
      return;
    }
    s.el.classList.remove('is-swiping'); s.el.style.transform = '';
    setSwipe(cancelled ? (s.base ? s.id : null) : s.at > (s.base ? SLIDE*0.6 : SLIDE*0.35) ? s.id : null);
    if(!cancelled) eatUntil = performance.now() + 400; // the click that ends a slide must not land on the check under it
  }
  window.addEventListener('pointerup', function(e){ end(e, false); });
  window.addEventListener('pointercancel', function(e){ end(e, true); });
  document.addEventListener('click', function(e){ if(performance.now() < eatUntil){ eatUntil = 0; e.stopPropagation(); e.preventDefault(); } }, true);
}

/* ---------- the sheet ---------- */
var draft = null, pickMode = 'while', enterAt = -1e9;
export function openEasier(hid){
  var hb = habitById(hid); if(!hb) return;
  setSwipe(null);
  draft = {hid:hid, ties:clone(tiesOf(stackFor(hid)))};
  pickMode = 'while';
  $('#sk-form').innerHTML = ''; // a fresh sheet: nothing typed last time carries over
  $('#sk-h').textContent = 'Make it easier';
  $('#sk-sub').textContent = hb.name;
  renderForm();
  openSheet('#stack-sheet');
}
function renderForm(){
  var f = $('#sk-form'); if(!f || !draft) return;
  var hb = habitById(draft.hid), el = $('#sk-custom'), pending = el ? el.value : '', hadFocus = el && document.activeElement === el;
  var n = draft.ties.length, h = '<p class="muted small">Tie <b>' + esc(hb ? hb.name : 'this habit') + '</b> to something you already do, so it runs on autopilot. Up to ' + EASIER_MAX + '.</p>';
  if(n){
    h += '<ol class="sk-draft">' + draft.ties.map(function(t){
      return '<li class="sk-drow" style="--hc:var(--' + (hb ? 'h-' + hb.color : 'accent') + ')">' +
        '<button class="sk-flip" type="button" data-act="sk-flip" data-n="' + esc(t.id) + '" aria-label="' + esc(modeWord(t) + '. Tap to switch') + '">' + modeWord(t) + '</button>' +
        '<div class="sk-txt"><b>' + esc(t.label) + '</b></div>' +
        '<button class="sk-x" type="button" data-act="sk-rm" data-n="' + esc(t.id) + '" aria-label="' + esc('Remove ' + t.label) + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICON.x + '</svg></button></li>';
    }).join('') + '</ol>';
  }
  if(n < EASIER_MAX){
    h += '<div class="sk-pick"><div class="sk-seg" role="group" aria-label="When">' +
      '<button type="button" class="gchip" data-act="sk-mode" data-v="while" aria-pressed="' + (pickMode === 'while') + '">While · same time</button>' +
      '<button type="button" class="gchip" data-act="sk-mode" data-v="after" aria-pressed="' + (pickMode === 'after') + '">After · right after</button></div>' +
      '<div class="field"><input id="sk-custom" type="text" maxlength="60" enterkeyhint="done" placeholder="' + (pickMode === 'after' ? 'e.g. Fajr, morning coffee' : 'e.g. Shower, driving') + '" aria-label="Something you already do"><button class="ghost" type="button" data-act="sk-add">Add</button></div></div>';
  }
  h += '<div class="sheet-actions"><button class="ghost" type="button" data-act="close-sheet">Cancel</button><button class="primary" type="submit">Save</button></div>';
  f.innerHTML = h;
  var c2 = $('#sk-custom'); if(c2){ c2.value = pending; if(hadFocus) c2.focus(); }
}
function addTyped(){
  var el = $('#sk-custom'), v = el ? el.value.trim().slice(0, 60) : ''; if(!v || !draft) return false;
  if(draft.ties.length >= EASIER_MAX) return false;
  if(draft.ties.some(function(t){ return t.label.toLowerCase() === v.toLowerCase(); })){ toast('That one is already on it.'); return false; }
  draft.ties.push({id:'n' + uid(), t:'act', label:v, mode:pickMode});
  el.value = ''; return true;
}
export function saveEasier(){
  if(!draft) return;
  var viaEnter = performance.now() - enterAt < 400; enterAt = -1e9;
  var added = addTyped();
  if(viaEnter && added){ renderForm(); var c = $('#sk-custom'); if(c) c.focus(); return; } // Return on the keyboard adds the line and keeps the sheet open
  var hid = draft.hid, hb = habitById(hid), today = todayKey(), old = stackFor(hid), had = tiesOf(old).length;
  if(!draft.ties.length && !had){ toast('Type what you will tie it to.'); return; }
  var all = stacksOf(), at = old ? all.indexOf(old) : -1, list = all.filter(function(x){ return x !== old; });
  if(draft.ties.length){
    var anchor = old ? clone(old.nodes[0]) : {id:'n' + uid(), t:'habit', ref:hid, mode:null, since:today};
    var sk = normalizeStack({id:old ? old.id : 'sk' + uid(), name:old ? old.name : '', since:old ? old.since : today, createdAt:old ? old.createdAt : Date.now(),
      nodes:[anchor].concat(draft.ties.map(function(t){ var o = clone(t); o.since = t.since || today; return o; }))});
    if(sk){ if(at >= 0) list.splice(at, 0, sk); else list.push(sk); }
  }
  if(list.length) state.settings.stacks = list; else delete state.settings.stacks;
  var left = draft.ties.length; draft = null; closeSheets(); render();
  saveSettings().then(function(ok){ if(ok) toast(left ? (hb ? hb.name : 'Habit') + ' just got easier' : 'Removed'); });
}
/* every sk-* tap lands here (app.js) */
export function stackAct(act, t){
  var nid = t.getAttribute('data-n');
  switch(act){
    case 'sk-easier': openEasier(t.getAttribute('data-h')); break;
    case 'sk-check': stackCheck(t.getAttribute('data-h'), nid, t); break;
    case 'sk-mode': pickMode = t.getAttribute('data-v') === 'after' ? 'after' : 'while'; renderForm(); break;
    case 'sk-add': if(draft){ if(addTyped()) renderForm(); var c = $('#sk-custom'); if(c) c.focus(); } break;
    case 'sk-flip': if(draft){ draft.ties.forEach(function(x){ if(x.id === nid) x.mode = x.mode === 'while' ? 'after' : 'while'; }); renderForm(); } break;
    case 'sk-rm': if(draft){ draft.ties = draft.ties.filter(function(x){ return x.id !== nid; }); renderForm(); } break;
  }
}
export function bindStacks(){
  bindSwipe();
  var f = $('#sk-form'); if(!f) return;
  f.addEventListener('submit', function(e){ e.preventDefault(); saveEasier(); });
  f.addEventListener('keydown', function(e){ if(e.key === 'Enter' && e.target && e.target.id === 'sk-custom') enterAt = performance.now(); });
}
