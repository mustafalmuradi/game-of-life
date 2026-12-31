// The composition root: wires events to the features and boots the app. The only file that imports everything.
import { COLOR_SLOTS, DEFAULT_SETTINGS } from './core/config.js';
import { $, addDays, clone, esc, fmt, fmtWd, mondayOf, reduceMotion, skin27, todayKey, uid } from './core/utils.js';
import { normalizeSettings, state } from './core/state.js';
import { recompute } from './core/stats.js';
import { connectCloud, flushUnsynced, loadLocal, saveSettings, sync, testLS } from './core/store.js';
import { addExtra, hqReorderCancel, hqReorderDone, hqReorderOpen, removeExtra, toggleHabit, toggleRest } from './features/today.js';
import { clearPromos, nextPromo, toast } from './core/effects.js';
import { registerHud, render, SECTIONS, syncTabs } from './core/render.js';
import { readiness } from './features/body.js';
import { isOpen, taskDoc } from './features/tasks.js';
import { pad } from './core/utils.js';
import { claimReward, setReward, showTip } from './features/progress.js';
import { closeMonth, openMonth, pickDay, stepMonth } from './features/month.js';
import { addSetRow, deleteLift, onExerciseChange, openLiftSheet, saveLift, setLiftFilter, toggleLadder } from './features/lifts.js';
import { applyCalories, bodyFilter, ciChip, openCheckin, saveBodyFilter, saveCheckin, stepBodyWeek, toggleLightEat } from './features/body.js';
import { bDelete, bUnlink, BXP, clearSelection, openBuildSheet, saveBuildForm, selectNode, toggleBuildLadder, toggleShowAll } from './features/build.js';
import { closeSheets, draft, draftHabit, extraFor, openExtra, openRank, openSettings, openSheet, renderSettingsList } from './core/sheets.js';
import { bindCoach, initCoach, initCoach2, onExportClick, openCoachWith, renderDataBox } from './features/coach.js';
import { closeDay, lockPlan, onDone, openTaskSheet, openTemplateSheet, pickTaskDay, quickAdd, saveTaskForm, sheetAct, stepTaskWeek, timerToggle, undoDone } from './features/tasks.js';
import { salahHud, salahTick } from './features/salah.js';
import { lifeHappens, logInBed, windTick } from './features/winddown.js';
import { gymInit, restPick, restReset, restToggle } from './features/gym.js';
import { calConnect, calInit, calTick } from './features/calendar.js';
import { applyTheme, flipTheme, renderThemeRow, setSkin, setThemePref, themeTick } from './features/theme.js';
import { replayPlayer, statSheetHTML } from './core/player.js';
import { bindPhotos, initPhotos } from './features/photos.js';
import { bindStacks, stackAct } from './features/stacks.js';

/* ---------- events ---------- */
function bind(){
  document.addEventListener('click', function(e){
    var t = e.target.closest('[data-act],[data-tab],[data-sec]'); if(!t) return;
    if(t.hasAttribute('data-sec')){ state.tab = SECTIONS[t.getAttribute('data-sec')][0]; render(); window.scrollTo({top:0}); return; } // a section always opens on its home view
    if(t.hasAttribute('data-tab')){ state.tab = t.getAttribute('data-tab'); render(); return; }
    var act = t.getAttribute('data-act'), hid = t.getAttribute('data-h');
    switch(act){
      case 'toggle': toggleHabit(hid, t); break;
      case 'rest': toggleRest(hid); break;
      case 'light': toggleRest(hid, 'light'); break;
      case 'life': toggleRest(hid, 'life'); break;
      case 'light-eat': toggleLightEat(); break;
      case 'hq-reorder': hqReorderOpen(); break;
      case 'hq-reorder-done': hqReorderDone(); break;
      case 'hq-reorder-cancel': hqReorderCancel(); break;
      case 'plan-late': openCoachWith('Late night tonight, in bed by 11:30 PM. Reason: '); break;
      case 'in-bed': logInBed(); break;
      case 'life-happens': lifeHappens(); break;
      case 'rest-toggle': restToggle(); break;
      case 'rest-pick': restPick(Number(t.getAttribute('data-s')) || 120); break;
      case 'rest-reset': restReset(); break;
      case 'rest-open': openLiftSheet(); break;
      case 'cal-connect': calConnect(); break;
      case 'theme': setThemePref(t.getAttribute('data-v')); break;
      case 'theme-flip': flipTheme(); break;
      case 'skin': setSkin(t.getAttribute('data-v')); render(); break;
      case 'pc-replay': replayPlayer(); break;
      case 'pc-stat': { var sh = statSheetHTML(t.getAttribute('data-k')); if(sh){ $('#rk-body').innerHTML = sh; openSheet('#rank-sheet'); } break; }
      case 'open-extra': openExtra(hid); break;
      case 'rm-extra': removeExtra(hid, t.getAttribute('data-x')); break;
      case 'log-preset': { var hh = extraFor; closeSheets(); var anchor = document.querySelector('[data-act="open-extra"][data-h="' + hh + '"]'); addExtra(hh, t.getAttribute('data-note'), anchor); break; }
      case 'close-sheet': closeSheets(); break;
      case 'close-promo': nextPromo(); break;
      case 'open-rank': openRank(hid); break;
      case 'open-lift': openLiftSheet(); break;
      case 'open-checkin': openCheckin(); break;
      case 'ci-chip': ciChip(t.getAttribute('data-g'), t.getAttribute('data-v')); break;
      case 'body-filter': { var tag = t.getAttribute('data-tag'); bodyFilter[tag] = !bodyFilter[tag]; saveBodyFilter(); render(); break; }
      case 'body-week': stepBodyWeek(parseInt(t.getAttribute('data-dir'), 10) || 0); break;
      case 'apply-cal': applyCalories(parseInt(t.getAttribute('data-delta'), 10) || 0); break;
      case 'del-lift': deleteLift(t.getAttribute('data-id')); break;
      case 'lift-filter': setLiftFilter(t.getAttribute('data-loc')); break;
      case 'toggle-ladder': toggleLadder(); break;
      case 'claim-reward': claimReward(t.getAttribute('data-k')); break;
      case 'bnode': selectNode(t.getAttribute('data-id')); break;
      case 'bsel-clear': clearSelection(); break;
      case 'bnew-ship': openBuildSheet('ship', null, t.getAttribute('data-node') ? {node:t.getAttribute('data-node')} : null); break;
      case 'bnew-node': openBuildSheet('node'); break;
      case 'bnew-skill': openBuildSheet('skill'); break;
      case 'bedit-ship': openBuildSheet('ship', t.getAttribute('data-id')); break;
      case 'bedit-skill': openBuildSheet('skill', t.getAttribute('data-id')); break;
      case 'bedit-node': openBuildSheet('node', t.getAttribute('data-id')); break;
      case 'bdelete': bDelete(); break;
      case 'bunlink': bUnlink(t.getAttribute('data-id'), t.getAttribute('data-to')); break;
      case 'bshow-all': toggleShowAll(); break;
      case 'toggle-bladder': toggleBuildLadder(); break;
      case 'tk-done': onDone(t.getAttribute('data-d'), t.getAttribute('data-id'), t); break;
      case 'tk-undone': undoDone(t.getAttribute('data-d'), t.getAttribute('data-id')); break;
      case 'tk-open': openTaskSheet(t.getAttribute('data-d'), t.getAttribute('data-id')); break;
      case 'tk-timer': { var on = timerToggle(t.getAttribute('data-d'), t.getAttribute('data-id')); toast(on ? 'Timer running' : 'Timer stopped'); break; }
      case 'tk-lock': { lockPlan(t.getAttribute('data-d')); toast('Plan locked'); break; }
      case 'tk-close': { var cr = closeDay(t.getAttribute('data-d')); toast(cr.moved ? 'Day closed · ' + cr.moved + (cr.moved === 1 ? ' task' : ' tasks') + ' moved to ' + fmtWd(cr.to) : 'Day closed'); break; }
      case 'tk-pick': pickTaskDay(t.getAttribute('data-d')); break;
      case 'tk-week-prev': stepTaskWeek(-1); break;
      case 'tk-week-next': stepTaskWeek(1); break;
      case 'tk-tpl-new': openTemplateSheet(null); break;
      case 'tk-tpl-edit': openTemplateSheet(t.getAttribute('data-id')); break;
      case 'tk-q': case 'tk-day': case 'tk-delete': case 'tk-drop': case 'tk-undrop': case 'tk-move': case 'tk-cal': case 'tk-tpl-pause': case 'tk-tpl-resume': sheetAct(act, t); break;
      case 'go-today': state.selected = todayKey(); state.weekOf = mondayOf(state.selected); render(); break;
      case 'week-prev': state.weekOf = addDays(state.weekOf, -7); state.selected = addDays(state.weekOf, 6); render(); break;
      case 'week-next': {
        var nw = addDays(state.weekOf, 7), td = todayKey();
        if(nw <= addDays(mondayOf(td), 28)){ state.weekOf = nw; state.selected = mondayOf(td) === nw ? td : nw > td ? nw : addDays(nw, 6); render(); }
        break;
      }
      case 'month-open': openMonth(); render(); break;
      case 'month-close': closeMonth(); render(); break;
      case 'mv-prev': if(stepMonth(-1)) render(); break;
      case 'mv-next': if(stepMonth(1)) render(); break;
      case 'mv-day': pickDay(t.getAttribute('data-d')); render(); break;
      case 'open-day': { var dd = t.getAttribute('data-d'); state.selected = dd; state.weekOf = mondayOf(dd); state.tab = 'today'; render(); window.scrollTo({top:0, behavior: reduceMotion ? 'auto' : 'smooth'}); break; }
      case 'pause': { var p = draftHabit(hid); if(p){ var td2 = todayKey(); p.pauses = (p.pauses || []).filter(function(x){ return x.to; }); p.pauses.push({from:td2, to:null}); if(p.since > td2) p.since = td2; renderSettingsList(); } break; }
      case 'resume': { var q = draftHabit(hid); if(q){ var td3 = todayKey(); q.pauses = (q.pauses || []).map(function(x){ return x.to ? x : {from:x.from, to:td3}; }).filter(function(x){ return x.from < x.to; }); renderSettingsList(); } break; }
      default: if(act && act.indexOf('sk-') === 0) stackAct(act, t); break; // habit stacks: the Today card and its builder sheet (features/stacks.js)
    }
  });
  $('#btn-settings').addEventListener('click', function(){ openSettings(); renderDataBox(); });
  $('#btn-export').addEventListener('click', onExportClick);
  $('#lift-form').addEventListener('submit', function(e){ e.preventDefault(); saveLift(); });
  $('#ci-form').addEventListener('submit', function(e){ e.preventDefault(); saveCheckin(); });
  $('#bd-form').addEventListener('submit', function(e){ e.preventDefault(); saveBuildForm(); });
  $('#tk-form').addEventListener('submit', function(e){ e.preventDefault(); saveTaskForm(); });
  document.addEventListener('submit', function(e){ if(e.target && e.target.classList && e.target.classList.contains('tq-form')){ e.preventDefault(); quickAdd(e.target); } });
  $('#bd-form').addEventListener('change', function(e){ if(e.target && e.target.id === 'bd-kind') $('#bd-xp').textContent = '+' + (BXP[e.target.value] || BXP.fix) + ' XP'; });
  document.addEventListener('keydown', function(e){ var g = e.target && e.target.closest && e.target.closest('.bn'); if(g && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); g.dispatchEvent(new MouseEvent('click', {bubbles:true})); } });
  $('#lf-add-set').addEventListener('click', function(){
    var rows = Array.from($('#lf-sets').children);
    addSetRow(rows.length ? rows[rows.length-1].querySelector('input[id^="lf-w-"]').value : '', '');
  });
  $('#lf-ex').addEventListener('change', onExerciseChange);
  $('#ex-form').addEventListener('submit', function(e){
    e.preventDefault();
    var note = $('#ex-note').value.trim(); var hh = extraFor;
    closeSheets();
    addExtra(hh, note || 'Extra session', document.querySelector('[data-act="open-extra"][data-h="' + hh + '"]'));
  });
  function onDraftInput(e){
    var i = e.target; var hb = draftHabit(i.getAttribute('data-h')); if(!hb) return;
    var f = i.getAttribute('data-f'); if(!f) return;
    hb[f] = f === 'restPerWeek' ? (parseInt(i.value, 10) || 0) : i.value;
  }
  $('#st-list').addEventListener('input', onDraftInput);
  $('#st-list').addEventListener('change', onDraftInput);
  $('#btn-add').addEventListener('click', function(){
    var name = $('#new-name').value.trim(), target = $('#new-target').value.trim();
    if(!name){ $('#new-name').focus(); return; }
    var used = draft.habits.map(function(h){ return h.color; });
    var color = COLOR_SLOTS.filter(function(c){ return used.indexOf(c) < 0; })[0] || COLOR_SLOTS[draft.habits.length % COLOR_SLOTS.length];
    draft.habits.push({id:'h' + uid(), name:name, target:target || 'Daily', color:color, since:todayKey(), pauses:[], restPerWeek:0, presets:['Extra session']});
    $('#new-name').value = ''; $('#new-target').value = '';
    renderSettingsList();
  });
  $('#btn-save').addEventListener('click', function(){
    var bad = draft.habits.filter(function(h){ return !h.name.trim(); })[0];
    if(bad){ var inp = document.getElementById('st-name-' + bad.id); if(inp) inp.focus(); toast('Every habit needs a name.'); return; }
    draft.habits.forEach(function(h){ h.name = h.name.trim(); h.target = h.target.trim(); });
    state.settings = normalizeSettings(draft);
    closeSheets(); recompute(); render();
    var btn = $('#btn-save'); btn.disabled = true;
    saveSettings().then(function(ok){ btn.disabled = false; if(ok) toast('Habits saved'); });
  });
  document.querySelectorAll('.sheet-back').forEach(function(b){ b.addEventListener('click', function(e){ if(e.target === b) closeSheets(); }); });
  $('#promo').addEventListener('click', function(e){ if(e.target.id === 'promo') nextPromo(); });
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape'){ closeSheets(); clearPromos(); } });

  var vp = $('#view-progress');
  vp.addEventListener('pointermove', function(e){ var r = e.target.closest && e.target.closest('#chart rect[data-i]'); if(r) showTip(r.getAttribute('data-i')); });
  vp.addEventListener('pointerleave', function(){ var t = $('#tip'); if(t) t.hidden = true; });
  vp.addEventListener('change', function(e){ var i = e.target; if(i && i.matches && i.matches('input[data-reward]')) setReward(i.getAttribute('data-reward'), i.value); });
  vp.addEventListener('input', function(e){ var i = e.target; if(!(i && i.matches && i.matches('input[data-reward]'))) return; var b = i.parentNode.querySelector('[data-act="claim-reward"]'); if(b) b.disabled = !i.value.trim(); });
  vp.addEventListener('click', function(e){
    var r = e.target.closest && e.target.closest('#chart rect[data-i]');
    if(r){ showTip(r.getAttribute('data-i')); return; }
    var c = e.target.closest && e.target.closest('#heat rect[data-d]');
    if(c){
      var d = c.getAttribute('data-d'), b = state.stats.byDate[d];
      $('#heat-cap').innerHTML = '<span><b>' + esc(fmtWd(d)) + '</b> · ' + (b ? b.done + ' of ' + b.total + ' habits · ' + fmt(b.xp) + ' XP' + (b.sweep ? ' · clean sweep' : '') : 'Nothing logged') + '</span><button type="button" data-act="open-day" data-d="' + d + '">Open day</button>';
    }
  });

  function rollover(){
    var t = todayKey();
    if(t !== state.lastToday){
      if(state.selected === state.lastToday) state.selected = t;
      if(state.weekOf === mondayOf(state.lastToday)) state.weekOf = mondayOf(state.selected);
      state.lastToday = t; recompute(); render();
    }
  }
  setInterval(rollover, 60000);
  document.addEventListener('visibilitychange', function(){ if(!document.hidden){ rollover(); flushUnsynced(); themeTick(); } });
  window.addEventListener('online', flushUnsynced);
}

/* ---------- HUD readout, stars, boot, calm mode ---------- */
function bootDone(){ var b = $('#boot'); if(!b || b.classList.contains('out')) return; b.classList.add('out'); setTimeout(function(){ if(b.parentNode) b.remove(); }, 400); }
registerHud(function(){
  var t = todayKey(), rd = readiness(t), td = taskDoc(t), open = td.items.filter(isOpen).length, st = state.stats;
  var z = rd.z ? rd.z.k : '';
  return '<span class="' + (z ? 'z-' + z : '') + '"><i></i>' + (Number.isFinite(rd.rec) ? '<b>' + rd.rec + '%</b>' : 'no rec') + '</span>' +
    '<span><b>' + open + '</b> open</span>' +
    (skin27() ? '' : '<span><b>' + (st.sweepRun || 0) + 'd</b> sweep</span>') +
    salahHud(); // the next prayer and the time to it, in the slot the wall clock used to have (the phone shows the clock already)
});
(function(){
  var sf = $('#stars'); if(sf){ var h = ''; for(var i=0;i<34;i++) h += '<i style="left:' + (Math.random()*100).toFixed(1) + '%;top:' + (Math.random()*100).toFixed(1) + '%;--d:' + (4 + Math.random()*6).toFixed(1) + 's;--o:' + (Math.random()*6).toFixed(1) + 's"></i>'; sf.innerHTML = h; }
  /* ambient v2: 16 ki motes in the habit colours rising on their own loops, 3 meteors on long staggered cycles.
     ambient charge (Nov 2026): --at is the share of today's habits a mote or a meteor waits for (css/fx.css). Six motes and
     one meteor are always there. The other ten motes join by the halfway mark, which is the look from before; ten faster
     ones and two more meteors come after it. The late ones take their numbers from their index, not from Math.random: the
     test harness seeds it, and extra calls here would shift every id generated afterwards. */
  var ki = $('#ki'); if(ki){ var cols = ['neon','neon-2','neon-3','h-money','h-sleep','h-read','gold'], kh = ''; for(var j=0;j<16;j++) kh += '<i style="left:' + (Math.random()*100).toFixed(1) + '%;--d:' + (14 + Math.random()*14).toFixed(1) + 's;--o:' + (-Math.random()*24).toFixed(1) + 's;--x:' + ((Math.random()-.5)*160).toFixed(0) + 'px;--c:var(--' + cols[j % cols.length] + ')' + (j > 5 ? ';--at:' + ((j - 5)*0.05).toFixed(2) : '') + '"></i>';
    for(var q=0;q<10;q++) kh += '<i class="hot" style="left:' + ((q*61.8 + 7) % 100).toFixed(1) + '%;--d:' + (8.5 + (q*3.7) % 6).toFixed(1) + 's;--o:-' + ((q*5.3) % 13).toFixed(1) + 's;--x:' + ((q*47) % 150 - 75) + 'px;--c:var(--' + cols[(q*3 + 1) % cols.length] + ');--at:' + (0.55 + q*0.05).toFixed(2) + '"></i>';
    ki.innerHTML = kh; }
  var me = $('#meteors'); if(me){ var mh = ''; for(var k=0;k<3;k++) mh += '<i style="--t:' + (6 + Math.random()*30).toFixed(0) + '%;--d:' + (13 + Math.random()*9).toFixed(1) + 's;--o:' + (-Math.random()*20).toFixed(1) + 's' + (k ? ';--at:' + (k*0.34).toFixed(2) : '') + '"></i>';
    mh += '<i style="--t:9%;--d:10.5s;--o:-3.1s;--at:0.85"></i><i style="--t:27%;--d:9.2s;--o:-7.4s;--at:1"></i>';
    me.innerHTML = mh; }
  var calm = false; try { calm = localStorage.getItem('gol-calm') === '1'; } catch(e){}
  if(calm) document.documentElement.setAttribute('data-motion', 'calm');
  var sw = $('#btn-calm'); if(sw){ sw.setAttribute('aria-checked', String(calm)); sw.addEventListener('click', function(){ calm = !calm; sw.setAttribute('aria-checked', String(calm)); if(calm) document.documentElement.setAttribute('data-motion', 'calm'); else document.documentElement.removeAttribute('data-motion'); try { localStorage.setItem('gol-calm', calm ? '1' : '0'); } catch(e){} }); }
  setTimeout(bootDone, 6000); // failsafe: never let the boot screen outlive a broken render
  window.addEventListener('resize', syncTabs); window.addEventListener('load', syncTabs); if(document.fonts && document.fonts.ready) document.fonts.ready.then(syncTabs); setTimeout(syncTabs, 1200);
  setInterval(function(){ salahTick(); windTick(); calTick(); themeTick(); }, 30000);
})();

/* ---------- boot ---------- */
state.settings = normalizeSettings(clone(DEFAULT_SETTINGS));
sync.lsOK = testLS();
loadLocal();
applyTheme(); renderThemeRow();
state.mode = sync.lsOK ? 'local' : 'memory';
recompute();
bind();
bindCoach();
bindPhotos();
bindStacks();
gymInit();
render();
/* the boot screen stays exactly until the first render is on screen, then fades (no fixed timer) */
requestAnimationFrame(function(){ requestAnimationFrame(bootDone); });
connectCloud();
calInit();
initPhotos();
initCoach();
initCoach2();
