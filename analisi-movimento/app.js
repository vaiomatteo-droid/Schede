{
'use strict';
const main = document.getElementById('main');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fin = v => typeof v === 'number' && isFinite(v);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const fmtDate = s => { if (!s) return ''; const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
const SHORT = { ok: 'OK', warn: 'Osserva', bad: 'Fuori', edge: 'Al limite' };
const ST_TXT = { ok: 'Nella norma', warn: 'Da osservare', bad: 'Fuori riferimento', edge: 'Al limite', info: '' };
const VIEW_TXT = { lat: 'Ripresa laterale', fro: 'Ripresa frontale' };
const SIDE_TXT = { r: 'destro', l: 'sinistro', '': 'nessuno' };

const S = { view: 'home', clients: [], sessions: [], refs: JSON.parse(JSON.stringify(MA.REF)), client: null, session: null, cmp: [], draft: null, newClient: false, editClient: false, selected: [] };

/* ---------------- Salvataggio ---------------- */
const Store = {
  db: null,
  open() { return new Promise((res, rej) => { const r = indexedDB.open('analisi-movimento', 1); r.onupgradeneeded = () => { const d = r.result; ['clients', 'sessions', 'settings'].forEach(n => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: 'id' }); }); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  all(n) { return new Promise((res, rej) => { const q = this.db.transaction(n).objectStore(n).getAll(); q.onsuccess = () => res(q.result || []); q.onerror = () => rej(q.error); }); },
  tx(n, fn) { return new Promise((res, rej) => { const t = this.db.transaction(n, 'readwrite'); fn(t.objectStore(n)); t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); },
  async init() {
    try {
      this.db = await this.open();
      S.clients = await this.all('clients'); S.sessions = await this.all('sessions');
      const st = (await this.all('settings')).find(x => x.id === 'settings');
      if (st) {
        if (st.refs) {
          // soglie aggiornate (bacino e tronco laterale): sostituisce i vecchi valori iniziali se non li avevi cambiati
          if (!st.refsV) { const old = { sqf_pelvis: [3, 6], sqf_trunk: [3, 6], luf_pelvis: [4, 7], luf_pelvis_asym: [3, 5] }; for (const k in old) { const r = st.refs[k]; if (r && r.ok === old[k][0] && r.warn === old[k][1]) delete st.refs[k]; } }
          for (const k in st.refs) if (S.refs[k]) Object.assign(S.refs[k], st.refs[k]);
        }
        S.lastBackup = st.lastBackup || null; S.prof = st.prof || '';
      }
    } catch (e) { console.warn('IndexedDB non disponibile', e); this.db = null; }
    try { if (navigator.storage && navigator.storage.persist) S.persisted = await navigator.storage.persist(); } catch (e) { }
  },
  put(kind, obj) { if (!this.db) return Promise.reject(new Error('archivio non disponibile')); return this.tx(kind === 's' ? 'sessions' : 'clients', st => st.put(obj)); },
  del(kind, id) { if (!this.db) return Promise.reject(new Error('archivio non disponibile')); return this.tx(kind === 's' ? 'sessions' : 'clients', st => st.delete(id)); },
  saveSettings() { if (!this.db) return Promise.resolve(); return this.tx('settings', st => st.put({ id: 'settings', refs: S.refs, refsV: 2, lastBackup: S.lastBackup || null, prof: S.prof || '' })); }
};
function toast(msg) { const t = document.createElement('div'); t.className = 'banner'; t.textContent = msg; t.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;z-index:9;max-width:600px;margin:auto'; document.body.appendChild(t); setTimeout(() => t.remove(), 4000); }
async function safe(fn, msg) { try { await fn(); } catch (e) { console.error(e); toast(msg || 'Salvataggio non riuscito, riprova.'); } }

/* ---------------- MediaPipe ---------------- */
let poseP = null, poseCx = 0;
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Impossibile caricare ' + src)); document.head.appendChild(s); }); }
// complessità 2 = modello Heavy (più preciso, più lento): per l'analisi dei video; 1 = Full: per il live
function getPose(cxty) {
  cxty = cxty || 1;
  if (poseP) {
    poseP = poseP.then(async p => { if (poseCx !== cxty) { p.setOptions({ modelComplexity: cxty }); poseCx = cxty; await p.initialize(); } return p; });
    poseP.catch(() => { poseP = null; });
    return poseP;
  }
  poseP = (async () => {
    const gl = document.createElement('canvas'); if (!(gl.getContext('webgl2') || gl.getContext('webgl'))) throw new Error('Questo browser non ha WebGL attivo, che serve al riconoscimento della postura. Prova con Chrome o Safari aggiornati, oppure dal browser del telefono.');
    await loadScript('mediapipe/pose.js');
    const p = new window.Pose({ locateFile: f => 'mediapipe/' + f });
    poseCx = cxty;
    p.setOptions({ modelComplexity: cxty, smoothLandmarks: true, enableSegmentation: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    await p.initialize();
    return p;
  })();
  poseP.catch(() => { poseP = null; });
  return poseP;
}
const seek = (v, t) => new Promise(res => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = t; });
async function readVideo(file, onProg, opt) {
  opt = opt || {};
  const heavy = opt.model === 'heavy';
  onProg(0, heavy ? 'Carico il modello di precisione (la prima volta scarica circa 27 MB)…' : 'Carico il modello di riconoscimento (solo la prima volta può richiedere qualche secondo)…');
  const pose = await getPose(heavy ? 2 : 1);
  pose.reset();
  const url = URL.createObjectURL(file);
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('Formato video non leggibile da questo browser.')); });
  const w = v.videoWidth, h = v.videoHeight, dur = Math.min(v.duration || 0, opt.maxDur || 60);
  if (!dur) throw new Error('Durata del video non valida.');
  const sc = Math.min(1, 720 / Math.max(w, h)), cv = document.createElement('canvas');
  cv.width = Math.round(w * sc); cv.height = Math.round(h * sc);
  const cx = cv.getContext('2d');
  let cur = null; pose.onResults(r => { cur = r.poseLandmarks || null; });
  const frames = [], fps = opt.fps || 15;
  const tiny = document.createElement('canvas'); tiny.width = 24; tiny.height = 24; const tx = tiny.getContext('2d', { willReadFrequently: true });
  let prevSig = null;
  for (let t = 0.01; t < dur; t += 1 / fps) {
    await seek(v, t);
    cx.drawImage(v, 0, 0, cv.width, cv.height);
    // impronta dell'immagine: se è identica alla precedente il video ha meno fotogrammi di quelli che leggiamo
    tx.drawImage(cv, 0, 0, 24, 24); const px = tx.getImageData(0, 0, 24, 24).data; let sig = 0; for (let i = 0; i < px.length; i += 4) sig = (sig * 31 + px[i] + px[i + 1] * 3 + px[i + 2] * 7) | 0;
    const dup = prevSig !== null && sig === prevSig; prevSig = sig;
    if (dup && frames.length) { frames.push({ t, lm: frames[frames.length - 1].lm, dup: true }); onProg(t / dur, 'Analizzo i fotogrammi…'); continue; }
    cur = null; await pose.send({ image: cv });
    frames.push({ t, lm: cur ? cur.map(p => ({ x: p.x * w, y: p.y * h, v: p.visibility == null ? 1 : p.visibility })) : null });
    onProg(t / dur, 'Analizzo i fotogrammi…');
  }
  return { frames, w, h, url, dur, fps };
}

/* ---------------- Disegno scheletro ---------------- */
// Solo dalle spalle ai piedi: braccia e testa non servono a nessuna misura e fanno solo rumore
// piede: solo la pianta (tallone-punta) nelle riprese laterali, niente piede in quelle frontali
const BONES = [[11, 12], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [29, 31], [30, 32]];
const FOOT = new Set([29, 30, 31, 32]);
const LEFT = new Set([11, 23, 25, 27, 29, 31]);
// mode: { only: 'l'|'r' } disegna un solo lato (riprese laterali: il lato lontano è stimato male); { faint: 'l'|'r' } lo attenua
function drawSkel(cx, lm, map, lw, mode) {
  mode = mode || {};
  const P = i => map(lm[i]), sideOf = i => LEFT.has(i) ? 'l' : 'r';
  cx.lineCap = 'round'; cx.lineWidth = lw;
  for (const [a, b] of BONES) {
    const cross = (a === 11 && b === 12) || (a === 23 && b === 24);
    if (mode.only && (cross || sideOf(a) !== mode.only)) continue;
    if (mode.noFoot && FOOT.has(a)) continue;
    cx.strokeStyle = mode.color || (cross ? '#ffffff' : LEFT.has(a) ? '#ff4f00' : '#4fc3f7');
    cx.globalAlpha = (mode.faint && !cross && sideOf(a) === mode.faint) || Math.min(lm[a].v, lm[b].v) < 0.4 ? 0.3 : 1;
    const p = P(a), q = P(b); cx.beginPath(); cx.moveTo(p.x, p.y); cx.lineTo(q.x, q.y); cx.stroke();
  }
  cx.globalAlpha = 1; cx.fillStyle = mode.color || '#fff';
  for (const i of [11, 12, 23, 24, 25, 26, 27, 28]) {
    if (mode.only && sideOf(i) !== mode.only) continue;
    cx.globalAlpha = mode.faint && sideOf(i) === mode.faint ? 0.3 : 1;
    const p = P(i); cx.beginPath(); cx.arc(p.x, p.y, lw * 0.9, 0, 7); cx.fill();
  }
  cx.globalAlpha = 1;
}
// quale lato mostrare: nelle riprese laterali di squat e sit-to-stand solo quello vicino alla camera,
// nella corsa quello lontano attenuato, nell'affondo entrambi (servono gamba avanti e gamba dietro)
function skelMode(test, k, side, lm) {
  if (k !== 'lat') return { noFoot: true };
  const near = side || (lm && ((lm[23].v + lm[25].v + lm[27].v) >= (lm[24].v + lm[26].v + lm[28].v) ? 'l' : 'r'));
  if (!near) return {};
  if (test === 'squat' || test === 'sts' || test === 'jump') return { only: near };
  if (test === 'run') return { faint: near === 'l' ? 'r' : 'l' };
  return {};
}
function thumbOf(lm, label) {
  const W = 280, H = 350, c = document.createElement('canvas'); c.width = W; c.height = H;
  const cx = c.getContext('2d'); cx.fillStyle = '#141517'; cx.fillRect(0, 0, W, H);
  const pts = [11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32].map(i => lm[i]);
  const x0 = Math.min(...pts.map(p => p.x)), x1 = Math.max(...pts.map(p => p.x)), y0 = Math.min(...pts.map(p => p.y)), y1 = Math.max(...pts.map(p => p.y));
  const s = Math.min((W - 50) / Math.max(1, x1 - x0), (H - 60) / Math.max(1, y1 - y0));
  const ox = (W - (x1 - x0) * s) / 2, oy = 30 + (H - 60 - (y1 - y0) * s) / 2;
  const map = p => ({ x: ox + (p.x - x0) * s, y: oy + (p.y - y0) * s });
  // linea del suolo
  cx.strokeStyle = '#3a3d42'; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(10, oy + (y1 - y0) * s + 8); cx.lineTo(W - 10, oy + (y1 - y0) * s + 8); cx.stroke();
  drawSkel(cx, lm, map, 4);
  if (label) { cx.fillStyle = '#ececee'; cx.font = '500 14px Geist, sans-serif'; cx.fillText(label, 12, 20); }
  cx.fillStyle = '#9ba0a8'; cx.font = '12px Geist, sans-serif'; cx.fillText('arancio = sinistro · azzurro = destro', 12, H - 10);
  return c.toDataURL('image/jpeg', 0.8);
}


/* ---------------- Annotazioni: angoli e linee sul corpo ---------------- */
const COL = { ok: '#3fbf7a', warn: '#f0b429', bad: '#ff6a4d', edge: '#c8ccd2', info: '#ffffff' };
function rrect(cx, x, y, w, h, r) { cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r); cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath(); }
function tagAt(cx, x, y, txt, col, sc) {
  const fs = Math.round(15 * sc); cx.font = `600 ${fs}px Geist, system-ui, sans-serif`;
  const w = cx.measureText(txt).width + 12 * sc, h = fs + 9 * sc;
  x = Math.max(w / 2 + 2, Math.min(cx.canvas.width - w / 2 - 2, x)); y = Math.max(h / 2 + 2, Math.min(cx.canvas.height - h / 2 - 2, y));
  cx.fillStyle = 'rgba(13,14,16,.85)'; rrect(cx, x - w / 2, y - h / 2, w, h, 6 * sc); cx.fill();
  cx.fillStyle = col; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(txt, x, y + 1 * sc); cx.textAlign = 'start'; cx.textBaseline = 'alphabetic';
}
function dashed(cx, a, b, col, sc) { cx.save(); cx.setLineDash([6 * sc, 5 * sc]); cx.strokeStyle = col; cx.lineWidth = 2 * sc; cx.beginPath(); cx.moveTo(a.x, a.y); cx.lineTo(b.x, b.y); cx.stroke(); cx.restore(); }
// arco nell'angolo a-b-c (vertice b); etichetta dal lato opposto all'angolo, così non copre gli arti
function arcAt(cx, A, B, C, txt, col, sc) {
  const a1 = Math.atan2(A.y - B.y, A.x - B.x), a2 = Math.atan2(C.y - B.y, C.x - B.x);
  let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  const r = 30 * sc;
  cx.beginPath(); cx.moveTo(B.x, B.y); cx.arc(B.x, B.y, r, a1, a1 + d, d < 0); cx.closePath(); cx.fillStyle = col + '4d'; cx.fill();
  cx.beginPath(); cx.arc(B.x, B.y, r, a1, a1 + d, d < 0); cx.strokeStyle = col; cx.lineWidth = 3 * sc; cx.stroke();
  const m = a1 + d / 2 + Math.PI, lr = r + 26 * sc;
  tagAt(cx, B.x + Math.cos(m) * lr, B.y + Math.sin(m) * lr, txt, col, sc);
}
const stCol = (key, v, mdc) => COL[MA.evaluate({ k: key, v, mdc: mdc == null ? 5 : mdc }, S.refs, {}).st] || COL.info;
function annotate(cx, lm, map, test, k, side, sc, trail, base) {
  if (test === 'jump') return;
  const P = i => map(lm[i]), mid2 = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const flex = (s) => { const Q = MA.SIDE[s]; return 180 - MA.ang3(lm[Q.h], lm[Q.k], lm[Q.a]); };
  const near = side || ((lm[23].v + lm[25].v + lm[27].v) >= (lm[24].v + lm[26].v + lm[28].v) ? 'l' : 'r');
  const Q = MA.SIDE[near];
  const trunkArc = (key, hipP, shP, val) => { const up = { x: hipP.x, y: hipP.y - Math.hypot(shP.x - hipP.x, shP.y - hipP.y) }; dashed(cx, hipP, up, 'rgba(255,255,255,.7)', sc); arcAt(cx, up, hipP, shP, 'busto ' + Math.round(val) + '°', key ? stCol(key, val) : COL.info, sc); };
  if (k === 'lat' && test !== 'run') {
    if (test === 'lunge') {
      ['l', 'r'].forEach(s => { const R = MA.SIDE[s], f = flex(s); if (f > 25) arcAt(cx, P(R.h), P(R.k), P(R.a), Math.round(f) + '°', stCol('lul_knee', f), sc); });
      const h = mid2(P(23), P(24)), sh = mid2(P(11), P(12));
      trunkArc('lul_trunk', h, sh, MA.vert(mid2(lm[23], lm[24]), mid2(lm[11], lm[12])));
    } else {
      const kf = flex(near), hf = 180 - MA.ang3(lm[Q.s], lm[Q.h], lm[Q.k]), tr = MA.vert(lm[Q.h], lm[Q.s]);
      arcAt(cx, P(Q.h), P(Q.k), P(Q.a), 'ginocchio ' + Math.round(kf) + '°', test === 'squat' ? stCol('sq_knee', kf) : COL.info, sc);
      if (test === 'squat') arcAt(cx, P(Q.s), P(Q.h), P(Q.k), 'anca ' + Math.round(hf) + '°', stCol('sq_hip', hf), sc);
      else trunkArc('sts_trunk', P(Q.h), P(Q.s), tr);
      if (test === 'squat') { const up = { x: P(Q.h).x, y: P(Q.h).y - Math.hypot(P(Q.s).x - P(Q.h).x, P(Q.s).y - P(Q.h).y) }; dashed(cx, P(Q.h), up, 'rgba(255,255,255,.7)', sc); tagAt(cx, up.x, up.y - 14 * sc, 'busto ' + Math.round(tr) + '°', stCol('sq_trunk', tr), sc); }
    }
  } else if (k === 'lat' && test === 'run') {
    const A = P(Q.a), K = P(Q.k), dir = Math.sign(lm[Q.f].x - lm[Q.he].x) || 1;
    const tib = Math.atan2((lm[Q.a].x - lm[Q.k].x) * dir, lm[Q.a].y - lm[Q.k].y) * 180 / Math.PI;
    dashed(cx, K, { x: K.x, y: A.y }, 'rgba(255,255,255,.7)', sc);
    tagAt(cx, A.x + dir * 46 * sc, A.y - 10 * sc, 'tibia ' + Math.round(tib) + '°', stCol('run_tib', tib, 4), sc);
    const kf = flex(near); arcAt(cx, P(Q.h), K, A, 'ginocchio ' + Math.round(kf) + '°', COL.info, sc);
  } else if (k === 'fro') {
    // linea anca-caviglia: quanto il ginocchio se ne allontana è il valgo
    if (trail) [['l', 25], ['r', 26]].forEach(([s, ki]) => { const pts = trail.map(m => m && map(m[ki])).filter(Boolean); if (pts.length > 2) { cx.save(); cx.strokeStyle = 'rgba(255,255,255,.9)'; cx.lineWidth = 2.5 * sc; cx.setLineDash([2 * sc, 4 * sc]); cx.beginPath(); pts.forEach((p, i) => i ? cx.lineTo(p.x, p.y) : cx.moveTo(p.x, p.y)); cx.stroke(); cx.restore(); } });
    ['r', 'l'].forEach(s => {
      const R = MA.SIDE[s], raw = MA.valgus(lm, s); if (!fin(raw)) return;
      // con l'allineamento di partenza mostra l'aumento (come le misure), altrimenti il valore assoluto
      const b0 = base && fin(base[s]) ? base[s] : null, vg = b0 == null ? raw : raw - b0;
      const key = test === 'squat' ? (s === 'r' ? 'sqf_dvr' : 'sqf_dvl') : test === 'lsd' ? 'lsd_dvalg' : 'luf_dvalg';
      dashed(cx, P(R.h), P(R.a), 'rgba(255,255,255,.55)', sc);
      const K = P(R.k), out = (P(R.h).x + P(R.a).x) / 2 < (P(23).x + P(24).x) / 2 ? -1 : 1;
      const txt = (s === 'r' ? 'dx ' : 'sx ') + (b0 == null ? '' : vg >= 0 ? '+' : '') + Math.round(vg) + '°';
      tagAt(cx, K.x + out * 52 * sc, K.y, txt, stCol(key, vg), sc);
    });
    if (test === 'lsd') return;
    const ar = lm[27].v > 0.5 && lm[28].v > 0.5 ? MA.lineAng(lm[27], lm[28]) : 0, roll = test === 'squat' && Math.abs(ar) <= 6 ? ar : 0;
    const pv = Math.abs(MA.lineAng(lm[23], lm[24]) - roll), H = mid2(P(23), P(24));
    tagAt(cx, H.x, H.y - 30 * sc, 'bacino ' + Math.round(pv) + '°', stCol(test === 'squat' ? 'sqf_pelvis' : 'luf_pelvis', pv, 3), sc);
  }
}
function bodyBox(lm, W, H) {
  const pts = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32].map(i => lm[i]);
  let x0 = Math.min(...pts.map(p => p.x)), x1 = Math.max(...pts.map(p => p.x)), y0 = Math.min(...pts.map(p => p.y)), y1 = Math.max(...pts.map(p => p.y));
  const pad = 0.14 * (y1 - y0); x0 -= pad * 1.6; x1 += pad * 1.6; y0 -= pad * 2.2; y1 += pad * 0.7;
  let w = x1 - x0, h = y1 - y0; const ar = 0.8;
  if (w / h > ar) { const nh = w / ar; y0 -= (nh - h) / 2; h = nh; } else { const nw = h * ar; x0 -= (nw - w) / 2; w = nw; }
  return { x: x0, y: y0, w, h };
}
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
// fotogramma chiave: foto reale ritagliata sul corpo, con scheletro, angoli e (frontale) traccia del ginocchio
async function keyImage(raw, idx, test, k, side, label, rep, base) {
  const f = raw.frames[idx]; if (!f || !f.lm) return '';
  const OW = 480, OH = 600, c = document.createElement('canvas'); c.width = OW; c.height = OH; const cx = c.getContext('2d');
  cx.fillStyle = '#141517'; cx.fillRect(0, 0, OW, OH);
  const b = bodyBox(f.lm, raw.w, raw.h), s = OW / b.w, map = p => ({ x: (p.x - b.x) * s, y: (p.y - b.y) * s });
  try {
    if (raw.url) {
      const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = raw.url;
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; setTimeout(rej, 8000); });
      await seek(v, f.t); cx.drawImage(v, b.x, b.y, b.w, b.h, 0, 0, OW, OH);
    } else if (raw.imgs && raw.imgs.length) {
      const nearI = raw.imgs.reduce((a, x) => Math.abs(x.t - f.t) < Math.abs(a.t - f.t) ? x : a);
      const im = await loadImg(nearI.src), q = im.width / raw.w;
      cx.drawImage(im, b.x * q, b.y * q, b.w * q, b.h * q, 0, 0, OW, OH);
    }
    cx.fillStyle = 'rgba(0,0,0,.28)'; cx.fillRect(0, 0, OW, OH);
  } catch (e) { console.warn('foto non disponibile', e); }
  const sc = 1.15;
  const trail = k === 'fro' && rep ? raw.frames.slice(rep.start, rep.end + 1).map(x => x.lm) : null;
  drawSkel(cx, f.lm, map, 4.5, skelMode(test, k, side, f.lm));
  annotate(cx, f.lm, map, test, k, side, sc, trail, base);
  cx.font = `500 ${Math.round(15 * sc)}px Geist, system-ui, sans-serif`;
  const w = cx.measureText(label).width + 16; cx.fillStyle = 'rgba(13,14,16,.85)'; rrect(cx, 10, 10, w, 28, 6); cx.fill();
  cx.fillStyle = '#ececee'; cx.fillText(label, 18, 30);
  return c.toDataURL('image/jpeg', 0.82);
}


/* ---------------- Traccia dello scheletro (per il confronto animato) ---------------- */
const TP = [11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
function makeTrack(raw, res) {
  const fps = raw.fps || 15, step = Math.max(1, Math.round(fps / 20)), n = raw.frames.length;
  let s0, s1;
  const rep = (res.reps || []).find(r => fin(r.start) && fin(r.end) && r.start <= res.key && r.end >= res.key && r.end > r.start);
  if (rep) { s0 = rep.start; s1 = rep.end; }
  else if (res.strideFrames) { s0 = res.key; s1 = res.key + Math.round(res.strideFrames); }
  else { const w = Math.round(fps * 0.5); s0 = res.key - w; s1 = res.key + w; }
  s0 = Math.max(0, s0); s1 = Math.min(n - 1, s1);
  const pts = [];
  for (let i = s0; i <= s1; i += step) { const lm = raw.frames[i].lm; pts.push(lm ? TP.flatMap(j => [Math.round(lm[j].x), Math.round(lm[j].y), Math.round(lm[j].v * 9)]) : null); }
  return { w: raw.w, h: raw.h, pts, k: Math.round((res.key - s0) / step) };
}
function trackLm(tr, i) {
  const p = tr.pts[Math.max(0, Math.min(tr.pts.length - 1, i))]; if (!p) return null;
  const lm = []; TP.forEach((j, n) => { lm[j] = { x: p[n * 3], y: p[n * 3 + 1], v: p[n * 3 + 2] / 9 }; }); return lm;
}

/* ---------------- Sequenza di pose (kinogramma) ---------------- */
function kinoFrames(test, res, raw) {
  const n = raw.frames.length, ok = i => fin(i) && i >= 0 && i < n && raw.frames[i].lm;
  let idx, labels;
  if (test === 'jump' && res.events) { const e = res.events; idx = [e.start, e.low, e.take, e.apex, e.land]; labels = ['partenza', 'contromovimento', 'stacco', 'volo', 'atterraggio']; }
  else if (test === 'run' && res.strideFrames) { const sf = res.strideFrames; idx = [0, 1, 2, 3, 4].map(i => Math.round(res.key + i * sf / 5)); labels = ['appoggio', '20% del passo', '40%', '60%', '80%']; }
  else {
    const r = (res.reps || []).find(x => fin(x.start) && x.start <= res.key && x.end >= res.key); if (!r) return null;
    const p = fin(r.peak) ? r.peak : res.key;
    idx = [r.start, Math.round((r.start + p) / 2), p, Math.round((p + r.end) / 2), r.end]; labels = ['partenza', 'discesa', 'punto più basso', 'risalita', 'fine'];
  }
  const keep = idx.map((i, j) => ok(i) ? j : -1).filter(j => j >= 0);
  if (keep.length < 3) return null;
  return { idx: keep.map(j => idx[j]), labels: keep.map(j => labels[j]) };
}
async function kinoImage(raw, idxs, labels, test, k, side) {
  const N = idxs.length, PW = 240, PH = 300, c = document.createElement('canvas'); c.width = PW * N; c.height = PH;
  const cx = c.getContext('2d'); cx.fillStyle = '#141517'; cx.fillRect(0, 0, c.width, c.height);
  // stesso riquadro per tutte le pose: si vede anche lo spostamento del corpo (es. nel salto)
  const bs = idxs.map(i => bodyBox(raw.frames[i].lm, raw.w, raw.h));
  let x0 = Math.min(...bs.map(b => b.x)), y0 = Math.min(...bs.map(b => b.y)), x1 = Math.max(...bs.map(b => b.x + b.w)), y1 = Math.max(...bs.map(b => b.y + b.h));
  let w = x1 - x0, h = y1 - y0; if (w / h > 0.8) { const nh = w / 0.8; y0 -= (nh - h) / 2; h = nh; } else { const nw = h * 0.8; x0 -= (nw - w) / 2; w = nw; }
  const s = PW / w;
  let v = null;
  if (raw.url) { v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = raw.url; await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; setTimeout(rej, 8000); }).catch(() => { v = null; }); }
  for (let n = 0; n < N; n++) {
    const f = raw.frames[idxs[n]], ox = n * PW;
    cx.save(); cx.beginPath(); cx.rect(ox, 0, PW, PH); cx.clip();
    try {
      if (v) { await seek(v, f.t); cx.drawImage(v, x0, y0, w, h, ox, 0, PW, PH); }
      else if (raw.imgs && raw.imgs.length) { const ni = raw.imgs.reduce((a, x) => Math.abs(x.t - f.t) < Math.abs(a.t - f.t) ? x : a); const im = await loadImg(ni.src), q = im.width / raw.w; cx.drawImage(im, x0 * q, y0 * q, w * q, h * q, ox, 0, PW, PH); }
      cx.fillStyle = 'rgba(0,0,0,.3)'; cx.fillRect(ox, 0, PW, PH);
    } catch (e) { }
    drawSkel(cx, f.lm, p => ({ x: ox + (p.x - x0) * s, y: (p.y - y0) * s }), 3.5, skelMode(test, k, side, f.lm));
    cx.restore();
    cx.fillStyle = 'rgba(13,14,16,.85)'; cx.fillRect(ox, PH - 30, PW, 30);
    cx.fillStyle = '#ececee'; cx.font = '500 15px Geist, system-ui, sans-serif'; cx.textAlign = 'center'; cx.fillText(labels[n], ox + PW / 2, PH - 10); cx.textAlign = 'start';
    if (n) { cx.fillStyle = '#0d0e10'; cx.fillRect(ox - 1, 0, 2, PH); }
  }
  return c.toDataURL('image/jpeg', 0.8);
}

/* ---------------- Confronto animato prima/dopo ---------------- */
function cmpAnimHtml(a, b) {
  const ks = ['lat', 'fro'].filter(k => a.views[k] && a.views[k].track && b.views[k] && b.views[k].track);
  if (!ks.length) return (a.views.lat || a.views.fro) ? '<p class="mute">Il confronto animato è disponibile per le sessioni analizzate da oggi in poi.</p>' : '';
  S.cmpMode = S.cmpMode || 'over';
  return ks.map(k => `<div class="card"><div class="bar" style="margin:0 0 10px"><h3 style="font-size:18px;margin-right:auto">${VIEW_TXT[k]} · movimento a confronto</h3>
    <button data-act="cmpmode" data-m="over"${S.cmpMode === 'over' ? ' class="pri"' : ''}>Sovrapposti</button><button data-act="cmpmode" data-m="side"${S.cmpMode === 'side' ? ' class="pri"' : ''}>Affiancati</button></div>
    <canvas class="cmpanim" data-k="${k}" style="width:100%;aspect-ratio:${S.cmpMode === 'side' ? '1.4' : '0.9'};display:block;background:#141517;border-radius:12px"></canvas>
    <p class="mute" style="margin:8px 0 0"><span style="color:#9ba0a8">■</span> ${fmtDate(a.date)} &nbsp; <span style="color:#ff4f00">■</span> ${fmtDate(b.date)} · stessa fase del movimento, ${S.cmpMode === 'over' ? 'allineati sui piedi e alla stessa scala' : 'ognuno alla sua scala'}</p></div>`).join('');
}
let cmpRaf = 0;
function mountCompare() {
  cancelAnimationFrame(cmpRaf);
  const cvs = [...document.querySelectorAll('canvas.cmpanim')]; if (!cvs.length) return;
  const [a, b] = S.cmp.map(id => S.sessions.find(s => s.id === id)).sort((x, y) => x.date.localeCompare(y.date));
  const test = a.test, t0 = performance.now(), PER = 2600;
  const ref = (tr) => { // bacino e lunghezza della gamba nel primo fotogramma: riferimento per allineare
    // ancorati alle caviglie: i piedi restano sul pavimento e si vede come si muove il resto del corpo
    const lm = trackLm(tr, 0) || trackLm(tr, tr.k); const hm = { x: (lm[27].x + lm[28].x) / 2, y: (lm[27].y + lm[28].y) / 2 };
    const L = (Math.hypot(lm[23].x - lm[27].x, lm[23].y - lm[27].y) + Math.hypot(lm[24].x - lm[28].x, lm[24].y - lm[28].y)) / 2 || 1;
    const S2 = (lm[23].v + lm[25].v + lm[27].v) >= (lm[24].v + lm[26].v + lm[28].v) ? MA.SIDE.l : MA.SIDE.r;
    return { hm, L, face: Math.sign(lm[S2.f].x - lm[S2.he].x) || 1 };
  };
  const frame = now => {
    if (!cvs[0].isConnected) return;
    const ph = ((now - t0) % PER) / PER, p = ph < 0.85 ? ph / 0.85 : 1; // breve pausa a fine movimento
    cvs.forEach(c => {
      const k = c.dataset.k, ta = a.views[k].track, tb = b.views[k].track, dpr = devicePixelRatio || 1;
      const W = Math.round(c.clientWidth * dpr), H = Math.round(c.clientHeight * dpr); if (c.width !== W) { c.width = W; c.height = H; }
      const cx = c.getContext('2d'); cx.clearRect(0, 0, W, H);
      const ra = ref(ta), rb = ref(tb), side = S.cmpMode === 'side';
      [[ta, ra, '#9ba0a8', a], [tb, rb, '#ff4f00', b]].forEach(([tr, r, col, ss], n) => {
        const lm = trackLm(tr, Math.round(p * (tr.pts.length - 1))); if (!lm) return;
        const mirror = k === 'lat' && r.face !== ra.face ? -1 : 1;
        const cxo = side ? (n ? W * 0.75 : W * 0.25) : W / 2, sc = (side ? H * 0.42 : H * 0.42) / r.L;
        const map = q => ({ x: cxo + (q.x - r.hm.x) * sc * mirror, y: H * 0.84 + (q.y - r.hm.y) * sc });
        cx.globalAlpha = n || side ? 1 : 0.8;
        drawSkel(cx, lm, map, 5 * dpr, Object.assign(skelMode(test, k, ss.views[k].side, lm), { color: col }));
        cx.globalAlpha = 1;
        if (side) { cx.fillStyle = col; cx.font = `500 ${14 * dpr}px Geist, system-ui, sans-serif`; cx.textAlign = 'center'; cx.fillText(fmtDate(ss.date), cxo, 22 * dpr); cx.textAlign = 'start'; }
      });
      const gy = H * 0.84 + H * 0.42 * 0.09; cx.strokeStyle = '#3a3d42'; cx.lineWidth = dpr; cx.beginPath(); cx.moveTo(10, gy); cx.lineTo(W - 10, gy); cx.stroke();
    });
    cmpRaf = requestAnimationFrame(frame);
  };
  cmpRaf = requestAnimationFrame(frame);
}

/* ---------------- Viste ---------------- */
function nav(v) { S.view = v; window.scrollTo(0, 0); render(); }
function ctxFor(sess) { const c = S.clients.find(x => x.id === sess.clientId) || {}; const y = parseInt((sess.date || '').slice(0, 4), 10); return { age: c.birth ? y - c.birth : NaN, sex: c.sex || '', side: c.side || '' }; }
const val = (m, v) => { v = v == null ? m.v : v; if (!fin(v)) return '—'; const d = m.dec != null ? m.dec : (m.u === 's' ? 1 : 0); if (Math.abs(v) < 0.5 * 10 ** -d) v = 0; return v.toFixed(d) + (m.u ? (m.u === '°' ? '°' : ' ' + m.u) : ''); };
const num = (m, v) => fin(v) ? v.toFixed(m.dec != null ? m.dec : (m.u === 's' ? 1 : 0)) : '—';
function stTag(st, txt) { return `<span class="st ${st}">${esc(txt != null ? txt : ST_TXT[st])}</span>`; }

function render() {
  document.querySelectorAll('header nav button').forEach(b => b.toggleAttribute('aria-current', b.dataset.v === S.view || (S.view !== 'refs' && S.view !== 'guide' && b.dataset.v === 'home')));
  let banner = '';
  if (!Store.db) banner = '<div class="banner">Archivio del browser non disponibile: i dati non verranno salvati. Apri l\'app in Chrome, non in una finestra in incognito.</div>';
  else if (S.view === 'home' || S.view === 'client') {
    const newer = S.sessions.filter(x => !S.lastBackup || x.created > S.lastBackup).length;
    const days = S.lastBackup ? Math.floor((Date.now() - new Date(S.lastBackup)) / 864e5) : null;
    if (newer && (days == null || days >= 7)) banner = `<div class="banner bk"><span>I dati sono solo su questo telefono. ${days == null ? 'Non hai ancora fatto un backup' : 'Ultimo backup ' + days + ' giorni fa'}: ${newer} sessioni non salvate altrove.</span><button data-act="dlbk">Scarica backup</button></div>`;
  }
  if (S.view === 'live') { main.innerHTML = vLive(); return; }
  const v = { home: vHome, client: vClient, test: vTest, session: vSession, compare: vCompare, refs: vRefs, guide: vGuide }[S.view] || vHome;
  main.innerHTML = banner + v();
  if (S.view === 'test' && S.draft && S.draft.result) mountPlayers();
  if (S.view === 'compare') mountCompare();
}

function vHome() {
  const list = S.clients.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => {
    const n = S.sessions.filter(s => s.clientId === c.id);
    const last = n.map(s => s.date).sort().pop();
    return `<button class="cl" data-act="open" data-id="${esc(c.id)}"><strong>${esc(c.name)}</strong><span>${n.length} sessioni${last ? ' · ultima ' + fmtDate(last) : ''}${c.note ? ' · ' + esc(c.note) : ''}</span></button>`;
  }).join('');
  return `<div class="bar"><h1>Clienti</h1><button class="acc" data-act="newc">Nuovo cliente</button></div>
  ${S.newClient ? clientForm({}) : ''}
  ${list ? `<div class="grid">${list}</div>` : `<div class="card"><p>Nessun cliente ancora. Crea il primo con <b>Nuovo cliente</b>: per la privacy puoi usare un codice o le iniziali al posto del nome.</p></div>`}`;
}
function clientForm(c) {
  return `<form class="card form" id="cform">
  <div class="wide"><label for="f-name">Nome o codice</label><input id="f-name" required value="${esc(c.name || '')}" placeholder="es. M.R. oppure Cliente 07"></div>
  <div><label for="f-birth">Anno di nascita</label><input id="f-birth" type="number" inputmode="numeric" min="1920" max="2025" value="${esc(c.birth || '')}"></div>
  <div><label for="f-height">Altezza (cm)</label><input id="f-height" type="number" inputmode="numeric" min="100" max="220" value="${esc(c.height || '')}"></div>
  <div><label for="f-sex">Sesso</label><select id="f-sex"><option value="">—</option><option value="F"${c.sex === 'F' ? ' selected' : ''}>Femmina</option><option value="M"${c.sex === 'M' ? ' selected' : ''}>Maschio</option></select></div>
  <div><label for="f-side">Lato interessato (intervento/infortunio)</label><select id="f-side"><option value="">Nessuno</option><option value="r"${c.side === 'r' ? ' selected' : ''}>Destro</option><option value="l"${c.side === 'l' ? ' selected' : ''}>Sinistro</option></select></div>
  <div class="wide"><label for="f-note">Note</label><input id="f-note" value="${esc(c.note || '')}" placeholder="es. LCA dx operato 12/2025"></div>
  <div class="wide bar" style="margin:0"><button class="pri" type="submit">Salva</button><button type="button" data-act="cancelc">Annulla</button></div></form>`;
}
function vClient() {
  const c = S.clients.find(x => x.id === S.client); if (!c) return vHome();
  const age = c.birth ? new Date().getFullYear() - c.birth : null;
  const ss = S.sessions.filter(s => s.clientId === c.id).sort((a, b) => (b.date + b.created).localeCompare(a.date + a.created));
  const rows = ss.map(s => {
    const flags = allMetrics(s).filter(m => ['warn', 'bad'].includes(MA.evaluate(m, S.refs, ctxFor(s)).st)).length;
    return `<tr><td><input type="checkbox" class="sel" data-act="pick" data-id="${esc(s.id)}" aria-label="Seleziona per confronto"${S.selected.includes(s.id) ? ' checked' : ''}></td><td class="n">${fmtDate(s.date)}</td><td>${esc(MA.TESTS[s.test].name)}${s.protocol === '30s' ? ' (30 s)' : ''}${s.speed ? ' · ' + esc(s.speed) + ' km/h' : ''}</td><td>${flags ? stTag('warn', flags + ' da osservare') : stTag('ok', 'Tutto nei riferimenti')}</td><td><button data-act="opens" data-id="${esc(s.id)}">Apri</button></td></tr>`;
  }).join('');
  const sel = S.selected.map(id => S.sessions.find(s => s.id === id)).filter(Boolean);
  const canCmp = sel.length === 2 && sel[0].test === sel[1].test;
  return `<div class="bar"><h1>${esc(c.name)}</h1><button data-act="editc">Modifica</button></div>
  ${S.editClient ? clientForm(c) : `<p class="mute">${age ? age + ' anni · ' : ''}${c.sex === 'F' ? 'Femmina · ' : c.sex === 'M' ? 'Maschio · ' : ''}Lato interessato: ${SIDE_TXT[c.side || '']}${c.note ? ' · ' + esc(c.note) : ''}</p>`}
  <h2 style="font-size:20px;margin:18px 0 10px">Nuovo test</h2>
  <div class="tests">${Object.entries(MA.TESTS).filter(([, T]) => !T.hidden).map(([id, T]) => `<button data-act="newt" data-t="${id}">${esc(T.name)}<small>${esc(T.sub)}</small></button>`).join('')}</div>
  <div class="bar" style="margin:26px 0 8px"><h2 style="font-size:20px;margin-right:auto">Sessioni</h2><button class="pri" data-act="cmp" ${canCmp ? '' : 'disabled'}>Confronta le 2 selezionate</button></div>
  ${rows ? `<p class="mute">Seleziona due sessioni dello stesso test per vedere le differenze nel tempo.</p><div class="card" style="padding:4px 12px"><table class="stack"><thead><tr><th>Scegli</th><th>Data</th><th>Test</th><th>Esito</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="mute">Ancora nessuna sessione: la prima farà da valutazione iniziale.</p>'}
  <p style="margin-top:30px"><button data-act="delc">Elimina cliente e sessioni</button></p>`;
}
const allMetrics = s => Object.values(s.views || {}).flatMap(v => v.metrics || []);

const TIPS = {
  squat: { lat: 'Telefono di lato, perpendicolare, all\'altezza dell\'anca, a 3–4 m. Corpo intero e piedi visibili. 3–5 squat a ritmo normale.', fro: 'Telefono di fronte, all\'altezza dell\'anca, a 3–4 m. Ginocchia e caviglie ben visibili. 3–5 squat.' },
  sts: { lat: 'Sedia senza braccioli (circa 43–45 cm) ripresa di lato. Il video inizia con la persona seduta, braccia incrociate al petto.' },
  run: { lat: 'Tapis roulant ripreso di lato, telefono perpendicolare all\'altezza dell\'anca, piedi sempre visibili. Inizia a filmare dopo 1–2 minuti a velocità costante; 8–12 secondi di corsa. Per la corsa registra con l\'app Fotocamera a 60 fotogrammi al secondo o in slow motion e carica dalla galleria: «Registra video» usa le impostazioni base, spesso 30.' },
  lsd: { fro: 'Gradino di circa 15–20 cm (sempre lo stesso) ripreso di fronte, telefono all\'altezza dell\'anca. In piedi su una gamba sul bordo del gradino, mani sui fianchi: scendi lentamente finché il tallone dell\'altra gamba sfiora il pavimento a lato del gradino, poi risali. 5 discese su una gamba, poi 5 sull\'altra, nello stesso video.' },
  jump: { lat: 'Di lato, perpendicolare, piedi sempre visibili. Mani sui fianchi, 3 salti al massimo con una pausa tra l\'uno e l\'altro. Atterra con le gambe distese come allo stacco, poi ammortizza. Registra con l\'app Fotocamera a 60 fps o in slow motion e carica dalla galleria.' },
  lunge: { fro: 'Di fronte, telefono all\'altezza dell\'anca. Affondi alternati: almeno 3 con la destra avanti e 3 con la sinistra.', lat: 'Di lato, perpendicolare. Stessi affondi alternati. La gamba lontana dalla camera sarà meno precisa.' }
};
function vTest() {
  const d = S.draft, T = MA.TESTS[d.test], c = S.clients.find(x => x.id === d.clientId);
  const slots = T.views.map(([k, lab]) => `<div class="slot"><div><strong style="font-weight:500">${lab}</strong><div class="mute">${esc(TIPS[d.test][k])}</div>
    <div class="mute" id="st-${k}">${d.liveRaw && d.liveRaw[k] ? 'Registrazione live pronta (' + d.liveRaw[k].frames.length + ' fotogrammi)' : d.files[k] ? 'Video pronto: ' + esc(d.files[k].name) : 'Nessun video'}</div></div>
    <div class="btns">${T.fps ? '' : `<button class="acc" data-act="live" data-k="${k}">Live</button>`}<label><input type="file" accept="video/*" capture="environment" data-act="file" data-rec="1" data-k="${k}" hidden><span class="lbtn">${d.files[k] && !(d.liveRaw && d.liveRaw[k]) ? 'Registra di nuovo' : 'Registra video'}</span></label>
    <label><input type="file" accept="video/*" data-act="file" data-k="${k}" hidden><span class="lbtn">Dalla galleria</span></label></div></div>`).join('');
  const proto = d.test === 'sts' ? `<div style="margin-top:12px"><label for="f-proto">Protocollo</label><select id="f-proto" data-act="proto"><option value="5x"${d.protocol === '5x' ? ' selected' : ''}>5 alzate il più veloce possibile</option><option value="30s"${d.protocol === '30s' ? ' selected' : ''}>Più alzate possibili in 30 secondi</option></select></div>` : '';
  const slowSel = `<div><label for="f-slow">Il video è</label><select id="f-slow" data-act="slow"><option value="1"${d.slow == 1 ? ' selected' : ''}>A velocità normale</option><option value="4"${d.slow == 4 ? ' selected' : ''}>Rallentato 4× (slow motion)</option><option value="8"${d.slow == 8 ? ' selected' : ''}>Rallentato 8× (slow motion)</option></select></div>`;
  const runOpt = d.test === 'run' ? `<div class="form" style="margin-top:12px"><div><label for="f-speed">Velocità tapis (km/h)</label><input id="f-speed" type="number" step="0.1" inputmode="decimal" data-act="speed" value="${esc(d.speed || '')}"></div><div><label for="f-inc">Pendenza (%)</label><input id="f-inc" type="number" step="0.5" inputmode="decimal" data-act="incline" value="${esc(d.incline || 0)}"></div>${slowSel}</div>`
    : d.test === 'jump' ? `<div class="form" style="margin-top:12px">${slowSel}</div>` : '';
  const cloth = `<div style="margin-top:12px;max-width:420px"><label for="f-cloth">Abbigliamento</label><select id="f-cloth" data-act="cloth"><option value="aderente"${d.clothing !== 'largo' ? ' selected' : ''}>Aderente (leggings, pantaloni attillati)</option><option value="largo"${d.clothing === 'largo' ? ' selected' : ''}>Non aderente (pantaloncini, tuta larga)</option></select></div>`;
  const any = Object.keys(d.files).length > 0;
  return `<div class="bar"><h1>${T.name}</h1><button data-act="back">Indietro</button></div>
  <p class="mute">${esc(c.name)} · basta una sola ripresa, ma con entrambe l'analisi è più completa.</p>
  <div class="card"><div style="max-width:220px"><label for="f-date">Data del test</label><input id="f-date" type="date" value="${esc(d.date)}" data-act="date"></div>${proto}${runOpt}${cloth}${slots}
  <div class="bar" style="margin:14px 0 0"><button class="acc" data-act="run" ${any && !d.busy ? '' : 'disabled'}>${d.result ? 'Rianalizza' : 'Analizza'}</button><span class="mute">Il video resta sul tuo telefono: viene analizzato qui e non viene salvato. I video fatti con «Registra video» di solito non finiscono in galleria.</span></div>
  ${d.hint ? `<p style="margin:12px 0 0;color:var(--acc);font-weight:500">${esc(d.hint)}</p>` : ''}
  <div id="prog" ${d.busy ? '' : 'hidden'}><div class="prog"><i id="progbar"></i></div><div class="mute" id="progtxt"></div></div></div>
  ${d.error ? `<div class="card" style="border-color:var(--bad)"><b>Analisi non riuscita.</b> ${esc(d.error)}</div>` : ''}
  ${d.result ? resultsHtml(d.result, true) + `<div class="card"><label for="f-snote">Nota per questa sessione</label><input id="f-snote" placeholder="es. 3 mesi post-intervento, dolore 2/10"><div class="bar" style="margin:12px 0 0"><button class="pri" data-act="save">Salva sessione</button></div></div>` : ''}`;
}
function resultsHtml(sess, fresh) {
  const ctx = ctxFor(sess);
  const flags = [], edges = [];
  for (const [k, v] of Object.entries(sess.views)) for (const m of v.metrics) {
    const e = MA.evaluate(m, S.refs, ctx);
    if (e.st === 'warn' || e.st === 'bad') flags.push({ m, e, k });
    else if (e.st === 'edge') edges.push({ m, e, k });
  }
  flags.sort((a, b) => (b.e.st === 'bad') - (a.e.st === 'bad') || (b.m.asym ? 1 : 0) - (a.m.asym ? 1 : 0));
  const inv = ctx.side;
  const sum = flags.length ? `<ul style="padding-left:18px;margin:8px 0 0">${flags.map(f => `<li>${stTag(f.e.st, '')} <b style="font-weight:500">${esc(f.m.label)}</b>: ${val(f.m)}${f.m.sideTxt ? ' (' + esc(f.m.sideTxt) + ')' : ''} — riferimento ${esc(f.e.txt)}${inv && f.m.side === inv ? ' · <b style="font-weight:500">lato interessato</b>' : ''}</li>`).join('')}</ul>` : '<p style="margin:8px 0 0">Nessun valore fuori dai riferimenti di massima.</p>';
  const views = Object.entries(sess.views).map(([k, v]) => {
    const media = fresh ? `<div class="player" data-k="${k}"><video playsinline muted controls></video><canvas></canvas></div>` : (v.thumb ? `<img class="thumb" src="${esc(v.thumb)}" alt="Scheletro al punto più profondo, ${VIEW_TXT[k]}">` : '');
    const rows = v.metrics.map(m => { const e = MA.evaluate(m, S.refs, ctx); const sub = [m.sideTxt, e.txt ? 'rif. ' + e.txt : ''].filter(Boolean).join(' · ');
      return `<tr><td>${esc(m.label)}${sub ? `<div class="mute">${esc(sub)}</div>` : ''}</td><td class="n">${val(m)}${m.per && m.per.length > 1 ? `<div class="mute">± ${num(m, m.sd)}</div>` : ''}</td><td>${e.st === 'info' ? '' : stTag(e.st, SHORT[e.st])}</td></tr>`; }).join('');
    return `<div class="card"><h3 style="font-size:18px;margin-bottom:12px">${VIEW_TXT[k]}</h3><div class="view"><div>${media}${fresh && v.thumb ? `<img class="thumb" style="margin-top:10px" src="${esc(v.thumb)}" alt="Scheletro al punto più profondo">` : ''}</div>
      <div>${(v.notes || []).map(n => `<p class="mute" style="margin:0 0 6px">${esc(n)}</p>`).join('')}
      ${rows ? `<table><thead><tr><th>Parametro</th><th>Valore</th><th>Stato</th></tr></thead><tbody>${rows}</tbody></table>` : ''}</div></div>
      ${v.kino ? `<img class="kino" src="${esc(v.kino)}" alt="Sequenza del movimento, ${VIEW_TXT[k]}">` : ''}</div>`;
  }).join('');
  const edgeTxt = edges.length ? `<p class="mute" style="margin:10px 0 0"><b style="font-weight:500">Al limite</b>, cioè vicino alla soglia ma entro l'errore di misura (da ricontrollare nel tempo, non da interpretare): ${edges.map(f => esc(f.m.label) + ' ' + val(f.m) + ' (rif. ' + esc(f.e.txt) + ')').join('; ')}.</p>` : '';
  const clothTxt = sess.clothing === 'largo' ? '<div class="banner">Abbigliamento non aderente: gli angoli sono meno affidabili (la stima si appoggia alla sagoma del corpo). Per i confronti nel tempo usa sempre abbigliamento aderente.</div>' : '';
  return `${clothTxt}<div class="card sum"><h2 style="font-size:20px">Da osservare</h2>${sum}${edgeTxt}<p class="mute" style="margin:10px 0 0">Riferimenti di massima per un adulto sano, non norme cliniche: la stima da video 2D ha un errore di circa 5–10°. Il dato più affidabile è il confronto della stessa persona nel tempo, ripresa sempre allo stesso modo.</p></div>${views}`;
}
function mountPlayers() {
  const d = S.draft; if (!d || !d.raw) return;
  document.querySelectorAll('.player').forEach(el => {
    const k = el.dataset.k, raw = d.raw[k]; if (!raw || !raw.url) { el.remove(); return; }
    const v = el.querySelector('video'), c = el.querySelector('canvas'), cx = c.getContext('2d');
    v.src = raw.url;
    const draw = () => {
      const r = v.getBoundingClientRect(); c.width = r.width * devicePixelRatio; c.height = r.height * devicePixelRatio;
      cx.clearRect(0, 0, c.width, c.height);
      const fr = raw.frames; if (!fr.length) return;
      let i = Math.round((v.currentTime - 0.01) * (raw.fps || 15)); i = Math.max(0, Math.min(fr.length - 1, i));
      const f = fr[i]; if (!f.lm) return;
      const s = Math.min(c.width / raw.w, c.height / raw.h), ox = (c.width - raw.w * s) / 2, oy = (c.height - raw.h * s) / 2;
      const map = p => ({ x: ox + p.x * s, y: oy + p.y * s });
      drawSkel(cx, f.lm, map, 3 * devicePixelRatio, skelMode(d.test, k, d.result.views[k].side, f.lm));
      const trail = k === 'fro' ? fr.slice(Math.max(0, i - 20), i + 1).map(x => x.lm) : null;
      annotate(cx, f.lm, map, d.test, k, d.result.views[k].side, 0.85 * devicePixelRatio, trail, d.result.views[k].base);
    };
    let raf = 0; const loop = () => { draw(); if (!v.paused && !v.ended) raf = requestAnimationFrame(loop); };
    v.addEventListener('play', () => { cancelAnimationFrame(raf); loop(); });
    v.addEventListener('seeked', draw); v.addEventListener('loadeddata', () => { const kf = d.result.views[k].key; if (fin(kf)) v.currentTime = raw.frames[kf].t; else draw(); });
  });
}
function vSession() {
  const s = S.sessions.find(x => x.id === S.session); if (!s) return vHome();
  const c = S.clients.find(x => x.id === s.clientId) || { name: '' };
  return `<div class="bar"><h1>${esc(MA.TESTS[s.test].name)} · ${fmtDate(s.date)}</h1><button data-act="back">Indietro</button></div>
  <p class="mute">${esc(c.name)}${s.protocol === '30s' ? ' · protocollo 30 secondi' : s.test === 'sts' ? ' · protocollo 5 alzate' : ''}${s.speed ? ' · ' + esc(s.speed) + ' km/h' + (s.incline ? ', pendenza ' + esc(s.incline) + '%' : '') : ''}${s.note ? ' · ' + esc(s.note) : ''}</p>
  ${reportCard(s)}${resultsHtml(s, false)}<p><button data-act="dels" data-id="${esc(s.id)}">Elimina sessione</button></p>`;
}
function prevSession(s) {
  const same = S.sessions.filter(x => x.id !== s.id && x.clientId === s.clientId && x.test === s.test && (x.date + x.created) < (s.date + s.created)
    && (s.test !== 'run' || (x.speed === s.speed && (x.incline || 0) === (s.incline || 0))) && (s.test !== 'sts' || x.protocol === s.protocol));
  return same.sort((a, b) => (b.date + b.created).localeCompare(a.date + a.created))[0] || null;
}
function reportCard(s) {
  const prev = prevSession(s), canShare = !!(navigator.share && navigator.canShare);
  return `<div class="card"><h2 style="font-size:20px;margin-bottom:6px">Report per il cliente</h2>
  <p class="mute" style="margin-top:0">PDF da consegnare, in linguaggio semplice: punti di forza, aspetti su cui lavorare, i numeri con le zone colorate${prev ? ' e il confronto con il ' + fmtDate(prev.date) : ''}.</p>
  <label for="rep-note">Indicazioni per il cliente (facoltative: esercizi, consigli, prossimo controllo)</label>
  <textarea id="rep-note" rows="5" placeholder="es. Esercizi per le prossime 3 settimane: ...">${esc(s.reportNote || '')}</textarea>
  ${prev ? `<label style="display:flex;gap:10px;align-items:center;margin-top:10px;color:var(--ink);font-size:15px"><input type="checkbox" id="rep-cmp" class="sel" checked> Includi il confronto con il ${fmtDate(prev.date)}</label>` : ''}
  ${S.prof ? '' : `<div style="margin-top:10px"><label for="rep-prof">Il tuo nome sul report (lo chiede solo la prima volta)</label><input id="rep-prof" placeholder="es. Matteo, chinesiologo · Palestra …"></div>`}
  <div class="bar" style="margin:12px 0 0"><button class="pri" data-act="pdf" data-id="${esc(s.id)}">Scarica PDF</button>${canShare ? `<button class="acc" data-act="pdfshare" data-id="${esc(s.id)}">Invia (WhatsApp, email…)</button>` : ''}</div></div>`;
}
async function makePdf(id, share) {
  const s = S.sessions.find(x => x.id === id); if (!s) return;
  const c = S.clients.find(x => x.id === s.clientId) || { name: '' };
  const note = (document.getElementById('rep-note') || {}).value || '';
  const pf = document.getElementById('rep-prof'); if (pf && pf.value.trim()) { S.prof = pf.value.trim(); await safe(() => Store.saveSettings()); }
  if (note !== (s.reportNote || '')) { s.reportNote = note; await safe(() => Store.put('s', s)); }
  const cmp = document.getElementById('rep-cmp'), prev = (!cmp || cmp.checked) ? prevSession(s) : null;
  try {
    if (!window.jspdf) await loadScript('vendor/jspdf.umd.min.js');
    const doc = Report.build(window.jspdf.jsPDF, { MA, refs: S.refs, ctx: ctxFor(s), session: s, prev, client: c, testName: MA.TESTS[s.test].name, note, prof: S.prof || '', today: today() });
    const name = ('Valutazione ' + MA.TESTS[s.test].name + ' ' + c.name + ' ' + s.date).replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim() + '.pdf';
    const blob = doc.output('blob');
    if (share) {
      const f = new File([blob], name, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      toast('Invio diretto non disponibile: scarico il PDF.');
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast('PDF scaricato: lo trovi nei Download.');
  } catch (e) { console.error(e); toast('Non sono riuscito a creare il PDF.'); }
}
function vCompare() {
  const [a, b] = S.cmp.map(id => S.sessions.find(s => s.id === id)).sort((x, y) => x.date.localeCompare(y.date));
  if (!a || !b) return vHome();
  const c = S.clients.find(x => x.id === a.clientId) || { name: '' };
  const ma = allMetrics(a), mb = allMetrics(b);
  const keys = [...new Set([...ma.map(m => m.k), ...mb.map(m => m.k)])];
  let better = 0, worse = 0;
  const rows = keys.map(k => {
    const x = ma.find(m => m.k === k), y = mb.find(m => m.k === k), ref = x || y;
    if (!x || !y) return `<tr><td>${esc(ref.label)}</td><td class="n">${x ? val(x) : '—'}</td><td class="n">${y ? val(y) : '—'}</td><td class="mute" style="font-size:13px">Solo in una sessione</td></tr>`;
    const r = MA.compare(x, y); if (r.st === 'ok') better++; if (r.st === 'bad') worse++;
    const dtxt = fin(r.d) ? (r.d > 0 ? '+' : '') + val(x, r.d) : '—';
    return `<tr><td>${esc(ref.label)}</td><td class="n">${val(x)}</td><td class="n">${val(y)}</td><td class="n"><span class="${r.st === 'ok' ? 'd-ok' : r.st === 'bad' ? 'd-bad' : ''}">${esc(dtxt)}</span><div class="${r.st === 'ok' ? 'd-ok' : r.st === 'bad' ? 'd-bad' : 'mute'}" style="font-size:13px;white-space:normal">${esc(r.out)}</div></td></tr>`;
  }).join('');
  const thumbs = ['lat', 'fro'].filter(k => (a.views[k] && a.views[k].thumb) || (b.views[k] && b.views[k].thumb)).map(k => `<div class="card"><h3 style="font-size:16px;margin-bottom:10px">${VIEW_TXT[k]}</h3><div class="pair">${[a, b].map(s => `<figure style="margin:0">${s.views[k] && s.views[k].thumb ? `<img class="thumb" src="${esc(s.views[k].thumb)}" alt="Scheletro ${fmtDate(s.date)}">` : '<div class="mute">Nessuna ripresa</div>'}<figcaption class="mute">${fmtDate(s.date)}</figcaption></figure>`).join('')}</div></div>`).join('');
  return `<div class="bar"><h1>Confronto ${esc(MA.TESTS[a.test].name)}</h1><button data-act="back">Indietro</button></div>
  <p class="mute">${esc(c.name)} · ${fmtDate(a.date)} → ${fmtDate(b.date)}</p>
  ${(a.clothing || 'aderente') !== (b.clothing || 'aderente') ? '<div class="banner">Le due sessioni sono state fatte con abbigliamento diverso: le differenze negli angoli possono dipendere anche da questo.</div>' : ''}
  ${a.test === 'run' && (a.speed !== b.speed || (a.incline || 0) !== (b.incline || 0)) ? '<div class="banner">Le due corse hanno velocità o pendenza diverse: cadenza, tempo di contatto e angoli cambiano con la velocità, quindi il confronto non è attendibile.</div>' : ''}
  <div class="card sum"><h2 style="font-size:20px">${better} parametri migliorati, ${worse} peggiorati</h2><p class="mute" style="margin:8px 0 0">Una differenza conta solo se supera la soglia di cambiamento del parametro (per gli angoli 5°): sotto è entro l'errore di misura. Per il tempo delle 5 alzate la soglia è 3,6 s (variazione minima rilevabile in letteratura).</p></div>
  <div class="card scroll" style="padding:4px 12px"><table><thead><tr><th>Parametro</th><th>Prima</th><th>Dopo</th><th>Diff.</th></tr></thead><tbody>${rows}</tbody></table></div>${cmpAnimHtml(a, b)}${thumbs}`;
}
const REF_LABEL = {
  sq_knee: 'Squat lat. – flessione ginocchio', sq_hip: 'Squat lat. – flessione anca', sq_trunk: 'Squat lat. – inclinazione tronco', sq_tt: 'Squat lat. – differenza tronco–tibia', sq_heel: 'Squat lat. – sollevamento tallone (% gamba)',
  sqf_dvr: 'Squat front. – aumento valgo dx', sqf_dvl: 'Squat front. – aumento valgo sx', sqf_dvasym: 'Squat front. – differenza valgo dx/sx', sqf_shift: 'Squat front. – spostamento bacino (% base)', sqf_pelvis: 'Squat front. – inclinazione bacino', sqf_trunk: 'Squat front. – inclinazione laterale tronco', sqf_kar: 'Squat front. – ginocchia/caviglie',
  luf_dvalg: 'Affondo front. – aumento valgo ginocchio anteriore', luf_dvalg_asym: 'Affondo front. – differenza valgo',
  lsd_dvalg: 'Step-down – aumento valgo in appoggio', lsd_dvalg_asym: 'Step-down – differenza valgo dx/sx', lsd_pelvis: 'Step-down – caduta del bacino', lsd_pelvis_asym: 'Step-down – differenza bacino dx/sx', lsd_trunk: 'Step-down – inclinazione laterale tronco', luf_pelvis: 'Affondo front. – inclinazione bacino', luf_pelvis_asym: 'Affondo front. – differenza bacino', luf_tl: 'Affondo front. – inclinazione tronco', luf_tl_asym: 'Affondo front. – differenza tronco', luf_sway: 'Affondo front. – oscillazione bacino (%)', luf_sway_asym: 'Affondo front. – differenza oscillazione',
  run_osc: 'Corsa – oscillazione bacino (% gamba)', run_osc_cm: 'Corsa – oscillazione bacino (cm, se altezza nota)', run_over: 'Corsa – piede davanti al bacino (% gamba)', run_tib: 'Corsa – inclinazione tibia all\'appoggio', run_kic: 'Corsa – flessione ginocchio all\'appoggio', run_kmax: 'Corsa – flessione max ginocchio in appoggio', run_trunk: 'Corsa – inclinazione tronco', run_ct_asym: 'Corsa – differenza tempo di contatto (%)', run_kmax_asym: 'Corsa – differenza flessione ginocchio',
  lul_knee: 'Affondo lat. – flessione ginocchio anteriore', lul_knee_lsi: 'Affondo lat. – simmetria ginocchio (%)', lul_depth_lsi: 'Affondo lat. – simmetria profondità (%)', lul_trunk: 'Affondo lat. – inclinazione tronco'
};
function vRefs() {
  const rows = Object.keys(MA.REF).filter(k => REF_LABEL[k]).map(k => { const r = S.refs[k]; return `<tr><td>${esc(REF_LABEL[k] || k)}</td><td>${r.t === 'min' ? 'almeno' : 'al massimo'}</td><td><input type="number" step="any" inputmode="decimal" data-ref="${k}" data-f="ok" value="${r.ok}" aria-label="Valore nella norma"></td><td><input type="number" step="any" inputmode="decimal" data-ref="${k}" data-f="warn" value="${r.warn}" aria-label="Limite da osservare"></td></tr>`; }).join('');
  return `<div class="bar"><h1>Riferimenti</h1></div>
  <p>Questo è il "modello di massima" con cui viene letta la prima valutazione. Sono valori indicativi per un adulto sano, scelti come punto di partenza: adattali alle tue persone (es. un anziano o un post-operato in fase iniziale).</p>
  <p class="mute">Il valgo nelle riprese frontali è l'aumento rispetto all'allineamento in piedi della stessa persona. Il salto non ha riferimenti: si segue nel tempo.</p>
  <div class="card scroll" style="padding:4px 12px"><table><thead><tr><th>Parametro</th><th>Regola</th><th>Nella norma</th><th>Da osservare fino a</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="bar" style="margin:12px 0"><button class="pri" data-act="saverefs">Salva riferimenti</button><button data-act="resetrefs">Ripristina valori iniziali</button></div></div>
  <div class="card"><label for="f-prof">Nome sul report PDF</label><div class="bar" style="margin:6px 0 0"><input id="f-prof" style="flex:1;min-width:200px" value="${esc(S.prof || '')}" placeholder="es. Matteo, chinesiologo · Palestra …"><button data-act="saveprof">Salva</button></div></div>
  <div class="card"><h3 style="font-size:18px;margin-bottom:8px">Backup dei dati</h3><p class="mute" style="margin-top:0">I dati restano solo su questo telefono: scarica un backup ogni tanto e conservalo (Drive, email, computer). ${S.lastBackup ? 'Ultimo backup: ' + fmtDate(S.lastBackup.slice(0, 10)) + '.' : 'Nessun backup ancora.'}</p>
  <div class="bar"><button class="pri" data-act="dlbk">Scarica backup</button><label><input type="file" accept=".json,application/json" data-act="bkfile" hidden><span class="lbtn">Ripristina da file</span></label></div>
  <details><summary>Importa da testo (es. dalla versione su Claude)</summary><textarea id="bk" rows="4" placeholder="Incolla qui il testo del backup"></textarea><div class="bar" style="margin-top:8px"><button data-act="importbk">Importa</button></div></details></div>
  <p class="mute">Salvataggio: solo su questo dispositivo${S.persisted ? ', memoria protetta dalla pulizia automatica' : ''}. Installa l'app nella schermata Home per renderlo più sicuro.</p>`;
}
function vGuide() {
  return `<div class="bar"><h1>Come riprendere</h1></div>
  <div class="card"><h3 style="font-size:18px;margin-bottom:8px">Sempre uguale, ogni volta</h3><ul style="padding-left:18px;margin:0">
  <li>Telefono su treppiede, in verticale, all'altezza dell'anca, a 3–4 metri.</li>
  <li>Laterale: camera perpendicolare al soggetto. Frontale: camera di fronte, al centro.</li>
  <li>Segna a terra il punto del soggetto e quello del treppiede, e usa sempre gli stessi.</li>
  <li>Telefono dritto: attiva la griglia o la livella della fotocamera e allinea una linea verticale (stipite di una porta). Nella ripresa frontale l'app corregge una piccola inclinazione usando la linea delle caviglie; in quella laterale no.</li>
  <li>Abbigliamento aderente (leggings o pantaloni attillati): con pantaloncini o tute larghe gli angoli sono meno stabili. Indicalo nel test, e per i confronti nel tempo usa sempre lo stesso.</li>
  <li>Piedi visibili, sfondo sgombro, buona luce, una sola persona in campo.</li>
  <li>Video brevi: 10–30 secondi (massimo 60 analizzati).</li></ul></div>
  <div class="card"><h3 style="font-size:18px;margin-bottom:8px">Cosa misura bene e cosa no</h3><ul style="padding-left:18px;margin:0">
  <li>Di lato: flessione di ginocchio e anca, inclinazione di tronco e tibia, tempi. Il lato lontano dalla camera è stimato.</li>
  <li>Di fronte: valgo del ginocchio, spostamento laterale del bacino, inclinazioni, asimmetrie destra/sinistra.</li>
  <li>Corsa: di lato su tapis roulant, a velocità costante e annotata. Confronta solo corse alla stessa velocità e pendenza; la gamba lontana dalla camera è meno precisa. Lo slow motion aiuta, ma indica nel test di quanto è rallentato il video.</li>
  <li>Salto: altezza calcolata dal tempo di volo, come le app validate per il salto. Serve un video a 60 fps o in slow motion e l'atterraggio a gambe distese.</li>
  <li>Step-down laterale: test monopodalico su gradino, utile soprattutto dopo un intervento al crociato per confrontare le due gambe.</li>
  <li>Live: il pulsante Live mostra scheletro, angoli e avvisi mentre il cliente esegue. Prima controlla che in alto compaia «Inquadratura corretta», poi tocca Avvia test e alla fine Stop: l'analisi parte da sola. Con la fotocamera anteriore il cliente può vedere gli avvisi sullo schermo.</li>
  <li>Non vede rotazioni né profondità: è una stima 2D con errore di alcuni gradi. Usalo per osservare e confrontare, non per diagnosticare.</li></ul></div>`;
}

/* ---------------- Analisi ---------------- */
async function runAnalysis() {
  const d = S.draft; d.busy = true; d.error = null; d.result = null; d.hint = '';
  if (d.raw) Object.values(d.raw).forEach(r => r.url && URL.revokeObjectURL(r.url));
  d.raw = {}; render();
  const bar = () => document.getElementById('progbar'), txt = () => document.getElementById('progtxt');
  try {
    const T = MA.TESTS[d.test], views = {};
    const todo = T.views.filter(([k]) => d.files[k]);
    for (let n = 0; n < todo.length; n++) {
      const [k, lab, fn] = todo[n];
      const slowV = (d.test === 'run' || d.test === 'jump') && d.slow > 1;
      const ropt = { fps: T.fps ? (slowV ? 30 : T.fps) : 15, maxDur: slowV ? (T.maxDurSlow || T.maxDur) : T.maxDur, model: T.model };
      const raw = d.liveRaw && d.liveRaw[k] ? d.liveRaw[k] : await readVideo(d.files[k], (p, msg) => { const b = bar(), t = txt(); if (b) b.style.width = ((n + p) / todo.length * 100) + '%'; if (t) t.textContent = `${lab}: ${msg} ${Math.round(p * 100)}%`; }, ropt);
      d.raw[k] = raw;
      const det = MA.detected(raw.frames);
      if (det < raw.frames.length * 0.5) throw new Error(`${lab}: persona riconosciuta solo in ${Math.round(det / raw.frames.length * 100)}% dei fotogrammi. Riprendi con il corpo intero in campo e più luce.`);
      const cl = S.clients.find(x => x.id === d.clientId) || {};
      const res = fn(raw.frames, { protocol: d.protocol, speed: d.speed, incline: d.incline, slow: (d.test === 'run' || d.test === 'jump') ? d.slow || 1 : 1, height: cl.height || 0 });
      const kf = res.key != null ? raw.frames[res.key] : null;
      const lbl = lab + (d.test === 'sts' ? ' · alzata' : d.test === 'run' ? ' · appoggio' : d.test === 'jump' ? ' · in volo' : ' · punto più basso');
      const rep = (res.reps || []).find(r => r.start <= res.key && r.end >= res.key);
      let img = '', kino = '';
      if (kf && kf.lm) {
        const t = txt(); if (t) t.textContent = `${lab}: preparo le immagini…`;
        try { img = await keyImage(raw, res.key, d.test, k, res.side || '', lbl, rep, res.base); } catch (e) { console.warn(e); }
        try { const kk = kinoFrames(d.test, res, raw); if (kk) kino = await kinoImage(raw, kk.idx, kk.labels, d.test, k, res.side || ''); } catch (e) { console.warn(e); }
      }
      views[k] = { metrics: res.metrics.map(m => Object.assign({}, m, { per: m.per.map(x => fin(x) ? Math.round(x * 100) / 100 : null) })), notes: res.notes, side: res.side || '', nreps: res.reps.length, key: res.key,
        base: res.base || null, thumb: img || (kf && kf.lm ? thumbOf(kf.lm, lbl) : ''), kino, track: res.key != null ? makeTrack(raw, res) : null };
    }
    d.result = { id: uid(), clientId: d.clientId, test: d.test, date: d.date, protocol: d.test === 'sts' ? d.protocol : '', speed: d.test === 'run' ? d.speed : null, incline: d.test === 'run' ? d.incline : null, slow: (d.test === 'run' || d.test === 'jump') ? d.slow || 1 : null, clothing: d.clothing || 'aderente', views, created: new Date().toISOString() };
  } catch (e) { console.error(e); d.error = e.message || String(e); }
  d.busy = false; render();
}


/* ---------------- Backup su file ---------------- */
async function downloadBackup() {
  const data = JSON.stringify({ v: 1, app: 'analisi-movimento', saved: new Date().toISOString(), clients: S.clients, sessions: S.sessions, refs: S.refs });
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = 'analisi-movimento-backup-' + today() + '.json'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  S.lastBackup = new Date().toISOString(); await safe(() => Store.saveSettings());
  toast('Backup scaricato: lo trovi nei Download. Conservalo anche fuori dal telefono.'); render();
}
async function importBackup(text) {
  try {
    const j = JSON.parse(text);
    const nc = (j.clients || []).filter(c => c && c.id && !S.clients.some(x => x.id === c.id)).map(c => Object.assign({ type: 'client' }, c));
    const ns = (j.sessions || []).filter(s => s && s.id && !S.sessions.some(x => x.id === s.id));
    S.clients.push(...nc); S.sessions.push(...ns);
    if (j.refs) for (const k in j.refs) if (S.refs[k]) Object.assign(S.refs[k], j.refs[k]);
    await safe(async () => { for (const c of nc) await Store.put('c', c); for (const s of ns) await Store.put('s', s); await Store.saveSettings(); });
    toast(`Importati ${nc.length} clienti e ${ns.length} sessioni.`); render();
  } catch (err) { toast('Backup non valido.'); }
}

/* ---------------- Modalità live ---------------- */
let live = null, live0k = null;
function vLive() {
  const d = S.draft, T = MA.TESTS[d.test], lab = (T.views.find(v => v[0] === live0k) || [, ''])[1];
  return `<div class="live"><div class="lstage"><video id="lv" playsinline muted autoplay></video><canvas id="lc"></canvas>
  <div class="ltop"><span id="lframe" class="lpill">Avvio fotocamera…</span><span class="lpill" id="ltime">${esc(T.name)} · ${esc(lab)}</span></div>
  <div class="lpanel"><div id="lbig"></div><div id="lmsg"></div></div></div>
  <div class="lbtns"><button class="acc" data-act="lrec" id="lrecb" disabled>Avvia test</button><button data-act="lflip">Cambia fotocamera</button><button data-act="lclose">Chiudi</button></div></div>`;
}
function framing(lm, W, H) {
  if (!lm) return { ok: false, txt: 'Nessuna persona riconosciuta' };
  const vis = i => lm[i].v > 0.5;
  if (!(vis(27) || vis(28))) return { ok: false, txt: 'Piedi non visibili: allontana il telefono' };
  const feet = [27, 28, 31, 32].filter(vis).map(i => lm[i].y);
  if (Math.max(...feet) > H * 0.97) return { ok: false, txt: 'Piedi sul bordo: allontana il telefono' };
  if (lm[0].v > 0.5 && lm[0].y < H * 0.03) return { ok: false, txt: 'Testa sul bordo: allontana il telefono' };
  const top = Math.min(lm[0].y, lm[11].y, lm[12].y), bot = Math.max(...feet);
  if (bot - top < H * 0.4) return { ok: false, txt: 'Persona piccola: avvicina il telefono' };
  const xs = [11, 12, 23, 24, 27, 28].map(i => lm[i].x);
  if (Math.min(...xs) < W * 0.03 || Math.max(...xs) > W * 0.97) return { ok: false, txt: 'Persona sul bordo laterale: centrala' };
  return { ok: true, txt: 'Inquadratura corretta' };
}
function liveInfo(test, k, lm) {
  const r = S.refs, out = { big: [], cues: [] };
  const nearSide = (lm[23].v + lm[25].v + lm[27].v) >= (lm[24].v + lm[26].v + lm[28].v) ? 'l' : 'r';
  const kf = s => { const P = MA.SIDE[s]; return 180 - MA.ang3(lm[P.h], lm[P.k], lm[P.a]); };
  const ar = test === 'squat' && lm[27].v > 0.5 && lm[28].v > 0.5 ? MA.lineAng(lm[27], lm[28]) : 0, roll = Math.abs(ar) <= 6 ? ar : 0;
  const pd = MA.lineAng(lm[23], lm[24]) - roll, tilt = Math.abs(pd);
  const imgRight = lm[23].x > lm[24].x ? 'sinistra' : 'destra', lowTxt = pd > 0 ? imgRight : (imgRight === 'sinistra' ? 'destra' : 'sinistra');
  if (k === 'lat' && (test === 'squat' || test === 'sts')) {
    const P = MA.SIDE[nearSide], knee = kf(nearSide), trunk = MA.vert(lm[P.h], lm[P.s]);
    out.big.push(['Ginocchio', knee], ['Tronco', trunk]);
    if (test === 'squat' && knee > 60 && trunk > r.sq_trunk.warn) out.cues.push(['warn', 'Tronco molto inclinato in avanti']);
    if (test === 'squat' && knee > 60 && knee < r.sq_knee.warn) out.cues.push(['info', 'Scendi di più se puoi']);
  } else if (k === 'fro') {
    const vb = live.vbase || (live.vbase = {});
    ['l', 'r'].forEach(s => { const v0 = MA.valgus(lm, s); if (fin(v0) && kf(s) < 12) vb[s] = vb[s] == null ? v0 : vb[s] * 0.9 + v0 * 0.1; });
    const vr = MA.valgus(lm, 'r') - (vb.r || 0), vl = MA.valgus(lm, 'l') - (vb.l || 0);
    const lim = test === 'squat' ? r.sqf_dvr.ok : test === 'lsd' ? r.lsd_dvalg.ok : r.luf_dvalg.ok;
    out.big.push(['Valgo dx', vr], ['Valgo sx', vl]);
    const bent = Math.max(kf('l'), kf('r')) > 25;
    if (bent && vr > lim) out.cues.push(['warn', 'Ginocchio destro verso l\'interno']);
    if (bent && vl > lim) out.cues.push(['warn', 'Ginocchio sinistro verso l\'interno']);
    if (bent && test !== 'lsd' && tilt > (test === 'squat' ? r.sqf_pelvis.warn : r.luf_pelvis.warn)) out.cues.push(['warn', 'Bacino inclinato: più basso a ' + lowTxt]);
  } else if (k === 'lat' && test === 'lunge') {
    out.big.push(['Ginocchio dx', kf('r')], ['Ginocchio sx', kf('l')]);
    const tr = MA.vert({ x: (lm[23].x + lm[24].x) / 2, y: (lm[23].y + lm[24].y) / 2 }, { x: (lm[11].x + lm[12].x) / 2, y: (lm[11].y + lm[12].y) / 2 });
    if (Math.max(kf('l'), kf('r')) > 50 && tr > r.lul_trunk.warn) out.cues.push(['warn', 'Tronco molto inclinato in avanti']);
  }
  return out;
}
const cueHold = {};
async function startLive(k) {
  const d = S.draft; live0k = k;
  S.view = 'live'; render();
  const frameEl = document.getElementById('lframe');
  live = { k, frames: [], imgs: [], rec: false, t0: 0, stop: false, count: 0, lastCount: 0 };
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Questo browser non permette l\'uso della fotocamera.');
    live.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: S.facing || 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    const v = document.getElementById('lv'); v.srcObject = live.stream; await v.play();
    live.video = v;
    frameEl.textContent = 'Carico il modello…';
    live.pose = await getPose(1); live.pose.reset();
    live.pose.onResults(res => { live && (live.lmRaw = res.poseLandmarks || null); });
    try { live.wake = await navigator.wakeLock.request('screen'); } catch (e) { }
    document.getElementById('lrecb').disabled = false;
    loop();
  } catch (e) {
    frameEl.textContent = (e && e.name === 'NotAllowedError') ? 'Permesso fotocamera negato: abilitalo nelle impostazioni del sito.' : (e.message || 'Fotocamera non disponibile');
    frameEl.className = 'lpill bad';
  }
  async function loop() {
    if (!live || live.stop) return;
    const v = live.video;
    if (v.readyState >= 2) {
      const now = performance.now() / 1000;
      try { await live.pose.send({ image: v }); } catch (e) { console.warn(e); }
      if (!live || live.stop) return;
      const W = v.videoWidth, H = v.videoHeight;
      const lm = live.lmRaw ? live.lmRaw.map(p => ({ x: p.x * W, y: p.y * H, v: p.visibility == null ? 1 : p.visibility })) : null;
      live.W = W; live.H = H;
      if (live.rec) {
        live.frames.push({ t: now - live.t0, lm });
        // una foto piccola ogni 2 fotogrammi, per l'immagine chiave dopo l'analisi
        if (live.frames.length % 2 === 1) { try { const q = Math.min(1, 480 / Math.max(W, H)); live.snap = live.snap || document.createElement('canvas'); live.snap.width = Math.round(W * q); live.snap.height = Math.round(H * q); live.snap.getContext('2d').drawImage(v, 0, 0, live.snap.width, live.snap.height); live.imgs.push({ t: now - live.t0, src: live.snap.toDataURL('image/jpeg', 0.7) }); } catch (e) { } }
      }
      drawLive(lm, W, H, now);
    }
    requestAnimationFrame(loop);
  }
}
function drawLive(lm, W, H, now) {
  const c = document.getElementById('lc'), v = live.video; if (!c) return;
  const r = v.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  if (c.width !== Math.round(r.width * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
  const cx = c.getContext('2d'); cx.clearRect(0, 0, c.width, c.height);
  const s = Math.min(c.width / W, c.height / H), ox = (c.width - W * s) / 2, oy = (c.height - H * s) / 2;
  const fr = framing(lm, W, H), fe = document.getElementById('lframe');
  fe.textContent = live.rec ? (fr.ok ? 'Registrazione in corso' : fr.txt) : fr.txt;
  fe.className = 'lpill ' + (fr.ok ? 'ok' : 'warn');
  if (!lm) { document.getElementById('lbig').innerHTML = ''; document.getElementById('lmsg').innerHTML = ''; return; }
  drawSkel(cx, lm, p => ({ x: ox + p.x * s, y: oy + p.y * s }), 4 * dpr, skelMode(S.draft.test, live.k, '', lm));
  const d = S.draft, info = liveInfo(d.test, live.k, lm);
  // ripetizioni con lo stesso algoritmo dell'analisi, aggiornate due volte al secondo
  if (live.rec && now - (live.lastCount || 0) > 0.5 && live.frames.length > 10) {
    live.lastCount = now;
    try { const fn = MA.TESTS[d.test].views.find(x => x[0] === live.k)[2]; live.count = fn(live.frames, { protocol: d.protocol }).reps.filter(x => !x.open).length; } catch (e) { }
  }
  const big = info.big.map(([l, v]) => `<div><small>${esc(l)}</small><b>${fin(v) ? Math.round(v) + '°' : '—'}</b></div>`);
  if (live.rec) big.unshift(`<div><small>${d.test === 'sts' ? 'Alzate' : 'Ripetizioni'}</small><b>${live.count}</b></div>`, `<div><small>Tempo</small><b>${Math.floor(now - live.t0)} s</b></div>`);
  document.getElementById('lbig').innerHTML = big.join('');
  // un avviso compare solo se dura almeno 3 fotogrammi di fila, per non lampeggiare
  const shown = [];
  for (const [st, t] of info.cues) { cueHold[t] = (cueHold[t] || 0) + 1; if (cueHold[t] >= 3) shown.push(`<p class="${st}">${esc(t)}</p>`); }
  for (const t in cueHold) if (!info.cues.some(c => c[1] === t)) cueHold[t] = 0;
  document.getElementById('lmsg').innerHTML = shown.join('');
}
function liveToggle() {
  const b = document.getElementById('lrecb');
  if (!live.rec) { live.frames = []; live.imgs = []; live.count = 0; live.t0 = performance.now() / 1000; live.rec = true; live.pose.reset(); b.textContent = 'Stop'; b.className = 'pri'; return; }
  live.rec = false;
  const d = S.draft, k = live.k, frames = live.frames;
  if (frames.length < 20) { toast('Registrazione troppo breve.'); b.textContent = 'Avvia test'; b.className = 'acc'; return; }
  const dur = frames[frames.length - 1].t;
  d.liveRaw = d.liveRaw || {}; d.liveRaw[k] = { frames, imgs: live.imgs, w: live.W, h: live.H, url: null, dur, fps: frames.length / Math.max(0.1, dur), live: true };
  d.files[k] = { name: 'registrazione live' }; d.result = null; d.error = null; d.hint = '';
  stopLive(false).then(() => {
    S.view = 'test';
    const T = MA.TESTS[d.test], missing = T.views.filter(([v]) => !d.files[v]);
    if (!missing.length) { render(); runAnalysis(); return; }
    d.hint = `Fatto (${Math.round(frames.length / Math.max(0.1, dur))} fotogrammi al secondo). Registra anche la ${missing.map(m => m[1].toLowerCase()).join(' e la ')}, oppure tocca Analizza per usare solo questa.`;
    render();
  });
}
async function stopLive() {
  if (!live) return;
  live.stop = true;
  try { live.stream && live.stream.getTracks().forEach(t => t.stop()); } catch (e) { }
  try { live.wake && await live.wake.release(); } catch (e) { }
  live = null;
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; const b = document.getElementById('instb'); if (b) b.hidden = false; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW', e));

/* ---------------- Eventi ---------------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el || el.tagName === 'INPUT' && el.type !== 'checkbox' || el.tagName === 'SELECT') return;
  const a = el.dataset.act, id = el.dataset.id;
  if (a === 'nav') { S.selected = []; nav(el.dataset.v); }
  else if (a === 'newc') { S.newClient = true; render(); document.getElementById('f-name').focus(); }
  else if (a === 'cancelc') { S.newClient = false; S.editClient = false; render(); }
  else if (a === 'open') { S.client = id; S.selected = []; S.editClient = false; nav('client'); }
  else if (a === 'editc') { S.editClient = !S.editClient; render(); }
  else if (a === 'delc') {
    if (el.dataset.sure) {
      const ss = S.sessions.filter(s => s.clientId === S.client);
      S.sessions = S.sessions.filter(s => s.clientId !== S.client); S.clients = S.clients.filter(c => c.id !== S.client);
      await safe(async () => { for (const s of ss) await Store.del('s', s.id); await Store.del('c', S.client); });
      nav('home');
    } else { el.dataset.sure = '1'; el.textContent = 'Tocca di nuovo per confermare l\'eliminazione'; el.style.borderColor = 'var(--bad)'; }
  }
  else if (a === 'newt') { S.draft = { clientId: S.client, test: el.dataset.t, files: {}, date: today(), protocol: '5x', speed: null, incline: 0, slow: 1, clothing: 'aderente' }; nav('test'); }
  else if (a === 'back') { if (S.view === 'test' && S.draft && S.draft.raw) Object.values(S.draft.raw).forEach(r => r.url && URL.revokeObjectURL(r.url)); nav(S.client ? 'client' : 'home'); }
  else if (a === 'run') runAnalysis();
  else if (a === 'save') {
    const r = S.draft.result; r.note = (document.getElementById('f-snote').value || '').trim(); r.date = S.draft.date;
    S.sessions.push(r); await safe(() => Store.put('s', r));
    if (S.draft.raw) Object.values(S.draft.raw).forEach(x => x.url && URL.revokeObjectURL(x.url));
    S.draft = null; S.session = r.id; toast('Sessione salvata.'); nav('session');
  }
  else if (a === 'opens') { S.session = id; nav('session'); }
  else if (a === 'dels') {
    if (el.dataset.sure) { S.sessions = S.sessions.filter(s => s.id !== id); await safe(() => Store.del('s', id)); S.selected = S.selected.filter(x => x !== id); nav('client'); }
    else { el.dataset.sure = '1'; el.textContent = 'Tocca di nuovo per confermare'; el.style.borderColor = 'var(--bad)'; }
  }
  else if (a === 'pick') { S.selected = el.checked ? [...S.selected.filter(x => x !== id), id].slice(-2) : S.selected.filter(x => x !== id); render(); }
  else if (a === 'cmp') { S.cmp = S.selected.slice(); nav('compare'); }
  else if (a === 'saverefs') {
    document.querySelectorAll('[data-ref]').forEach(i => { const v = parseFloat(i.value); if (fin(v)) S.refs[i.dataset.ref][i.dataset.f] = v; });
    await safe(() => Store.saveSettings());
    toast('Riferimenti salvati.');
  }
  else if (a === 'resetrefs') { S.refs = JSON.parse(JSON.stringify(MA.REF)); render(); toast('Valori iniziali ripristinati: tocca Salva per renderli definitivi.'); }
  else if (a === 'dlbk') downloadBackup();
  else if (a === 'cmpmode') { S.cmpMode = el.dataset.m; render(); }
  else if (a === 'pdf') makePdf(id, false);
  else if (a === 'pdfshare') makePdf(id, true);
  else if (a === 'saveprof') { S.prof = document.getElementById('f-prof').value.trim(); await safe(() => Store.saveSettings()); toast('Nome sul report salvato.'); }
  else if (a === 'importbk') importBackup(document.getElementById('bk').value);
  else if (a === 'live') startLive(el.dataset.k);
  else if (a === 'lrec') liveToggle();
  else if (a === 'lflip') { S.facing = S.facing === 'user' ? 'environment' : 'user'; await stopLive(false); startLive(live0k); }
  else if (a === 'lclose') { await stopLive(false); S.view = 'test'; render(); }
  else if (a === 'install' && S.installEvt) { S.installEvt.prompt(); S.installEvt = null; document.getElementById('instb').hidden = true; }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.act === 'bkfile' && el.files[0]) { el.files[0].text().then(importBackup); return; }
  if (el.dataset.act === 'file' && el.files[0]) {
    const d = S.draft; d.files[el.dataset.k] = el.files[0]; if (d.liveRaw) delete d.liveRaw[el.dataset.k]; d.result = null; d.error = null; d.hint = '';
    if (el.dataset.rec) {
      const T = MA.TESTS[d.test], missing = T.views.filter(([v]) => !d.files[v]);
      if (!missing.length) { runAnalysis(); return; }
      d.hint = `Ripresa registrata. Registra anche la ${missing.map(m => m[1].toLowerCase()).join(' e la ')}, oppure tocca Analizza per usare solo questa.`;
    }
    render();
  }
  else if (el.dataset.act === 'proto') { S.draft.protocol = el.value; }
  else if (el.dataset.act === 'date') { S.draft.date = el.value || today(); }
  else if (el.dataset.act === 'speed') { const v = parseFloat(el.value); S.draft.speed = fin(v) ? v : null; }
  else if (el.dataset.act === 'incline') { const v = parseFloat(el.value); S.draft.incline = fin(v) ? v : 0; }
  else if (el.dataset.act === 'slow') { S.draft.slow = parseInt(el.value, 10) || 1; }
  else if (el.dataset.act === 'cloth') { S.draft.clothing = el.value; }
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'cform') return; e.preventDefault();
  const name = document.getElementById('f-name').value.trim(); if (!name) return;
  const by = parseInt(document.getElementById('f-birth').value, 10);
  const hh = parseInt(document.getElementById('f-height').value, 10);
  const data = { name, height: fin(hh) ? hh : null, birth: fin(by) ? by : null, sex: document.getElementById('f-sex').value, side: document.getElementById('f-side').value, note: document.getElementById('f-note').value.trim() };
  let c;
  if (S.editClient) { c = S.clients.find(x => x.id === S.client); Object.assign(c, data); S.editClient = false; }
  else { c = Object.assign({ id: 'c_' + uid(), type: 'client', created: new Date().toISOString() }, data); S.clients.push(c); S.newClient = false; S.client = c.id; S.view = 'client'; }
  await safe(() => Store.put('c', c));
  render();
});

Store.init().then(render);
}
