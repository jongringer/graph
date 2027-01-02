#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
💰 주요지수 그래프 — 금융시장 「7대 매크로 구간 그래프」 데이터 수집 스크립트
====================================================================
결과물: data/macro_7.json   (기본 경로: 이 스크립트의 ../data/macro_7.json)

7개 카드 (모두 실제 공개 데이터만 사용 · 추정/가상 값 없음)
  1. hy      미국 하이일드 스프레드 (HY OAS)                  FRED BAMLH0A0HYM2
  2. real    미국 10년 실질금리(TIPS) · 기대인플레(BEI)        FRED DFII10 · T10YIE
  3. curve   미국 장단기 금리차 (10Y−2Y · 10Y−3M)             FRED T10Y2Y · T10Y3M
  4. cg      구리/금 비율(×1000) + 브렌트유                    Yahoo HG=F·GC=F·BZ=F + FRED DCOILBRENTEU
  5. liq     연준 순유동성(WALCL−WTREGEN−RRPONTSYD, $조) vs S&P 500/나스닥
             FRED WALCL·WTREGEN·RRPONTSYD + Yahoo ^GSPC·^IXIC
  6. housing 미국 케이스-실러 20도시 YoY(%) vs 30년 모기지 금리  FRED CSUSHPINSA · MORTGAGE30US
  7. crypto  크립토 공포·탐욕(0~100) vs BTC 도미넌스(%)        Alternative.me F&G · CoinMarketCap global metrics

사용법
  python3 scripts/fetch_macro.py                # 네트워크에서 받아 data/macro_7.json 갱신 (기존 이력과 병합)
  python3 scripts/fetch_macro.py --from-dir DIR # 내려받아 둔 원천 파일(시드)로 오프라인 생성
  python3 scripts/fetch_macro.py --out PATH     # 출력 경로 지정

원천 접근 메모
  · FRED: https://fred.stlouisfed.org/graph/fredgraph.csv?id=... (키 불필요). 막히면 공개 CORS 프록시 경유.
    - 하이일드 OAS(BAMLH0A0HYM2)는 2026-04부터 FRED가 최근 3년만 제공한다.
      그래서 기존 data/macro_7.json 에 저장된 이전 이력과 합쳐(병합) 장기 구간을 유지한다.
      (최초 시딩은 2011~2026-02 FRED 스냅샷 아카이브 파일로 했다 — 값은 FRED 실측 그대로)
  · Yahoo Finance chart API: /v8/finance/chart/{symbol}?range=15y&interval=1d
  · Alternative.me: https://api.alternative.me/fng/?limit=0
  · CoinMarketCap:  https://api.coinmarketcap.com/data-api/v3/global-metrics/quotes/historical (1년 단위 분할 요청)

단위 검증 (중요)
  · WALCL(백만$) / 1e6 = $조 , WTREGEN(백만$) / 1e6 = $조 , RRPONTSYD(십억$) / 1e3 = $조
  · 순유동성($조) = WALCL/1e6 − WTREGEN/1e6 − RRPONTSYD/1e3   (주간: 매주 수요일 기준)
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import json
import math
import os
import statistics
import sys
import time
import urllib.parse
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_OUT = os.path.join(ROOT, "data", "macro_7.json")

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")
EPOCH = dt.date(1970, 1, 1)


# ────────────────────────────────────────────────────────────── helpers
def log(*a):
    print(*a, file=sys.stderr, flush=True)


def http_get(url, timeout=40, tries=3, sleep=2.0):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(sleep * (i + 1))
    raise last


def d2i(d):
    """'YYYY-MM-DD' → 1970-01-01 이후 일수"""
    return (dt.date.fromisoformat(d[:10]) - EPOCH).days


def valid_date(d):
    try:
        dt.date.fromisoformat(d[:10])
        return True
    except Exception:  # noqa: BLE001
        return False


def parse_fred_csv(raw):
    """FRED CSV(bytes) → [(date, float)] (빈값·'.' 제외)"""
    if raw[:2] == b"PK":  # 혼합 주기 ZIP으로 올 때: 첫 CSV 사용
        z = zipfile.ZipFile(io.BytesIO(raw))
        names = [n for n in z.namelist() if n.lower().endswith(".csv")]
        raw = z.read(names[0])
    text = raw.decode("utf-8-sig", errors="replace")
    rows = list(csv.reader(io.StringIO(text)))
    if not rows:
        return []
    out = []
    for r in rows[1:]:
        if len(r) < 2:
            continue
        d, v = r[0].strip(), r[1].strip()
        if not d or not valid_date(d):
            continue
        if v in ("", ".", "NaN", "nan", "NA"):
            continue
        try:
            out.append((d[:10], float(v.replace(",", ""))))
        except ValueError:
            continue
    out.sort()
    return out


def parse_yahoo_close(raw):
    j = json.loads(raw)
    res = (j.get("chart") or {}).get("result") or []
    if not res:
        return []
    res = res[0]
    ts = res.get("timestamp") or []
    cl = ((res.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
    out = {}
    for t, c in zip(ts, cl):
        if c is None or not math.isfinite(c) or c <= 0:
            continue
        d = dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%Y-%m-%d")
        out[d] = float(c)
    return sorted(out.items())


# ────────────────────────────────────────────────────────────── fetch (network)
FRED_IDS = {
    "HY": ("BAMLH0A0HYM2", "2011-01-01"),
    "DFII10": ("DFII10", "2011-01-01"),
    "T10YIE": ("T10YIE", "2011-01-01"),
    "T10Y2Y": ("T10Y2Y", "2011-01-01"),
    "T10Y3M": ("T10Y3M", "2011-01-01"),
    "DCOILBRENTEU": ("DCOILBRENTEU", "2011-01-01"),
    "RRPONTSYD": ("RRPONTSYD", "2011-01-01"),
    "DGS10": ("DGS10", "2011-01-01"),
    "WALCL": ("WALCL", "2011-01-01"),
    "WTREGEN": ("WTREGEN", "2011-01-01"),
    "CSUSHPINSA": ("CSUSHPINSA", "1987-01-01"),
    "MORTGAGE30US": ("MORTGAGE30US", "2000-01-01"),
}
YAHOO_IDS = {
    "HG": "HG=F", "GC": "GC=F", "BZ": "BZ=F", "GSPC": "^GSPC", "IXIC": "^IXIC",
}


def fred_url(sym, cosd):
    return "https://fred.stlouisfed.org/graph/fredgraph.csv?id=%s&cosd=%s" % (sym, cosd)


def fetch_fred_net(sym, cosd):
    target = fred_url(sym, cosd)
    errs = []
    try:
        raw = http_get(target, timeout=35, tries=2)
        pts = parse_fred_csv(raw)
        if pts:
            return pts
        errs.append("empty direct")
    except Exception as e:  # noqa: BLE001
        errs.append("direct:%r" % (e,))
    # 공개 CORS 프록시 폴백
    for prox in ("https://api.allorigins.win/raw?url=", "https://api.codetabs.com/v1/proxy/?quest="):
        try:
            raw = http_get(prox + urllib.parse.quote(target, safe=""), timeout=60, tries=1)
            pts = parse_fred_csv(raw)
            if pts:
                return pts
        except Exception as e:  # noqa: BLE001
            errs.append("proxy:%r" % (e,))
    raise RuntimeError("FRED %s 실패: %s" % (sym, "; ".join(errs)))


def fetch_yahoo_net(sym):
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/%s?range=15y&interval=1d"
           % urllib.parse.quote(sym))
    raw = http_get(url, timeout=35, tries=3)
    return parse_yahoo_close(raw)


def fetch_fng_net():
    raw = http_get("https://api.alternative.me/fng/?limit=0", timeout=40, tries=3)
    j = json.loads(raw)
    out = {}
    for x in j.get("data", []):
        try:
            d = dt.datetime.fromtimestamp(int(x["timestamp"]), dt.timezone.utc).strftime("%Y-%m-%d")
            v = int(x["value"])
        except Exception:  # noqa: BLE001
            continue
        out[d] = v
    return sorted(out.items())


def fetch_cmc_net():
    """CoinMarketCap 글로벌 지표 이력 → [(date, btcDominance%)] (2018-02-01~, 1년 단위 분할)"""
    out = {}
    start = dt.date(2018, 2, 1)
    today = dt.date.today()
    while start <= today:
        end = min(dt.date(start.year, 12, 31), today)
        ts = int(dt.datetime(start.year, start.month, start.day, tzinfo=dt.timezone.utc).timestamp())
        te = int(dt.datetime(end.year, end.month, end.day, 23, 59, tzinfo=dt.timezone.utc).timestamp())
        url = ("https://api.coinmarketcap.com/data-api/v3/global-metrics/quotes/historical"
               "?format=chart&interval=1d&timeStart=%d&timeEnd=%d" % (ts, te))
        j = json.loads(http_get(url, timeout=40, tries=3))
        for q in ((j.get("data") or {}).get("quotes") or []):
            d = (q.get("timestamp") or "")[:10]
            dom = q.get("btcDominance")
            if valid_date(d) and dom is not None:
                try:
                    dom = float(dom)
                except Exception:  # noqa: BLE001
                    continue
                if 0 < dom < 100:
                    out[d] = round(dom, 4)
        start = dt.date(end.year + 1, 1, 1) if end.year == start.year else end + dt.timedelta(days=1)
    return sorted(out.items())


# ────────────────────────────────────────────────────────────── fetch (offline seed dir)
def from_dir_reader(dirpath):
    alias = {"HY": "BAMLH0A0HYM2"}

    def fred(name):
        p = os.path.join(dirpath, "fred_%s.csv" % alias.get(name, name))
        return parse_fred_csv(open(p, "rb").read())

    def yahoo(name):
        p = os.path.join(dirpath, "yahoo_%s.json" % name)
        return parse_yahoo_close(open(p, "rb").read())

    def fng():
        j = json.load(open(os.path.join(dirpath, "fng.json"), encoding="utf-8"))
        out = {}
        for x in j.get("data", []):
            d = dt.datetime.fromtimestamp(int(x["timestamp"]), dt.timezone.utc).strftime("%Y-%m-%d")
            out[d] = int(x["value"])
        return sorted(out.items())

    def cmc():
        j = json.load(open(os.path.join(dirpath, "cmc_dom.json"), encoding="utf-8"))
        out = {}
        for d, x in j.items():
            v = x.get("dom") if isinstance(x, dict) else x
            try:
                v = float(v)
            except Exception:  # noqa: BLE001
                continue
            if 0 < v < 100:
                out[d] = round(v, 4)
        return sorted(out.items())

    return {"fred": fred, "yahoo": yahoo, "fng": fng, "cmc": cmc}


# ────────────────────────────────────────────────────────────── build
def series_to_pairs(points, since=None):
    out = []
    for d, v in points:
        if since and d < since:
            continue
        out.append((d, float(v)))
    return out


def sample(points, recent_days=730, step=5, ext_frac=0.04, anchors=()):
    """오래된 일별 데이터는 step일 간격 + 블록 극값(큰 스파이크 보존), 최근 recent_days는 전부 보존."""
    if len(points) <= 2 or step <= 1:
        return list(points)
    last = dt.date.fromisoformat(points[-1][0])
    cutoff = (last - dt.timedelta(days=recent_days)).isoformat()
    vals = [v for _, v in points]
    rng = (max(vals) - min(vals)) or 1.0
    th = rng * ext_frac
    older = [p for p in points if p[0] < cutoff]
    recent = [p for p in points if p[0] >= cutoff]
    keep = {}
    for i in range(0, len(older), step):
        block = older[i:i + step]
        b0 = block[0]
        keep[b0[0]] = b0[1]
        ext = max(block, key=lambda p: abs(p[1] - b0[1]))
        if ext[0] != b0[0] and abs(ext[1] - b0[1]) >= th:
            keep[ext[0]] = ext[1]
    for d, v in recent:
        keep[d] = v
    aset = set(anchors)
    for d, v in points:
        if d in aset:
            keep[d] = v
    return sorted(keep.items())


def pctile(vals, x):
    if not vals:
        return None
    return round(sum(1 for v in vals if v <= x) / len(vals) * 100, 1)


def q(vals, p):
    if not vals:
        return None
    s = sorted(vals)
    k = (len(s) - 1) * p
    f = int(math.floor(k))
    c = int(math.ceil(k))
    if f == c:
        return s[f]
    return s[f] + (s[c] - s[f]) * (k - f)


def max_in_year(points, year):
    sub = [(d, v) for d, v in points if d.startswith(str(year))]
    if not sub:
        return None
    d, v = max(sub, key=lambda x: x[1])
    return [d, round(v, 4)]


def min_max(points):
    if not points:
        return None, None
    mn = min(points, key=lambda x: x[1])
    mx = max(points, key=lambda x: x[1])
    return [mn[0], round(mn[1], 4)], [mx[0], round(mx[1], 4)]


def encode(points, dec=4):
    """[(date, value)] → [[days_since_1970, rounded], ...]"""
    out = []
    for d, v in points:
        out.append([d2i(d), round(float(v), dec)])
    return out


def build(fetch):
    log("· FRED 수집")
    fred = {}
    for key, (sym, cosd) in FRED_IDS.items():
        try:
            fred[key] = fetch["fred"](key, sym, cosd) if fetch["mode"] == "net" else fetch["fred"](key)
            log("   FRED %-14s %5d obs  %s → %s" % (key, len(fred[key]), fred[key][0][0], fred[key][-1][0]))
        except Exception as e:  # noqa: BLE001
            log("   FRED %-14s 실패: %r" % (key, e))
            fred[key] = []
        time.sleep(0.4 if fetch["mode"] == "net" else 0)

    log("· Yahoo 수집")
    yh = {}
    for key, sym in YAHOO_IDS.items():
        try:
            yh[key] = fetch["yahoo"](key, sym) if fetch["mode"] == "net" else fetch["yahoo"](key)
            log("   Yahoo %-5s %5d obs  %s → %s" % (key, len(yh[key]), yh[key][0][0], yh[key][-1][0]))
        except Exception as e:  # noqa: BLE001
            log("   Yahoo %-5s 실패: %r" % (key, e))
            yh[key] = []
        time.sleep(0.5 if fetch["mode"] == "net" else 0)

    log("· 크립토 심리 수집")
    try:
        fng = fetch["fng"]() if fetch["mode"] == "net" else fetch["fng"]()
    except Exception as e:  # noqa: BLE001
        log("   F&G 실패: %r" % (e,))
        fng = []
    try:
        dom = fetch["cmc"]() if fetch["mode"] == "net" else fetch["cmc"]()
    except Exception as e:  # noqa: BLE001
        log("   CMC 실패: %r" % (e,))
        dom = []
    log("   F&G %d obs / 도미넌스 %d obs" % (len(fng), len(dom)))

    # ── 1) HY OAS: 기존 저장분(있다면)과 병합 — FRED 3년 제한 보완
    prev = {}
    if fetch["prev"] and fetch["prev"].get("series"):
        prev = fetch["prev"]["series"]
    hy_full = {d: v for d, v in fred.get("HY", [])}
    if prev.get("hy"):
        for days, v in prev["hy"]:
            d = (EPOCH + dt.timedelta(days=int(days))).isoformat()
            if d not in hy_full:
                hy_full[d] = float(v)
    hy = sorted(hy_full.items())

    # ── 2) 실질금리·BEI
    dfii = fred.get("DFII10", [])
    bei = fred.get("T10YIE", [])
    nom = fred.get("DGS10", [])

    # ── 3) 장단기 금리차
    t2y = fred.get("T10Y2Y", [])
    t3m = fred.get("T10Y3M", [])

    # ── 4) 구리/금 비율 + 브렌트유
    hg = dict(yh.get("HG", []))
    gc = dict(yh.get("GC", []))
    cg = []
    for d in sorted(set(hg) & set(gc)):
        if gc[d] > 0:
            cg.append((d, round(hg[d] / gc[d] * 1000.0, 3)))
    # 브렌트: FRED 현물(DCOILBRENTEU) 우선 + Yahoo BZ=F 최신 꼬리 연장
    br = dict(fred.get("DCOILBRENTEU", []))
    if br:
        last_fred = max(br)
        for d, v in yh.get("BZ", []):
            if d > last_fred:
                br[d] = round(v, 2)
    else:
        br = {d: round(v, 2) for d, v in yh.get("BZ", [])}
    brent = sorted(br.items())

    # ── 5) 연준 순유동성 ($조) — 주간(수요일) + S&P 500 / 나스닥
    wal = dict(fred.get("WALCL", []))      # 백만$
    tga = dict(fred.get("WTREGEN", []))    # 백만$
    rrp = fred.get("RRPONTSYD", [])        # 십억$
    rrp_dates = [d for d, _ in rrp]
    rrp_vals = [v for _, v in rrp]
    import bisect

    def rrp_at(d):
        i = bisect.bisect_right(rrp_dates, d) - 1
        return rrp_vals[i] if i >= 0 else 0.0

    net = []
    for d in sorted(set(wal) & set(tga)):
        net_val = wal[d] / 1e6 - tga[d] / 1e6 - rrp_at(d) / 1e3
        net.append((d, round(net_val, 4)))
    # 정합 검증: 순유동성 = WALCL/1e6 − WTREGEN/1e6 − RRPONTSYD/1e3 (단위 $조)
    gspc = yh.get("GSPC", [])
    ixic = yh.get("IXIC", [])

    def align_weekly(series):
        """net(수요일) 날짜축에 주식 종가(그 날짜 이하 최근 종가) 정렬"""
        ds = [d for d, _ in series]
        vs = [v for _, v in series]
        out = []
        for d, _ in net:
            i = bisect.bisect_right(ds, d) - 1
            if i < 0:
                continue
            # 12일 넘게 낡은 값이면 비움(휴장·누락)
            if (dt.date.fromisoformat(d) - dt.date.fromisoformat(ds[i])).days > 12:
                continue
            out.append((d, round(vs[i], 2)))
        return out

    spx = align_weekly(gspc)
    ndx = align_weekly(ixic)

    # ── 6) 미국 부동산
    cs = fred.get("CSUSHPINSA", [])       # 월 인덱스
    mort = fred.get("MORTGAGE30US", [])   # 주간 %

    # ── 7) 크립토 심리
    fng_s = sorted(fng)
    dom_s = sorted(dom)

    # ── 네트워크 일부 실패 시: 기존 저장분(이전 실행 결과)으로 그 시리즈를 유지한다 ──
    def prev_pairs(key):
        arr = ((prev or {}).get("series") or {}).get(key) or []
        out = []
        for d, v in arr:
            try:
                out.append(((EPOCH + dt.timedelta(days=int(d))).isoformat(), float(v)))
            except Exception:  # noqa: BLE001
                continue
        return sorted(out)

    for _name, _cur, _pk in (("hy", hy, "hy"), ("dfii10", dfii, "dfii10"), ("t10yie", bei, "t10yie"),
                             ("t10y2y", t2y, "t10y2y"), ("t10y3m", t3m, "t10y3m"), ("cg", cg, "cg"),
                             ("brent", brent, "brent"), ("netliq", net, "netliq"), ("spx", spx, "spx"),
                             ("ndx", ndx, "ndx"), ("cs20", cs, "cs20"), ("mort30", mort, "mort30"),
                             ("fng", fng_s, "fng"), ("dom", dom_s, "dom")):
        if not _cur:
            fb = prev_pairs(_pk)
            if fb:
                log("   ↳ %s 수집 실패 → 기존 저장분 %d개 유지" % (_name, len(fb)))
                if _name == "hy": hy = fb
                elif _name == "dfii10": dfii = fb
                elif _name == "t10yie": bei = fb
                elif _name == "t10y2y": t2y = fb
                elif _name == "t10y3m": t3m = fb
                elif _name == "cg": cg = fb
                elif _name == "brent": brent = fb
                elif _name == "netliq": net = fb
                elif _name == "spx": spx = fb
                elif _name == "ndx": ndx = fb
                elif _name == "cs20": cs = fb
                elif _name == "mort30": mort = fb
                elif _name == "fng": fng_s = fb
                elif _name == "dom": dom_s = fb

    # ════════════════════════════════════════════════════════════
    #  meta (긴 이력 기준 통계) — 표시 구간(2011~)이 아닌 전체 수집분 기준
    # ════════════════════════════════════════════════════════════
    meta = {}

    # hy
    hy_vals = [v for _, v in hy if _ >= "2011-01-01"]
    hy_last = hy[-1][1] if hy else None
    hy_mn, hy_mx = min_max(hy)
    meta["hy"] = {
        "pct": pctile(hy_vals, hy_last) if hy_vals else None,
        "p10": round(q(hy_vals, 0.10), 2), "p50": round(q(hy_vals, 0.50), 2), "p90": round(q(hy_vals, 0.90), 2),
        "min": hy_mn, "max": hy_mx,
        "peaks": {"covid": max_in_year(hy, 2020), "tighten": max_in_year(hy, 2022), "gfc": max_in_year(hy, 2008)},
        "histFrom": hy[0][0] if hy else None,
    }
    # real
    df_vals = [v for _, v in dfii]
    df_mn, df_mx = min_max(dfii)
    be_vals = [v for _, v in bei]
    meta["real"] = {
        "pct": pctile(df_vals, dfii[-1][1]) if dfii else None,
        "min": df_mn, "max": df_mx,
        "p50": round(q(df_vals, 0.50), 2) if df_vals else None,
        "beiPct": pctile(be_vals, bei[-1][1]) if bei else None,
        "beiP50": round(q(be_vals, 0.50), 2) if be_vals else None,
    }
    # curve: 역전 이력 (최근 5년 사이 '가장 길었던 역전 구간' + 마지막 음수 날짜 + 그 구간 저점)
    def inv_info(series):
        if not series:
            return None
        neg = [d for d, v in series if v < 0]
        if not neg:
            return None
        last_neg = neg[-1]
        cutoff = series[-1][0][:4]
        y0 = int(cutoff) - 5
        runs, cur = [], []
        for d, v in series:
            if d < "%04d-01-01" % y0:
                continue
            if v < 0:
                cur.append((d, v))
            elif cur:
                runs.append(cur)
                cur = []
        if cur:
            runs.append(cur)
        if not runs:
            return {"lastNeg": last_neg, "invStart": last_neg, "invEnd": last_neg,
                    "trough": [last_neg, 0.0], "days": 1}
        main = max(runs, key=len)
        tr = min(main, key=lambda x: x[1])
        return {"lastNeg": last_neg, "invStart": main[0][0], "invEnd": main[-1][0],
                "trough": [tr[0], round(tr[1], 4)], "days": len(main)}
    meta["curve"] = {"inv2y": inv_info(t2y), "inv3m": inv_info(t3m)}

    # cg
    cg_vals = [v for _, v in cg]
    cg_mn, cg_mx = min_max(cg)
    meta["cg"] = {
        "pct": pctile(cg_vals, cg[-1][1]) if cg else None,
        "p10": round(q(cg_vals, 0.10), 3), "p50": round(q(cg_vals, 0.50), 3), "p90": round(q(cg_vals, 0.90), 3),
        "min": cg_mn, "max": cg_mx,
    }
    # liq
    n_mn, n_mx = min_max(net)
    meta["liq"] = {"peak": n_mx, "trough": n_mn}
    # crypto
    d_mn, d_mx = min_max(dom_s)
    meta["crypto"] = {"domMin": d_mn, "domMax": d_mx}

    # ════════════════════════════════════════════════════════════
    #  표시용 시리즈 (샘플링) — 최근 2년은 일별 전부, 그 이전은 주간 간격 + 극값 보존
    # ════════════════════════════════════════════════════════════
    def trim(points, since):
        return [(d, v) for d, v in points if d >= since]

    anchors_hy = [p[0] for p in [meta["hy"]["peaks"].get("covid"), meta["hy"]["peaks"].get("tighten")] if p]
    anchors_cg = [meta["cg"]["min"][0], meta["cg"]["max"][0]]

    S = {}
    S["hy"] = encode(sample(trim(hy, "2011-01-01"), anchors=anchors_hy), 3)
    S["dfii10"] = encode(sample(trim(dfii, "2011-01-01")), 3)
    S["t10yie"] = encode(sample(trim(bei, "2011-01-01")), 3)
    S["t10y2y"] = encode(sample(trim(t2y, "2011-01-01")), 3)
    S["t10y3m"] = encode(sample(trim(t3m, "2011-01-01")), 3)
    S["cg"] = encode(sample(trim(cg, "2012-01-01"), anchors=anchors_cg), 3)
    S["brent"] = encode(sample(trim(brent, "2011-01-01")), 2)
    S["netliq"] = encode(trim(net, "2011-01-01"), 4)          # 주간 → 샘플링 불필요
    S["spx"] = encode(trim(spx, "2012-01-01"), 2)
    S["ndx"] = encode(trim(ndx, "2012-01-01"), 2)
    S["cs20"] = encode(cs, 3)                                  # 월간 전체
    S["mort30"] = encode(trim(mort, "2000-01-01"), 2)          # 주간
    S["fng"] = encode(sample(fng_s, step=7, ext_frac=0.10), 0)
    S["dom"] = encode(sample(dom_s, step=7, ext_frac=0.08), 2)

    # asOf: 카드별 최신 데이터 날짜
    def last_d(points):
        return points[-1][0] if points else None

    asof = {
        "hy": last_d(hy), "dfii10": last_d(dfii), "t10yie": last_d(bei), "dgs10": last_d(nom),
        "t10y2y": last_d(t2y), "t10y3m": last_d(t3m), "cg": last_d(cg), "brent": last_d(brent),
        "netliq": last_d(net), "spx": last_d(spx), "ndx": last_d(ndx),
        "cs20": last_d(cs), "mort30": last_d(mort), "fng": last_d(fng_s), "dom": last_d(dom_s),
    }
    dates = [d for d in asof.values() if d]
    out = {
        "asOf": max(dates) if dates else None,
        "generated": dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).strftime("%Y-%m-%d %H:%M KST"),
        "source": {
            "fred": "FRED (fred.stlouisfed.org): BAMLH0A0HYM2 · DFII10 · T10YIE · T10Y2Y · T10Y3M · DCOILBRENTEU · DGS10 · WALCL · WTREGEN · RRPONTSYD · CSUSHPINSA · MORTGAGE30US",
            "yahoo": "Yahoo Finance chart API: HG=F · GC=F · BZ=F · ^GSPC · ^IXIC",
            "fng": "Alternative.me Crypto Fear & Greed Index (api.alternative.me/fng/?limit=0)",
            "dominance": "CoinMarketCap global metrics (BTC dominance %)",
            "notes": "HY OAS는 2026-04부터 FRED가 최근 3년만 제공 → 이전 이력은 FRED 스냅샷 아카이브로 시딩해 병합 유지. "
                     "브렌트는 FRED 현물(DCOILBRENTEU) + Yahoo BZ=F 최신 연장. 순유동성 = WALCL/1e6 − WTREGEN/1e6 − RRPONTSYD/1e3 ($조, 매주 수요일).",
        },
        "asOfBy": asof,
        "meta": meta,
        "series": S,
    }
    return out


# ────────────────────────────────────────────────────────────── main
def main():
    ap = argparse.ArgumentParser(description="금융시장 7대 매크로 데이터 수집 → data/macro_7.json")
    ap.add_argument("--from-dir", help="오프라인 시드 폴더 (fred_*.csv · yahoo_*.json · fng.json · cmc_dom.json)")
    ap.add_argument("--out", default=DEFAULT_OUT)
    args = ap.parse_args()

    prev = None
    if os.path.exists(args.out):
        try:
            prev = json.load(open(args.out, encoding="utf-8"))
        except Exception as e:  # noqa: BLE001
            log("기존 파일 읽기 실패(무시):", e)

    if args.from_dir:
        rd = from_dir_reader(args.from_dir)
        fetch = {"mode": "net", "fred": lambda key, sym, cosd: rd["fred"](key),
                 "yahoo": lambda key, sym: rd["yahoo"](key), "fng": rd["fng"], "cmc": rd["cmc"], "prev": prev}
    else:
        fetch = {"mode": "net", "fred": fetch_fred_net, "yahoo": lambda key, sym: fetch_yahoo_net(sym),
                 "fng": fetch_fng_net, "cmc": fetch_cmc_net, "prev": prev}

    data = build(fetch)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    sz = os.path.getsize(args.out)
    log("✔ %s (%.1f KB)" % (args.out, sz / 1024.0))
    log("  asOf %s · 카드별 기준일 %s" % (data["asOf"], json.dumps(data["asOfBy"], ensure_ascii=False)))
    for k, arr in data["series"].items():
        log("  %-8s %5d pts" % (k, len(arr)))


if __name__ == "__main__":
    main()
