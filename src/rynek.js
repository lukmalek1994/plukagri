/* ===================== INFORMACJE RYNKOWE (stopy, oczekiwania, inflacja, obligacje, kursy) =====================
   Dane przygotowuje codziennie GitHub Actions (scripts/rynek.py → dane/rynek.json w repozytorium).
   Aplikacja tylko je odczytuje – bez kluczy i bez zapytań do zewnętrznych serwisów z przeglądarki. */
const RYNEK_URL = 'https://raw.githubusercontent.com/lukmalek1994/plukagri/main/dane/rynek.json';
const RYNEK_ACTIONS = 'https://github.com/lukmalek1994/plukagri/actions/workflows/rynek.yml';
const RYNEK_TYDZ_URL = 'https://raw.githubusercontent.com/lukmalek1994/plukagri/main/dane/tydzien.json';
const RYNEK = { dane: null, tydz: null, ts: 0, loading: false, err: '', proba: false };
try { const c = JSON.parse(localStorage.getItem('rynek_cache') || 'null'); if (c && c.dane) { RYNEK.dane = c.dane; RYNEK.tydz = c.tydz || null; RYNEK.ts = c.ts || 0; } } catch (e) { }

async function rynekPobierz(force) {
  if (RYNEK.loading) return; RYNEK.loading = true; RYNEK.err = '';
  try {
    let r = await fetch(RYNEK_URL + '?t=' + Math.floor(Date.now() / 60000), { cache: 'no-store' });
    if (!r.ok) r = await fetch('dane/rynek.json', { cache: 'no-store' });   // zapasowo: kopia na stronie
    if (!r.ok) throw new Error(r.status === 404 ? 'brak pliku z danymi – uruchom pierwsze pobranie w GitHub Actions' : 'HTTP ' + r.status);
    RYNEK.dane = await r.json(); RYNEK.ts = Date.now();
    try {   // przegląd tygodniowy (oczekiwania z FedWatch, FRA, konsensus) – plik może jeszcze nie istnieć
      let t = await fetch(RYNEK_TYDZ_URL + '?t=' + Math.floor(Date.now() / 60000), { cache: 'no-store' });
      if (!t.ok) t = await fetch('dane/tydzien.json', { cache: 'no-store' });
      if (t.ok) RYNEK.tydz = await t.json();
    } catch (e) { }
    try { localStorage.setItem('rynek_cache', JSON.stringify({ dane: RYNEK.dane, tydz: RYNEK.tydz, ts: RYNEK.ts })); } catch (e) { }
    if (force) toast('Dane rynkowe odświeżone');
  } catch (e) { RYNEK.err = e.message || String(e); if (force) toast('Nie udało się pobrać danych: ' + RYNEK.err); }
  RYNEK.loading = false; if (RYNEK.tydz) RYNEK.proba = false;
  if (ROUTE === 'rynek') render();
}

/* ---------- formatowanie ---------- */
const rPr = (v, d = 2) => (v === null || v === undefined || !isFinite(v)) ? '–' : Number(v).toFixed(d).replace('.', ',') + '%';
const rPb = v => (v === null || v === undefined || !isFinite(v)) ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))} pb`;
const rPbTxt = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))} pb`;
const rDni = d => Math.round((new Date(d + 'T00:00:00') - new Date(todayStr() + 'T00:00:00')) / 864e5);
const rDniTxt = n => n === 0 ? 'dziś' : n === 1 ? 'jutro' : n < 0 ? `${-n} dni temu` : `za ${n} dni`;
const rData = d => { if (!d) return '–'; const x = new Date(d + 'T00:00:00'); return x.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: x.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }); };
const rLast = s => s && s.length ? s[s.length - 1] : null;
const rAgo = (s, dni) => { if (!s || !s.length) return null; const last = new Date(rLast(s)[0]); const cel = new Date(last.getTime() - dni * 864e5).toISOString().slice(0, 10); let b = null; for (const p of s) { if (p[0] <= cel) b = p; else break; } return b; };
const rMies = m => { const [y, mm] = String(m).split('-'); return ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'][+mm - 1] + ' ' + y; };
const rOd = s => s ? s.map(p => [p[0].length === 7 ? p[0] + '-01' : p[0], p[1] / 100]) : [];
// stopy banków jako „schodki” (wartość obowiązuje do następnej zmiany), od podanej daty do dziś
function rSchodki(h, od) {
  if (!h || !h.length) return [];
  const out = []; let cur = null;
  const dzienPrzed = d => new Date(new Date(d + 'T00:00:00Z').getTime() - 864e5).toISOString().slice(0, 10);
  for (const [d, v] of h) {
    if (d <= od) { cur = v; continue; }
    if (!out.length && cur !== null) out.push([od, cur]);
    if (out.length) out.push([dzienPrzed(d), out[out.length - 1][1]]);
    out.push([d, v]);
  }
  if (!out.length && cur !== null) out.push([od, cur]);
  if (out.length) out.push([todayStr(), out[out.length - 1][1]]);
  return out.map(p => [p[0], p[1] / 100]);
}
const rOdData = lata => { const d = new Date(); d.setFullYear(d.getFullYear() - lata); return d.toISOString().slice(0, 10); };

/* ---------- obligacje skarbowe z portfela: od czego zależy oprocentowanie ---------- */
const OS_TYPY = {
  OTS: { n: '3-miesięczne, stałe', z: 'stałe' }, TOS: { n: '3-letnie, stałe', z: 'stałe' },
  ROR: { n: '1-roczne, zmienne', z: 'NBP' }, DOR: { n: '2-letnie, zmienne', z: 'NBP' },
  COI: { n: '4-letnie, indeksowane', z: 'CPI' }, EDO: { n: '10-letnie, indeksowane', z: 'CPI' },
  ROS: { n: '6-letnie rodzinne, indeksowane', z: 'CPI' }, ROD: { n: '12-letnie rodzinne, indeksowane', z: 'CPI' },
};
function rynekObligacje() {
  if (!C || !C.pozycje) return [];
  const m = {};
  C.pozycje.forEach(p => {
    const ins = S.instrumenty.find(i => i.ticker === p.ticker); if (!isOS(ins)) return;
    const k = String(p.ticker || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    const x = m[p.ticker] || (m[p.ticker] = { ticker: p.ticker, nazwa: p.nazwa, typ: OS_TYPY[k] || null, w: 0 });
    x.w += p.wartoscPLN || 0;
  });
  return Object.values(m).filter(x => x.w > 0).sort((a, b) => b.w - a.w);
}

/* ---------- komentarz generowany z danych ---------- */
function rynekKomentarz(D) {
  const out = [], st = D.stopy || {}, oc = D.oczekiwania || {}, inf = D.inflacja || {}, rent = D.rentownosci || {};
  const pl = st.PL, us = st.US;
  const nast = b => (D.posiedzenia || []).find(p => p.bank === b && rDni(p.data) >= 0);
  if (pl) {
    const zm = pl.poprzednia != null ? pl.wartosc - pl.poprzednia : 0, r = nast('RPP');
    let t = `<b>Polska:</b> stopa referencyjna NBP wynosi ${rPr(pl.wartosc)} (od ${rData(pl.od)}${zm ? `, ostatnio ${zm < 0 ? 'obniżka' : 'podwyżka'} o ${Math.abs(Math.round(zm * 100))} pb` : ''}).`;
    if (r) t += ` Najbliższe posiedzenie RPP: ${rData(r.data)} (${rDniTxt(rDni(r.data))}).`;
    const P = oc.PL;
    if (P) {
      if (P.zmiana_3x6_pb != null) t += P.zmiana_3x6_pb <= -10 ? ` Stawki WIBOR wyceniają obniżki – ok. ${Math.abs(P.zmiana_3x6_pb)} pb w perspektywie 3–6 miesięcy.` : P.zmiana_3x6_pb >= 10 ? ` Stawki WIBOR wyceniają podwyżki – ok. ${P.zmiana_3x6_pb} pb w perspektywie 3–6 miesięcy.` : ' Stawki WIBOR nie wyceniają wyraźnych zmian stóp w ciągu najbliższych miesięcy.';
      if (P.PL2Y_minus_ref_pb != null && Math.abs(P.PL2Y_minus_ref_pb) >= 40) t += ` Rentowność 2-letnich obligacji jest ${Math.abs(P.PL2Y_minus_ref_pb)} pb ${P.PL2Y_minus_ref_pb < 0 ? 'poniżej' : 'powyżej'} stopy NBP – rynek spodziewa się ${P.PL2Y_minus_ref_pb < 0 ? 'niższych' : 'wyższych'} stóp w ciągu 2 lat.`;
    }
    out.push(t);
  }
  if (us) {
    let t = `<b>USA:</b> stopa Fed w przedziale ${rPr(us.dol)}–${rPr(us.gora)}.`;
    const U = oc.US, pos = U && U.posiedzenia || [];
    if (pos.length) {
      const p0 = pos[0], pk = pos[pos.length - 1];
      const szansa = p0.p_obnizka >= p0.p_podwyzka ? `szansa na obniżkę ${Math.round(p0.p_obnizka * 100)}%` : `szansa na podwyżkę ${Math.round(p0.p_podwyzka * 100)}%`;
      t += ` Najbliższe FOMC ${rData(p0.data)}: ${szansa}.`;
      if (Math.abs(pk.zmiana_od_dzis_pb) >= 5) t += ` Do ${rData(pk.data)} rynek wycenia łącznie ${pk.zmiana_od_dzis_pb < 0 ? 'obniżki' : 'podwyżki'} o ok. ${Math.abs(Math.round(pk.zmiana_od_dzis_pb))} pb (≈ ${Math.abs(pk.zmiana_od_dzis_pb / 25).toFixed(1).replace('.', ',')} ruchu po 25 pb).`;
      else t += ` Do ${rData(pk.data)} rynek nie wycenia wyraźnych zmian.`;
    } else {
      const r = nast('FOMC'); if (r) t += ` Najbliższe posiedzenie FOMC: ${rData(r.data)} (${rDniTxt(rDni(r.data))}).`;
      const B = (U && U.bony) || [], b6 = B.find(x => x.horyzont === '6M'), b12 = B.find(x => x.horyzont === '1R');
      const bb = b12 || b6;
      if (bb) t += Math.abs(bb.roznica_pb) < 15 ? ` Rentowności bonów skarbowych są blisko obecnej stopy – rynek nie wycenia wyraźnych zmian.` : ` Rentowność bonów ${bb.horyzont === '1R' ? 'rocznych' : '6-miesięcznych'} jest ${Math.abs(bb.roznica_pb)} pb ${bb.roznica_pb > 0 ? 'powyżej' : 'poniżej'} stopy efektywnej – rynek wycenia raczej ${bb.roznica_pb > 0 ? 'podwyżki' : 'obniżki'} stóp w tym horyzoncie (przybliżenie).`;
    }
    out.push(t);
  }
  const ip = inf.PL && rLast(inf.PL.cpi), iu = inf.US && rLast(inf.US.cpi);
  if (ip) {
    const c = (inf.cele || {}).PL || 2.5, v = ip[1];
    let t = `<b>Inflacja w Polsce</b> (${esc(inf.PL.opis || 'HICP')}, ${rMies(ip[0])}): ${rPr(v, 1)} r/r – ${v > c + 1 ? 'powyżej pasma celu NBP (2,5% ± 1 pp)' : v < c - 1 ? 'poniżej pasma celu NBP (2,5% ± 1 pp)' : 'w paśmie celu NBP (2,5% ± 1 pp)'}.`;
    if (pl) t += ` Realna stopa NBP (stopa minus inflacja): ${rPr(pl.wartosc - v, 1)}.`;
    if (iu) t += ` W USA: ${rPr(iu[1], 1)} r/r (${rMies(iu[0])}, cel Fed 2%).`;
    out.push(t);
  }
  const p10 = rLast(rent.PL10Y), u10 = rLast(rent.US10Y);
  if (p10 && u10) out.push(`<b>Obligacje 10-letnie:</b> Polska ${rPr(p10[1])}, USA ${rPr(u10[1])} – różnica ${rPbTxt((p10[1] - u10[1]) * 100)}.`);
  return out;
}

/* ---------- widok ---------- */
function vRynek() {
  const D = RYNEK.dane;
  if ((!D || !RYNEK.tydz || Date.now() - RYNEK.ts > 30 * 60000) && !RYNEK.loading && !RYNEK.err && !RYNEK.proba) { RYNEK.proba = !RYNEK.tydz; setTimeout(() => rynekPobierz(false)); }
  const akcje = `<button class="btn ghost" onclick="rynekPobierz(true)">↻ Odśwież</button>`;
  if (!D) return ['Informacje rynkowe', 'stopy procentowe, oczekiwania rynku, inflacja, obligacje, kursy',
    `<div class="card"><div class="empty">${RYNEK.err ? `Nie udało się wczytać danych: ${esc(RYNEK.err)}.<br><br>Jeśli to pierwsze uruchomienie: wejdź w <a href="${RYNEK_ACTIONS}" target="_blank" rel="noopener">GitHub → Actions → „Dane rynkowe”</a> i kliknij <b>Run workflow</b>. Po ok. minucie odśwież tę stronę.` : 'Wczytuję dane rynkowe…'}</div></div>`, akcje];

  const st = D.stopy || {}, pl = st.PL, us = st.US, ea = st.EA, oc = D.oczekiwania || {}, inf = D.inflacja || {}, rent = D.rentownosci || {}, ku = D.kursy || {};
  const nast = b => (D.posiedzenia || []).find(p => p.bank === b && rDni(p.data) >= 0);
  const zmTxt = s => s && s.poprzednia != null && s.poprzednia !== s.wartosc ? `${s.wartosc < s.poprzednia ? '↓ obniżka' : '↑ podwyżka'} o ${Math.abs(Math.round((s.wartosc - s.poprzednia) * 100))} pb ${rData(s.od)}` : (s ? 'od ' + rData(s.od) : '');
  const nTxt = b => { const n = nast(b); return n ? `<br>następne posiedzenie: <b>${rData(n.data)}</b> (${rDniTxt(rDni(n.data))})` : ''; };

  /* 1. stopy */
  const kp = `<div class="kpis">
    ${kpi('Stopa referencyjna NBP', pl ? rPr(pl.wartosc) : '–', (pl ? zmTxt(pl) : 'brak danych') + nTxt('RPP'), 'main')}
    ${kpi('Stopa Fed (przedział)', us ? `${rPr(us.dol)}–${rPr(us.gora)}` : '–', (us ? zmTxt(us) + (us.efektywna ? ` · efektywna ${rPr(us.efektywna)}` : '') : 'brak danych') + nTxt('FOMC'))}
    ${kpi('Stopa depozytowa EBC', ea ? rPr(ea.wartosc) : '–', (ea ? zmTxt(ea) : 'brak danych') + nTxt('EBC'))}
  </div>`;

  /* 9. komentarz */
  const kom = rynekKomentarz(D);
  const T = RYNEK.tydz, tKom = (T && T.komentarz) || [], tZr = ((T && T.zrodla) || []).filter(z => /^https?:\/\//.test(z.url || ''));
  const komTydz = tKom.length ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line)"><div class="mut" style="font-size:12px;margin-bottom:4px">Oczekiwania rynku i ekonomistów – przegląd tygodniowy, stan na ${rData(T.data)}${T.data && -rDni(T.data) > 9 ? ' <span class="warn">(sprzed ponad tygodnia)</span>' : ''}:</div>
    ${tKom.map(t => `<p style="margin:6px 0;line-height:1.5">• ${esc(t)}</p>`).join('')}
    ${tZr.length ? `<div class="mut" style="font-size:11.5px;margin-top:6px">Źródła: ${tZr.map(z => `<a href="${esc(z.url)}" target="_blank" rel="noopener">${esc(z.tytul || z.url)}</a>`).join(' · ')}</div>` : ''}</div>` : '';
  const komCard = kom.length || komTydz ? `<div class="card" style="margin-bottom:16px"><h3>Podsumowanie</h3>${kom.map(t => `<p style="margin:6px 0;line-height:1.5">${t}</p>`).join('')}${komTydz}</div>` : '';

  /* 3. oczekiwania USA */
  const U = oc.US || {}, pos = U.posiedzenia || [];
  const pasek = (p, kol) => `<div style="display:flex;align-items:center;gap:6px"><div style="flex:1;max-width:90px;height:7px;background:#eef2f7;border-radius:4px;overflow:hidden"><div style="width:${Math.round(p * 100)}%;height:100%;background:${kol}"></div></div><span>${Math.round(p * 100)}%</span></div>`;
  const usTbl = pos.length ? table([
    { h: 'Posiedzenie FOMC', f: p => `<b>${rData(p.data)}</b><div class="mut" style="font-size:11.5px">${rDniTxt(rDni(p.data))}</div>` },
    { h: 'Stopa po', n: 1, f: p => rPr(p.stopa_po) },
    { h: 'Zmiana', n: 1, f: p => rPb(p.zmiana_pb) },
    { h: 'Od dziś', n: 1, f: p => rPb(p.zmiana_od_dzis_pb) },
    { h: 'Szansa obniżki', f: p => pasek(p.p_obnizka, '#26A69A') },
    { h: 'Szansa podwyżki', f: p => pasek(p.p_podwyzka, '#EF5350') },
  ], pos) : '';
  const bonyTbl = U.bony && U.bony.length ? `<div class="mut" style="font-size:12.5px;margin:${pos.length ? '14px' : '0'} 0 6px">${pos.length ? 'Dla porównania – rentowności bonów skarbowych USA vs bieżąca stopa efektywna:' : 'Brak notowań kontraktów – przybliżenie z rentowności bonów skarbowych USA (wartość poniżej bieżącej stopy = rynek spodziewa się obniżek w tym horyzoncie):'}</div>${table([
    { h: 'Horyzont', f: b => esc(b.horyzont) }, { h: 'Rentowność', n: 1, f: b => rPr(b.rentownosc) }, { h: 'Różnica vs stopa efektywna', n: 1, f: b => rPb(b.roznica_pb) }], U.bony)}` : '';
  const TF = (RYNEK.tydz && RYNEK.tydz.fed) || null;
  const usTydz = TF ? `<div style="margin-bottom:12px"><div class="mut" style="font-size:12px;margin-bottom:4px">CME FedWatch – z przeglądu tygodniowego (stan na ${rData(RYNEK.tydz.data)}):</div>
    ${TF.opis ? `<p style="margin:4px 0;line-height:1.5">${esc(TF.opis)}</p>` : ''}
    ${(TF.posiedzenia || []).length ? table([{ h: 'Posiedzenie FOMC', f: p => `<b>${rData(p.data)}</b><div class="mut" style="font-size:11.5px">${rDniTxt(rDni(p.data))}</div>` },
      { h: 'Obniżka', f: p => p.obnizka == null ? '–' : pasek(p.obnizka, '#26A69A') }, { h: 'Bez zmian', f: p => p.bez_zmian == null ? '–' : pasek(p.bez_zmian, '#90A4AE') }, { h: 'Podwyżka', f: p => p.podwyzka == null ? '–' : pasek(p.podwyzka, '#EF5350') }], TF.posiedzenia) : ''}</div>` : '';
  const usCard = `<div class="card"><h3>Oczekiwania rynku – Fed (USA)<span class="sp"></span><small>${esc(U.metoda || '')}</small></h3>${usTydz}
    ${pos.length ? barChart(pos.map(p => rData(p.data)), [{ name: 'Łączna zmiana stopy od dziś (pb)', values: pos.map(p => p.zmiana_od_dzis_pb) }], { h: 170, fmt: v => Math.round(v) + ' pb', empty: '' }) : ''}
    ${usTbl}${bonyTbl}${!pos.length && !bonyTbl ? '<div class="empty">Brak danych o oczekiwaniach</div>' : ''}
    <div class="mut" style="font-size:12px;margin-top:8px">${pos.length ? 'Szanse liczone z cen 30-dniowych kontraktów na stopę Fed Funds, tak jak w CME FedWatch (dla ruchu o 25 pb). Wartości mogą się nieco różnić od FedWatch, bo dane są z zamknięcia sesji.' : 'Notowania kontraktów Fed Funds (Yahoo Finance) nie są teraz dostępne dla serwerów GitHuba, więc pokazane jest przybliżenie z bonów skarbowych (US Treasury). Bony zwykle mają rentowność trochę inną niż stopa Fed, więc liczy się głównie kierunek i różnica między horyzontami.'}</div></div>`;

  /* 3. oczekiwania Polska */
  const P = oc.PL || {}, W = P.wibor || {};
  const plRows = [
    ...['1M', '3M', '6M'].filter(k => W[k] != null).map(k => ({ n: `WIBOR ${k}`, v: W[k], d: P.ref != null ? (W[k] - P.ref) * 100 : null, o: 'stawka na rynku międzybankowym' })),
    ...(P.fwd3x6 != null ? [{ n: 'Implikowany WIBOR 3M za 3 miesiące', v: P.fwd3x6, d: P.zmiana_3x6_pb, o: 'zmiana vs dzisiejszy WIBOR 3M ≈ oczekiwana zmiana stopy NBP w 3–6 mies.' }] : []),
    ...(P.PL2Y != null ? [{ n: 'Obligacje 2-letnie', v: P.PL2Y, d: P.PL2Y_minus_ref_pb, o: 'poniżej stopy NBP = rynek spodziewa się obniżek w ciągu 2 lat' }] : []),
    ...(P.PL5Y != null ? [{ n: 'Obligacje 5-letnie', v: P.PL5Y, d: P.PL5Y_minus_ref_pb, o: '' }] : []),
  ];
  const TR = (RYNEK.tydz && RYNEK.tydz.rpp) || null, TRd = RYNEK.tydz && RYNEK.tydz.data;
  const plTydz = TR ? `<div style="margin-bottom:10px"><div class="mut" style="font-size:12px;margin-bottom:4px">Z przeglądu tygodniowego (stan na ${rData(TRd)}):</div>
    ${TR.opis ? `<p style="margin:4px 0;line-height:1.5">${esc(TR.opis)}</p>` : ''}
    ${(TR.posiedzenia || []).length ? table([{ h: 'Posiedzenie RPP', f: x => `<b>${rData(x.data)}</b><div class="mut" style="font-size:11.5px">${rDniTxt(rDni(x.data))}</div>` }, { h: 'Oczekiwanie', f: x => esc(x.oczekiwanie || '–') }], TR.posiedzenia) : ''}
    ${(TR.fra || []).length ? table([{ h: 'Kontrakt FRA', f: x => `<b>${esc(x.kontrakt)}</b>` }, { h: 'Poziom', n: 1, f: x => rPr(x.wartosc) }, { h: 'vs stopa NBP', n: 1, f: x => pl && x.wartosc != null ? rPb((x.wartosc - pl.wartosc) * 100) : '–' }], TR.fra) : ''}
    ${TR.konsensus ? `<p style="margin:8px 0 0;line-height:1.5"><b>Ekonomiści:</b> ${esc(TR.konsensus)}</p>` : ''}
    ${TR.zrodlo ? `<div class="mut" style="font-size:11.5px;margin-top:4px">źródło: ${esc(TR.zrodlo)}</div>` : ''}</div>` : '';
  const plCard = `<div class="card"><h3>Oczekiwania rynku – RPP (Polska)<span class="sp"></span><small>${esc(P.metoda || '')}</small></h3>${plTydz}
    ${plRows.length ? table([{ h: 'Wskaźnik', f: r => `<b>${esc(r.n)}</b>${r.o ? `<div class="mut" style="font-size:11.5px">${esc(r.o)}</div>` : ''}` }, { h: 'Poziom', n: 1, f: r => rPr(r.v) }, { h: 'Różnica', n: 1, f: r => r.d == null ? '–' : rPb(r.d) }], plRows) : TR ? '' : `<div class="empty">Brak automatycznych danych o oczekiwaniach dla Polski – darmowe źródła stawek WIBOR i rentowności polskich obligacji (Stooq) nie udostępniają danych serwerom GitHuba.${pl ? `<br>Stopa referencyjna NBP: <b>${rPr(pl.wartosc)}</b>${nast('RPP') ? `, najbliższa decyzja ${rData(nast('RPP').data)}` : ''}.` : ''}</div>`}
    ${plRows.length ? '<div class="mut" style="font-size:12px;margin-top:8px">Dokładne oczekiwania dla Polski wylicza się z kontraktów FRA, które nie mają darmowego źródła danych. Tutaj przybliżenie: WIBOR zwykle jest o stały odstęp wyżej od stopy NBP, więc jego zmiany w czasie i rentowności krótkich obligacji pokazują kierunek, którego spodziewa się rynek.</div>' : ''}</div>`;

  /* 2 + 8. kalendarz */
  const ev = [...(D.posiedzenia || []).map(p => ({ data: p.data, kraj: p.bank === 'RPP' ? 'PL' : p.bank === 'FOMC' ? 'US' : 'EU', nazwa: `Decyzja w sprawie stóp – ${p.opis}`, waz: true })),
    ...(D.kalendarz || [])].filter(e => rDni(e.data) >= 0).sort((a, b) => a.data.localeCompare(b.data));
  const flaga = k => ({ PL: '🇵🇱', US: '🇺🇸', EU: '🇪🇺' }[k] || '');
  const evTbl = table([
    { h: 'Data', f: e => `<b>${rData(e.data)}</b>` }, { h: 'Kiedy', f: e => `<span class="mut">${rDniTxt(rDni(e.data))}</span>` },
    { h: 'Wydarzenie', f: e => `${flaga(e.kraj)} ${e.waz ? `<b>${esc(e.nazwa)}</b>` : esc(e.nazwa)}${e.orient ? ' <span class="tag" title="Termin wyliczony orientacyjnie – sprawdź w oficjalnym kalendarzu">ok.</span>' : ''}` },
  ], ev.filter(e => rDni(e.data) <= (FILT.rynekKal ? 200 : 45)), { empty: 'Brak wydarzeń w najbliższym czasie' });
  const tOcz = { RPP: RYNEK.tydz && RYNEK.tydz.rpp, FOMC: RYNEK.tydz && RYNEK.tydz.fed, EBC: RYNEK.tydz && RYNEK.tydz.ebc };
  const posTbl = ['RPP', 'FOMC', 'EBC'].map(b => { const l = (D.posiedzenia || []).filter(p => p.bank === b && rDni(p.data) >= 0); const o = tOcz[b];
    return `<div style="margin-bottom:10px"><b>${b}</b>: ${l.length ? l.slice(0, 6).map(p => rData(p.data)).join(' · ') : '<span class="mut">harmonogram na kolejny rok jeszcze nieopublikowany</span>'}${o && o.opis ? `<div class="mut" style="font-size:12px;line-height:1.45;margin-top:2px">Oczekiwania: ${esc(o.opis)}</div>` : ''}</div>`; }).join('');
  const kalCard = `<div class="grid g2" style="margin-top:16px"><div class="card"><h3>Kalendarz – najbliższe wydarzenia<span class="sp"></span><a style="font-size:12.5px;font-weight:400;cursor:pointer" onclick="FILT.rynekKal=!FILT.rynekKal;render()">${FILT.rynekKal ? 'pokaż 45 dni' : 'pokaż więcej'}</a></h3>${evTbl}</div>
    <div class="card"><h3>Posiedzenia banków centralnych</h3><div style="font-size:13px;line-height:1.6">${posTbl}</div><div class="mut" style="font-size:12px;margin-top:8px">Decyzje: RPP zwykle ok. 15:00–16:00, FOMC o 20:00 (19:00 w okresie zmiany czasu), EBC o 14:15 czasu polskiego.</div></div></div>`;

  /* historia stóp */
  const od5 = rOdData(5);
  const stopyCard = `<div class="card" style="margin-top:16px"><h3>Stopy procentowe – ostatnie 5 lat</h3>${lineChart([
    ...(pl ? [{ name: 'NBP (referencyjna)', points: rSchodki(pl.historia, od5), color: '#EF5350' }] : []),
    ...(us ? [{ name: 'Fed (górna granica)', points: rSchodki(us.historia, od5), color: '#1565C0' }] : []),
    ...(ea ? [{ name: 'EBC (depozytowa)', points: rSchodki(ea.historia, od5), color: '#F9A825' }] : [])], { pct: true, h: 220, empty: 'Brak historii stóp' })}</div>`;

  /* 4. inflacja */
  const iK = (k, nazwa) => { const x = inf[k]; if (!x) return kpi(`Inflacja – ${nazwa}`, '–', 'brak danych'); const c = rLast(x.cpi), b = rLast(x.bazowa), cel = (inf.cele || {})[k];
    const prev = x.cpi && x.cpi.length > 1 ? x.cpi[x.cpi.length - 2][1] : null;
    return kpi(`Inflacja – ${nazwa}`, c ? rPr(c[1], 1) : '–', `${c ? rMies(c[0]) : ''}${prev != null && c ? ` · poprz. ${rPr(prev, 1)}` : ''}${b ? `<br>bazowa: ${rPr(b[1], 1)}` : ''}${cel ? ` · cel ${rPr(cel, 1)}` : ''}`); };
  const od3 = rOdData(3).slice(0, 7);
  const infCard = `<div class="card" style="margin-top:16px"><h3>Inflacja r/r – ostatnie 3 lata<span class="sp"></span><small>Polska i strefa euro: HICP (Eurostat), USA: CPI-U (BLS)</small></h3>
    <div class="kpis">${iK('PL', 'Polska')}${iK('US', 'USA')}${iK('EA', 'strefa euro')}</div>
    ${lineChart([...(inf.PL ? [{ name: 'Polska', points: rOd(inf.PL.cpi.filter(p => p[0] >= od3)), color: '#EF5350' }] : []),
      ...(inf.PL && inf.PL.bazowa ? [{ name: 'Polska – bazowa', points: rOd(inf.PL.bazowa.filter(p => p[0] >= od3)), color: '#EF5350', dash: true }] : []),
      ...(inf.US ? [{ name: 'USA', points: rOd(inf.US.cpi.filter(p => p[0] >= od3)), color: '#1565C0' }] : []),
      ...(inf.US && inf.US.bazowa ? [{ name: 'USA – bazowa', points: rOd(inf.US.bazowa.filter(p => p[0] >= od3)), color: '#1565C0', dash: true }] : []),
      ...(inf.EA ? [{ name: 'Strefa euro', points: rOd(inf.EA.cpi.filter(p => p[0] >= od3)), color: '#F9A825' }] : [])], { pct: true, h: 220 })}
    <div class="mut" style="font-size:12px;margin-top:6px">HICP dla Polski zwykle różni się od CPI GUS (używanego m.in. w obligacjach COI/EDO) o kilka dziesiątych punktu procentowego.</div></div>`;

  /* 5. rentowności */
  const rK = (k, nazwa) => { const s = rent[k], l = rLast(s), m1 = rAgo(s, 30), y1 = rAgo(s, 365);
    return kpi(nazwa, l ? rPr(l[1]) : '–', l ? `${rData(l[0])}${m1 ? ` · 1 mies.: ${rPbTxt((l[1] - m1[1]) * 100)}` : ''}${y1 ? `<br>1 rok: ${rPbTxt((l[1] - y1[1]) * 100)}` : ''}` : 'brak danych'); };
  const od2 = rOdData(2);
  const sp = (a, b) => { const B = Object.fromEntries((b || []).map(p => [p[0], p[1]])); return (a || []).filter(p => B[p[0]] !== undefined && p[0] >= od2).map(p => [p[0], (p[1] - B[p[0]]) / 100]); };
  const rentCard = `<div class="card" style="margin-top:16px"><h3>Rentowności obligacji skarbowych<span class="sp"></span><small>${rent.PL10Y_miesieczna ? 'PL 10Y: dane miesięczne OECD' : 'dzienne'}</small></h3>
    <div class="kpis">${rK('PL2Y', 'Polska 2 lata')}${rK('PL10Y', 'Polska 10 lat')}${rK('US2Y', 'USA 2 lata')}${rK('US10Y', 'USA 10 lat')}</div>
    <div class="grid g2e">
      <div>${lineChart([...['PL2Y', 'PL10Y', 'US2Y', 'US10Y'].filter(k => rent[k]).map((k, i) => ({ name: { PL2Y: 'Polska 2L', PL10Y: 'Polska 10L', US2Y: 'USA 2L', US10Y: 'USA 10L' }[k], points: rOd(rent[k].filter(p => p[0] >= od2)), color: ['#EF5350', '#B71C1C', '#64B5F6', '#1565C0'][['PL2Y', 'PL10Y', 'US2Y', 'US10Y'].indexOf(k)], dash: k.endsWith('2Y') }))], { pct: true, h: 210 })}</div>
      <div>${lineChart([...(rent.PL10Y && rent.US10Y && !rent.PL10Y_miesieczna ? [{ name: 'Różnica PL 10L − USA 10L', points: sp(rent.PL10Y, rent.US10Y), color: '#7E57C2' }] : []),
        ...(rent.US10Y && rent.US2Y ? [{ name: 'Nachylenie krzywej USA (10L − 2L)', points: sp(rent.US10Y, rent.US2Y), color: '#1565C0' }] : []),
        ...(rent.PL10Y && rent.PL2Y && !rent.PL10Y_miesieczna ? [{ name: 'Nachylenie krzywej PL (10L − 2L)', points: sp(rent.PL10Y, rent.PL2Y), color: '#EF5350' }] : [])], { pct: true, h: 210, empty: 'Brak danych do różnic' })}</div>
    </div></div>`;

  /* 6. kursy */
  const kK = (k, nazwa) => { const s = ku[k], l = rLast(s), m1 = rAgo(s, 30), y1 = rAgo(s, 365);
    const zm = (a, b) => b ? pp(a / b - 1) : '–';
    return kpi(nazwa, l ? l[1].toFixed(4).replace('.', ',') : '–', l ? `NBP ${rData(l[0])}<br>1 mies.: ${zm(l[1], m1 && m1[1])} · 1 rok: ${zm(l[1], y1 && y1[1])}` : 'brak danych'); };
  const od1 = rOdData(1);
  const kursCard = `<div class="card" style="margin-top:16px"><h3>Kursy walut (NBP)</h3><div class="kpis">${kK('USDPLN', 'USD/PLN')}${kK('EURPLN', 'EUR/PLN')}</div>
    <div class="grid g2e"><div>${lineChart(ku.USDPLN ? [{ name: 'USD/PLN – ostatni rok', points: ku.USDPLN.filter(p => p[0] >= od1), color: '#1565C0' }] : [], { pln: true, zero: false, h: 190 })}</div>
    <div>${lineChart(ku.EURPLN ? [{ name: 'EUR/PLN – ostatni rok', points: ku.EURPLN.filter(p => p[0] >= od1), color: '#F9A825' }] : [], { pln: true, zero: false, h: 190 })}</div></div></div>`;

  /* 7. wpływ na portfel */
  const ob = rynekObligacje(), ipl = inf.PL && rLast(inf.PL.cpi);
  const sumZ = z => ob.filter(o => o.typ && o.typ.z === z).reduce((a, o) => a + o.w, 0);
  const sNBP = sumZ('NBP'), sCPI = sumZ('CPI'), sSt = sumZ('stałe'), sInne = ob.filter(o => !o.typ).reduce((a, o) => a + o.w, 0);
  const obTbl = ob.length ? table([
    { h: 'Seria', f: o => `<b>${esc(o.ticker)}</b><div class="mut" style="font-size:11.5px">${esc(o.typ ? o.typ.n : 'typ nierozpoznany')}</div>` },
    { h: 'Wartość', n: 1, f: o => zlPLN(o.w, 0) },
    { h: 'Oprocentowanie zależy od', f: o => !o.typ ? '–' : o.typ.z === 'NBP' ? `stopy referencyjnej NBP (teraz ${rPr(pl && pl.wartosc)}) + marża` : o.typ.z === 'CPI' ? `inflacji CPI GUS + marża (od 2. roku)${ipl ? `<div class="mut" style="font-size:11.5px">ostatni HICP: ${rPr(ipl[1], 1)}</div>` : ''}` : 'stałe – zmiany stóp nie mają wpływu' },
    { h: 'Wpływ zmiany', n: 1, f: o => !o.typ ? '–' : o.typ.z === 'NBP' ? `−0,25 pp stopy ≈ <b>${zlPLN(-o.w * 0.0025, 0)}</b>/rok` : o.typ.z === 'CPI' ? `−1 pp inflacji ≈ <b>${zlPLN(-o.w * 0.01, 0)}</b>/rok` : '–' },
  ], ob) : '<div class="empty">W portfelu nie ma obligacji skarbowych</div>';
  const wplywCard = `<div class="card" style="margin-top:16px"><h3>Wpływ na Twój portfel – obligacje skarbowe</h3>
    ${ob.length ? `<div class="kpis">${kpi('Zależne od stopy NBP', zlPLN(sNBP, 0), 'ROR, DOR – kupon zmienia się co miesiąc / pół roku')}${kpi('Zależne od inflacji', zlPLN(sCPI, 0), 'COI, EDO, ROS, ROD – nowy kupon na kolejny rok')}${kpi('Stałe oprocentowanie', zlPLN(sSt, 0), 'OTS, TOS')}${sInne ? kpi('Inne / nierozpoznane', zlPLN(sInne, 0), 'typ rozpoznawany z pierwszych 3 liter serii') : ''}</div>` : ''}
    ${obTbl}
    <div class="mut" style="font-size:12px;margin-top:8px">Przybliżenie: zmiana kuponu × aktualna wartość, przed podatkiem. W ROR/DOR nowa stopa NBP wchodzi do kuponu z opóźnieniem (kolejny okres odsetkowy); w obligacjach indeksowanych liczy się inflacja GUS z miesiąca sprzed rozpoczęcia kolejnego roku odsetkowego.</div></div>`;

  /* źródła */
  const zr = D.zrodla || {}, zle = Object.entries(zr).filter(([, v]) => v !== 'ok');
  const akt = D.aktualizacja ? new Date(D.aktualizacja).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';
  const stopka = `<div class="card" style="margin-top:16px"><h3>Źródła danych<span class="sp"></span><small>aktualizacja: ${esc(akt)}</small></h3>
    <div style="font-size:12.5px;line-height:1.7">${Object.entries(zr).map(([k, v]) => `<span class="tag ${v === 'ok' ? 'buy' : 'sell'}" title="${esc(v)}" style="margin:0 4px 4px 0">${v === 'ok' ? '✓' : '✕'} ${esc(k)}</span>`).join('')}</div>
    ${zle.length ? `<div class="mut" style="font-size:12px;margin-top:6px">${zle.map(([k, v]) => `${esc(k)}: ${esc(v)}`).join('<br>')}<br>Przy błędzie pokazywane są dane z ostatniego udanego pobrania.</div>` : ''}
    <div class="mut" style="font-size:12px;margin-top:8px">Dane pobiera automatycznie GitHub Actions dwa razy dziennie (NBP, NY Fed, EBC, US Treasury, BLS, Yahoo Finance, Stooq). Ręczne uruchomienie: <a href="${RYNEK_ACTIONS}" target="_blank" rel="noopener">GitHub → Actions → „Dane rynkowe” → Run workflow</a>. To informacje, nie rekomendacje inwestycyjne.</div></div>`;

  const stary = D.aktualizacja && Date.now() - new Date(D.aktualizacja).getTime() > 3 * 864e5;
  return ['Informacje rynkowe', `stopy procentowe, oczekiwania rynku, inflacja, obligacje, kursy · dane z ${esc(akt)}${stary ? ' <span class="warn">(nieaktualne – sprawdź GitHub Actions)</span>' : ''}`,
    kp + komCard + `${usCard}<div style="margin-top:16px">${plCard}</div>` + kalCard + stopyCard + infCard + rentCard + kursCard + wplywCard + stopka, akcje];
}
