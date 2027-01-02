#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🛡️ 주요지수 그래프 — 「위험·주의 감시 지수 8종」 장기 이력 수집 스크립트
====================================================================
결과물: data/risk_8_hist.json   (기본 경로: 이 스크립트의 ../data/risk_8_hist.json)

8종 (모두 실제 공개 데이터만 사용 · 추정/가상 값 없음)
  1 us10y  미국채 10년물 (%)          FRED DGS10 우선 → (FRED 차단 시) U.S. Treasury 일별 국채수익률 10Y
                                        (FRED DGS10 과 같은 원천 데이터 · 1990-01~) + CNBC 최신 스냅샷
  2 dxy    달러 지수 (DX-Y.NYB)        Yahoo Finance chart API (25y 일별 종가)
  3 frde   FR vs DE 10년물 (bp)        ECB 월간 10Y(프랑스−독일, 1990-01~) + Investing.com 일별 FR10YT·DE10YT(2008-02~)
                                        + CNBC 최신 스냅샷  (단위 %p×100 = bp)
  4 jpy    달러/엔 (USD/JPY)           Yahoo Finance chart API JPY=X (25y 일별)
  5 krw    원/달러 (USD/KRW)           Yahoo Finance chart API KRW=X (25y 일별)
  6 jpkr   JP vs KR 30년물 (bp)        Investing.com JP30YT(pair 23904) · KR30YT(pair 1052525) 공통 거래일
                                        (한국 30년물 발행 이후 2012-09~) + CNBC JP30Y 최신
  7 corr   DXY vs BTC 60일 롤링 r      Yahoo DX-Y.NYB · BTC-USD 일간 로그수익률의 60일 피어슨 상관계수 (2014-12~)
  8 vix    S&P 500 VIX                 Yahoo Finance chart API ^VIX (25y 일별)

사용법
  python3 scripts/fetch_risk8.py              # 네트워크에서 받아 data/risk_8_hist.json 갱신 (기존 이력 병합 + 폴백)
  python3 scripts/fetch_risk8.py --out PATH   # 출력 경로 지정

원천 접근 메모
  · FRED(fred.stlouisfed.org)는 이 실행 환경에서 응답이 막혀(타임아웃) 있어,
    DGS10 은 FRED 가 그대로 재배포하는 미 재무부(U.S. Treasury) 공식 일별 국채수익률 CSV 로 받는다.
  · Investing.com 캔들 API(endpoints.investing.com)는 사이트 차트가 쓰는 공개 주소로,
    1일봉 limit=5000 까지 반환한다(JP 30Y 2006-09~, KR 30Y 2012-09~, FR/DE 10Y 2008~).
  · 시리즈는 [[1970-01-01 이후 일수, 값], ...] 로 저장. 최근 2년은 일별 전부, 그 이전은 5일 간격 + 극값 보존(월간 구간은 전부 보존).
  · 수집 실패한 시리즈는 기존 data/risk_8_hist.json 의 저장분을 그대로 유지한다(폴백).
"""
from __future__ import annotations

import argparse
import bisect
import csv
import datetime as dt
import io
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_OUT = os.path.join(ROOT, "data", "risk_8_hist.json")

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
EPOCH = dt.date(1970, 1, 1)
KST = dt.timezone(dt.timedelta(hours=9))

# Investing.com 공개 캔들 API 의 상품 번호
INV_PAIRS = {
    "jp30": 23904,     # Japan 30-Year Bond Yield (JP30YT)
    "kr30": 1052525,   # South Korea 30-Year Bond Yield (KR30YT)
    "fr10": 23778,     # France 10-Year Bond Yield (FR10YT)
    "de10": 23693,     # Germany 10-Year Bond Yield (DE10YT)
}
YAHOO_SYMS = {
    "dxy": ("DX-Y.NYB", "25y"),
    "jpy": ("JPY=X", "25y"),
    "krw": ("KRW=X", "25y"),
    "vix": ("^VIX", "25y"),
    "tnx": ("^TNX", "25y"),
    "btc": ("BTC-USD", "15y"),
}
ECB_IRS = {
    "fr10": "M.FR.L.L40.CI.0000.EUR.N.Z",
    "de10": "M.DE.L.L40.CI.0000.EUR.N.Z",
}
CNBC_URL = ("https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols="
            + urllib.parse.quote("US10Y-US|FR10Y-FR|DE10Y-DE|JP30Y-JP|.DXY|.VIX|JPY=|KRW=|BTC=")
            + "&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json")

META_SPEC = {
    "us10y": {"unit": "%", "dec": 2, "name": "미국채 10년물"},
    "dxy": {"unit": "", "dec": 2, "name": "달러 지수 (DXY)"},
    "frde": {"unit": "bp", "dec": 1, "name": "FR vs DE 10Y 스프레드"},
    "jpy": {"unit": "엔", "dec": 3, "name": "달러/엔"},
    "krw": {"unit": "원", "dec": 2, "name": "원/달러"},
    "jpkr": {"unit": "bp", "dec": 1, "name": "JP − KR 30Y 스프레드"},
    "jp30": {"unit": "%", "dec": 3, "name": "일본 30년물"},
    "kr30": {"unit": "%", "dec": 3, "name": "한국 30년물"},
    "corr": {"unit": "r", "dec": 4, "name": "DXY vs BTC 60일 롤링 상관"},
    "vix": {"unit": "", "dec": 2, "name": "S&P 500 VIX"},
}


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def http_get(url, timeout=40, tries=3, sleep=1.5, headers=None):
    last = None
    for i in range(tries):
        try:
            h = {"User-Agent": UA, "Accept": "*/*"}
            if headers:
                h.update(headers)
            req = urllib.request.Request(url, headers=h)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            if i + 1 < tries:
                time.sleep(sleep * (i + 1))
    raise last


def d2i(d):
    return (dt.date.fromisoformat(d[:10]) - EPOCH).days


def valid_date(d):
    try:
        dt.date.fromisoformat(d[:10])
        return True
    except Exception:  # noqa: BLE001
        return False


def parse_fred_csv(raw):
    text = raw.decode("utf-8-sig", errors="replace")
    rows = list(csv.reader(io.StringIO(text)))
    out = {}
    for r in rows[1:]:
        if len(r) < 2:
            continue
        d, v = r[0].strip(), r[1].strip()
        if not d or not valid_date(d) or v in ("", ".", "NaN", "nan", "NA"):
            continue
        try:
            out[d[:10]] = float(v.replace(",", ""))
        except ValueError:
            continue
    return sorted(out.items())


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
        if c is None or not math.isfinite(c):
            continue
        d = dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%Y-%m-%d")
        out[d] = float(c)
    return sorted(out.items())


# ────────────────────────────────────────────────────────────── 개별 원천
def fetch_fred(sym, cosd, timeout=6.0):
    """FRED CSV — 이 환경에서는 막혀 있는 경우가 많아 짧은 타임아웃 1회."""
    u = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=%s&cosd=%s" % (sym, cosd)
    raw = http_get(u, timeout=timeout, tries=1)
    pts = parse_fred_csv(raw)
    if not pts:
        raise RuntimeError("FRED %s empty" % sym)
    return pts


def fetch_treasury_10y():
    """U.S. Treasury 일별 국채수익률 곡선 (전체 연도 CSV) → [(date, 10Y %)]"""
    u = ("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/"
         "daily-treasury-rates.csv/all/all?type=daily_treasury_yield_curve"
         "&field_tdr_date_value=all&page&_format=csv")
    raw = http_get(u, timeout=45, tries=3)
    rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig", errors="replace"))))
    if not rows:
        return []
    hdr = [h.strip() for h in rows[0]]
    try:
        i10 = hdr.index("10 Yr")
    except ValueError:
        i10 = hdr.index("10 Yr ") if "10 Yr " in hdr else -1
    if i10 < 0:
        raise RuntimeError("Treasury CSV: 10 Yr 열 없음 (%s)" % hdr[:5])
    out = {}
    for r in rows[1:]:
        if len(r) <= i10 or not r[i10].strip():
            continue
        try:
            m, dd, y = r[0].strip().split("/")
            d = "%04d-%02d-%02d" % (int(y), int(m), int(dd))
            out[d] = float(r[i10].replace(",", ""))
        except Exception:  # noqa: BLE001
            continue
    return sorted(out.items())


def fetch_yahoo(sym, rng):
    u = ("https://query1.finance.yahoo.com/v8/finance/chart/%s?range=%s&interval=1d"
         % (urllib.parse.quote(sym), rng))
    raw = http_get(u, timeout=35, tries=3)
    pts = parse_yahoo_close(raw)
    if not pts:
        raise RuntimeError("Yahoo %s empty" % sym)
    return pts


def fetch_investing(pair, limit=5000):
    u = ("https://endpoints.investing.com/pd-instruments/v1/instruments/%d/charts/candles/p1d?limit=%d&domain_id=1"
         % (pair, limit))
    raw = http_get(u, timeout=45, tries=3, headers={"Referer": "https://www.investing.com/"})
    j = json.loads(raw)
    out = {}
    for c in j.get("candles") or []:
        try:
            if c.get("c") is None:
                continue
            d = str(c.get("t"))[:10]
            if valid_date(d):
                out[d] = float(c["c"])
        except Exception:  # noqa: BLE001
            continue
    if not out:
        raise RuntimeError("Investing %d empty" % pair)
    return sorted(out.items())


def fetch_ecb_irs(key):
    u = ("https://data-api.ecb.europa.eu/service/data/IRS/%s?format=csvdata" % ECB_IRS[key])
    raw = http_get(u, timeout=40, tries=3)
    rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig", errors="replace"))))
    out = {}
    for r in rows:
        tp = (r.get("TIME_PERIOD") or "").strip()
        v = (r.get("OBS_VALUE") or "").strip()
        if not tp or not v:
            continue
        try:
            out[tp[:7] + "-01"] = float(v)
        except Exception:  # noqa: BLE001
            continue
    if not out:
        raise RuntimeError("ECB IRS %s empty" % key)
    return sorted(out.items())


def num_of(x):
    try:
        return float(str(x).replace("%", "").replace(",", "").replace("+", "").strip())
    except Exception:  # noqa: BLE001
        return None


def utc_date_of(s):
    """CNBC last_time('2026-12-31T14:30:00.000-0500') → UTC 날짜 YYYY-MM-DD"""
    if not s:
        return None
    t = str(s).strip().replace("Z", "+00:00")
    try:
        d = dt.datetime.fromisoformat(t)
        if d.tzinfo is None:
            return None
        return d.astimezone(dt.timezone.utc).strftime("%Y-%m-%d")
    except Exception:  # noqa: BLE001
        return None


def fetch_cnbc():
    raw = http_get(CNBC_URL, timeout=25, tries=2)
    j = json.loads(raw)
    arr = (j.get("FormattedQuoteResult") or {}).get("FormattedQuote") or []
    q = {}
    for x in arr:
        if x and x.get("symbol"):
            q[x["symbol"]] = {
                "last": num_of(x.get("last")),
                "date": utc_date_of(x.get("last_time")),
            }
    return q


# ────────────────────────────────────────────────────────────── 유틸
def merge(cur, old):
    """현재 수집분 우선 + 기존 저장분으로 앞/뒤 구간 연장(병합)."""
    if not cur:
        return list(old or [])
    if not old:
        return list(cur)
    cm = dict(cur)
    first, last = cur[0][0], cur[-1][0]
    out = {}
    for d, v in old:
        if d < first or d > last:
            out[d] = v
    out.update(cm)
    return sorted(out.items())


def snap_append(points, date, value, dec):
    """최신 스냅샷 1점 병합 — 같은 날짜면 교체, 더 최신이면 끝에 추가."""
    if date is None or value is None or not valid_date(date):
        return points
    d = date[:10]
    v = round(float(value), dec)
    out = [(dd, vv) for dd, vv in points if dd != d]
    if not out or d > out[-1][0]:
        out.append((d, v))
        out.sort()
    else:
        # 과거 날짜면 이미 있는 값 유지
        pass
    return out


def sample(points, recent_days=730, step=5, ext_frac=0.04, anchors=()):
    """오래된 일별 구간은 step일 간격 + 블록 극값 보존, 최근 recent_days는 전부 보존.
    월간 등 저빈도 구간(블록이 step*4일보다 넓게 벌어진 구간)은 전부 보존한다."""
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
    i = 0
    while i < len(older):
        block = older[i:i + step]
        span_days = (dt.date.fromisoformat(block[-1][0]) - dt.date.fromisoformat(block[0][0])).days
        if span_days > step * 4:            # 월간 등 저빈도 → 그대로
            for d, v in block:
                keep[d] = v
        else:
            b0 = block[0]
            keep[b0[0]] = b0[1]
            ext = max(block, key=lambda p: abs(p[1] - b0[1]))
            if ext[0] != b0[0] and abs(ext[1] - b0[1]) >= th:
                keep[ext[0]] = ext[1]
        i += step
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


def min_max(points):
    if not points:
        return None, None
    mn = min(points, key=lambda x: x[1])
    mx = max(points, key=lambda x: x[1])
    return [mn[0], round(mn[1], 4)], [mx[0], round(mx[1], 4)]


def encode(points, dec=4):
    return [[d2i(d), round(float(v), dec)] for d, v in points]


def decode(pairs):
    out = []
    for days, v in pairs or []:
        try:
            d = (EPOCH + dt.timedelta(days=int(days))).isoformat()
            out.append((d, float(v)))
        except Exception:  # noqa: BLE001
            continue
    return sorted(out)


def rolling_corr(common, a, b, win=60):
    """공통 거래일 종가 → 일간 로그수익률 → win일 롤링 피어슨 r"""
    rx, ry = [], []
    for i in range(1, len(common)):
        p0, p1 = a[common[i - 1]], a[common[i]]
        q0, q1 = b[common[i - 1]], b[common[i]]
        if p0 <= 0 or p1 <= 0 or q0 <= 0 or q1 <= 0:
            rx.append(0.0); ry.append(0.0)
        else:
            rx.append(math.log(p1 / p0)); ry.append(math.log(q1 / q0))
    out = []
    for i in range(win, len(rx) + 1):
        xa = rx[i - win:i]; ya = ry[i - win:i]
        ma = sum(xa) / win; mb = sum(ya) / win
        va = sum((x - ma) ** 2 for x in xa); vb = sum((y - mb) ** 2 for y in ya)
        cv = sum((x - ma) * (y - mb) for x, y in zip(xa, ya))
        if va > 0 and vb > 0:
            out.append((common[i], cv / math.sqrt(va * vb)))
    return out


# ────────────────────────────────────────────────────────────── build
def build(prev):
    prev_series = (prev or {}).get("series") or {}

    def prev_pairs(key):
        return decode(prev_series.get(key))

    S = {}
    src = {}
    notes = []

    # ── 1) 미국채 10년물 ───────────────────────────────────────────
    us = []
    try:
        us = fetch_fred("DGS10", "1990-01-01")
        src["us10y"] = "FRED DGS10 (fred.stlouisfed.org)"
        log("   FRED DGS10 %d obs %s → %s" % (len(us), us[0][0], us[-1][0]))
    except Exception as e:  # noqa: BLE001
        log("   FRED DGS10 실패(%r) → U.S. Treasury 공식 일별 국채수익률(10Y)" % (e,))
        try:
            us = fetch_treasury_10y()
            src["us10y"] = "U.S. Department of the Treasury · Daily Treasury Par Yield Curve Rates (10 Yr) — FRED DGS10 원천"
            log("   Treasury 10Y %d obs %s → %s" % (len(us), us[0][0], us[-1][0]))
        except Exception as e2:  # noqa: BLE001
            log("   Treasury 10Y 실패: %r" % (e2,))
            try:
                tnx = fetch_yahoo("^TNX", "25y")
                us = [(d, round(v, 3)) for d, v in tnx]
                src["us10y"] = "Yahoo Finance ^TNX (CBOE 10년물 금리 지수)"
                log("   Yahoo ^TNX %d obs %s → %s" % (len(us), us[0][0], us[-1][0]))
            except Exception as e3:  # noqa: BLE001
                log("   ^TNX 실패: %r" % (e3,))
    us = merge(us, prev_pairs("us10y"))

    # ── Yahoo 시세 (DXY · USD/JPY · USD/KRW · VIX · BTC) ─────────
    yh = {}
    for key, (sym, rng) in YAHOO_SYMS.items():
        try:
            yh[key] = fetch_yahoo(sym, rng)
            log("   Yahoo %-5s %-9s %5d obs %s → %s" % (key, sym, len(yh[key]), yh[key][0][0], yh[key][-1][0]))
        except Exception as e:  # noqa: BLE001
            log("   Yahoo %-5s 실패: %r" % (key, e))
            yh[key] = []

    # ── Investing.com 일별 (FR/DE 10Y · JP/KR 30Y) ────────────────
    inv = {}
    for key, pair in INV_PAIRS.items():
        try:
            inv[key] = fetch_investing(pair)
            log("   Investing %-4s (pair %d) %5d obs %s → %s" % (key, pair, len(inv[key]), inv[key][0][0], inv[key][-1][0]))
        except Exception as e:  # noqa: BLE001
            log("   Investing %-4s 실패: %r" % (key, e))
            inv[key] = []

    # ── ECB 월간 10Y (FR·DE) ──────────────────────────────────────
    ecb = {}
    for key in ("fr10", "de10"):
        try:
            ecb[key] = fetch_ecb_irs(key)
            log("   ECB IRS %-4s %5d obs %s → %s" % (key, len(ecb[key]), ecb[key][0][0], ecb[key][-1][0]))
        except Exception as e:  # noqa: BLE001
            log("   ECB IRS %-4s 실패: %r" % (key, e))
            ecb[key] = []

    # ── CNBC 최신 스냅샷 ──────────────────────────────────────────
    cnbc = {}
    try:
        cnbc = fetch_cnbc()
        log("   CNBC quote %d symbols" % len(cnbc))
    except Exception as e:  # noqa: BLE001
        log("   CNBC 실패: %r" % (e,))

    # ── 2) DXY ────────────────────────────────────────────────────
    dxy = merge(yh["dxy"], prev_pairs("dxy"))
    if "dxy" not in src:
        src["dxy"] = "Yahoo Finance DX-Y.NYB 일별 종가 (25y)"
    dxy = snap_append(dxy, (cnbc.get(".DXY") or {}).get("date"), (cnbc.get(".DXY") or {}).get("last"), 2)

    # ── 4) USD/JPY · 5) USD/KRW · 8) VIX ─────────────────────────
    jpy = merge(yh["jpy"], prev_pairs("jpy"))
    src["jpy"] = "Yahoo Finance JPY=X 일별 종가 (25y)"
    jpy = snap_append(jpy, (cnbc.get("JPY=") or {}).get("date"), (cnbc.get("JPY=") or {}).get("last"), 3)

    krw = merge(yh["krw"], prev_pairs("krw"))
    src["krw"] = "Yahoo Finance KRW=X 일별 종가 (25y)"
    krw = snap_append(krw, (cnbc.get("KRW=") or {}).get("date"), (cnbc.get("KRW=") or {}).get("last"), 2)

    vix = merge(yh["vix"], prev_pairs("vix"))
    src["vix"] = "Yahoo Finance ^VIX 일별 종가 (25y)"
    vix = snap_append(vix, (cnbc.get(".VIX") or {}).get("date"), (cnbc.get(".VIX") or {}).get("last"), 2)

    # ── 3) FR vs DE 10Y (bp) = ECB 월간 장기 + Investing 일별 ──────
    frde_daily = []
    if inv.get("fr10") and inv.get("de10"):
        fd = dict(inv["fr10"]); dd_ = dict(inv["de10"])
        for d in sorted(set(fd) & set(dd_)):
            frde_daily.append((d, round((fd[d] - dd_[d]) * 100.0, 1)))
    frde_monthly = []
    if ecb.get("fr10") and ecb.get("de10"):
        fm = dict(ecb["fr10"]); dm = dict(ecb["de10"])
        for d in sorted(set(fm) & set(dm)):
            frde_monthly.append((d, round((fm[d] - dm[d]) * 100.0, 1)))
    if frde_daily or frde_monthly:
        first_daily = frde_daily[0][0] if frde_daily else "9999"
        frde = [(d, v) for d, v in frde_monthly if d < first_daily] + frde_daily
        src["frde"] = ("ECB Data Portal IRS 월간 장기금리(FR−DE, %s~%s) + Investing.com FR10YT·DE10YT 일별(FR 2008-02~ · DE 2007-09~)"
                       % (frde_monthly[0][0][:7] if frde_monthly else "—", frde_monthly[-1][0][:7] if frde_monthly else "—"))
    else:
        frde = []
    frde = merge(frde, prev_pairs("frde"))
    qf = cnbc.get("FR10Y-FR") or {}; qd = cnbc.get("DE10Y-DE") or {}
    if qf.get("last") is not None and qd.get("last") is not None:
        frde = snap_append(frde, qf.get("date") or qd.get("date"), (qf["last"] - qd["last"]) * 100.0, 1)

    # ── 6) JP vs KR 30Y (bp) + JP30 · KR30 수준(%) ────────────────
    jpkr = []; jp30 = []; kr30 = []
    if inv.get("jp30") and inv.get("kr30"):
        jp = dict(inv["jp30"]); kr = dict(inv["kr30"])
        common = sorted(set(jp) & set(kr))
        for d in common:
            jp30.append((d, round(jp[d], 3)))
            kr30.append((d, round(kr[d], 3)))
            jpkr.append((d, round((jp[d] - kr[d]) * 100.0, 1)))
        src["jpkr"] = ("Investing.com JP30YT(23904)·KR30YT(1052525) 공통 거래일 일별 종가 (%s~ · 한국 30년물 발행 이후)"
                       % (common[0] if common else "—"))
        src["jp30"] = "Investing.com JP30YT(23904) 일별 종가 — JP−KR 공통 거래일"
        src["kr30"] = "Investing.com KR30YT(1052525) 일별 종가 — JP−KR 공통 거래일"
    if not jpkr:
        jpkr = prev_pairs("jpkr"); jp30 = prev_pairs("jp30"); kr30 = prev_pairs("kr30")
    qj = cnbc.get("JP30Y-JP") or {}
    if qj.get("last") is not None:
        # JP 30Y 최신 1점이 있으면 jp30 끝에 병합하고, 같은 날짜의 KR30 으로 스프레드도 갱신
        jp30 = snap_append(jp30, qj.get("date"), qj["last"], 3)
        kd = dict(kr30)
        dd_ = qj.get("date")
        if dd_ and dd_ in kd:
            sp = round((qj["last"] - kd[dd_]) * 100.0, 1)
            jpkr = [(d, v) for d, v in jpkr if d != dd_] + [(dd_, sp)]
            jpkr.sort()

    # ── 7) DXY vs BTC 60일 롤링 상관 r ────────────────────────────
    corr = []
    if yh.get("dxy") and yh.get("btc"):
        a = dict(yh["dxy"]); b = dict(yh["btc"])
        common = sorted(set(a) & set(b))
        if len(common) > 66:
            corr = [(d, round(v, 4)) for d, v in rolling_corr(common, a, b, 60)]
            src["corr"] = "Yahoo Finance DX-Y.NYB · BTC-USD 일간 로그수익률 60일 롤링 피어슨 r (%s~)" % corr[0][0]
    if not corr:
        corr = prev_pairs("corr")
        src["corr"] = src.get("corr") or "Yahoo Finance DX-Y.NYB · BTC-USD 60일 롤링 피어슨 r"

    # ── 최종 시리즈 ───────────────────────────────────────────────
    S["us10y"] = us
    S["dxy"] = dxy
    S["frde"] = frde
    S["jpy"] = jpy
    S["krw"] = krw
    S["jpkr"] = jpkr
    S["jp30"] = jp30
    S["kr30"] = kr30
    S["corr"] = corr
    S["vix"] = vix

    # 수집 실패(빈 시리즈) → 기존 저장분 유지
    for k in list(S.keys()):
        if not S[k]:
            fb = prev_pairs(k)
            if fb:
                log("   ↳ %s 수집 실패 → 기존 저장분 %d개 유지" % (k, len(fb)))
                S[k] = fb

    # ── meta (전체 수집분 기준 통계) ─────────────────────────────
    meta = {}
    for k in META_SPEC:
        pts = S.get(k) or []
        if not pts:
            continue
        dec = META_SPEC[k]["dec"]
        vals = [v for _, v in pts]
        mn, mx = min_max(pts)
        meta[k] = {
            "name": META_SPEC[k]["name"],
            "unit": META_SPEC[k]["unit"],
            "dec": dec,
            "start": pts[0][0], "end": pts[-1][0],
            "n_full": len(pts),
            "min": [mn[0], round(mn[1], dec if dec > 1 else 1)],
            "max": [mx[0], round(mx[1], dec if dec > 1 else 1)],
            "p10": round(q(vals, 0.10), dec if dec > 1 else 1),
            "p50": round(q(vals, 0.50), dec if dec > 1 else 1),
            "p90": round(q(vals, 0.90), dec if dec > 1 else 1),
            "pct": pctile(vals, pts[-1][1]),
            "src": src.get(k, ""),
        }

    # ── 표시용 시리즈 (샘플링 · 인코딩) ──────────────────────────
    anchors = {
        "us10y": [meta["us10y"]["min"][0], meta["us10y"]["max"][0]] if "us10y" in meta else [],
        "dxy": [meta["dxy"]["min"][0], meta["dxy"]["max"][0]] if "dxy" in meta else [],
        "frde": [meta["frde"]["min"][0], meta["frde"]["max"][0]] if "frde" in meta else [],
        "jpy": [meta["jpy"]["min"][0], meta["jpy"]["max"][0]] if "jpy" in meta else [],
        "krw": [meta["krw"]["min"][0], meta["krw"]["max"][0]] if "krw" in meta else [],
        "jpkr": [meta["jpkr"]["min"][0], meta["jpkr"]["max"][0]] if "jpkr" in meta else [],
        "jp30": [meta["jp30"]["min"][0], meta["jp30"]["max"][0]] if "jp30" in meta else [],
        "kr30": [meta["kr30"]["min"][0], meta["kr30"]["max"][0]] if "kr30" in meta else [],
        "corr": [meta["corr"]["min"][0], meta["corr"]["max"][0]] if "corr" in meta else [],
        "vix": [meta["vix"]["min"][0], meta["vix"]["max"][0]] if "vix" in meta else [],
    }
    OUT = {}
    for k, pts in S.items():
        if not pts:
            OUT[k] = []
            continue
        dec = META_SPEC[k]["dec"]
        smp = sample(pts, recent_days=730, step=5, ext_frac=0.04, anchors=anchors.get(k, []))
        OUT[k] = encode(smp, dec if dec <= 4 else 4)

    asof = {k: (S[k][-1][0] if S.get(k) else None) for k in META_SPEC}
    dates = [d for d in asof.values() if d]
    out = {
        "asOf": max(dates) if dates else None,
        "generated": dt.datetime.now(KST).strftime("%Y-%m-%d %H:%M KST"),
        "source": src,
        "note": ("실제 공개 데이터만 사용(추정·가상 값 없음). us10y 는 FRED DGS10 이 막힌 환경에서 "
                 "미 재무부 공식 일별 국채수익률(FRED DGS10 의 원천)로 수집. "
                 "frde 는 ECB 월간(1990~2008-01) + Investing.com 일별(2008-02~), 값은 %p×100=bp. "
                 "jpkr 은 한국 30년물 발행(2012-09) 이후 Investing.com JP30YT·KR30YT 공통 거래일의 (JP−KR)×100 bp. "
                 "corr 는 Yahoo DX-Y.NYB·BTC-USD 일간 로그수익률 60일 롤링 피어슨 r. "
                 "최근 2년은 일별 전부, 그 이전 일별 구간은 5일 간격 + 극값 보존(월간 구간은 전부 보존)."),
        "asOfBy": asof,
        "meta": meta,
        "series": OUT,
    }
    return out


def main():
    ap = argparse.ArgumentParser(description="위험·주의 감시 지수 8종 장기 이력 수집 → data/risk_8_hist.json")
    ap.add_argument("--out", default=DEFAULT_OUT)
    args = ap.parse_args()

    prev = None
    if os.path.exists(args.out):
        try:
            prev = json.load(open(args.out, encoding="utf-8"))
        except Exception as e:  # noqa: BLE001
            log("기존 파일 읽기 실패(무시):", e)

    data = build(prev)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    sz = os.path.getsize(args.out)
    log("✔ %s (%.1f KB)" % (args.out, sz / 1024.0))
    log("  asOf %s" % data["asOf"])
    for k, arr in data["series"].items():
        m = data["meta"].get(k) or {}
        first = (EPOCH + dt.timedelta(days=arr[0][0])).isoformat() if arr else "—"
        last = (EPOCH + dt.timedelta(days=arr[-1][0])).isoformat() if arr else "—"
        log("  %-6s %5d pts  %s → %s  (%s~%s · full %s)" % (
            k, len(arr), first, last, m.get("start"), m.get("end"), m.get("n_full")))


if __name__ == "__main__":
    main()
