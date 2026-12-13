/* Motore di analisi del movimento – funzioni pure, senza DOM.
   frames: [{t, lm:[{x,y,v}x33] | null}] con x,y in pixel. */
(function (root) {
  'use strict';
  const SIDE = {
    l: { s: 11, e: 13, w: 15, h: 23, k: 25, a: 27, he: 29, f: 31 },
    r: { s: 12, e: 14, w: 16, h: 24, k: 26, a: 28, he: 30, f: 32 }
  };
  const deg = r => r * 180 / Math.PI;
  const fin = v => typeof v === 'number' && isFinite(v);
  function ang3(a, b, c) {
    const x1 = a.x - b.x, y1 = a.y - b.y, x2 = c.x - b.x, y2 = c.y - b.y;
    const d = Math.hypot(x1, y1) * Math.hypot(x2, y2);
    if (!d) return NaN;
    return deg(Math.acos(Math.max(-1, Math.min(1, (x1 * x2 + y1 * y2) / d))));
  }
  // angolo del segmento a->b rispetto alla verticale (0 = verticale, b sopra a)
  const vert = (a, b) => deg(Math.atan2(Math.abs(b.x - a.x), a.y - b.y));
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, v: Math.min(a.v, b.v) });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function fill(arr) {
    const out = arr.slice(); let last = -1;
    for (let i = 0; i < out.length; i++) {
      if (fin(out[i])) {
        if (last === -1) for (let j = 0; j < i; j++) out[j] = out[i];
        else for (let j = last + 1; j < i; j++) out[j] = out[last] + (out[i] - out[last]) * (j - last) / (i - last);
        last = i;
      }
    }
    if (last >= 0) for (let j = last + 1; j < out.length; j++) out[j] = out[last];
    return out;
  }
  function smooth(arr, k) {
    k = k == null ? 2 : k;
    return arr.map((_, i) => {
      let s = 0, n = 0;
      for (let j = i - k; j <= i + k; j++) if (j >= 0 && j < arr.length && fin(arr[j])) { s += arr[j]; n++; }
      return n ? s / n : NaN;
    });
  }
  const clean = a => smooth(fill(a), 2);
  function pct(arr, p) {
    const a = arr.filter(fin).sort((x, y) => x - y);
    if (!a.length) return NaN;
    const i = (a.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
    return a[lo] + (a[hi] - a[lo]) * (i - lo);
  }
  const mean = a => { a = a.filter(fin); return a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN; };
  const sdev = a => { a = a.filter(fin); if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };
  const maxIn = (arr, a, b) => { let m = -Infinity, mi = a; for (let i = a; i <= b; i++) if (fin(arr[i]) && arr[i] > m) { m = arr[i]; mi = i; } return { v: m, i: mi }; };
  const minIn = (arr, a, b) => { let m = Infinity, mi = a; for (let i = a; i <= b; i++) if (fin(arr[i]) && arr[i] < m) { m = arr[i]; mi = i; } return { v: m, i: mi }; };

  // Rilevazione ripetizioni: sig più alto = più "dentro" il movimento
  function findReps(sigRaw, t, minRange, minDur) {
    const s = clean(sigRaw);
    const p10 = pct(s, 0.1), p95 = pct(s, 0.95), r = p95 - p10;
    if (!(r >= minRange)) return [];
    const hi = p10 + 0.55 * r, lo = p10 + 0.2 * r;
    const out = []; let inRep = false, st = 0, pk = 0;
    for (let i = 0; i < s.length; i++) {
      if (!inRep) {
        if (s[i] > hi) { inRep = true; pk = i; let j = i; while (j > 0 && s[j] > lo) j--; st = j; }
      } else {
        if (s[i] > s[pk]) pk = i;
        if (s[i] < lo) { out.push({ start: st, peak: pk, end: i }); inRep = false; }
      }
    }
    if (inRep) out.push({ start: st, peak: pk, end: s.length - 1, open: true });
    return out.filter(x => t[x.peak] - t[x.start] >= (minDur || 0.25));
  }
  function series(frames, fn) { return frames.map(f => { if (!f.lm) return NaN; try { const v = fn(f.lm); return fin(v) ? v : NaN; } catch (e) { return NaN; } }); }
  function pickSide(frames) {
    let l = 0, r = 0;
    for (const f of frames) if (f.lm) { for (const i of [11, 23, 25, 27]) l += f.lm[i].v || 0; for (const i of [12, 24, 26, 28]) r += f.lm[i].v || 0; }
    return l >= r ? 'l' : 'r';
  }
  const detected = frames => frames.filter(f => f.lm).length;
  const legLenSide = (frames, S) => pct(series(frames, m => dist(m[S.h], m[S.k]) + dist(m[S.k], m[S.a])), 0.9);
  const legLenBoth = frames => pct(series(frames, m => (dist(m[23], m[27]) + dist(m[24], m[28])) / 2), 0.9);
  const sideName = s => s === 'l' ? 'sinistro' : 'destro';
  const sideShort = s => s === 'l' ? 'sx' : 'dx';
  const dirName = s => s === 'l' ? 'sinistra' : 'destra';
  function M(k, label, u, per, extra) { return Object.assign({ k, label, u, v: mean(per), sd: sdev(per), per }, extra || {}); }
  // direzione verso il lato del soggetto (usa la posizione delle caviglie/anche, non lo specchio dell'immagine)
  function towardSide(dx, m) { const lr = m[23].x - m[24].x; return (dx * lr) > 0 ? 'l' : 'r'; }

  /* -------- SQUAT LATERALE -------- */
  function squatLateral(frames) {
    const side = pickSide(frames), S = SIDE[side], t = frames.map(f => f.t);
    const knee = clean(series(frames, m => 180 - ang3(m[S.h], m[S.k], m[S.a])));
    const hip = clean(series(frames, m => 180 - ang3(m[S.s], m[S.h], m[S.k])));
    const trunk = clean(series(frames, m => vert(m[S.h], m[S.s])));
    const tib = clean(series(frames, m => vert(m[S.a], m[S.k])));
    const heel = clean(series(frames, m => m[S.he].y));
    const hipY = clean(series(frames, m => m[S.h].y)), kneeY = clean(series(frames, m => m[S.k].y));
    const L = legLenSide(frames, S);
    const reps = findReps(knee, t, 25, 0.3);
    const notes = [];
    if (!reps.length) return { view: 'lat', side, reps: [], metrics: [], notes: ['Nessuna ripetizione riconosciuta: controlla che il corpo sia tutto inquadrato e di lato.'], key: null };
    const standIdx = []; knee.forEach((v, i) => { if (v < pct(knee, 0.1) + 5) standIdx.push(i); });
    const heelBase = pct(standIdx.map(i => heel[i]), 0.5);
    const per = reps.map(r => {
      const p = r.peak;
      const lift = maxIn(heel.map(y => (heelBase - y) / L * 100), r.start, r.end).v;
      return { knee: knee[p], hip: hip[p], trunk: trunk[p], tib: tib[p], tt: Math.abs(trunk[p] - tib[p]), below: hipY[p] >= kneeY[p] - 0.02 * L,
        down: t[p] - t[r.start], up: t[r.end] - t[p], heel: Math.max(0, lift) };
    });
    const g = k => per.map(x => x[k]);
    const metrics = [
      M('sq_knee', 'Flessione del ginocchio al fondo', '°', g('knee'), { dir: 'up', mdc: 5 }),
      M('sq_hip', "Flessione dell'anca al fondo", '°', g('hip'), { dir: 'up', mdc: 5 }),
      M('sq_trunk', 'Inclinazione del tronco al fondo', '°', g('trunk'), { dir: 'down', mdc: 5 }),
      M('sq_tibia', 'Inclinazione della tibia (avanzamento ginocchio)', '°', g('tib'), { dir: 'none', mdc: 5 }),
      M('sq_tt', 'Differenza tronco–tibia', '°', g('tt'), { dir: 'down', mdc: 5 }),
      M('sq_heel', 'Sollevamento del tallone', '% gamba', g('heel'), { dir: 'down', mdc: 2 }),
      M('sq_down', 'Durata discesa', 's', g('down'), { dir: 'none', mdc: 0.3, dec: 1 }),
      M('sq_up', 'Durata risalita', 's', g('up'), { dir: 'none', mdc: 0.3, dec: 1 })
    ];
    const nBelow = per.filter(x => x.below).length;
    notes.push(`Lato ripreso: ${sideName(side)}. Ripetizioni riconosciute: ${reps.length}. Anca sotto il ginocchio in ${nBelow} su ${reps.length}.`);
    const deep = reps.reduce((a, r) => knee[r.peak] > knee[a.peak] ? r : a, reps[0]);
    return { view: 'lat', side, reps, metrics, notes, key: deep.peak, label: { joint: S.k, val: knee[deep.peak] } };
  }

  /* -------- calcoli frontali comuni -------- */
  function valgus(m, s) {
    const S = SIDE[s], o = SIDE[s === 'l' ? 'r' : 'l'];
    const h = m[S.h], k = m[S.k], a = m[S.a];
    if (Math.abs(a.y - h.y) < 1) return NaN;
    const lineX = h.x + (a.x - h.x) * (k.y - h.y) / (a.y - h.y);
    const medialDir = Math.sign(m[o.h].x - h.x) || 1;
    const off = (k.x - lineX) * medialDir;
    return (180 - ang3(h, k, a)) * (off >= 0 ? 1 : -1); // + = valgo (ginocchio verso l'interno)
  }
  // Inclinazione del telefono: stimata dalla linea delle caviglie nei momenti in piedi (piedi allineati sul pavimento).
  // Bacino e tronco vengono misurati rispetto a quella linea, non rispetto ai bordi dell'immagine.
  const lineAng = (p, q) => { const a = p.x <= q.x ? p : q, b = p.x <= q.x ? q : p; return deg(Math.atan2(b.y - a.y, b.x - a.x)); };
  function cameraRoll(frames, idx) {
    const vals = idx.map(i => frames[i] && frames[i].lm).filter(m => m && m[27].v > 0.5 && m[28].v > 0.5 && Math.abs(m[27].x - m[28].x) > 5).map(m => lineAng(m[27], m[28]));
    const r = pct(vals, 0.5), ok = fin(r) && Math.abs(r) <= 6;
    return { roll: ok ? r : 0, raw: r, ok };
  }
  function standingIdx(sig) { const s = clean(sig), p10 = pct(s, 0.1), p95 = pct(s, 0.95), lim = p10 + 0.15 * (p95 - p10); const o = []; s.forEach((v, i) => { if (v <= lim) o.push(i); }); return o; }
  const pelvisC = (m, roll) => lineAng(m[23], m[24]) - roll; // + = estremo destro nell'immagine più basso
  const lowHipC = (m, roll) => { const d = pelvisC(m, roll), imgRight = m[23].x > m[24].x ? 'l' : 'r'; return d > 0 ? imgRight : (imgRight === 'l' ? 'r' : 'l'); };
  const trunkLatC = (m, roll) => { const hm = mid(m[23], m[24]), sm = mid(m[11], m[12]); return deg(Math.atan2(sm.x - hm.x, hm.y - sm.y)) - roll; };
  function rollNote(cam) {
    if (cam.ok && Math.abs(cam.roll) >= 1.5) return `Telefono inclinato di circa ${Math.abs(cam.roll).toFixed(1)}°: bacino e tronco sono corretti usando la linea delle caviglie.`;
    if (!cam.ok && fin(cam.raw)) return `Linea delle caviglie inclinata di ${Math.abs(cam.raw).toFixed(0)}°: troppo per essere il telefono storto, correzione non applicata. Bacino e tronco vanno presi con cautela.`;
    return '';
  }

  /* -------- SQUAT FRONTALE -------- */
  function squatFrontal(frames) {
    const t = frames.map(f => f.t), L = legLenBoth(frames);
    const hy = series(frames, m => mid(m[23], m[24]).y);
    const base = pct(hy, 0.1);
    const sig = hy.map(y => (y - base) / L);
    const reps = findReps(sig, t, 0.08, 0.3);
    if (!reps.length) return { view: 'fro', reps: [], metrics: [], notes: ['Nessuna ripetizione riconosciuta nella ripresa frontale.'], key: null };
    const vl = clean(series(frames, m => valgus(m, 'l'))), vr = clean(series(frames, m => valgus(m, 'r')));
    const stI = standingIdx(sig), cam = cameraRoll(frames, stI), roll = cam.roll;
    // allineamento di partenza di ciascun ginocchio (in piedi): il valgo misurato è l'aumento rispetto a questo
    const vBase = { l: pct(stI.map(i => vl[i]), 0.5), r: pct(stI.map(i => vr[i]), 0.5) };
    const pelS = clean(series(frames, m => Math.abs(pelvisC(m, roll)))), tlS = clean(series(frames, m => Math.abs(trunkLatC(m, roll))));
    const per = reps.map(r => {
      const p = r.peak, m = frames[p].lm || frames.find(f => f.lm).lm;
      const hm = mid(m[23], m[24]), am = mid(m[27], m[28]), stance = Math.max(1, Math.abs(m[27].x - m[28].x));
      const dx = hm.x - am.x;
      return {
        vl: maxIn(vl, r.start, r.end).v - vBase.l, vr: maxIn(vr, r.start, r.end).v - vBase.r,
        shift: Math.abs(dx) / stance * 100, shiftSide: towardSide(dx, m),
        pelvis: pelS[p], low: lowHipC(m, roll), tl: tlS[p], tlSide: towardSide(trunkLatC(m, roll), m),
        kar: Math.abs(m[25].x - m[26].x) / stance
      };
    });
    const g = k => per.map(x => x[k]);
    const vL = mean(g('vl')), vR = mean(g('vr'));
    const maj = (k) => { const c = { l: 0, r: 0 }; per.forEach(x => c[x[k]]++); return c.l >= c.r ? 'l' : 'r'; };
    const metrics = [
      M('sqf_dvr', 'Valgo ginocchio destro (aumento dalla posizione eretta)', '°', g('vr'), { dir: 'down', mdc: 5, side: 'r' }),
      M('sqf_dvl', 'Valgo ginocchio sinistro (aumento dalla posizione eretta)', '°', g('vl'), { dir: 'down', mdc: 5, side: 'l' }),
      M('sqf_dvasym', 'Differenza di valgo dx/sx', '°', per.map(x => Math.abs(x.vl - x.vr)), { dir: 'down', mdc: 5, asym: true }),
      M('sqf_shift', 'Spostamento laterale del bacino', '% base', g('shift'), { dir: 'down', mdc: 5, asym: true, sideTxt: 'verso ' + dirName(maj('shiftSide')) }),
      M('sqf_pelvis', 'Inclinazione del bacino al fondo', '°', g('pelvis'), { dir: 'down', mdc: 3, sideTxt: 'più basso a ' + sideShort(maj('low')) }),
      M('sqf_trunk', 'Inclinazione laterale del tronco', '°', g('tl'), { dir: 'down', mdc: 3, sideTxt: 'verso ' + dirName(maj('tlSide')) }),
      M('sqf_kar', 'Distanza ginocchia / distanza caviglie', '', g('kar'), { dir: 'up', mdc: 0.05, dec: 2 })
    ];
    const notes = [`Ripetizioni riconosciute: ${reps.length}. Il valgo è quanto il ginocchio va verso l'interno rispetto alla posizione eretta: dx ${Math.round(vR)}°, sx ${Math.round(vL)}° in media (negativo = verso l'esterno).`,
      `Allineamento in piedi, escluso dal calcolo: dx ${Math.round(vBase.r)}°, sx ${Math.round(vBase.l)}°.`];
    const rn = rollNote(cam); if (rn) notes.push(rn);
    const deep = reps.reduce((a, r) => sig[r.peak] > sig[a.peak] ? r : a, reps[0]);
    return { view: 'fro', reps, metrics, notes, key: deep.peak, base: vBase };
  }

  /* -------- SIT TO STAND -------- */
  function sitToStand(frames, opt) {
    const side = pickSide(frames), S = SIDE[side], t = frames.map(f => f.t);
    const L = legLenSide(frames, S);
    const hy = series(frames, m => m[S.h].y);
    const top = pct(hy, 0.9);
    const sig = hy.map(y => (top - y) / L);
    const reps = findReps(sig, t, 0.1, 0.3);
    const knee = clean(series(frames, m => 180 - ang3(m[S.h], m[S.k], m[S.a])));
    const trunk = clean(series(frames, m => vert(m[S.h], m[S.s])));
    const wristLow = series(frames, m => { const sh = m[S.s].y, hp = m[S.h].y; return m[S.w].v > 0.4 && m[S.w].y > sh + 0.6 * (hp - sh) ? 1 : 0; });
    if (!reps.length) return { view: 'lat', side, reps: [], metrics: [], notes: ['Nessuna alzata riconosciuta: il video deve iniziare con la persona seduta, ripresa di lato.'], key: null };
    const t0 = t[reps[0].start];
    const per = reps.map(r => {
      const wl = wristLow.slice(r.start, r.peak + 1).filter(x => x === 1).length / Math.max(1, r.peak - r.start + 1);
      return { rise: t[r.peak] - t[r.start], trunk: maxIn(trunk, r.start, r.peak).v, kext: minIn(knee, Math.max(r.start, r.peak - 3), Math.min(r.end, r.peak + 3)).v, hands: wl > 0.3 ? 1 : 0, tpk: t[r.peak] - t0 };
    });
    const g = k => per.map(x => x[k]);
    const metrics = [], notes = [`Lato ripreso: ${sideName(side)}. Alzate riconosciute: ${reps.length}.`];
    if ((opt && opt.protocol) === '30s') {
      const n = per.filter(x => x.tpk <= 30).length;
      metrics.push(Object.assign(M('sts_n30', 'Alzate in 30 secondi', '', [n], { dir: 'up', mdc: 2, dec: 0, norm: 'n30' })));
      if (t[t.length - 1] - t0 < 29) notes.push('Attenzione: il video dura meno di 30 secondi dall\'inizio della prima alzata.');
    } else {
      if (reps.length >= 5) metrics.push(M('sts_t5', 'Tempo per 5 alzate', 's', [per[4].tpk], { dir: 'down', mdc: 3.6, dec: 1, norm: 't5' }));
      else notes.push('Meno di 5 alzate riconosciute: tempo delle 5 alzate non calcolato.');
    }
    const n = per.length, k2 = Math.min(2, Math.floor(n / 2));
    const first = k2 ? mean(g('rise').slice(0, k2)) : NaN, last = k2 ? mean(g('rise').slice(n - k2)) : NaN;
    metrics.push(
      M('sts_rise', 'Durata media della fase di alzata', 's', g('rise'), { dir: 'down', mdc: 0.2, dec: 2 }),
      M('sts_trunk', 'Flessione max del tronco in alzata', '°', g('trunk'), { dir: 'none', mdc: 5 }),
      M('sts_kext', 'Ginocchio in piedi (0 = esteso)', '°', g('kext'), { dir: 'down', mdc: 5 }),
      M('sts_hands', 'Alzate con possibile uso delle mani', '', [g('hands').reduce((a, b) => a + b, 0)], { dir: 'down', mdc: 1, dec: 0 })
    );
    if (n >= 4) metrics.push(M('sts_fat', 'Rallentamento ultime vs prime alzate', '%', [(last - first) / first * 100], { dir: 'down', mdc: 10 }));
    const key = reps[0].start + Math.round((reps[0].peak - reps[0].start) / 2);
    return { view: 'lat', side, reps, metrics, notes, key };
  }

  /* -------- AFFONDO -------- */
  function lungeCommon(frames) {
    const t = frames.map(f => f.t), L = legLenBoth(frames);
    const hy = series(frames, m => mid(m[23], m[24]).y);
    const base = pct(hy, 0.1);
    const reps = findReps(hy.map(y => (y - base) / L), t, 0.07, 0.3);
    const lky = clean(series(frames, m => m[25].y)), rky = clean(series(frames, m => m[26].y));
    reps.forEach(r => { const dl = lky[r.peak] - lky[r.start], dr = rky[r.peak] - rky[r.start]; r.front = dl > dr ? 'r' : 'l'; r.depth = (hy[r.peak] - base) / L; });
    return { t, L, reps, base, hy };
  }
  function bySide(per, key) { const o = { l: [], r: [] }; per.forEach(x => { if (fin(x[key])) o[x.front].push(x[key]); }); return o; }
  function lungeFrontal(frames) {
    const { reps, hy } = lungeCommon(frames);
    if (!reps.length) return { view: 'fro', reps: [], metrics: [], notes: ['Nessun affondo riconosciuto nella ripresa frontale.'], key: null };
    const vl = clean(series(frames, m => valgus(m, 'l'))), vr = clean(series(frames, m => valgus(m, 'r')));
    const hx = clean(series(frames, m => mid(m[23], m[24]).x)), pw = pct(series(frames, m => dist(m[23], m[24])), 0.5);
    const stI = standingIdx(hy), cam = cameraRoll(frames, stI), roll = cam.roll;
    const vBase = { l: pct(stI.map(i => vl[i]), 0.5), r: pct(stI.map(i => vr[i]), 0.5) };
    const pelS = clean(series(frames, m => Math.abs(pelvisC(m, roll)))), tlS = clean(series(frames, m => Math.abs(trunkLatC(m, roll))));
    const per = reps.map(r => { return { front: r.front, dvalg: maxIn(r.front === 'l' ? vl : vr, r.start, r.end).v - vBase[r.front], pelvis: pelS[r.peak], tl: tlS[r.peak], sway: (maxIn(hx, r.start, r.end).v - minIn(hx, r.start, r.end).v) / pw * 100 }; });
    const metrics = [];
    [['dvalg', 'Valgo ginocchio anteriore (aumento)', '°', 5], ['pelvis', 'Inclinazione del bacino', '°', 3], ['tl', 'Inclinazione laterale del tronco', '°', 3], ['sway', 'Oscillazione laterale del bacino', '% bacino', 10]].forEach(([k, lab, u, mdc]) => {
      const s = bySide(per, k);
      ['r', 'l'].forEach(sd => { if (s[sd].length) metrics.push(M('luf_' + k + '_' + sd, `${lab} – ${sd === 'r' ? 'destra' : 'sinistra'} avanti`, u, s[sd], { dir: 'down', mdc, side: sd, pair: 'luf_' + k })); });
      if (s.l.length && s.r.length) metrics.push(M('luf_' + k + '_asym', `${lab} – differenza dx/sx`, u, [Math.abs(mean(s.l) - mean(s.r))], { dir: 'down', mdc, asym: true, pair: 'luf_' + k }));
    });
    const nl = per.filter(x => x.front === 'l').length, nr = per.length - nl;
    const notes = [`Affondi riconosciuti: ${per.length} (destra avanti: ${nr}, sinistra avanti: ${nl}).`];
    const rn = rollNote(cam); if (rn) notes.push(rn);
    if (!nl || !nr) notes.push('Per le asimmetrie servono affondi con entrambe le gambe avanti nello stesso video.');
    notes.push('Il valgo è misurato come aumento rispetto all\'allineamento in piedi.');
    return { view: 'fro', reps, metrics, notes, key: reps[0].peak, base: vBase };
  }
  function lungeLateral(frames) {
    const { reps } = lungeCommon(frames);
    if (!reps.length) return { view: 'lat', reps: [], metrics: [], notes: ['Nessun affondo riconosciuto nella ripresa laterale.'], key: null };
    const kf = s => clean(series(frames, m => 180 - ang3(m[SIDE[s].h], m[SIDE[s].k], m[SIDE[s].a])));
    const kl = kf('l'), kr = kf('r');
    const trunk = clean(series(frames, m => vert(mid(m[23], m[24]), mid(m[11], m[12]))));
    const tl = clean(series(frames, m => vert(m[27], m[25]))), tr = clean(series(frames, m => vert(m[28], m[26])));
    const per = reps.map(r => { const p = r.peak, f = r.front; return { front: f, knee: (f === 'l' ? kl : kr)[p], back: (f === 'l' ? kr : kl)[p], trunk: trunk[p], tib: (f === 'l' ? tl : tr)[p], depth: r.depth * 100 }; });
    const metrics = [];
    [['knee', 'Flessione ginocchio anteriore', '°', 5, 'up'], ['back', 'Flessione ginocchio posteriore', '°', 5, 'up'], ['depth', 'Profondità (discesa del bacino)', '% gamba', 3, 'up'], ['trunk', 'Inclinazione in avanti del tronco', '°', 5, 'down'], ['tib', 'Inclinazione tibia anteriore', '°', 5, 'none']].forEach(([k, lab, u, mdc, dir]) => {
      const s = bySide(per, k);
      ['r', 'l'].forEach(sd => { if (s[sd].length) metrics.push(M('lul_' + k + '_' + sd, `${lab} – ${sd === 'r' ? 'destra' : 'sinistra'} avanti`, u, s[sd], { dir, mdc, side: sd, pair: 'lul_' + k })); });
      if ((k === 'knee' || k === 'depth') && s.l.length && s.r.length) {
        const a = mean(s.l), b = mean(s.r);
        metrics.push(M('lul_' + k + '_lsi', `${lab} – simmetria (minore/maggiore)`, '%', [Math.min(a, b) / Math.max(a, b) * 100], { dir: 'up', mdc: 5, asym: true, pair: 'lul_' + k, weak: a < b ? 'l' : 'r' }));
      }
    });
    const nl = per.filter(x => x.front === 'l').length;
    const notes = [`Affondi riconosciuti: ${per.length} (destra avanti: ${per.length - nl}, sinistra avanti: ${nl}). La gamba lontana dalla camera è stimata con meno precisione.`];
    return { view: 'lat', reps, metrics, notes, key: reps[0].peak };
  }


  /* -------- CORSA SU TAPIS ROULANT (laterale) -------- */
  function runLateral(frames, opt) {
    opt = opt || {};
    const slow = opt.slow || 1, t = frames.map(f => f.t / slow), near = pickSide(frames), far = near === 'l' ? 'r' : 'l';
    const L = legLenSide(frames, SIDE[near]);
    const det = frames.filter(f => f.lm);
    if (det.length < 10) return { view: 'lat', reps: [], metrics: [], notes: ['Persona non riconosciuta.'], key: null };
    // direzione di corsa: punta del piede davanti al tallone
    const dir = Math.sign(mean(det.map(f => f.lm[SIDE[near].f].x - f.lm[SIDE[near].he].x))) || 1;
    const hm = clean(series(frames, m => mid(m[23], m[24]).y));
    const hmx = series(frames, m => mid(m[23], m[24]).x);
    const trunkS = clean(series(frames, m => { const h = mid(m[23], m[24]), s = mid(m[11], m[12]); return deg(Math.atan2((s.x - h.x) * dir, h.y - s.y)); }));
    function contacts(sd) {
      const S = SIDE[sd];
      const fy = fill(series(frames, m => (m[S.he].y + m[S.f].y) / 2));
      const g = pct(fy, 0.95), thr = 0.025 * L, out = [];
      let st = -1;
      for (let i = 0; i <= fy.length; i++) {
        const c = i < fy.length && fy[i] > g - thr;
        if (c && st < 0) st = i;
        if (!c && st >= 0) { const dur = t[i - 1] - t[st] + (t[1] - t[0]); if (i - st >= 2 && dur < 0.6 && st > 0 && i < fy.length) out.push({ ic: st, to: i - 1, ct: dur }); st = -1; }
      }
      return out;
    }
    const per = { l: [], r: [] }, strides = { l: [], r: [] };
    for (const sd of ['l', 'r']) {
      const S = SIDE[sd], cs = contacts(sd);
      const kf = clean(series(frames, m => 180 - ang3(m[S.h], m[S.k], m[S.a])));
      cs.forEach((c, j) => {
        const m = frames[c.ic].lm; if (!m) return;
        const a = m[S.a], k = m[S.k];
        per[sd].push({
          ct: c.ct * 1000,
          over: (a.x - hmx[c.ic]) * dir / L * 100,
          tib: deg(Math.atan2((a.x - k.x) * dir, a.y - k.y)),
          kic: kf[c.ic], kmax: maxIn(kf, c.ic, c.to).v,
          rear: m[S.he].y - m[S.f].y > 0.015 * L ? 1 : 0, ic: c.ic
        });
        if (j > 0) strides[sd].push(t[c.ic] - t[cs[j - 1].ic]);
      });
    }
    const notes = [];
    if (per[near].length < 3) return { view: 'lat', reps: [], metrics: [], notes: ['Meno di 3 appoggi riconosciuti: controlla che i piedi siano sempre visibili e che il video sia a velocità costante.'], key: null };
    // oscillazione verticale: escursione del bacino tra appoggi successivi della gamba vicina
    const osc = per[near].slice(1).map((x, j) => { const a = per[near][j].ic, b = x.ic; return maxIn(hm, a, b).v - minIn(hm, a, b).v; }).map(v => v / L * 100);
    const strideAll = [...strides.l, ...strides.r].filter(v => v > 0.4 && v < 1.6);
    const cad = strideAll.length ? 120 / pct(strideAll, 0.5) : NaN;
    const legCm = opt.height ? opt.height * 0.48 : 0;
    const metrics = [
      M('run_cad', 'Cadenza', 'passi/min', [cad], { dir: 'none', mdc: 3, dec: 0 }),
      legCm ? M('run_osc', 'Oscillazione verticale del bacino (circa)', 'cm', osc.map(v => v * legCm / 100), { dir: 'down', mdc: 1, dec: 1, ref: 'run_osc_cm' })
            : M('run_osc', 'Oscillazione verticale del bacino', '% gamba', osc, { dir: 'down', mdc: 1.5, dec: 1 }),
      M('run_trunk', 'Inclinazione in avanti del tronco', '°', [mean(trunkS)], { dir: 'none', mdc: 3 })
    ];
    const add = (k, lab, u, mdc, dir, dec) => {
      ['r', 'l'].forEach(sd => { const v = per[sd].map(x => x[k]); if (v.length >= 2) metrics.push(M('run_' + k + '_' + sd, `${lab} – ${sd === 'r' ? 'destro' : 'sinistro'}`, u, v, { dir, mdc, side: sd, pair: 'run_' + k, dec })); });
    };
    add('ct', 'Tempo di contatto', 'ms', 15, 'none', 0);
    add('over', 'Piede davanti al bacino all\'appoggio', '% gamba', 3, 'down', 0);
    add('tib', 'Inclinazione tibia all\'appoggio', '°', 4, 'down', 0);
    add('kic', 'Flessione ginocchio all\'appoggio', '°', 5, 'none', 0);
    add('kmax', 'Flessione ginocchio max in appoggio', '°', 5, 'none', 0);
    const both = per.l.length >= 2 && per.r.length >= 2;
    if (both) {
      const a = mean(per.l.map(x => x.ct)), b = mean(per.r.map(x => x.ct));
      metrics.push(M('run_ct_asym', 'Differenza tempo di contatto dx/sx', '%', [Math.abs(a - b) / ((a + b) / 2) * 100], { dir: 'down', mdc: 3, asym: true, pair: 'run_ct' }));
      metrics.push(M('run_kmax_asym', 'Differenza flessione max ginocchio dx/sx', '°', [Math.abs(mean(per.l.map(x => x.kmax)) - mean(per.r.map(x => x.kmax)))], { dir: 'down', mdc: 5, asym: true, pair: 'run_kmax' }));
    } else notes.push('Appoggi della gamba lontana non riconosciuti abbastanza: confronto destra/sinistra non disponibile.');
    const allP = [...per.l, ...per.r], rear = allP.filter(x => x.rear).length;
    notes.unshift(`Lato vicino alla camera: ${sideName(near)} (più preciso); appoggi riconosciuti: destro ${per.r.length}, sinistro ${per.l.length}. Appoggio di tallone in ${Math.round(rear / allP.length * 100)}% dei passi.`);
    notes.push('Il tempo di contatto è una stima (circa ±20–30 ms a 60 fotogrammi al secondo): usalo soprattutto per confronti nel tempo e tra destra e sinistra.');
    if (opt.speed) notes.push(`Velocità del tapis roulant: ${opt.speed} km/h${opt.incline ? ', pendenza ' + opt.incline + '%' : ''}. Confronta solo sessioni alla stessa velocità.`);
    const kp = per[near][Math.floor(per[near].length / 2)];
    const strideFrames = pct(per[near].slice(1).map((x, j) => x.ic - per[near][j].ic), 0.5);
    return { view: 'lat', side: near, reps: allP, metrics, notes, key: kp.ic, strideFrames };
  }


  /* -------- STEP-DOWN LATERALE (frontale, una gamba sul gradino) -------- */
  function lsdFrontal(frames) {
    const t = frames.map(f => f.t), L = legLenBoth(frames);
    const hy = series(frames, m => mid(m[23], m[24]).y);
    const base = pct(hy, 0.1);
    const sig = hy.map(y => (y - base) / L);
    const reps = findReps(sig, t, 0.04, 0.3).filter(r => !r.open);
    if (!reps.length) return { view: 'fro', reps: [], metrics: [], notes: ['Nessuna discesa riconosciuta: la persona deve essere in piedi sul gradino, ripresa di fronte, con il corpo intero in campo.'], key: null };
    const aly = clean(series(frames, m => m[27].y)), ary = clean(series(frames, m => m[28].y));
    const vl = clean(series(frames, m => valgus(m, 'l'))), vr = clean(series(frames, m => valgus(m, 'r')));
    // bacino: positivo quando scende l'anca della gamba libera
    const hipDrop = (m, st) => { const A = SIDE[st], B = SIDE[st === 'l' ? 'r' : 'l']; return deg(Math.atan2(m[B.h].y - m[A.h].y, Math.abs(m[B.h].x - m[A.h].x) || 1)); };
    const pdL = clean(series(frames, m => hipDrop(m, 'l'))), pdR = clean(series(frames, m => hipDrop(m, 'r')));
    const trS = clean(series(frames, m => { const hm = mid(m[23], m[24]), sm = mid(m[11], m[12]); return deg(Math.atan2(sm.x - hm.x, hm.y - sm.y)); }));
    const per = reps.map(r => {
      const free = (aly[r.peak] - aly[r.start]) > (ary[r.peak] - ary[r.start]) ? 'l' : 'r', st = free === 'l' ? 'r' : 'l';
      const v = st === 'l' ? vl : vr, pd = st === 'l' ? pdL : pdR;
      let tl = 0; for (let i = r.start; i <= r.end; i++) if (fin(trS[i])) tl = Math.max(tl, Math.abs(trS[i] - trS[r.start]));
      return { front: st, dvalg: maxIn(v, r.start, r.end).v - v[r.start], pelvis: maxIn(pd, r.start, r.end).v - pd[r.start], trunk: tl, depth: sig[r.peak] * 100, r };
    });
    const metrics = [];
    [['dvalg', 'Valgo del ginocchio in appoggio (aumento)', '°', 5, 'down', true], ['pelvis', 'Caduta del bacino dal lato libero', '°', 3, 'down', true], ['trunk', 'Inclinazione laterale del tronco', '°', 3, 'down', false], ['depth', 'Discesa del bacino', '% gamba', 3, 'none', false]].forEach(([k, lab, u, mdc, dir, asym]) => {
      const s = bySide(per, k);
      ['r', 'l'].forEach(sd => { if (s[sd].length) metrics.push(M('lsd_' + k + '_' + sd, `${lab} – appoggio ${sd === 'r' ? 'destro' : 'sinistro'}`, u, s[sd], { dir, mdc, side: sd, pair: 'lsd_' + k })); });
      if (asym && s.l.length && s.r.length) metrics.push(M('lsd_' + k + '_asym', `${lab} – differenza dx/sx`, u, [Math.abs(mean(s.l) - mean(s.r))], { dir: 'down', mdc, asym: true, pair: 'lsd_' + k }));
    });
    const nl = per.filter(x => x.front === 'l').length, nr = per.length - nl;
    const notes = [`Discese riconosciute: ${per.length} (in appoggio sulla destra: ${nr}, sulla sinistra: ${nl}). Valgo, bacino e tronco sono misurati come variazione rispetto alla posizione in piedi sul gradino.`];
    if (!nl || !nr) notes.push('Per il confronto destra/sinistra servono discese su entrambe le gambe nello stesso video.');
    const da = mean(per.filter(x => x.front === 'l').map(x => x.depth)), db = mean(per.filter(x => x.front === 'r').map(x => x.depth));
    if (fin(da) && fin(db) && Math.abs(da - db) > 4) notes.push('Le due gambe sono scese a profondità diverse: il confronto del valgo tra destra e sinistra è meno attendibile.');
    const deep = per.reduce((a, x) => x.depth > a.depth ? x : a, per[0]);
    return { view: 'fro', reps, metrics, notes, key: deep.r.peak, base: { l: vl[deep.r.start], r: vr[deep.r.start] } };
  }

  /* -------- SALTO CON CONTROMOVIMENTO (laterale): altezza dal tempo di volo -------- */
  function jumpLateral(frames, opt) {
    opt = opt || {};
    const slow = opt.slow || 1, side = pickSide(frames), S = SIDE[side], L = legLenSide(frames, S);
    // solo fotogrammi diversi dal precedente: un video a 30 fps letto a 60 ripete ogni fotogramma
    const F = frames.filter(f => !f.dup), oi = frames.map((f, i) => f.dup ? -1 : i).filter(i => i >= 0);
    const t = F.map(f => f.t / slow);
    const dur = t[t.length - 1] - t[0], fps = (F.length - 1) / Math.max(0.01, dur);
    const fy = fill(series(F, m => Math.max(m[S.he].y, m[S.f].y)));
    const kf = clean(series(F, m => 180 - ang3(m[S.h], m[S.k], m[S.a])));
    const ground = pct(fy, 0.5), thr = 0.025 * L, lim = ground - thr;
    const segs = []; let a = -1;
    for (let i = 0; i <= fy.length; i++) {
      const air = i < fy.length && fy[i] < lim;
      if (air && a < 0) a = i;
      if (!air && a >= 0) { const b = i - 1; if (a > 0 && i < fy.length && t[b] - t[a] > 0.08 && t[b] - t[a] < 1.2) segs.push([a, b]); a = -1; }
    }
    const notes = [];
    if (!segs.length) return { view: 'lat', side, reps: [], metrics: [], notes: ['Nessun salto riconosciuto: i piedi devono essere sempre visibili e il video deve iniziare con la persona ferma in piedi.'], key: null };
    // soglia in metri (2,5% della lunghezza della gamba): serve a riportare al suolo i passaggi di soglia
    const thrM = 0.025 * (opt.height ? opt.height / 100 * 0.47 : 0.85);
    const J = segs.map(([a, b]) => {
      const dt0 = t[a] - t[a - 1], dt1 = t[b + 1] - t[b];
      // istanti in cui il piede passa la soglia (interpolati tra due fotogrammi)
      const tc = t[a - 1] + dt0 * (fy[a - 1] - lim) / ((fy[a - 1] - fy[a]) || 1);
      const tl = t[b] + dt1 * (lim - fy[b]) / ((fy[b + 1] - fy[b]) || 1);
      // in volo il piede segue una parabola: il tempo sotto la soglia si aggiunge con la fisica del moto
      const tThr = Math.max(0, tl - tc), tf = Math.sqrt(tThr * tThr + 8 * thrM / 9.81), h = 9.81 * tf * tf / 8 * 100;
      let w0 = a; while (w0 > 0 && t[a] - t[w0] < 1.2) w0--;
      const low = maxIn(kf, w0, a).i;
      let st = low; while (st > w0 && kf[st] > kf[low] * 0.25) st--;
      let w1 = b + 1; while (w1 < kf.length - 1 && t[w1] - t[b + 1] < 0.5) w1++;
      const apex = minIn(fy, a, b).i;
      return { a, b, tf, h, cm: kf[low], land: maxIn(kf, b + 1, w1).v, kTake: kf[a - 1], kLand: kf[b + 1], st, low, apex, w1 };
    }).filter(j => j.h > 2 && j.h < 90);
    if (!J.length) return { view: 'lat', side, reps: [], metrics: [], notes: ['I salti riconosciuti non sono plausibili: controlla che i piedi siano ben visibili e che il video non sia rallentato (o indica di quanto).'], key: null };
    const hs = J.map(j => j.h), best = J.reduce((x, j) => j.h > x.h ? j : x, J[0]);
    const metrics = [
      M('jmp_best', 'Altezza del salto migliore', 'cm', [best.h], { dir: 'up', mdc: 3, dec: 1 }),
      M('jmp_h', 'Altezza media dei salti', 'cm', hs, { dir: 'up', mdc: 3, dec: 1 }),
      M('jmp_ft', 'Tempo di volo medio', 'ms', J.map(j => j.tf * 1000), { dir: 'up', mdc: 25, dec: 0 }),
      M('jmp_cm', 'Profondità del contromovimento (flessione ginocchio)', '°', J.map(j => j.cm), { dir: 'none', mdc: 5 }),
      M('jmp_land', 'Ammortizzazione all\'atterraggio (flessione ginocchio)', '°', J.map(j => j.land), { dir: 'none', mdc: 5 })
    ];
    const err = 9.81 * mean(J.map(j => j.tf)) / 4 * (1 / fps) / 2 * 100;
    notes.push(`Salti riconosciuti: ${J.length}. Fotogrammi reali al secondo: circa ${Math.round(fps)}; precisione stimata dell'altezza circa ±${err.toFixed(1).replace('.', ',')} cm.`);
    if (fps < 50) notes.push('Il video ha meno di 50 fotogrammi al secondo reali: per misure affidabili registra a 60 fps o in slow motion (e indica di quanto è rallentato).');
    if (J.some(j => j.kLand - j.kTake > 15)) notes.push('In almeno un salto l\'atterraggio è avvenuto con le ginocchia già piegate: il tempo di volo si allunga e l\'altezza risulta sovrastimata. Chiedi di atterrare con le gambe distese, come allo stacco.');
    const reps = J.map(j => ({ start: oi[j.st], peak: oi[j.a], end: oi[Math.min(j.w1, oi.length - 1)] }));
    return { view: 'lat', side, reps, metrics, notes, key: oi[best.apex],
      events: { start: oi[best.st], low: oi[best.low], take: oi[best.a], apex: oi[best.apex], land: oi[best.b + 1] } };
  }

  /* -------- Riferimenti di massima (modificabili) -------- */
  const REF = {
    sq_knee: { t: 'min', ok: 100, warn: 80 }, sq_hip: { t: 'min', ok: 90, warn: 70 }, sq_trunk: { t: 'max', ok: 45, warn: 55 },
    sq_tt: { t: 'max', ok: 15, warn: 25 }, sq_heel: { t: 'max', ok: 3, warn: 6 },
    sqf_vr: { t: 'max', ok: 10, warn: 15 }, sqf_vl: { t: 'max', ok: 10, warn: 15 }, sqf_vasym: { t: 'max', ok: 5, warn: 10 },
    sqf_shift: { t: 'max', ok: 10, warn: 20 }, sqf_pelvis: { t: 'max', ok: 5, warn: 8 }, sqf_trunk: { t: 'max', ok: 4, warn: 7 }, sqf_kar: { t: 'min', ok: 0.9, warn: 0.75 },
    sts_trunk: { t: 'max', ok: 55, warn: 65 }, sts_kext: { t: 'max', ok: 15, warn: 25 }, sts_hands: { t: 'max', ok: 0, warn: 1 }, sts_fat: { t: 'max', ok: 20, warn: 35 },
    luf_valg: { t: 'max', ok: 10, warn: 15 }, luf_valg_asym: { t: 'max', ok: 5, warn: 10 }, luf_pelvis: { t: 'max', ok: 5, warn: 8 }, luf_pelvis_asym: { t: 'max', ok: 4, warn: 6 },
    luf_tl: { t: 'max', ok: 5, warn: 8 }, luf_tl_asym: { t: 'max', ok: 3, warn: 5 }, luf_sway: { t: 'max', ok: 30, warn: 50 }, luf_sway_asym: { t: 'max', ok: 15, warn: 25 },
    run_osc: { t: 'max', ok: 12, warn: 15 }, run_osc_cm: { t: 'max', ok: 10, warn: 12 }, run_over: { t: 'max', ok: 15, warn: 25 }, run_tib: { t: 'max', ok: 10, warn: 15 },
    run_kic: { t: 'min', ok: 10, warn: 5 }, run_kmax: { t: 'min', ok: 35, warn: 28 }, run_trunk: { t: 'max', ok: 15, warn: 20 }, run_ct_asym: { t: 'max', ok: 4, warn: 8 }, run_kmax_asym: { t: 'max', ok: 5, warn: 8 },
    sqf_dvr: { t: 'max', ok: 10, warn: 15 }, sqf_dvl: { t: 'max', ok: 10, warn: 15 }, sqf_dvasym: { t: 'max', ok: 5, warn: 10 },
    luf_dvalg: { t: 'max', ok: 10, warn: 15 }, luf_dvalg_asym: { t: 'max', ok: 5, warn: 10 },
    lsd_dvalg: { t: 'max', ok: 10, warn: 15 }, lsd_dvalg_asym: { t: 'max', ok: 5, warn: 10 }, lsd_pelvis: { t: 'max', ok: 5, warn: 8 }, lsd_pelvis_asym: { t: 'max', ok: 4, warn: 6 }, lsd_trunk: { t: 'max', ok: 5, warn: 8 },
    lul_knee: { t: 'min', ok: 80, warn: 65 }, lul_knee_lsi: { t: 'min', ok: 90, warn: 80 }, lul_depth_lsi: { t: 'min', ok: 90, warn: 80 }, lul_trunk: { t: 'max', ok: 20, warn: 30 }
  };
  // 5xSTS: Bohannon 2006 (oltre = peggio della media); >15 s associato a cadute ricorrenti (Buatois 2008)
  const T5 = [[60, 69, 11.4], [70, 79, 12.6], [80, 89, 14.8]];
  // 30s chair stand: Rikli & Jones, range medio per età e sesso
  const N30 = { M: [[60, 14, 19], [65, 12, 18], [70, 12, 17], [75, 11, 17], [80, 10, 15], [85, 8, 14], [90, 7, 12]], F: [[60, 12, 17], [65, 11, 16], [70, 10, 15], [75, 10, 15], [80, 9, 14], [85, 8, 13], [90, 4, 11]] };
  function refFor(m, refs) { refs = refs || REF; return (m.ref && refs[m.ref]) || refs[m.k] || (m.pair && !m.asym ? refs[m.pair] : null) || (m.asym && m.pair ? refs[m.pair + '_asym'] : null) || null; }
  function evaluate(m, refs, ctx) {
    const v = m.v; ctx = ctx || {};
    if (!fin(v)) return { st: 'info', txt: '—' };
    if (m.norm === 't5') {
      const a = ctx.age, row = fin(a) && T5.find(r => a >= r[0] && a <= r[1]);
      if (!row) return { st: v > 15 ? 'bad' : 'info', txt: fin(a) && a >= 90 ? '>15 s: rischio cadute' : 'norme solo 60–89 anni' };
      return { st: v <= row[2] ? 'ok' : v <= 15 ? 'warn' : 'bad', txt: `≤${row[2]} s (${row[0]}–${row[1]} anni)` };
    }
    if (m.norm === 'n30') {
      const tab = N30[ctx.sex === 'F' ? 'F' : 'M'], a = ctx.age;
      if (!fin(a) || a < 60 || !ctx.sex) return { st: 'info', txt: 'norme 60–94 anni, serve sesso' };
      let row = tab[0]; tab.forEach(r => { if (a >= r[0]) row = r; });
      return { st: v < row[1] ? 'bad' : 'ok', txt: `${row[1]}–${row[2]} (${ctx.sex === 'F' ? 'donne' : 'uomini'} ${row[0]}+)` };
    }
    const r = refFor(m, refs);
    if (!r) return { st: 'info', txt: '' };
    const dec = m.dec != null ? m.dec : 0;
    // "Al limite": fuori dalla soglia di meno dell'errore di misura del parametro
    const tol = Math.min(m.mdc || 0, Math.abs(r.warn - r.ok) / 2);
    if (r.t === 'min') return { st: v >= r.ok ? 'ok' : v >= r.warn ? (r.ok - v < tol ? 'edge' : 'warn') : 'bad', txt: '≥ ' + r.ok.toFixed(dec) };
    return { st: v <= r.ok ? 'ok' : v <= r.warn ? (v - r.ok < tol ? 'edge' : 'warn') : 'bad', txt: '≤ ' + r.ok.toFixed(dec) };
  }
  // Confronto tra due sessioni
  function compare(a, b) {
    if (!fin(a.v) || !fin(b.v)) return { d: NaN, out: '—', st: 'info' };
    const d = b.v - a.v, mdc = a.mdc || 0;
    if (Math.abs(d) < mdc) return { d, out: 'Invariato', st: 'info' };
    if (a.dir === 'none') return { d, out: 'Cambiato', st: 'info' };
    const better = a.dir === 'up' ? d > 0 : d < 0;
    return { d, out: better ? 'Migliorato' : 'Peggiorato', st: better ? 'ok' : 'bad' };
  }
  // model: 'heavy' = modello di precisione per l'analisi dei video (non per il live, troppo lento)
  const TESTS = {
    squat: { name: 'Squat', sub: 'laterale + frontale', views: [['lat', 'Ripresa laterale', squatLateral], ['fro', 'Ripresa frontale', squatFrontal]], model: 'heavy' },
    lunge: { name: 'Affondo', sub: 'frontale + laterale', views: [['fro', 'Ripresa frontale', lungeFrontal], ['lat', 'Ripresa laterale', lungeLateral]], model: 'heavy' },
    lsd: { name: 'Step-down laterale', sub: 'su una gamba, frontale', views: [['fro', 'Ripresa frontale', lsdFrontal]], model: 'heavy' },
    jump: { name: 'Salto con contromovimento', sub: 'laterale, 60 fps o slow motion', views: [['lat', 'Ripresa laterale', jumpLateral]], fps: 60, maxDur: 15, maxDurSlow: 40 },
    run: { name: 'Corsa su tapis roulant', sub: 'laterale, 60 fps', views: [['lat', 'Ripresa laterale', runLateral]], fps: 60, maxDur: 12, maxDurSlow: 40 },
    sts: { name: 'Sit-to-stand', sub: '', views: [['lat', 'Ripresa laterale', sitToStand]], model: 'heavy', hidden: true }
  };
  const api = { lineAng, SIDE, TESTS, REF, T5, N30, ang3, vert, valgus, findReps, evaluate, compare, refFor, mean, squatLateral, squatFrontal, sitToStand, lungeFrontal, lungeLateral, runLateral, lsdFrontal, jumpLateral, detected, pct };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MA = api;
})(this);
