// Habit stacks (Today card + the builder sheet): hang a habit or an action on something he already does.
// "While" = at the same time as the node before it (one step). "After" = the next step. No XP, one streak per chain.
import { $, addDays, clone, esc, todayKey, uid } from '../core/utils.js';
import { activeHabits, habitById, habitTarget, isActive, normalizeStack, STACK_MAX, STACK_NODES_MAX, state } from '../core/state.js';
import { saveSettings } from '../core/store.js';
import { toast } from '../core/effects.js';
import { ICON } from '../core/svg.js';
import { render } from '../core/render.js';
import { closeSheets, openSheet } from '../core/sheets.js';
import { hqSort, mutateDay, toggleHabit } from './today.js';

/* ---------- reading a stack ---------- */
export function stacksOf(){ return state.settings.stacks || []; }
function stackById(id){ return stacksOf().filter(function(s){ return s.id === id; })[0] || null; }
export function nodeLabel(n){ if(n.t !== 'habit') return n.label; var h = habitById(n.ref); return h ? h.name : 'Removed habit'; }
export function stackName(sk){ return sk.name || (sk.nodes.length ? nodeLabel(sk.nodes[0]) + ' stack' : 'Stack'); }
/* the nodes that count on date d: already part of the chain that day and, for a habit, one that exists and is active then */
function liveNodes(sk, d){
  return sk.nodes.filter(function(n){ if(n.since > d) return false; if(n.t !== 'habit') return true; var h = habitById(n.ref); return !!h && isActive(h, d); });
}
/* 'done', 'rest' (the habit is excused that day: a rest day, a light day, a pass, medical rest) or '' */
function nodeState(n, d){
  var doc = state.days[d];
  if(n.t !== 'habit') return doc && doc.m && doc.m.stk && doc.m.stk[n.id] ? 'done' : '';
  if(doc && doc.done && doc.done[n.ref]) return 'done';
  var bd = state.stats && state.stats.byDate[d];
  return bd && bd.excused && bd.excused.indexOf(n.ref) >= 0 ? 'rest' : '';
}
/* steps: the first node opens step 1, a 'while' node joins the step before it, an 'after' node opens the next one */
function stepsOf(nodes){
  var steps = [];
  nodes.forEach(function(n, i){ if(!i || n.mode !== 'while') steps.push([n]); else steps[steps.length - 1].push(n); });
  return steps;
}
export function stackDay(sk, d){
  var nodes = liveNodes(sk, d), held = nodes.filter(function(n){ return !!nodeState(n, d); }).length;
  return {nodes:nodes, held:held, total:nodes.length, complete:nodes.length > 0 && held === nodes.length};
}
/* days in a row the whole chain was held, ending today (or yesterday while today is still open). Never reaches back past the day it was built */
export function stackStreak(sk){
  var d = todayKey(), n = 0;
  if(!stackDay(sk, d).complete) d = addDays(d, -1);
  while(d >= sk.since && n < 3660 && stackDay(sk, d).complete){ n++; d = addDays(d, -1); }
  return n;
}
/* for the Coach's live data: read-only */
export function stacksBrief(){
  var t = todayKey(), list = stacksOf(); if(!list.length) return undefined;
  return list.map(function(sk){
    var day = stackDay(sk, t);
    return {name:stackName(sk), chain:sk.nodes.map(function(n, i){ return (i ? (n.mode === 'while' ? ' + (while) ' : ' -> (after) ') : '') + nodeLabel(n); }).join(''), doneToday:day.held + ' of ' + day.total, streakDays:stackStreak(sk)};
  });
}

/* ---------- check-off ---------- */
function setMark(day, nid, on){
  day.m = day.m || {}; var k = day.m.stk ? clone(day.m.stk) : {};
  if(on) k[nid] = Date.now(); else delete k[nid];
  if(Object.keys(k).length) day.m.stk = k; else delete day.m.stk;
  if(!Object.keys(day.m).length) delete day.m;
}
function cheer(sid, d, was){
  var sk = stackById(sid); if(!sk || was || !stackDay(sk, d).complete) return;
  var run = d === todayKey() ? stackStreak(sk) : 0;
  toast(stackName(sk) + ' complete' + (run > 1 ? ' · ' + run + ' days in a row' : ''));
}
export function stackCheck(sid, nid, anchor){
  var sk = stackById(sid), d = state.selected; if(!sk || d > todayKey()) return;
  var n = sk.nodes.filter(function(x){ return x.id === nid; })[0]; if(!n) return;
  var was = stackDay(sk, d).complete, st = nodeState(n, d);
  if(n.t === 'habit'){ if(st === 'rest') return; toggleHabit(n.ref, anchor); } // a habit node is the habit: same check, same XP, same streak
  else mutateDay(d, function(day){ setMark(day, nid, !st); }, {anchor: st ? null : anchor, undo: st ? n.label + ' unchecked' : null});
  cheer(sid, d, was);
}
/* a "while" step is done at the same time, so one tap can check everything still open in it */
export function stackCheckStep(sid, idx, anchor){
  var sk = stackById(sid), d = state.selected; if(!sk || d > todayKey()) return;
  var step = stepsOf(liveNodes(sk, d))[idx]; if(!step) return;
  var open = step.filter(function(n){ return !nodeState(n, d); }); if(!open.length) return;
  var was = stackDay(sk, d).complete;
  mutateDay(d, function(day){
    open.forEach(function(n){
      if(n.t === 'habit'){ day.done[n.ref] = Date.now(); if(day.rest) delete day.rest[n.ref]; }
      else setMark(day, n.id, true);
    });
  }, {anchor:anchor});
  cheer(sid, d, was);
}

/* ---------- the Today card ---------- */
function nodeHTML(sk, n, d, isAnchor){
  var st = nodeState(n, d), h = n.t === 'habit' ? habitById(n.ref) : null;
  var sub = h ? habitTarget(h, d) : '', name = nodeLabel(n);
  var lab = st === 'rest' ? name + ': rest day, nothing to check' : (st ? 'Undo: ' : 'Mark done: ') + name;
  return '<div class="sk-node' + (st === 'done' ? ' is-done' : st === 'rest' ? ' is-rest' : '') + '" style="--hc:var(--' + (h ? 'h-' + h.color : 'accent') + ')">' +
    '<button class="sk-check" type="button" data-act="sk-check" data-s="' + esc(sk.id) + '" data-n="' + esc(n.id) + '" aria-pressed="' + (st === 'done') + '" aria-label="' + esc(lab) + '"' + (st === 'rest' ? ' disabled' : '') + '><svg viewBox="0 0 24 24" aria-hidden="true">' + ICON.check + '</svg></button>' +
    '<div class="sk-txt"><b>' + esc(name) + '</b>' + (st === 'rest' ? '<small>Rest day</small>' : sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>' +
    (isAnchor ? '<span class="sk-tag">Anchor</span>' : '') + '</div>';
}
function stackHTML(sk, d){
  var today = todayKey(), day = stackDay(sk, d), steps = stepsOf(day.nodes), run = stackStreak(sk);
  if(!day.total) return '<article class="sk is-off"><header class="sk-top"><h3>' + esc(stackName(sk)) + '</h3><button class="link-btn" type="button" data-act="sk-edit" data-id="' + esc(sk.id) + '">Edit</button></header><p class="sk-off muted small">' + (d < sk.since ? 'Built ' + (sk.since === today ? 'today' : 'after this day') + '.' : 'Nothing in this chain is active on this day.') + '</p></article>';
  var next = -1; steps.forEach(function(st, i){ if(next < 0 && st.some(function(n){ return !nodeState(n, d); })) next = i; });
  var h = '<article class="sk' + (day.complete ? ' is-done' : '') + '">' +
    '<header class="sk-top"><h3>' + esc(stackName(sk)) + '</h3>' +
    (run > 0 ? '<span class="streak" title="Days in a row the whole chain was done"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICON.flame + '</svg>' + run + 'd</span>' : '') +
    '<span class="sk-count" aria-label="' + day.held + ' of ' + day.total + ' done">' + day.held + '/' + day.total + '</span>' +
    '<button class="link-btn" type="button" data-act="sk-edit" data-id="' + esc(sk.id) + '">Edit</button></header><ol class="sk-rail">';
  steps.forEach(function(st, i){
    var open = st.filter(function(n){ return !nodeState(n, d); }).length, isNext = i === next && d === today;
    h += '<li class="sk-step' + (!open ? ' is-done' : '') + (isNext ? ' is-next' : '') + '">' +
      '<span class="sk-num" aria-hidden="true">' + (i + 1) + '</span><div class="sk-body">' +
      (i ? '<p class="sk-link">After that</p>' : '') + '<div class="sk-nodes">';
    st.forEach(function(n, j){ h += (j ? '<span class="sk-join">while</span>' : '') + nodeHTML(sk, n, d, n === sk.nodes[0]); });
    h += '</div>' + (st.length > 1 && open > 1 ? '<button class="pill-btn sk-both" type="button" data-act="sk-step" data-s="' + esc(sk.id) + '" data-i="' + i + '">Check ' + (open === 2 ? 'both' : 'all ' + open) + '</button>' : '') + '</div></li>';
  });
  return h + '</ol></article>';
}
export function renderStacks(){
  var el = $('#stacks'); if(!el) return;
  var d = state.selected, list = stacksOf();
  if(d > todayKey()){ el.hidden = true; el.innerHTML = ''; return; } // planning ahead: chains unlock on the day, like the habits
  el.hidden = false;
  if(!list.length){
    el.innerHTML = '<div class="sk-head"><div><p class="eyebrow">Habit stacks</p><p class="sk-sum">Hang a habit on something you already do.</p></div></div>' +
      '<div class="sk-empty"><p class="sk-formula"><b>While</b> I <i>shower cold</i>, I <i>brush my teeth</i>.</p><p class="sk-formula"><b>After</b> I <i>make coffee</i>, I <i>read</i>.</p>' +
      '<button class="primary" type="button" data-act="sk-new">Build a stack</button></div>';
    return;
  }
  var done = list.filter(function(sk){ return stackDay(sk, d).complete; }).length;
  el.innerHTML = '<div class="sk-head"><div><p class="eyebrow">Habit stacks</p><p class="sk-sum"><b>' + done + '</b> of ' + list.length + (list.length === 1 ? ' chain' : ' chains') + ' complete</p></div>' +
    (list.length < STACK_MAX ? '<button class="pill-btn" type="button" data-act="sk-new">+ New stack</button>' : '') + '</div>' +
    list.map(function(sk){ return stackHTML(sk, d); }).join('');
}

/* ---------- the builder sheet ---------- */
var draft = null, pickMode = 'after', armed = false, enterAt = 0;
export function openStackSheet(id){
  var sk = id ? stackById(id) : null;
  draft = sk ? clone(sk) : {id:null, name:'', nodes:[]};
  pickMode = 'after'; armed = false;
  $('#sk-form').innerHTML = ''; // a fresh sheet: nothing typed last time carries over
  $('#sk-h').textContent = sk ? 'Edit stack' : 'New stack';
  renderStackForm();
  openSheet('#stack-sheet');
}
function draftHas(ref){ return draft.nodes.some(function(n){ return n.t === 'habit' && n.ref === ref; }); }
function formulaOf(i){
  var n = draft.nodes[i], p = draft.nodes[i - 1];
  return (n.mode === 'while' ? 'Same time as ' : 'Right after ') + nodeLabel(p); // habit names are nouns, so no "While I Ice"
}
function renderStackForm(){
  var f = $('#sk-form'); if(!f || !draft) return;
  var nameEl = $('#sk-name'), customEl = $('#sk-custom');
  if(nameEl) draft.name = nameEl.value;
  var pending = customEl ? customEl.value : '', hadFocus = customEl && document.activeElement === customEl;
  var has = draft.nodes.length, full = has >= STACK_NODES_MAX, h = '';
  if(has){
    h += '<ol class="sk-draft">';
    draft.nodes.forEach(function(n, i){
      var hb = n.t === 'habit' ? habitById(n.ref) : null;
      h += '<li class="sk-drow" style="--hc:var(--' + (hb ? 'h-' + hb.color : 'accent') + ')">' +
        (i ? '<button class="sk-flip" type="button" data-act="sk-flip" data-n="' + esc(n.id) + '" aria-label="' + esc((n.mode === 'while' ? 'While' : 'After') + '. Tap to switch') + '">' + (n.mode === 'while' ? 'While' : 'After') + '</button>' : '<span class="sk-tag">Anchor</span>') +
        '<div class="sk-txt"><b>' + esc(nodeLabel(n)) + '</b>' + (i ? '<small>' + esc(formulaOf(i)) + '</small>' : '<small>What you already do. It triggers the rest.</small>') + '</div>' +
        '<button class="sk-x" type="button" data-act="sk-rm" data-n="' + esc(n.id) + '" aria-label="' + esc('Remove ' + nodeLabel(n)) + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICON.x + '</svg></button></li>';
    });
    h += '</ol>';
  }
  if(!full){
    h += '<div class="sk-pick"><p class="eyebrow">' + (has ? 'Stack onto ' + esc(nodeLabel(draft.nodes[has - 1])) : 'Step 1 · your anchor') + '</p>' +
      (has ? '<div class="sk-seg" role="group" aria-label="How it links">' +
        '<button type="button" class="gchip" data-act="sk-mode" data-v="while" aria-pressed="' + (pickMode === 'while') + '">While · same time</button>' +
        '<button type="button" class="gchip" data-act="sk-mode" data-v="after" aria-pressed="' + (pickMode === 'after') + '">After · right after</button></div>'
        : '<p class="muted small">Pick something you already do every day without thinking. A habit you track, or any action.</p>');
    var opts = hqSort(activeHabits(todayKey())).filter(function(hb){ return !draftHas(hb.id); });
    if(opts.length) h += '<div class="sk-chips">' + opts.map(function(hb){ return '<button type="button" class="sk-chip" data-act="sk-pick" data-ref="' + esc(hb.id) + '" style="--hc:var(--h-' + hb.color + ')"><i aria-hidden="true"></i>' + esc(hb.name) + '</button>'; }).join('') + '</div>';
    h += '<div class="field"><input id="sk-custom" type="text" maxlength="60" enterkeyhint="done" placeholder="' + (has ? 'Or type one, e.g. Brush teeth' : 'Or type one, e.g. Morning coffee') + '" aria-label="' + (has ? 'A new action to stack' : 'An action you already do') + '"><button class="ghost" type="button" data-act="sk-add">Add</button></div></div>';
  } else h += '<p class="muted small">This chain is full (' + STACK_NODES_MAX + ' links). Shorter chains hold better anyway.</p>';
  h += '<label class="sk-name" for="sk-name"><span class="eyebrow">Name · optional</span><input id="sk-name" type="text" maxlength="40" placeholder="' + esc(has ? nodeLabel(draft.nodes[0]) + ' stack' : 'e.g. Morning') + '" value="' + esc(draft.name || '') + '"></label>';
  h += '<div class="sheet-actions">' + (draft.id ? '<button class="ghost sk-del" type="button" data-act="sk-delete">' + (armed ? 'Tap again to delete' : 'Delete') + '</button>' : '') +
    '<button class="ghost" type="button" data-act="close-sheet">Cancel</button><button class="primary' + (has + (pending.trim() ? 1 : 0) < 2 ? ' sk-idle' : '') + '" type="submit">Save stack</button></div>';
  f.innerHTML = h;
  var c2 = $('#sk-custom'); if(c2){ c2.value = pending; if(hadFocus) c2.focus(); }
}
function addNode(node){
  if(!draft || draft.nodes.length >= STACK_NODES_MAX) return false;
  node.id = 'n' + uid(); node.mode = draft.nodes.length ? pickMode : null;
  draft.nodes.push(node); armed = false; return true;
}
function addCustom(){
  var el = $('#sk-custom'), v = el ? el.value.trim().slice(0, 60) : ''; if(!v) return false;
  var low = v.toLowerCase();
  if(draft.nodes.some(function(n){ return nodeLabel(n).toLowerCase() === low; })){ toast('That is already in this chain.'); return false; }
  /* typing the name of a tracked habit means that habit, so its check stays one check */
  var hb = activeHabits(todayKey()).filter(function(x){ return x.name.toLowerCase() === low; })[0];
  var ok = addNode(hb ? {t:'habit', ref:hb.id} : {t:'act', label:v});
  if(ok) el.value = '';
  return ok;
}
export function saveStackForm(){
  if(!draft) return;
  var viaEnter = Date.now() - enterAt < 400; enterAt = 0;
  var added = addCustom();
  if(viaEnter && added){ renderStackForm(); var c = $('#sk-custom'); if(c) c.focus(); return; } // Return on the keyboard adds the link and keeps building
  var nameEl = $('#sk-name'); if(nameEl) draft.name = nameEl.value;
  if(draft.nodes.length < 2){ renderStackForm(); toast(draft.nodes.length ? 'Add the habit you want to hang on it.' : 'Pick an anchor first.'); return; }
  var today = todayKey(), old = draft.id ? stackById(draft.id) : null;
  var sk = normalizeStack({id:draft.id || 'sk' + uid(), name:draft.name, since:old ? old.since : today, createdAt:old ? old.createdAt : Date.now(),
    nodes:draft.nodes.map(function(n, i){ var o = clone(n); o.since = n.since || today; if(!i) o.mode = null; return o; })});
  if(!sk){ toast('That chain needs an anchor and one more link.'); return; }
  var list = stacksOf().slice(), at = -1; list.forEach(function(x, i){ if(x.id === sk.id) at = i; });
  if(at >= 0) list[at] = sk; else list.push(sk);
  state.settings.stacks = list;
  draft = null; closeSheets(); render();
  saveSettings().then(function(ok){ if(ok) toast(at >= 0 ? 'Stack updated' : 'Stack built: ' + stackName(sk)); });
}
function deleteStack(){
  if(!draft || !draft.id) return;
  if(!armed){ armed = true; renderStackForm(); return; }
  var before = stacksOf().slice(), id = draft.id, list = before.filter(function(x){ return x.id !== id; });
  if(list.length) state.settings.stacks = list; else delete state.settings.stacks;
  draft = null; armed = false; closeSheets(); render(); saveSettings();
  toast('Stack deleted', {label:'Undo', fn:function(){ state.settings.stacks = before; render(); saveSettings(); }});
}
/* every sk-* tap lands here (app.js) */
export function stackAct(act, t){
  var nid = t.getAttribute('data-n');
  switch(act){
    case 'sk-new': if(stacksOf().length >= STACK_MAX){ toast('That is the limit: ' + STACK_MAX + ' stacks.'); break; } openStackSheet(null); break;
    case 'sk-edit': openStackSheet(t.getAttribute('data-id')); break;
    case 'sk-check': stackCheck(t.getAttribute('data-s'), nid, t); break;
    case 'sk-step': stackCheckStep(t.getAttribute('data-s'), parseInt(t.getAttribute('data-i'), 10) || 0, t); break;
    case 'sk-mode': pickMode = t.getAttribute('data-v') === 'while' ? 'while' : 'after'; renderStackForm(); break;
    case 'sk-pick': if(draft && addNode({t:'habit', ref:t.getAttribute('data-ref')})) renderStackForm(); break;
    case 'sk-add': if(draft){ if(addCustom()) renderStackForm(); var c = $('#sk-custom'); if(c) c.focus(); } break;
    case 'sk-flip': if(draft){ draft.nodes.forEach(function(n, i){ if(i && n.id === nid) n.mode = n.mode === 'while' ? 'after' : 'while'; }); renderStackForm(); } break;
    case 'sk-rm': if(draft){ draft.nodes = draft.nodes.filter(function(n){ return n.id !== nid; }); if(draft.nodes.length) draft.nodes[0].mode = null; armed = false; renderStackForm(); } break;
    case 'sk-delete': deleteStack(); break;
  }
}
export function bindStacks(){
  var f = $('#sk-form'); if(!f) return;
  f.addEventListener('submit', function(e){ e.preventDefault(); saveStackForm(); });
  f.addEventListener('keydown', function(e){ if(e.key === 'Enter' && e.target && e.target.id === 'sk-custom') enterAt = Date.now(); });
  /* Save wakes up as soon as there is something typed to hang on the anchor */
  f.addEventListener('input', function(e){ if(!draft || !e.target || e.target.id !== 'sk-custom') return; var b = f.querySelector('button[type="submit"]'); if(b) b.classList.toggle('sk-idle', draft.nodes.length + (e.target.value.trim() ? 1 : 0) < 2); });
}
