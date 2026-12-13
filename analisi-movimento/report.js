/* Report PDF per il cliente: costruito con jsPDF, senza DOM (funziona anche in Node per i test). */
(function (root) {
  'use strict';
  const fin = v => typeof v === 'number' && isFinite(v);
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const longDate = s => { if (!s) return ''; const [y, m, d] = s.split('-').map(Number); return `${d} ${MESI[m - 1]} ${y}`; };
  const shortDate = s => { if (!s) return ''; const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
  // il font standard del PDF non ha alcuni simboli
  const clean = s => String(s == null ? '' : s).replace(/≥\s?/g, 'almeno ').replace(/≤\s?/g, 'fino a ').replace(/→/g, '>').replace(/[‘’]/g, "'").replace(/[“”«»]/g, '"').replace(/[^\x00-\xff–—•€]/g, '');

  /* Nomi e spiegazioni in linguaggio semplice. ok = cosa va bene, ko = cosa migliorare. */
  const PL = {
    sq_knee: ['Profondità dello squat', 'Scendi con una buona profondità: il ginocchio si piega a sufficienza.', 'Lo squat resta piuttosto alto: il ginocchio si piega meno di quanto ci aspettiamo. Può dipendere dalla mobilità di caviglie e anche o dalla forza di quadricipiti e glutei.'],
    sq_hip: ['Piegamento delle anche', 'Le anche si piegano bene: il movimento parte correttamente dal bacino.', 'Le anche si piegano poco: il lavoro si concentra soprattutto sulle ginocchia.'],
    sq_trunk: ['Posizione del busto', 'Il busto resta ben controllato, senza piegarsi troppo in avanti.', 'Il busto si piega molto in avanti durante la discesa: aumenta il lavoro richiesto alla zona lombare.'],
    sq_tt: ['Equilibrio tra busto e gambe', 'Busto e tibie restano quasi paralleli: è il segno di un movimento equilibrato.', 'Busto e tibie non sono allineati: il peso tende a spostarsi troppo in avanti o indietro.'],
    sq_heel: ['Appoggio dei talloni', 'I talloni restano ben appoggiati a terra.', 'I talloni tendono a sollevarsi: spesso è un segno di caviglie poco mobili.'],
    sq_tibia: ['Avanzamento delle ginocchia', '', ''],
    sq_down: ['Durata della discesa', '', ''], sq_up: ['Durata della risalita', '', ''],
    sqf_vr: ['Allineamento del ginocchio destro', 'Il ginocchio destro resta in linea con il piede.', 'Scendendo, il ginocchio destro tende ad andare verso l\'interno. È da controllare perché aumenta il carico sulle strutture del ginocchio; spesso è legato alla forza dei glutei, in particolare del medio gluteo.'],
    sqf_vl: ['Allineamento del ginocchio sinistro', 'Il ginocchio sinistro resta in linea con il piede.', 'Scendendo, il ginocchio sinistro tende ad andare verso l\'interno. È da controllare perché aumenta il carico sulle strutture del ginocchio; spesso è legato alla forza dei glutei, in particolare del medio gluteo.'],
    sqf_dvr: ['Allineamento del ginocchio destro', 'Scendendo, il ginocchio destro resta in linea con il piede.', 'Scendendo, il ginocchio destro tende ad andare verso l\'interno rispetto a come lo tieni in piedi. È da controllare perché aumenta il carico sulle strutture del ginocchio; spesso è legato alla forza dei glutei, in particolare del medio gluteo.'],
    sqf_dvl: ['Allineamento del ginocchio sinistro', 'Scendendo, il ginocchio sinistro resta in linea con il piede.', 'Scendendo, il ginocchio sinistro tende ad andare verso l\'interno rispetto a come lo tieni in piedi. È da controllare perché aumenta il carico sulle strutture del ginocchio; spesso è legato alla forza dei glutei, in particolare del medio gluteo.'],
    sqf_dvasym: ['Simmetria tra le ginocchia', 'Le due ginocchia si muovono in modo simile.', 'Le due ginocchia si comportano in modo diverso: una va più verso l\'interno dell\'altra.'],
    luf_dvalg: ['Allineamento del ginocchio avanti', 'Il ginocchio della gamba avanti resta in linea con il piede.', 'Il ginocchio della gamba avanti tende ad andare verso l\'interno durante l\'affondo.'],
    luf_dvalg_asym: ['Simmetria del ginocchio tra destra e sinistra', 'Il ginocchio si comporta in modo simile con le due gambe.', 'Il ginocchio si comporta in modo diverso tra destra e sinistra.'],
    lsd_dvalg: ['Allineamento del ginocchio in appoggio', 'Scendendo dal gradino il ginocchio resta in linea con il piede.', 'Scendendo dal gradino il ginocchio tende ad andare verso l\'interno: il controllo di anca e ginocchio su una gamba sola è da allenare, in particolare la forza dei glutei.'],
    lsd_dvalg_asym: ['Simmetria tra le due gambe (ginocchio)', 'Le due gambe controllano il ginocchio in modo simile.', 'Una gamba controlla il ginocchio meno bene dell\'altra: c\'è una differenza tra destra e sinistra da recuperare.'],
    lsd_pelvis: ['Stabilità del bacino su una gamba', 'Il bacino resta orizzontale mentre scendi.', 'Mentre scendi il bacino cade dal lato della gamba libera: è il segno di un medio gluteo che fatica a sostenere il peso.'],
    lsd_pelvis_asym: ['Simmetria del bacino tra destra e sinistra', 'Il bacino si comporta in modo simile sulle due gambe.', 'Il bacino è meno stabile quando sei in appoggio su una delle due gambe.'],
    lsd_trunk: ['Busto su una gamba', 'Il busto resta dritto mentre scendi.', 'Mentre scendi il busto si piega di lato per compensare.'],
    lsd_depth: ['Profondità della discesa', '', ''],
    jmp_best: ['Altezza del salto migliore', '', ''], jmp_h: ['Altezza media dei salti', '', ''], jmp_ft: ['Tempo in aria', '', ''],
    jmp_cm: ['Piegamento prima del salto', '', ''], jmp_land: ['Ammortizzazione all\'atterraggio', '', ''],
    sqf_vasym: ['Simmetria tra le ginocchia', 'Le due ginocchia si muovono in modo simile.', 'Le due ginocchia si comportano in modo diverso: una va più verso l\'interno dell\'altra.'],
    sqf_shift: ['Distribuzione del peso', 'Il peso è distribuito in modo equilibrato tra le due gambe.', 'Il bacino si sposta di lato ({s}): tendi a caricare di più una gamba.'],
    sqf_pelvis: ['Posizione del bacino', 'Il bacino resta orizzontale.', 'Il bacino si inclina ({s}).'],
    sqf_trunk: ['Busto visto di fronte', 'Il busto resta dritto, senza piegarsi di lato.', 'Il busto si inclina di lato ({s}).'],
    sqf_kar: ['Apertura delle ginocchia', 'Le ginocchia restano larghe almeno quanto i piedi.', 'Le ginocchia si avvicinano tra loro più dei piedi.'],
    sts_t5: ['Tempo per alzarti 5 volte dalla sedia', 'Il tempo è nella media per la tua età.', 'Il tempo è più lento della media per la tua età: la forza delle gambe è un obiettivo su cui lavorare.'],
    sts_n30: ['Alzate dalla sedia in 30 secondi', 'Il numero di alzate è nella media per la tua età.', 'Il numero di alzate è sotto la media per la tua età: la forza delle gambe è un obiettivo su cui lavorare.'],
    sts_rise: ['Durata di ogni alzata', '', ''],
    sts_trunk: ['Busto quando ti alzi', 'Usi il busto in modo controllato per alzarti.', 'Per alzarti porti il busto molto in avanti: compensi con lo slancio una parte della forza delle gambe.'],
    sts_kext: ['Ginocchia in piedi', 'In piedi distendi completamente le ginocchia.', 'In piedi le ginocchia restano un po\' piegate.'],
    sts_hands: ['Uso delle mani', 'Ti alzi senza aiutarti con le mani.', 'In alcune alzate ti aiuti con le mani.'],
    sts_fat: ['Resistenza', 'Mantieni la stessa velocità dall\'inizio alla fine.', 'Le ultime alzate sono più lente delle prime: la resistenza delle gambe è da allenare.'],
    luf_valg: ['Allineamento del ginocchio avanti', 'Il ginocchio della gamba avanti resta in linea con il piede.', 'Il ginocchio della gamba avanti tende ad andare verso l\'interno.'],
    luf_valg_asym: ['Simmetria del ginocchio tra destra e sinistra', 'Il ginocchio si comporta in modo simile con le due gambe.', 'Il ginocchio si comporta in modo diverso tra destra e sinistra.'],
    luf_pelvis: ['Bacino nell\'affondo', 'Il bacino resta orizzontale.', 'Il bacino si inclina durante l\'affondo.'],
    luf_pelvis_asym: ['Simmetria del bacino tra destra e sinistra', 'Il bacino si comporta in modo simile con le due gambe.', 'Il bacino si comporta in modo diverso tra destra e sinistra.'],
    luf_tl: ['Busto nell\'affondo, visto di fronte', 'Il busto resta dritto.', 'Il busto si piega di lato durante l\'affondo.'],
    luf_tl_asym: ['Simmetria del busto tra destra e sinistra', 'Il busto si comporta in modo simile con le due gambe.', 'Il busto si comporta in modo diverso tra destra e sinistra.'],
    luf_sway: ['Stabilità del bacino', 'Il bacino resta stabile durante l\'affondo.', 'Il bacino oscilla di lato durante l\'affondo: l\'equilibrio è da allenare.'],
    luf_sway_asym: ['Stabilità tra destra e sinistra', 'La stabilità è simile con le due gambe.', 'Una gamba è meno stabile dell\'altra.'],
    lul_knee: ['Piegamento del ginocchio avanti', 'Il ginocchio della gamba avanti si piega a sufficienza.', 'Il ginocchio della gamba avanti si piega poco: l\'affondo resta corto.'],
    lul_back: ['Piegamento del ginocchio dietro', '', ''], lul_depth: ['Profondità dell\'affondo', '', ''], lul_tib: ['Avanzamento del ginocchio avanti', '', ''],
    lul_trunk: ['Busto nell\'affondo', 'Il busto resta ben eretto.', 'Il busto si piega molto in avanti durante l\'affondo.'],
    lul_knee_lsi: ['Simmetria del piegamento del ginocchio', 'Le due gambe lavorano in modo simile.', 'Una gamba si piega meno dell\'altra: c\'è una differenza tra destra e sinistra da recuperare.'],
    lul_depth_lsi: ['Simmetria della profondità', 'Scendi in modo simile con le due gambe.', 'Con una gamba scendi meno che con l\'altra: c\'è una differenza tra destra e sinistra da recuperare.'],
    run_cad: ['Cadenza (passi al minuto)', '', ''],
    run_osc: ['Rimbalzo verticale', 'Il rimbalzo verso l\'alto a ogni passo è contenuto: corri in modo economico.', 'A ogni passo rimbalzi molto verso l\'alto: una parte dell\'energia va in salita invece che in avanti.'],
    run_trunk: ['Inclinazione del busto', 'Il busto ha un\'inclinazione adeguata.', 'Il busto è molto inclinato in avanti.'],
    run_ct: ['Tempo di appoggio a terra', '', ''],
    run_over: ['Appoggio del piede rispetto al corpo', 'Il piede atterra vicino al corpo.', 'Il piede atterra molto davanti al corpo: si crea un effetto frenata a ogni passo.'],
    run_tib: ['Tibia all\'appoggio', 'All\'appoggio la tibia è quasi verticale.', 'All\'appoggio il piede è molto davanti al ginocchio: il passo frena.'],
    run_kic: ['Ginocchio all\'appoggio', 'Atterri con il ginocchio leggermente piegato, come dovrebbe.', 'Atterri con il ginocchio quasi teso: assorbi meno l\'impatto.'],
    run_kmax: ['Ammortizzazione del ginocchio', 'Il ginocchio ammortizza bene durante l\'appoggio.', 'Il ginocchio si piega poco durante l\'appoggio: il passo è rigido.'],
    run_ct_asym: ['Simmetria degli appoggi', 'Le due gambe restano a terra per un tempo simile.', 'Una gamba resta a terra più a lungo dell\'altra.'],
    run_kmax_asym: ['Simmetria dell\'ammortizzazione', 'Le due ginocchia ammortizzano in modo simile.', 'Le due ginocchia ammortizzano in modo diverso.']
  };
  function baseKey(m) {
    if (PL[m.k]) return m.k;
    if (m.asym && m.pair && PL[m.pair + '_asym']) return m.pair + '_asym';
    if (m.pair && PL[m.pair]) return m.pair;
    return null;
  }
  function plain(m) {
    const b = baseKey(m), e = b ? PL[b] : [m.label, '', ''];
    let name = e[0];
    if (m.side && !m.k.startsWith('sqf_')) {
      const sd = m.side === 'r' ? 'destra' : 'sinistra';
      name += m.k.startsWith('run_') ? (m.side === 'r' ? ' (gamba destra)' : ' (gamba sinistra)') : m.k.startsWith('lsd_') ? (m.side === 'r' ? ' (in appoggio sulla destra)' : ' (in appoggio sulla sinistra)') : ` (${sd} avanti)`;
    }
    const s = m.sideTxt || '';
    return { name, ok: e[1], ko: (e[2] || '').replace('{s}', s).replace(' ()', '') };
  }
  function fmt(m, v) {
    v = v == null ? m.v : v; if (!fin(v)) return '-';
    const d = m.dec != null ? m.dec : (m.u === 's' ? 1 : 0); if (Math.abs(v) < 0.5 * 10 ** -d) v = 0;
    const u = m.u === '°' ? '°' : m.u === '% gamba' ? '%' : m.u === '% base' ? '%' : m.u === '% bacino' ? '%' : m.u ? ' ' + m.u : '';
    return v.toFixed(d).replace('.', ',') + u;
  }

  function build(jsPDF, d) {
    const MA = d.MA, refs = d.refs, ctx = d.ctx || {};
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = 210, H = 297, M = 16, CW = W - 2 * M;
    const C = { ink: [20, 33, 46], mute: [92, 104, 117], band: [46, 78, 107], acc: [91, 141, 184], chip: [62, 96, 128], light: [214, 230, 243], ok: [24, 121, 74], warn: [214, 150, 20], bad: [196, 50, 15], line: [214, 216, 220], soft: [232, 241, 248], okZ: [196, 230, 210], warnZ: [250, 226, 170], badZ: [246, 200, 188] };
    const fill = c => doc.setFillColor(c[0], c[1], c[2]), stroke = c => doc.setDrawColor(c[0], c[1], c[2]), color = c => doc.setTextColor(c[0], c[1], c[2]);
    const font = (sz, st) => { doc.setFont('helvetica', st || 'normal'); doc.setFontSize(sz); };
    const text = (s, x, y, o) => doc.text(clean(s), x, y, o);
    const wrap = (s, w) => doc.splitTextToSize(clean(s), w);
    const all = [];
    for (const [k, v] of Object.entries(d.session.views || {})) for (const m of v.metrics || []) all.push(Object.assign({ view: k }, m, { e: MA.evaluate(m, refs, ctx) }));
    const good = all.filter(m => m.e.st === 'ok' && plain(m).ok), work = all.filter(m => (m.e.st === 'warn' || m.e.st === 'bad') && plain(m).ko);
    work.sort((a, b) => (b.e.st === 'bad') - (a.e.st === 'bad'));
    good.sort((a, b) => (a.asym ? 0 : 1) - (b.asym ? 0 : 1));

    /* ---- intestazione ---- */
    fill(C.band); doc.rect(0, 0, W, 72, 'F');
    fill(C.light); doc.circle(M + 1.6, 17.4, 1.6, 'F');
    font(10, 'bold'); color(C.light); text('Valutazione del movimento', M + 5, 18.5);
    const nThumb = Object.values(d.session.views || {}).filter(v => v.thumb).slice(0, 2).length;
    const avail = W - M - nThumb * 51 - M - 2;
    let ts = 30; font(ts, 'bold'); while (doc.getTextWidth(clean(d.testName)) > avail && ts > 16) { ts -= 1; font(ts, 'bold'); }
    color([255, 255, 255]); text(d.testName, M, 33);
    font(11); color(C.light);
    doc.text(wrap([d.client.name, longDate(d.session.date), fin(ctx.age) ? ctx.age + ' anni' : ''].filter(Boolean).join('  •  '), avail)[0], M, 41);
    const extra = []; if (d.session.speed) extra.push(`tapis roulant ${String(d.session.speed).replace('.', ',')} km/h${d.session.incline ? ', pendenza ' + d.session.incline + '%' : ''}`);
    if (d.session.protocol === '30s') extra.push('protocollo 30 secondi'); else if (d.session.protocol === '5x') extra.push('protocollo 5 alzate');
    if (extra.length) { font(9.5); color(C.light); text(extra.join('  •  '), M, 47); }
    // riquadri di sintesi
    const chip = (x, n, lab, c) => { fill(C.chip); doc.roundedRect(x, 52, 37, 14, 2.5, 2.5, 'F'); font(17, 'bold'); color(c); text(String(n), x + 3.5, 61.6); font(8); color(C.light); const l = wrap(lab, 21); doc.text(l, x + 12.5, l.length > 1 ? 57.8 : 60); };
    chip(M, good.length, good.length === 1 ? 'punto di forza' : 'punti di forza', [150, 225, 180]);
    chip(M + 40, work.length, work.length === 1 ? 'aspetto su cui lavorare' : 'aspetti su cui lavorare', work.length ? [255, 196, 140] : [150, 225, 180]);
    // scheletri
    const thumbs = Object.values(d.session.views || {}).map(v => v.thumb).filter(Boolean).slice(0, 2);
    const th = 60, tw = th * 0.8; let tx = W - M - thumbs.length * tw - (thumbs.length - 1) * 3;
    thumbs.forEach(src => { try { doc.addImage(src, 'JPEG', tx, 6, tw, th); } catch (e) { } tx += tw + 3; });

    /* ---- corpo ---- */
    let y = 84, page = 1;
    const footer = () => {
      stroke(C.line); doc.setLineWidth(0.2); doc.line(M, H - 16, W - M, H - 16);
      font(7.5); color(C.mute);
      text((d.prof ? d.prof + '  •  ' : '') + 'Report del ' + longDate(d.today), M, H - 11.5);
      text('Pagina ' + page, W - M, H - 11.5, { align: 'right' });
      doc.text(wrap('Valutazione con analisi video 2D: i valori sono stime con un errore di alcuni gradi, utili soprattutto per seguire i progressi nel tempo. Non sostituisce una valutazione medica.', CW), M, H - 8);
    };
    const need = h => { if (y + h > H - 22) { footer(); doc.addPage(); page++; y = 18; font(9); color(C.mute); text(`${d.testName}  •  ${d.client.name}  •  ${shortDate(d.session.date)}`, M, 12); } };
    const heading = (t, c) => { need(16); fill(c || C.acc); doc.rect(M, y - 4.2, 3, 5.2, 'F'); font(14, 'bold'); color(C.ink); text(t, M + 6, y); y += 7; };
    const item = (title, value, desc, c) => {
      font(10.5, 'bold'); const tl = wrap(title, CW - 34); font(9.5); const dl = desc ? wrap(desc, CW - 6) : [];
      need(tl.length * 4.8 + dl.length * 4.3 + 4);
      fill(c); doc.circle(M + 1.4, y - 1.3, 1.4, 'F');
      font(10.5, 'bold'); color(C.ink); doc.text(tl, M + 5, y);
      if (value) { font(10.5, 'bold'); color(c); text(value, W - M, y, { align: 'right' }); }
      y += tl.length * 4.8;
      if (dl.length) { font(9.5); color(C.mute); doc.text(dl, M + 5, y); y += dl.length * 4.3; }
      y += 2.8;
    };

    heading('Cosa va bene', C.ok);
    if (good.length) good.slice(0, 6).forEach(m => { const p = plain(m); item(p.name, '', p.ok, C.ok); });
    else { font(10); color(C.mute); text('In questa valutazione non ci sono ancora valori nella norma: è il punto di partenza su cui costruire.', M, y); y += 7; }
    y += 3;
    heading('Su cosa lavoriamo', C.band);
    if (work.length) work.forEach(m => { const p = plain(m); item(p.name, fmt(m) + '  (obiettivo ' + clean(m.e.txt) + ')', p.ko, m.e.st === 'bad' ? C.bad : C.warn); });
    else { font(10); color(C.mute); text('Nessun aspetto critico emerso in questa valutazione.', M, y); y += 7; }

    // sequenza del movimento (kinogramma)
    const kinos = Object.entries(d.session.views || {}).filter(([, v]) => v.kino);
    if (kinos.length) {
      y += 3; heading('Il movimento', C.acc);
      kinos.forEach(([k, v]) => {
        const ih = CW / 4; need(ih + 9);
        font(9); color(C.mute); text(k === 'lat' ? 'Ripresa laterale' : 'Ripresa frontale', M, y); y += 2.5;
        try { doc.addImage(v.kino, 'JPEG', M, y, CW, ih); } catch (e) { }
        y += ih + 6;
      });
    }

    if (d.note && d.note.trim()) {
      y += 3; heading('Indicazioni', C.acc);
      font(10); const nl = wrap(d.note.trim(), CW - 10);
      const bh = nl.length * 4.1 + 6; need(bh + 2);
      fill(C.soft); doc.roundedRect(M, y - 4, CW, bh, 2.5, 2.5, 'F');
      color(C.ink); doc.text(nl, M + 5, y + 1.5); y += bh + 2;
    }

    if (d.prev) {
      y += 3; need(90); heading('Rispetto al ' + shortDate(d.prev.date), C.acc);
      // foto prima/dopo, stessa fase del movimento
      const pairs = ['lat', 'fro'].filter(k => d.prev.views && d.prev.views[k] && d.prev.views[k].thumb && d.session.views[k] && d.session.views[k].thumb);
      if (pairs.length) {
        const n = pairs.length * 2, gap = 4, iw = Math.min(pairs.length === 1 ? 62 : 44, (CW - gap * (n - 1)) / n), ih = iw * 1.25;
        need(ih + 10); let x = M;
        pairs.forEach(k => [[d.prev, shortDate(d.prev.date)], [d.session, shortDate(d.session.date)]].forEach(([ss, lab], j) => {
          try { doc.addImage(ss.views[k].thumb, 'JPEG', x, y - 2, iw, ih); } catch (e) { }
          font(8.5, j ? 'bold' : 'normal'); color(j ? C.ink : C.mute); text((k === 'lat' ? 'Laterale' : 'Frontale') + ' - ' + lab, x, y + ih + 2.5);
          x += iw + gap;
        }));
        y += ih + 9;
      }
      const pm = []; for (const v of Object.values(d.prev.views || {})) for (const m of v.metrics || []) pm.push(m);
      const rows = all.map(m => { const p = pm.find(x => x.k === m.k); if (!p) return null; const r = MA.compare(p, m); return { m, p, r }; }).filter(Boolean);
      const shown = rows.filter(x => x.r.st !== 'info').concat(rows.filter(x => x.r.st === 'info' && x.m.dir !== 'none')).slice(0, 10);
      need(Math.min(shown.length, 6) * 7 + 8);
      if (!shown.length) { font(10); color(C.mute); text('Nessun parametro confrontabile tra le due valutazioni.', M, y); y += 7; }
      shown.forEach(({ m, p, r }) => {
        need(7); font(10); color(C.ink); doc.text(wrap(plain(m).name, 92)[0], M, y);
        color(C.mute); text(fmt(p), M + 110, y, { align: 'right' }); text('>', M + 115, y); color(C.ink); font(10, 'bold'); text(fmt(m), M + 132, y, { align: 'right' });
        const lab = r.st === 'ok' ? 'migliorato' : r.st === 'bad' ? 'peggiorato' : r.out === 'Cambiato' ? 'cambiato' : 'stabile';
        font(9.5, 'bold'); color(r.st === 'ok' ? C.ok : r.st === 'bad' ? C.bad : C.mute); text(lab, W - M, y, { align: 'right' });
        stroke(C.line); doc.setLineWidth(0.15); doc.line(M, y + 2.4, W - M, y + 2.4); y += 7;
      });
      font(8); color(C.mute); need(6); doc.text(wrap('"Stabile" significa che la differenza è più piccola dell\'errore di misura.', CW), M, y); y += 6;
    }

    /* ---- numeri con barre ---- */
    y += 3; heading('I tuoi numeri', C.acc);
    font(8); color(C.mute); need(6); text('Verde: nella norma  •  giallo: da osservare  •  rosso: da migliorare. Il segno nero è il tuo valore.', M, y); y += 6;
    all.forEach(m => {
      need(9); const p = plain(m), r = MA.refFor(m, refs);
      font(9.5); color(C.ink); doc.text(wrap(p.name, 80)[0], M, y);
      font(9.5, 'bold'); text(fmt(m), M + 104, y, { align: 'right' });
      const gx = M + 110, gw = CW - 110, gy = y - 3;
      if (r && fin(m.v) && r.t) {
        let lo, hi; const span = Math.abs(r.ok - r.warn) || 1;
        if (r.t === 'max') { lo = Math.min(0, m.v); hi = Math.max(r.warn + span * 1.5, m.v * 1.08); } else { lo = Math.min(r.warn - span * 1.5, m.v); hi = Math.max(r.ok + span * 1.5, m.v * 1.05); }
        const X = v => gx + Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * gw;
        const zones = r.t === 'max' ? [[lo, r.ok, C.okZ], [r.ok, r.warn, C.warnZ], [r.warn, hi, C.badZ]] : [[lo, r.warn, C.badZ], [r.warn, r.ok, C.warnZ], [r.ok, hi, C.okZ]];
        zones.forEach(([a, b, c]) => { if (b > a) { fill(c); doc.rect(X(a), gy, Math.max(0.2, X(b) - X(a)), 3.6, 'F'); } });
        fill(C.ink); const mx = X(m.v); doc.rect(mx - 0.6, gy - 1.2, 1.2, 6, 'F');
      } else if (m.norm && fin(m.v)) {
        const e = m.e; font(8.5, 'bold'); color(e.st === 'ok' ? C.ok : e.st === 'bad' ? C.bad : e.st === 'warn' ? C.warn : C.mute); text(e.st === 'info' ? clean(e.txt) : 'riferimento ' + clean(e.txt), gx, y);
      } else { font(8.5); color(C.mute); text('nessun riferimento: si segue nel tempo', gx, y); }
      y += 6.4;
    });
    footer();
    return doc;
  }
  const api = { build, plain, PL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Report = api;
})(this);
