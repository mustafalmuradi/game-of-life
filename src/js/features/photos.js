// Photos tab (Body section): progress photo sets, side-by-side compare, before/after export.
// Self-contained: its own db collection (tracker/photos, one doc per date), its own asset and download handles.
import { $, addDays, esc, pad, parseKey, todayKey } from '../core/utils.js';
import { state } from '../core/state.js';
import { registerTab, render } from '../core/render.js';
import { toast } from '../core/effects.js';
import { closeSheets, openSheet } from '../core/sheets.js';

/* ---------- model ---------- */
/* photo doc (id = YYYY-MM-DD): {date, shots:{front, side, back, sideL} (asset ids), weight?, waist? (only when the day doc
   has none, e.g. a backfilled set), note?, src:'page'|'claude', createdAt, updatedAt}. Field notes live in the data dictionary. */
export var ANGLES = [
  {k:'front', n:'Front'},
  {k:'side', n:'Side'},
  {k:'back', n:'Back'},
  {k:'sideL', n:'Other side'}
];
var LS = 'gol-photos';
var ph = {col:null, assets:null, dl:null, ready:false, angle:'front', a:null, b:null, fmt:'45', stats:true, draft:null, busy:false, armed:false};
if(!state.photos) state.photos = {};

function blobUrl(id){ return '/_blob/' + encodeURIComponent(id); }
function sets(){ return Object.keys(state.photos).sort().map(function(k){ return state.photos[k]; }); }
function shotOf(s, k){ return s && s.shots && typeof s.shots[k] === 'string' ? s.shots[k] : null; }
function nShots(s){ return ANGLES.filter(function(a){ return shotOf(s, a.k); }).length; }
function normalize(d, id){
  if(!d || typeof d !== 'object') return null;
  var shots = {};
  ANGLES.forEach(function(a){ var v = d.shots && d.shots[a.k]; if(typeof v === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(v)) shots[a.k] = v; });
  var o = {date:id, shots:shots, note:typeof d.note === 'string' ? d.note.slice(0, 200) : '', src:d.src === 'claude' ? 'claude' : 'page', createdAt:Number(d.createdAt) || 0};
  if(Number.isFinite(d.weight)) o.weight = d.weight;
  if(Number.isFinite(d.waist)) o.waist = d.waist;
  return o;
}
function cache(){ try { localStorage.setItem(LS, JSON.stringify(state.photos)); } catch(e){} }
function loadCache(){ try { var c = JSON.parse(localStorage.getItem(LS) || '{}'); Object.keys(c).forEach(function(k){ var n = /^\d{4}-\d{2}-\d{2}$/.test(k) && normalize(c[k], k); if(n) state.photos[k] = n; }); } catch(e){} }

/* weight and waist for a set: the set's own number, else that day's check-in, else the closest check-in within 6 days (marked approximate) */
export function statFor(s, key){
  if(Number.isFinite(s[key])) return {v:s[key], approx:false};
  for(var i=0;i<=6;i++){
    var ds = i ? [addDays(s.date, -i), addDays(s.date, i)] : [s.date];
    for(var j=0;j<ds.length;j++){ var m = state.days[ds[j]] && state.days[ds[j]].m; if(m && Number.isFinite(m[key])) return {v:m[key], approx:i > 0}; }
  }
  return null;
}
function fmtStat(st, unit){ return st ? (st.approx ? '~' : '') + (Math.round(st.v*10)/10) + ' ' + unit : ''; }
function fmtDate(k){ return parseKey(k).toLocaleDateString('en-US', {month:'short', day:'numeric', year:'numeric'}); }
function firstSunday(y, m){ var d = new Date(y, m, 1); d.setDate(1 + (7 - d.getDay()) % 7); return d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()); }
/* photo day = the first Sunday of a month, at least 3 weeks after the last set */
export function nextPhotoDay(){
  var all = sets().filter(nShots); if(!all.length) return todayKey();
  var last = all[all.length-1].date, floor = addDays(last, 21), d = parseKey(last);
  for(var i=0;i<4;i++){ var fs = firstSunday(d.getFullYear(), d.getMonth() + i); if(fs >= floor) return fs; }
  return floor;
}
export function photosDue(){ return todayKey() >= nextPhotoDay(); }
function span(a, b){
  var days = Math.round((parseKey(b) - parseKey(a))/86400000);
  return days < 14 ? days + (days === 1 ? ' day' : ' days') : days < 120 ? Math.round(days/7) + ' weeks' : Math.round(days/30.4) + ' months';
}

/* ---------- cloud ---------- */
export function initPhotos(){
  loadCache();
  if(!(window.claude && typeof window.claude.use === 'function')){ ph.ready = true; return; }
  window.claude.use('assets').then(function(a){ ph.assets = a; if(state.tab === 'photos') render(); }).catch(function(){});
  window.claude.use('downloads').then(function(d){ ph.dl = d; if(state.tab === 'photos') render(); }).catch(function(){});
  Promise.all([window.claude.use('db'), window.claude.use('user')]).then(function(r){
    var db = r[0], user = r[1]; if(!db || !user){ ph.ready = true; return; }
    return user.id().then(function(id){
      if(!id){ ph.ready = true; return; }
      ph.col = db.doc('data/users/' + id + '/tracker').collection('photos');
      ph.col.onSnapshot(function(snap){
        if(snap.metadata.fromCache && snap.empty) return;
        var next = {};
        snap.docs.forEach(function(doc){ var n = normalize(doc.data(), doc.id); if(n) next[doc.id] = n; });
        state.photos = next; ph.ready = true; cache();
        if(state.tab === 'photos' || state.tab === 'body') render();
      }, function(){ ph.ready = true; });
    });
  }).catch(function(){ ph.ready = true; });
}

/* ---------- compare picks ---------- */
function withAngle(k){ return sets().filter(function(s){ return shotOf(s, k); }); }
function pickDefaults(){
  var avail = ANGLES.filter(function(a){ return withAngle(a.k).length; });
  if(!avail.length) return null;
  if(!avail.some(function(a){ return a.k === ph.angle; })) ph.angle = (avail.filter(function(a){ return withAngle(a.k).length > 1; })[0] || avail[0]).k;
  var list = withAngle(ph.angle), ids = list.map(function(s){ return s.date; });
  if(ids.indexOf(ph.a) < 0) ph.a = ids[0];
  if(ids.indexOf(ph.b) < 0 || ph.b === ph.a) ph.b = ids[ids.length-1];
  return {avail:avail, list:list};
}
function deltaLine(A, B){
  if(!A || !B || A.date === B.date) return '';
  var lo = A.date < B.date ? A : B, hi = A.date < B.date ? B : A, parts = [];
  var w1 = statFor(lo, 'weight'), w2 = statFor(hi, 'weight');
  if(w1 && w2){ var dw = Math.round((w2.v - w1.v)*10)/10; parts.push((dw > 0 ? '+' : dw < 0 ? '−' : '') + Math.abs(dw) + ' lb'); }
  parts.push(span(lo.date, hi.date));
  var c1 = statFor(lo, 'waist'), c2 = statFor(hi, 'waist');
  if(c1 && c2 && !c1.approx && !c2.approx){ var dc = Math.round((c2.v - c1.v)*10)/10; parts.push('waist ' + (dc > 0 ? '+' : dc < 0 ? '−' : '') + Math.abs(dc) + ' in'); }
  return parts.join(' · ');
}

/* ---------- render ---------- */
function figHTML(s, k, tag){
  var id = shotOf(s, k), w = statFor(s, 'weight'), c = statFor(s, 'waist');
  return '<figure class="ph-fig"><div class="ph-frame">' + (id ? '<img src="' + blobUrl(id) + '" alt="' + esc(tag + ', ' + fmtDate(s.date)) + '" loading="lazy" decoding="async">' : '<span class="ph-none">No ' + esc(ANGLES.filter(function(a){ return a.k === k; })[0].n.toLowerCase()) + ' photo</span>') + '<span class="ph-tag">' + esc(tag) + '</span></div>' +
    '<figcaption><b>' + esc(fmtDate(s.date)) + '</b><span>' + esc([fmtStat(w, 'lb'), c ? fmtStat(c, 'in') + ' waist' : ''].filter(Boolean).join(' · ') || 'No weigh-in near this date') + '</span></figcaption></figure>';
}
function renderPhotos(){
  var view = $('#view-photos'); if(!view) return;
  var all = sets().filter(nShots), due = photosDue(), nx = nextPhotoDay(), canAdd = !!(ph.assets && ph.col);
  var h = '<section class="card panel"><div class="panel-head"><h3>Progress photos</h3>' + (canAdd ? '<button class="primary" type="button" data-ph="new">Add photo set</button>' : '') + '</div>';
  if(due && all.length) h += '<div class="lever"><p class="eyebrow">Photo day</p><p>Morning, after the bathroom, before food. Same spot, same light, phone propped at chest height, frame down to mid-thigh. Measure your waist at the belly button too.</p></div>';
  else if(all.length) h += '<p class="small muted">Next photo day: <b>' + esc(parseKey(nx).toLocaleDateString('en-US', {weekday:'short', month:'short', day:'numeric'})) + '</b>. First Sunday of the month, with the weigh-in and a waist measurement.</p>';
  else h += '<p class="small muted">' + (ph.ready ? 'No photo sets yet. Add the first one: front, side and back.' : 'Loading your photos…') + '</p>';
  if(!canAdd && ph.ready) h += '<p class="small muted">Open the published page signed in to add photos.</p>';
  h += '</section>';

  var pick = pickDefaults();
  if(pick && all.length){
    var A = state.photos[ph.a], B = state.photos[ph.b], opts = function(sel){ return pick.list.map(function(s){ return '<option value="' + s.date + '"' + (s.date === sel ? ' selected' : '') + '>' + esc(fmtDate(s.date)) + '</option>'; }).join(''); };
    h += '<section class="card panel"><div class="panel-head"><h3>Compare</h3><span class="muted" style="font-size:12px">' + esc(deltaLine(A, B)) + '</span></div>' +
      '<div class="ph-chips" role="group" aria-label="Angle">' + pick.avail.map(function(a){ return '<button type="button" class="lchip" data-ph="angle" data-k="' + a.k + '" aria-pressed="' + (a.k === ph.angle) + '">' + a.n + '</button>'; }).join('') + '</div>';
    if(pick.list.length > 1){
      h += '<div class="ph-pick"><label for="ph-a"><span>Before</span><select id="ph-a" data-ph-sel="a">' + opts(ph.a) + '</select></label><label for="ph-b"><span>After</span><select id="ph-b" data-ph-sel="b">' + opts(ph.b) + '</select></label></div>' +
        '<div class="ph-pair">' + figHTML(A, ph.angle, 'Before') + figHTML(B, ph.angle, 'After') + '</div>' +
        '<div class="ph-export"><div class="ph-chips" role="group" aria-label="Export shape"><button type="button" class="lchip" data-ph="fmt" data-k="45" aria-pressed="' + (ph.fmt === '45') + '">Post 4:5</button><button type="button" class="lchip" data-ph="fmt" data-k="916" aria-pressed="' + (ph.fmt === '916') + '">Story 9:16</button><button type="button" class="lchip" data-ph="stats" aria-pressed="' + ph.stats + '">Show weight</button></div>' +
        '<button class="primary wide" type="button" data-ph="export"' + (ph.busy ? ' disabled' : '') + '>' + (ph.busy ? 'Building image…' : 'Export before / after') + '</button>' +
        '<p class="small muted">Saves one image with both photos, the dates' + (ph.stats ? ', the weights and the change' : '') + '. Nothing is posted anywhere: it only saves to your device.</p></div>';
    } else {
      h += '<div class="ph-pair one">' + figHTML(A, ph.angle, 'Baseline') + '</div><p class="small muted">One ' + esc(ANGLES.filter(function(a){ return a.k === ph.angle; })[0].n.toLowerCase()) + ' photo so far. The comparison and the export turn on with the second set.</p>';
    }
    h += '</section>';
  }

  if(all.length){
    h += '<section class="card panel"><div class="panel-head"><h3>Timeline</h3><span class="muted" style="font-size:12px">' + all.length + (all.length === 1 ? ' set' : ' sets') + '</span></div><div class="ph-list">';
    all.slice().reverse().forEach(function(s){
      var w = statFor(s, 'weight'), c = statFor(s, 'waist');
      h += '<article class="ph-set"><header><div><b>' + esc(fmtDate(s.date)) + '</b><span>' + esc([fmtStat(w, 'lb'), c ? fmtStat(c, 'in') + ' waist' : ''].filter(Boolean).join(' · ') || 'No weigh-in near this date') + '</span></div>' + (canAdd ? '<button class="ghost small" type="button" data-ph="edit" data-d="' + s.date + '">Edit</button>' : '') + '</header>' +
        '<div class="ph-row">' + ANGLES.map(function(a){ var id = shotOf(s, a.k); return id ? '<button type="button" class="ph-thumb" data-ph="view" data-d="' + s.date + '" data-k="' + a.k + '" aria-label="' + esc(a.n + ', ' + fmtDate(s.date)) + '"><img src="' + blobUrl(id) + '" alt="" loading="lazy" decoding="async"><span>' + a.n + '</span></button>' : ''; }).join('') + '</div>' +
        (s.note ? '<p class="small muted">' + esc(s.note) + '</p>' : '') + '</article>';
    });
    h += '</div></section>';
  }
  view.innerHTML = h;
}
registerTab('photos', renderPhotos);

/* ---------- the photo set sheet ---------- */
function slotHTML(a){
  var id = ph.draft.shots[a.k], up = ph.draft.uploading[a.k];
  return '<div class="ph-slot"><div class="ph-frame">' + (up ? '<span class="ph-none">Uploading…</span>' : id ? '<img src="' + blobUrl(id) + '" alt="' + esc(a.n) + '">' : '<span class="ph-none">' + a.n + '</span>') + '</div>' +
    '<div class="ph-slot-act"><label class="ghost small ph-pickfile" for="ph-file-' + a.k + '">' + (id ? 'Replace' : 'Add ' + a.n.toLowerCase()) + '</label><input type="file" id="ph-file-' + a.k + '" data-ph-file="' + a.k + '" accept="image/*" class="ph-file">' +
    (id ? '<button class="ghost small" type="button" data-ph="rm-shot" data-k="' + a.k + '">Remove</button>' : '') + '</div></div>';
}
function renderSheet(){
  var d = ph.draft; if(!d) return;
  $('#ph-form').innerHTML =
    '<label class="lf-field full" for="ph-date"><span>Date taken</span><input id="ph-date" type="date" value="' + esc(d.date) + '" max="' + todayKey() + '"' + (d.isNew ? '' : ' disabled') + '></label>' +
    '<div class="ph-slots full">' + ANGLES.map(slotHTML).join('') + '</div>' +
    '<label class="lf-field full" for="ph-note"><span>Note (optional)</span><input id="ph-note" type="text" maxlength="200" value="' + esc(d.note) + '" placeholder="Morning, fasted, bathroom light"></label>' +
    '<p class="small muted full">Weight and waist come from that day’s check-in. Photos are private to your account.</p>' +
    '<p class="lf-msg full" id="ph-msg" role="status"></p>' +
    '<div class="sheet-actions full">' + (d.isNew ? '' : '<button class="ghost ph-del" type="button" data-ph="del-set">' + (ph.armed ? 'Tap again to delete' : 'Delete set') + '</button>') +
    '<button class="ghost" type="button" data-act="close-sheet">Cancel</button><button class="primary" type="submit"' + (Object.keys(d.uploading).length ? ' disabled' : '') + '>Save set</button></div>';
}
function openSet(date){
  var cur = date && state.photos[date];
  ph.armed = false;
  ph.draft = {isNew:!cur, date:cur ? cur.date : todayKey(), shots:Object.assign({}, cur ? cur.shots : {}), note:cur ? cur.note : '', uploading:{}, added:[], orig:cur ? Object.assign({}, cur.shots) : {}};
  $('#ph-title').textContent = cur ? 'Edit photo set' : 'New photo set';
  renderSheet(); openSheet('#photo-sheet');
}
function keepInputs(){ var d = ph.draft, di = $('#ph-date'), ni = $('#ph-note'); if(di && d.isNew && di.value) d.date = di.value; if(ni) d.note = ni.value; }
/* downscale to 1800px on the long edge and re-encode as JPEG: small files, no location data, the same format from every phone */
function shrink(file){
  return new Promise(function(res, rej){
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function(){
      var k = Math.min(1, 1800/Math.max(img.naturalWidth, img.naturalHeight)), w = Math.max(1, Math.round(img.naturalWidth*k)), hh = Math.max(1, Math.round(img.naturalHeight*k));
      var c = document.createElement('canvas'); c.width = w; c.height = hh; c.getContext('2d').drawImage(img, 0, 0, w, hh);
      URL.revokeObjectURL(url);
      c.toBlob(function(b){ if(b) res(b); else rej(new Error('encode')); }, 'image/jpeg', 0.88);
    };
    img.onerror = function(){ URL.revokeObjectURL(url); rej(new Error('decode')); };
    img.src = url;
  });
}
function onFile(k, file){
  var d = ph.draft; if(!d || !file || !ph.assets) return;
  keepInputs(); d.uploading[k] = true; renderSheet();
  shrink(file).then(function(b){ return ph.assets.upload(b); }).then(function(r){
    if(ph.draft !== d) { ph.assets.delete(r.id).catch(function(){}); return; }
    d.shots[k] = r.id; d.added.push(r.id);
  }).catch(function(e){
    if(ph.draft === d) toast(e && e.message === 'decode' ? 'That file isn’t a photo this browser can read.' : e && e.code === 'quota_or_state' ? 'Photo storage is full.' : 'Couldn’t upload that photo. Try again.');
  }).then(function(){ if(ph.draft !== d) return; delete d.uploading[k]; keepInputs(); renderSheet(); });
}
function drop(ids){ if(ph.assets) ids.forEach(function(id){ ph.assets.delete(id).catch(function(){}); }); }
function saveSet(){
  var d = ph.draft; if(!d || !ph.col) return;
  keepInputs();
  var msg = $('#ph-msg');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || d.date > todayKey()){ msg.textContent = 'Pick the date the photos were taken.'; return; }
  if(!Object.keys(d.shots).length){ msg.textContent = 'Add at least one photo.'; return; }
  if(d.isNew && state.photos[d.date] && nShots(state.photos[d.date])){ msg.textContent = 'There’s already a set on that date. Edit it from the timeline.'; return; }
  var prev = state.photos[d.date], now = Date.now();
  var body = {date:d.date, shots:d.shots, note:d.note.trim(), src:prev ? prev.src : 'page', createdAt:(prev && prev.createdAt) || now, updatedAt:now};
  if(prev && Number.isFinite(prev.weight)) body.weight = prev.weight;
  if(prev && Number.isFinite(prev.waist)) body.waist = prev.waist;
  var gone = Object.keys(d.orig).map(function(k){ return d.orig[k]; }).filter(function(id){ return Object.keys(d.shots).every(function(k){ return d.shots[k] !== id; }); });
  var unused = d.added.filter(function(id){ return Object.keys(d.shots).every(function(k){ return d.shots[k] !== id; }); });
  ph.col.doc(d.date).set(body).then(function(){
    drop(gone.concat(unused));
    state.photos[d.date] = normalize(body, d.date); cache();
    ph.draft = null; ph.b = d.date; closeSheets(); render(); toast('Photo set saved');
  }).catch(function(){ msg.textContent = 'Couldn’t save. Check your connection and try again.'; });
}
function deleteSet(){
  var d = ph.draft; if(!d || d.isNew || !ph.col) return;
  if(!ph.armed){ ph.armed = true; keepInputs(); renderSheet(); return; }
  var ids = Object.keys(d.orig).map(function(k){ return d.orig[k]; }).concat(d.added);
  ph.col.doc(d.date).delete().then(function(){
    drop(ids); delete state.photos[d.date]; cache();
    ph.draft = null; closeSheets(); render(); toast('Photo set deleted');
  }).catch(function(){ toast('Couldn’t delete. Try again.'); });
}
/* a sheet closed without saving: the photos uploaded into it are dropped */
function abandon(){ var d = ph.draft; if(!d) return; ph.draft = null; drop(d.added); }

/* ---------- before/after export ---------- */
function loadImg(id){ return new Promise(function(res, rej){ var i = new Image(); i.onload = function(){ res(i); }; i.onerror = function(){ rej(new Error('load')); }; i.src = blobUrl(id); }); }
function cover(ctx, img, x, y, w, h){
  var k = Math.max(w/img.naturalWidth, h/img.naturalHeight), sw = w/k, sh = h/k;
  var sx = (img.naturalWidth - sw)/2, sy = (img.naturalHeight - sh)*0.3; // bias to the upper body
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}
function rr(ctx, x, y, w, h, r){ ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
export function composeCard(imgA, imgB, A, B, opt){
  var W = 1080, H = opt.fmt === '916' ? 1920 : 1350, pad2 = 36, gap = 20, head = 0, foot = 130;
  var c = document.createElement('canvas'); c.width = W; c.height = H;
  var x = c.getContext('2d');
  x.fillStyle = '#070B18'; x.fillRect(0, 0, W, H);
  var pw = (W - pad2*2 - gap)/2, py = pad2 + head, phh = H - py - foot - pad2;
  var disp = '"Orbitron","Arial Narrow",Impact,sans-serif', body = '"Space Grotesk",system-ui,-apple-system,sans-serif';
  [[imgA, A, 'BEFORE'], [imgB, B, 'AFTER']].forEach(function(t, i){
    var px = pad2 + i*(pw + gap);
    x.save(); rr(x, px, py, pw, phh, 28); x.clip(); cover(x, t[0], px, py, pw, phh);
    var g = x.createLinearGradient(0, py + phh - 260, 0, py + phh); g.addColorStop(0, 'rgba(7,11,24,0)'); g.addColorStop(1, 'rgba(7,11,24,.88)');
    x.fillStyle = g; x.fillRect(px, py + phh - 260, pw, 260); x.restore();
    x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    x.fillStyle = i ? '#22E3FF' : '#B9C8EA'; x.font = '800 30px ' + disp; x.fillText(t[2], px + 28, py + phh - 86);
    x.fillStyle = '#FFFFFF'; x.font = '700 40px ' + body; x.fillText(fmtDate(t[1].date), px + 28, py + phh - 34);
    if(opt.stats){ var w = statFor(t[1], 'weight'); if(w){ x.textAlign = 'right'; x.font = '800 44px ' + disp; x.fillStyle = '#FFFFFF'; x.fillText(fmtStat(w, 'lb').replace(' lb', ''), px + pw - 28 - 40, py + phh - 86); x.font = '700 24px ' + body; x.fillStyle = '#B9C8EA'; x.fillText('lb', px + pw - 28, py + phh - 86); } }
  });
  var fy = H - pad2 - foot + 20;
  x.textAlign = 'center';
  if(opt.stats){
    var w1 = statFor(A, 'weight'), w2 = statFor(B, 'weight'), big = span(A.date, B.date).toUpperCase();
    if(w1 && w2){ var dw = Math.round((w2.v - w1.v)*10)/10; big = (dw > 0 ? '+' : dw < 0 ? '−' : '') + Math.abs(dw) + ' LB  ·  ' + big; }
    var gr = x.createLinearGradient(W*0.2, 0, W*0.8, 0); gr.addColorStop(0, '#22E3FF'); gr.addColorStop(.55, '#9D7BFF'); gr.addColorStop(1, '#FF3DDC');
    x.fillStyle = gr; x.font = '900 64px ' + disp; x.fillText(big, W/2, fy + 70, W - pad2*2);
  } else {
    x.fillStyle = '#EAF4FF'; x.font = '900 56px ' + disp; x.fillText(span(A.date, B.date).toUpperCase(), W/2, fy + 68, W - pad2*2);
  }
  return c;
}
function exportCard(){
  var A = state.photos[ph.a], B = state.photos[ph.b];
  if(!A || !B || A.date === B.date){ toast('Pick two different dates.'); return; }
  if(A.date > B.date){ var t = A; A = B; B = t; }
  var ia = shotOf(A, ph.angle), ib = shotOf(B, ph.angle); if(!ia || !ib) return;
  ph.busy = true; render();
  var fonts = document.fonts && document.fonts.load ? Promise.all([document.fonts.load('900 60px Orbitron'), document.fonts.load('700 40px "Space Grotesk"')]).catch(function(){}) : Promise.resolve();
  Promise.all([loadImg(ia), loadImg(ib), fonts]).then(function(r){
    var c = composeCard(r[0], r[1], A, B, {fmt:ph.fmt, stats:ph.stats});
    return new Promise(function(res, rej){ c.toBlob(function(b){ if(b) res(b); else rej(new Error('encode')); }, 'image/jpeg', 0.92); });
  }).then(function(blob){
    if(!ph.dl) throw {code:'unavailable'};
    return ph.dl.save({filename:'before-after_' + A.date + '_' + B.date + '_' + ph.angle + (ph.fmt === '916' ? '_story' : '') + '.jpg', data:blob});
  }).then(function(){ toast('Before / after saved'); }).catch(function(e){
    if(e && e.code === 'declined') return;
    toast(e && e.code === 'rate_limited' ? 'A save is already open. Finish it, then try again.' : e && e.code === 'unavailable' ? 'Saving files isn’t available in this view. Open the tracker in the Claude app.' : 'Couldn’t build the image. Try again.');
  }).then(function(){ ph.busy = false; render(); });
}

/* ---------- events ---------- */
export function bindPhotos(){
  document.addEventListener('click', function(e){
    var t = e.target.closest && e.target.closest('[data-ph]'); if(!t) return;
    var act = t.getAttribute('data-ph'), k = t.getAttribute('data-k'), d = t.getAttribute('data-d');
    switch(act){
      case 'new': openSet(null); break;
      case 'edit': openSet(d); break;
      case 'angle': ph.angle = k; ph.a = null; ph.b = null; render(); break;
      case 'fmt': ph.fmt = k; render(); break;
      case 'stats': ph.stats = !ph.stats; render(); break;
      case 'export': if(!ph.busy) exportCard(); break;
      case 'view': { ph.angle = k; var list = withAngle(k); ph.b = d; ph.a = (list.filter(function(s){ return s.date < d; })[0] || list.filter(function(s){ return s.date !== d; })[0] || {date:d}).date; if(ph.a > ph.b){ var sw = ph.a; ph.a = ph.b; ph.b = sw; } render(); var cmp = document.querySelector('.ph-pair'); if(cmp) cmp.scrollIntoView({block:'center', behavior:'smooth'}); break; }
      case 'rm-shot': if(ph.draft){ keepInputs(); delete ph.draft.shots[k]; renderSheet(); } break;
      case 'del-set': deleteSet(); break;
    }
  });
  document.addEventListener('change', function(e){
    var t = e.target; if(!t || !t.getAttribute) return;
    if(t.hasAttribute('data-ph-file')){ var f = t.files && t.files[0]; if(f) onFile(t.getAttribute('data-ph-file'), f); t.value = ''; return; }
    if(t.hasAttribute('data-ph-sel')){ ph[t.getAttribute('data-ph-sel')] = t.value; render(); }
  });
  var form = $('#ph-form'); if(form) form.addEventListener('submit', function(e){ e.preventDefault(); saveSet(); });
  /* any way the sheet closes without a save (Cancel, backdrop, Escape) drops the uploads made in it */
  var sheet = $('#photo-sheet');
  if(sheet && window.MutationObserver) new MutationObserver(function(){ if(sheet.hidden) abandon(); }).observe(sheet, {attributes:true, attributeFilter:['hidden']});
}
