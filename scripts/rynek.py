#!/usr/bin/env python3
"""Pobiera dane do zakładki „Informacje” (stopy procentowe, oczekiwania rynku, inflacja,
rentowności obligacji, kursy, kalendarz) i zapisuje je w dane/rynek.json.

Uruchamiany codziennie przez GitHub Actions (.github/workflows/rynek.yml).
Tylko biblioteka standardowa – bez instalowania pakietów.
Każde źródło pobierane jest osobno: gdy jedno nie działa, reszta i tak się zapisze,
a w pliku zostaje informacja o błędzie (pole "zrodla"). Gdy źródło zawiedzie,
zostają dane z poprzedniego udanego pobrania.
"""
import calendar
import csv
import datetime as dt
import io
import json
import pathlib
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

OUT = pathlib.Path(__file__).resolve().parent.parent / 'dane' / 'rynek.json'
UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
TODAY = dt.date.today()
OD_HIST = '2019-01-01'

# ---------------------------------------------------------------------------
# Kalendarz posiedzeń (daty decyzji). Uzupełniaj, gdy banki opublikują nowe harmonogramy.
# RPP: skrypt próbuje też sam odczytać harmonogram ze strony NBP.
# ---------------------------------------------------------------------------
POSIEDZENIA = {
    'RPP': ['2026-12-02'],
    # FOMC: harmonogram 2027 po zmianie z 12.11.2026 (październik bez decyzji, grudzień przeniesiony na listopad)
    'FOMC': ['2026-12-09', '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28',
             '2027-09-15', '2027-11-17', '2028-01-26'],
    'EBC': ['2026-12-17', '2027-02-04', '2027-03-18', '2027-04-29', '2027-06-10', '2027-07-22',
            '2027-09-09', '2027-10-28'],
}
OPIS_POS = {'RPP': 'Rada Polityki Pieniężnej (NBP)', 'FOMC': 'Fed – FOMC', 'EBC': 'Europejski Bank Centralny'}

# Odczyty danych makro z oficjalnych harmonogramów (BLS). Pozostałe daty liczone orientacyjnie.
US_CPI = ['2026-12-10', '2027-01-13', '2027-02-11', '2027-03-10', '2027-04-13', '2027-05-12', '2027-06-10',
          '2027-07-14', '2027-08-11', '2027-09-14', '2027-10-14', '2027-11-10', '2027-12-10']
US_NFP = ['2026-12-04', '2027-02-05', '2027-04-02', '2027-05-07', '2027-06-04', '2027-07-02', '2027-08-06',
          '2027-12-03']

MIES = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień',
        'październik', 'listopad', 'grudzień']
MIES_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october',
           'november', 'december']

ZRODLA = {}


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def get(url, tries=3, accept=None):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': accept or '*/*',
                                                       'Accept-Language': 'pl,en;q=0.8'})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read().decode('utf-8', 'replace')
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 + 3 * i)
    raise RuntimeError(f'{url.split("?")[0]}: {last}')


def zrodlo(nazwa):
    """Dekorator: zapisuje status źródła, błąd nie przerywa skryptu."""
    def wrap(fn):
        def inner(*a, **k):
            try:
                v = fn(*a, **k)
                ZRODLA[nazwa] = 'ok'
                return v
            except Exception as e:  # noqa: BLE001
                ZRODLA[nazwa] = 'błąd: ' + str(e)[:200]
                log('!!', nazwa, e)
                return None
        return inner
    return wrap


def r4(x):
    return None if x is None else round(float(x), 4)


def num(s):
    try:
        return float(str(s).replace(',', '.').strip())
    except Exception:  # noqa: BLE001
        return None


def zmiany(points):
    """[[data, v], ...] dzienne -> tylko punkty, w których wartość się zmienia (+ ostatni)."""
    out = []
    for d, v in points:
        if not out or abs(out[-1][1] - v) > 1e-9:
            out.append([d, v])
    if points and out[-1][0] != points[-1][0]:
        out.append(points[-1])
    return out


def co_n(points, n):
    """Przerzedza serię dzienną (zostawia ostatni punkt)."""
    if len(points) <= 2:
        return points
    out = points[::n]
    if out[-1] != points[-1]:
        out.append(points[-1])
    return out


# ---------------------------------------------------------------------------
# FRED (bez klucza – plik CSV z wykresu)
# ---------------------------------------------------------------------------
def fred(sid, od=OD_HIST):
    txt = get(f'https://fred.stlouisfed.org/graph/fredgraph.csv?id={sid}&cosd={od}')
    rows = list(csv.reader(io.StringIO(txt)))
    if not rows or len(rows[0]) < 2:
        raise RuntimeError(f'FRED {sid}: nieoczekiwany format')
    pts = []
    for r in rows[1:]:
        if len(r) >= 2:
            v = num(r[1])
            if v is not None and re.match(r'\d{4}-\d\d-\d\d', r[0]):
                pts.append([r[0], v])
    if not pts:
        raise RuntimeError(f'FRED {sid}: brak danych')
    return pts


def rr(index_pts):
    """Miesięczny indeks cen -> inflacja r/r w % [[YYYY-MM, v]]."""
    m = {d[:7]: v for d, v in index_pts}
    out = []
    for k in sorted(m):
        y, mo = int(k[:4]), int(k[5:7])
        prev = f'{y - 1}-{mo:02d}'
        if prev in m and m[prev]:
            out.append([k, round((m[k] / m[prev] - 1) * 100, 2)])
    return out


# ---------------------------------------------------------------------------
# Stooq (CSV dzienny)
# ---------------------------------------------------------------------------
def stooq(sym, od=OD_HIST):
    last = None
    for host in ('stooq.pl', 'stooq.com'):
        try:
            txt = get(f'https://{host}/q/d/l/?s={sym}&i=d&d1={od.replace("-", "")}', tries=2)
            rows = list(csv.reader(io.StringIO(txt)))
            pts = []
            for r in rows[1:]:
                if len(r) >= 5 and re.match(r'\d{4}-\d\d-\d\d', r[0]):
                    v = num(r[4])
                    if v is not None:
                        pts.append([r[0], v])
            if pts:
                return pts
            last = RuntimeError(f'stooq {sym}: brak danych ({txt[:60].strip()!r})')
        except Exception as e:  # noqa: BLE001
            last = e
    raise last


# ---------------------------------------------------------------------------
# 1. Stopy procentowe
# ---------------------------------------------------------------------------
NBP_NAZWY = {'ref': 'referencyjna', 'lom': 'lombardowa', 'dep': 'depozytowa', 'red': 'redyskontowa weksli',
             'dys': 'dyskontowa weksli'}


def nbp_xml_pozycje(txt):
    """Zwraca listę (data_od, id, oprocentowanie) z dowolnego pliku XML NBP ze stopami."""
    root = ET.fromstring(txt)
    parent = {c: p for p in root.iter() for c in p}
    out = []
    for el in root.iter():
        sid, opr = el.attrib.get('id'), el.attrib.get('oprocentowanie')
        if sid in NBP_NAZWY and opr is not None:
            od, x = el.attrib.get('obowiazuje_od'), el
            while od is None and x in parent:
                x = parent[x]
                od = x.attrib.get('obowiazuje_od')
            v = num(opr)
            if od and v is not None:
                out.append((od[:10], sid, v))
    return out


@zrodlo('NBP – stopy')
def stopy_pl():
    akt = nbp_xml_pozycje(get('https://static.nbp.pl/dane/stopy/stopy_procentowe.xml'))
    if not any(s == 'ref' for _, s, _ in akt):
        raise RuntimeError('brak stopy referencyjnej w XML')
    hist = []
    try:
        hist = nbp_xml_pozycje(get('https://static.nbp.pl/dane/stopy/stopy_procentowe_archiwum.xml'))
    except Exception as e:  # noqa: BLE001
        log('archiwum NBP:', e)
    ref = sorted({(d, v) for d, s, v in hist + akt if s == 'ref'})
    ref_hist = zmiany([[d, v] for d, v in ref])
    od, wart = max((d, v) for d, s, v in akt if s == 'ref')
    inne = {NBP_NAZWY[s]: v for d, s, v in akt if s != 'ref'}
    prev = [v for d, v in ref_hist if d < od]
    return {
        'nazwa': 'Stopa referencyjna NBP', 'wartosc': wart, 'od': od,
        'poprzednia': prev[-1] if prev else None,
        'inne': inne,
        'historia': [p for p in ref_hist if p[0] >= OD_HIST] or ref_hist[-1:],
    }


@zrodlo('FRED – stopy Fed')
def stopy_us():
    gora, dol = fred('DFEDTARU'), fred('DFEDTARL')
    effr = None
    try:
        effr = fred('DFF', (TODAY - dt.timedelta(days=40)).isoformat())
    except Exception as e:  # noqa: BLE001
        log('DFF:', e)
    h = zmiany(gora)
    zm = [p for p in h[:-1]] if len(h) > 1 and h[-1][1] == h[-2][1] else h
    od = zm[-1][0] if zm else gora[-1][0]
    prev = [v for d, v in zm if d < od]
    return {
        'nazwa': 'Stopa Fed (górna granica przedziału)', 'gora': gora[-1][1], 'dol': dol[-1][1],
        'wartosc': gora[-1][1], 'od': od, 'poprzednia': prev[-1] if prev else None,
        'efektywna': effr[-1][1] if effr else None, 'efektywna_data': effr[-1][0] if effr else None,
        'historia': h,
    }


@zrodlo('FRED – stopy EBC')
def stopy_ea():
    s = fred('ECBDFR')
    h = zmiany(s)
    zm = h[:-1] if len(h) > 1 and h[-1][1] == h[-2][1] else h
    od = zm[-1][0]
    prev = [v for d, v in zm if d < od]
    return {'nazwa': 'Stopa depozytowa EBC', 'wartosc': s[-1][1], 'od': od,
            'poprzednia': prev[-1] if prev else None, 'historia': h}


# ---------------------------------------------------------------------------
# 2. Kalendarz posiedzeń RPP ze strony NBP (gdy pojawi się nowy rok)
# ---------------------------------------------------------------------------
@zrodlo('NBP – harmonogram RPP')
def harmonogram_rpp():
    html = get('https://nbp.pl/en/monetary-policy/schedule-of-mpc-meetings')
    txt = re.sub(r'<[^>]+>', ' ', html)
    txt = re.sub(r'\s+', ' ', txt)
    out = []
    for m in re.finditer(r'\b(20\d\d)\b', txt):
        rok = int(m.group(1))
        if rok < TODAY.year or rok > TODAY.year + 1:
            continue
        seg = txt[m.end():m.end() + 900]
        nast = re.search(r'\b20\d\d\b', seg)
        if nast:
            seg = seg[:nast.start()]
        for mm in re.finditer(r'(' + '|'.join(MIES_EN) + r')\s*\|?\s*(\d{1,2})\s*[-–]\s*(\d{1,2})', seg, re.I):
            mo = MIES_EN.index(mm.group(1).lower()) + 1
            try:
                out.append(dt.date(rok, mo, int(mm.group(3))).isoformat())
            except ValueError:
                pass
    return sorted(set(out))


def posiedzenia(rpp_extra):
    lista = []
    for bank, daty in POSIEDZENIA.items():
        d2 = set(daty)
        if bank == 'RPP' and rpp_extra:
            d2 |= set(rpp_extra)
        for d in sorted(d2):
            if d >= (TODAY - dt.timedelta(days=1)).isoformat():
                lista.append({'bank': bank, 'opis': OPIS_POS[bank], 'data': d})
    return sorted(lista, key=lambda x: x['data'])


# ---------------------------------------------------------------------------
# 3. Oczekiwania rynku
# ---------------------------------------------------------------------------
KODY_MIES = 'FGHJKMNQUVXZ'


def yahoo_cena(sym):
    last = None
    for host in ('query1', 'query2'):
        try:
            j = json.loads(get(f'https://{host}.finance.yahoo.com/v8/finance/chart/{sym}?range=5d&interval=1d',
                               tries=2, accept='application/json'))
            meta = j['chart']['result'][0]['meta']
            p = meta.get('regularMarketPrice')
            if p:
                return float(p)
        except Exception as e:  # noqa: BLE001
            last = e
    raise RuntimeError(f'Yahoo {sym}: {last}')


@zrodlo('Yahoo – kontrakty Fed Funds (ZQ)')
def fed_futures(us):
    """Metoda jak w CME FedWatch: z 30-dniowych kontraktów na stopę Fed Funds liczy oczekiwaną stopę
    po każdym posiedzeniu FOMC i szansę na obniżkę / podwyżkę."""
    if not us or not us.get('efektywna'):
        raise RuntimeError('brak bieżącej stopy efektywnej')
    effr = us['efektywna']
    mies = []
    y, m = TODAY.year, TODAY.month
    for _ in range(14):
        mies.append((y, m))
        m += 1
        if m > 12:
            y, m = y + 1, 1
    avg = {}
    for (y, m) in mies:
        sym = f'ZQ{KODY_MIES[m - 1]}{str(y)[2:]}.CBT'
        try:
            avg[(y, m)] = 100 - yahoo_cena(sym)
        except Exception as e:  # noqa: BLE001
            log(sym, e)
    if len(avg) < 4:
        raise RuntimeError(f'za mało notowań kontraktów ({len(avg)})')
    meet = {}
    for d in POSIEDZENIA['FOMC']:
        dd = dt.date.fromisoformat(d)
        meet[(dd.year, dd.month)] = dd
    end = {}
    wyniki = []
    pre = effr
    for i, (y, m) in enumerate(mies):
        if (y, m) not in avg:
            break
        N = calendar.monthrange(y, m)[1]
        md = meet.get((y, m))
        if md and md <= TODAY:
            md = None  # posiedzenie w tym miesiącu już było – stopa po decyzji jest znana
        if not md:
            end[(y, m)] = pre if i == 0 else avg[(y, m)]
            pre = end[(y, m)]
            continue
        d = md.day  # nowa stopa obowiązuje od dnia po decyzji
        nxt = mies[i + 1] if i + 1 < len(mies) else None
        if nxt and nxt in avg and nxt not in meet:
            post = avg[nxt]
        elif N - d >= 3:
            post = (avg[(y, m)] * N - pre * d) / (N - d)
        else:
            break
        zm = post - pre
        wyniki.append({
            'data': md.isoformat(), 'stopa_przed': r4(pre), 'stopa_po': r4(post),
            'zmiana_pb': round(zm * 100, 1), 'zmiana_od_dzis_pb': round((post - effr) * 100, 1),
            'p_obnizka': round(min(1, max(0, -zm / 0.25)), 3), 'p_podwyzka': round(min(1, max(0, zm / 0.25)), 3),
        })
        end[(y, m)] = post
        pre = post
    if not wyniki:
        raise RuntimeError('nie udało się wyliczyć ścieżki')
    return {'metoda': 'kontrakty 30-dniowe Fed Funds (CBOT), metoda jak w CME FedWatch',
            'stopa_bazowa': effr, 'posiedzenia': wyniki}


@zrodlo('FRED – bony skarbowe USA')
def fed_bony(us):
    """Zapasowo: rentowności bonów skarbowych 1M–1R vs bieżąca stopa efektywna (przybliżenie)."""
    effr = us.get('efektywna') if us else None
    if not effr:
        raise RuntimeError('brak bieżącej stopy efektywnej')
    od = (TODAY - dt.timedelta(days=20)).isoformat()
    out = []
    for h, sid in (('1M', 'DGS1MO'), ('3M', 'DGS3MO'), ('6M', 'DGS6MO'), ('1R', 'DGS1')):
        v = fred(sid, od)[-1][1]
        out.append({'horyzont': h, 'rentownosc': v, 'roznica_pb': round((v - effr) * 100)})
    return out


@zrodlo('Stooq – WIBOR / rentowności PL')
def oczekiwania_pl(pl, rent):
    if not pl:
        raise RuntimeError('brak stopy NBP')
    ref = pl['wartosc']
    w = {}
    for k, sym in (('1M', 'plopln1m'), ('3M', 'plopln3m'), ('6M', 'plopln6m')):
        try:
            w[k] = stooq(sym, (TODAY - dt.timedelta(days=30)).isoformat())[-1][1]
        except Exception as e:  # noqa: BLE001
            log(sym, e)
    out = {'metoda': 'przybliżenie z WIBOR i rentowności obligacji (bez kontraktów FRA)', 'ref': ref, 'wibor': w}
    if '3M' in w and '6M' in w:
        f36 = ((1 + w['6M'] / 100 * 0.5) / (1 + w['3M'] / 100 * 0.25) - 1) / 0.25 * 100
        out['fwd3x6'] = round(f36, 3)
        out['zmiana_3x6_pb'] = round((f36 - w['3M']) * 100)  # spread WIBOR–stopa NBP się znosi
        out['spread_3m_pb'] = round((w['3M'] - ref) * 100)
    for k in ('PL2Y', 'PL5Y'):
        s = (rent or {}).get(k)
        if s:
            out[k] = s[-1][1]
            out[k + '_minus_ref_pb'] = round((s[-1][1] - ref) * 100)
    if not w and 'PL2Y' not in out:
        raise RuntimeError('brak WIBOR i rentowności')
    return out


# ---------------------------------------------------------------------------
# 4. Inflacja
# ---------------------------------------------------------------------------
@zrodlo('FRED – inflacja')
def inflacja():
    od = '2018-01-01'
    out = {'cele': {'PL': 2.5, 'US': 2.0, 'EA': 2.0}}
    seria = {
        'PL': ('CP0000PLM086NEST', '00XEFDPLM086NEST', 'HICP (Eurostat)'),
        'US': ('CPIAUCSL', 'CPILFESL', 'CPI-U (BLS)'),
        'EA': ('CP0000EZ19M086NEST', '00XEFDEZ19M086NEST', 'HICP (Eurostat)'),
    }
    bledy = []
    for k, (h, c, opis) in seria.items():
        try:
            x = {'opis': opis, 'cpi': [p for p in rr(fred(h, od)) if p[0] >= OD_HIST[:7]]}
            try:
                x['bazowa'] = [p for p in rr(fred(c, od)) if p[0] >= OD_HIST[:7]]
            except Exception as e:  # noqa: BLE001
                log('bazowa', k, e)
            out[k] = x
        except Exception as e:  # noqa: BLE001
            bledy.append(f'{k}: {e}')
    if bledy and len(bledy) == 3:
        raise RuntimeError('; '.join(bledy))
    return out


# ---------------------------------------------------------------------------
# 5. Rentowności obligacji
# ---------------------------------------------------------------------------
@zrodlo('Rentowności obligacji')
def rentownosci():
    od = (TODAY - dt.timedelta(days=3 * 365)).isoformat()
    out, bledy = {}, []
    for k, sid in (('US2Y', 'DGS2'), ('US10Y', 'DGS10')):
        try:
            out[k] = co_n(fred(sid, od), 2)
        except Exception as e:  # noqa: BLE001
            bledy.append(f'{k}: {e}')
    for k, sym in (('PL2Y', '2yply.b'), ('PL5Y', '5yply.b'), ('PL10Y', '10yply.b')):
        try:
            out[k] = co_n(stooq(sym, od), 2)
        except Exception as e:  # noqa: BLE001
            bledy.append(f'{k}: {e}')
    if 'PL10Y' not in out:  # zapasowo: miesięczna seria OECD z FRED
        try:
            out['PL10Y'] = fred('IRLTLT01PLM156N', od)
            out['PL10Y_miesieczna'] = True
        except Exception as e:  # noqa: BLE001
            bledy.append(f'PL10Y (FRED): {e}')
    if bledy:
        log('rentowności:', bledy)
        ZRODLA['Rentowności – braki'] = '; '.join(bledy)[:300]
    if not out:
        raise RuntimeError('; '.join(bledy))
    return out


# ---------------------------------------------------------------------------
# 6. Kursy walut (NBP, tabela A)
# ---------------------------------------------------------------------------
@zrodlo('NBP – kursy walut')
def kursy():
    out = {}
    for kod in ('usd', 'eur'):
        pts, start = [], TODAY - dt.timedelta(days=365 * 2)
        while start < TODAY:
            stop = min(start + dt.timedelta(days=90), TODAY)
            try:
                j = json.loads(get(f'https://api.nbp.pl/api/exchangerates/rates/a/{kod}/{start}/{stop}/?format=json',
                                   accept='application/json'))
                pts += [[r['effectiveDate'], r['mid']] for r in j['rates']]
            except RuntimeError as e:
                if '404' not in str(e):
                    raise
            start = stop + dt.timedelta(days=1)
        if not pts:
            raise RuntimeError(f'brak kursów {kod}')
        out[kod.upper() + 'PLN'] = co_n(pts, 2)
    return out


# ---------------------------------------------------------------------------
# 7. Kalendarz danych makro
# ---------------------------------------------------------------------------
def dzien_roboczy_wstecz(d):
    while d.weekday() >= 5:
        d -= dt.timedelta(days=1)
    return d


def dzien_roboczy_naprzod(d):
    while d.weekday() >= 5:
        d += dt.timedelta(days=1)
    return d


def kalendarz_makro():
    ev = []
    for d in US_CPI:
        dd = dt.date.fromisoformat(d)
        ref = (dd.replace(day=1) - dt.timedelta(days=1))
        ev.append({'data': d, 'kraj': 'US', 'nazwa': f'Inflacja CPI USA za {MIES[ref.month - 1]}', 'orient': False})
    znane = {d[:7] for d in US_NFP}
    for d in US_NFP:
        dd = dt.date.fromisoformat(d)
        ref = (dd.replace(day=1) - dt.timedelta(days=1))
        ev.append({'data': d, 'kraj': 'US', 'nazwa': f'Rynek pracy USA (NFP) za {MIES[ref.month - 1]}', 'orient': False})
    for i in range(0, 8):
        y, m = TODAY.year + (TODAY.month - 1 + i) // 12, (TODAY.month - 1 + i) % 12 + 1
        ost = calendar.monthrange(y, m)[1]
        # GUS: szybki szacunek CPI – ostatni dzień roboczy miesiąca; dane finalne – ok. 15. dnia
        ev.append({'data': dzien_roboczy_wstecz(dt.date(y, m, ost)).isoformat(), 'kraj': 'PL',
                   'nazwa': f'Szybki szacunek inflacji CPI (GUS) za {MIES[m - 1]}', 'orient': True})
        prev = 12 if m == 1 else m - 1
        ev.append({'data': dzien_roboczy_naprzod(dt.date(y, m, 15)).isoformat(), 'kraj': 'PL',
                   'nazwa': f'Inflacja CPI (GUS) – dane pełne za {MIES[prev - 1]}', 'orient': True})
        if f'{y}-{m:02d}' not in znane:
            d = dt.date(y, m, 1)
            while d.weekday() != 4:
                d += dt.timedelta(days=1)
            if d.day <= 2 and m == 1:
                d += dt.timedelta(days=7)
            ev.append({'data': d.isoformat(), 'kraj': 'US',
                       'nazwa': f'Rynek pracy USA (NFP) za {MIES[prev - 1]}', 'orient': True})
    gr = (TODAY - dt.timedelta(days=1)).isoformat()
    lim = (TODAY + dt.timedelta(days=200)).isoformat()
    return sorted([e for e in ev if gr <= e['data'] <= lim], key=lambda e: e['data'])


# ---------------------------------------------------------------------------
def main():
    stare = {}
    if OUT.exists():
        try:
            stare = json.loads(OUT.read_text())
        except Exception:  # noqa: BLE001
            stare = {}
    S = stare.get('stopy') or {}
    pl = stopy_pl() or S.get('PL')
    us = stopy_us() or S.get('US')
    ea = stopy_ea() or S.get('EA')
    rent = rentownosci() or stare.get('rentownosci')
    O = stare.get('oczekiwania') or {}
    oczek_us = {}
    ff = fed_futures(us)
    if ff:
        oczek_us = ff
    bony = fed_bony(us)
    if bony:
        oczek_us['bony'] = bony
    if not oczek_us:
        oczek_us = O.get('US') or {}
    oczek_pl = oczekiwania_pl(pl, rent) or O.get('PL')
    rpp = harmonogram_rpp()
    dane = {
        'aktualizacja': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'stopy': {'PL': pl, 'US': us, 'EA': ea},
        'posiedzenia': posiedzenia(rpp),
        'oczekiwania': {'US': oczek_us, 'PL': oczek_pl},
        'inflacja': inflacja() or stare.get('inflacja'),
        'rentownosci': rent,
        'kursy': kursy() or stare.get('kursy'),
        'kalendarz': kalendarz_makro(),
        'zrodla': ZRODLA,
    }
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(dane, ensure_ascii=False, separators=(',', ':')))
    log(json.dumps(ZRODLA, ensure_ascii=False, indent=1))
    log('zapisano', OUT, OUT.stat().st_size, 'B')


if __name__ == '__main__':
    main()
