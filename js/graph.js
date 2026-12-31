/* ══════════════════════════════════════════════════════════════════════════
   📊 주요지수 그래프 — 독립 공개 페이지 스크립트
   비서실 v453(b816ed4) 「주요지수 그래프」의 코드(부동산 4개 그래프 · 금융자산 8개 지수)를 그대로 추출
   · 🏠 부동산: #seoulSupply · #seoulJeonse · #aptChartCard · #seoulListings (원래 렌더 함수 재사용)
   · 💰 금융자산: MJ_SNAP 스냅샷 즉시 표시 → CNBC 공개 시세로 실시간 갱신(실패 시 Yahoo 폴백, 그다음 스냅샷 유지)
   · 사설 API 의존 없음 (공개 소스 · 공개 CORS 프록시만 사용)
   ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var currentView = 'major';
  var data = {};                    // 경매 데이터(aptAuction) — data/auction_data.json 을 받아 채운다

  /* ── 공통 도우미 (비서실 v453 js/app.js 의 같은 함수) ── */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function withTimeout(p, ms) {
    return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]);
  }
  function toast(msg, ms) {
    var t = $('#toast'); if (!t) return;
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(t._tm);
    t._tm = setTimeout(function () { t.classList.remove('on'); }, ms || 2000);
  }

  /* ── 공개 CORS 프록시 체인 (Yahoo 폴백 전용 · 비공개 Worker 경로 없음) ── */
  function getText(url, ms) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, ms || 6000);
    return fetch(url, { signal: ctl.signal, cache: 'no-store', mode: 'cors', credentials: 'omit' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(function (t) { clearTimeout(timer); return t; }, function (e) { clearTimeout(timer); throw e; });
  }
  function jsonLoose(txt) {
    if (!txt) throw new Error('empty');
    var i = txt.indexOf('{'), j = txt.lastIndexOf('}');
    if (i < 0 || j < i) throw new Error('not json');
    return JSON.parse(txt.slice(i, j + 1));
  }
  var PX_ROUTES = [
    function (u) { return u; },
    function (u) { return 'https://r.jina.ai/' + u; },
    function (u) { return 'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(u); },
    function (u) { return 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u); },
    function (u) { return 'https://api.cors.lol/?url=' + encodeURIComponent(u); }
  ];
  function proxyGet(target, ms) {
    return new Promise(function (resolve, reject) {
      var done = false, fails = 0, n = PX_ROUTES.length;
      PX_ROUTES.forEach(function (f) {
        var p;
        try { p = getText(f(target), ms || 8000); } catch (e) { p = Promise.reject(e); }
        p.then(jsonLoose).then(function (d) { if (done) return; done = true; resolve(d); })
          .catch(function () { if (!done && ++fails === n) reject(new Error('all routes failed')); });
      });
    });
  }

  /* ── 페이지 진입: 경매 데이터 → 부동산 4개 그래프 렌더 · 금융자산 스냅샷 즉시 표시 ── */
  function graphEnter() {
    mjRates();
    mjTab('re', true);
    try { apcRender(); } catch (e) {}
    try { aptAuctionFetch(true); } catch (e) {}
    setTimeout(function () { try { mjRates(); } catch (e) {} }, 700);
    setTimeout(function () { try { mjRates(); } catch (e) {} }, 2200);
    try { slEnsure(); } catch (e) {}
    try { sjEnsure(); } catch (e) {}
    try { spEnsure(); } catch (e) {}
    requestAnimationFrame(function () {
      try { sjRender(); } catch (e) {}
      try { spRender(); } catch (e) {}
      try { apcRender(); } catch (e) {}
    });
    mjFinRender();
    mjFinEnsure(false);
  }
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    if (t.closest('#apcZoom')) { e.preventDefault(); apcToggle(); return; }
  });
  window.addEventListener('resize', function () { clearTimeout(window.__grRt); window.__grRt = setTimeout(function () { try { apcRender(); } catch (e) {} }, 200); });
  window.addEventListener('load', graphEnter);
  if (document.readyState === 'complete') graphEnter();


  /* ══════════════════════════════════════════════════════════════════════
     📊 서울 일별 매물 건수 (매매 · 전세 · 월세) — 2026-12-23 사용자 요청 #55030 · #55291 · #55308 · #55333
     공개 경매 페이지(jongringer/auction)의 같은 섹션(#seoulListings)과 같은 마크업·코드.
     · 표(#slTable)·핵심 지표 = https://jongringer.github.io/auction/data/seoul_listings_daily.json (2026-12-01~)
          → 실패하면 이 저장소의 data/seoul_listings_daily.json(로컬 사본) → 안내 문구.
     · 추이 그래프 = https://jongringer.github.io/auction/data/seoul_listings_history.json (2023-01-01~ 실측 전수)
          → 실패하면 이 저장소의 data/seoul_listings_history.json(로컬 사본).
     · 집계 단위(일별/주별/월별) × 기간(12월~/6개월/1년/전체 23년~) × 보기(총매물 스택 / 매매 추이 라인)
       · 일별 ≤45일(12월~): 또렷한 스택 막대 / 딥네이비 라인+점
       · 장기 일별·주별·월별: 부드러운 스택 영역(매매 #7FA1C3 · 전세 #67A6A4 · 월세 #DFBE7A + 총매물 #1B365D 외곽선) / 딥네이비 라인
       · 주별 = ISO 주차별 주 평균(반올림 정수) · 월별 = 월 평균(반올림 정수) · 원천에 없는 날은 지어내지 않고 비운다
     같은 DOM 노드(#seoulListings)를 관심 아파트 '주간 변동률'(#seoulListingsWeekly)과
     '아파트 경매'(#seoulListingsAuction) 양쪽에서 옮겨 끼워 재사용한다 (#aptBargain 과 같은 방식).
     ══════════════════════════════════════════════════════════════════════ */
  var SL_URL = 'https://jongringer.github.io/auction/data/seoul_listings_daily.json';
  var SL_LOCAL = 'data/seoul_listings_daily.json';
  var SL_KEY = 'graph_seoul_listings.v1';
  var SL_HIST_URL = 'https://jongringer.github.io/auction/data/seoul_listings_history.json';
  var SL_HIST_LOCAL = 'data/seoul_listings_history.json';
  var SL_HIST_KEY = 'graph_seoul_listings_history.v1';
  var SL = { data: null, hist: null, loaded: false, loading: false, shown: false, at: 0, all: false, chart: 'stack', unit: 'week', range: 'all', hover: -1, dailyBase: '2026-12-01' };
  var SL_C = { sale: '#7FA1C3', jeonse: '#67A6A4', wolse: '#DFBE7A', navy: '#1B365D', gold: '#E6C27A' };
  var SL_UNIT_TXT = { day: '일별', week: '주별', month: '월별' };

  function slFmt(n){ var v = Number(n); return isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '—'; }
  function slDir(d){ return d > 0 ? 'up' : (d < 0 ? 'dn' : 'eq'); }
  function slArrow(d){ return d > 0 ? '▲' : (d < 0 ? '▼' : '–'); }
  function slPctTxt(d, prev){ if (!prev) return ''; var p = d / prev * 100; return (p > 0 ? '+' : (p < 0 ? '−' : '')) + Math.abs(p).toFixed(1) + '%'; }
  function slShort(ds){ var m = String(ds || '').match(/^\d{4}-(\d{1,2})-(\d{1,2})/); return m ? ('0' + (+m[1])).slice(-2) + '/' + ('0' + (+m[2])).slice(-2) : String(ds || ''); }
  function slShortD(ds){ var m = String(ds || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); return m ? m[1].slice(2) + '/' + ('0' + (+m[2])).slice(-2) + '/' + ('0' + (+m[3])).slice(-2) : String(ds || ''); }
  function slYM(ds){ var m = String(ds || '').match(/^(\d{4})-(\d{1,2})/); return m ? m[1].slice(2) + '/' + ('0' + (+m[2])).slice(-2) : String(ds || ''); }
  function slYYMMDD(ds){ var m = String(ds || '').match(/^\d{2}(\d{2})-(\d{2})-(\d{2})/); return m ? m[1] + '/' + m[2] + '/' + m[3] : String(ds || ''); }
  function slWd(ds){ try { return ['일','월','화','수','목','금','토'][new Date(String(ds) + 'T12:00:00').getDay()] + '요일'; } catch (e) { return ''; } }
  function slDN(ds){ return Math.round(Date.parse(String(ds) + 'T00:00:00Z') / 86400000); }
  function slWeekStart(ds){ var d = new Date(String(ds) + 'T00:00:00Z'); var dow = (d.getUTCDay() + 6) % 7; return new Date(d.getTime() - dow * 86400000).toISOString().slice(0, 10); }
  function slISOWeek(ds){
    var d = new Date(String(ds) + 'T00:00:00Z');
    var t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    var day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
    var y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    var wk = Math.ceil((((t - y0) / 86400000) + 1) / 7);
    return t.getUTCFullYear().toString().slice(2) + '-W' + ('0' + wk).slice(-2);
  }

  function slValid(d){ return !!(d && typeof d === 'object' && Array.isArray(d.days) && d.days.length); }
  function slNorm(arr){
    return (Array.isArray(arr) ? arr : []).filter(function (d) { return d && d.date; }).map(function (d) {
      var sale = +d.sale, jeonse = +d.jeonse, wolse = +d.wolse;
      return { date: String(d.date), sale: sale, jeonse: jeonse, wolse: wolse, total: +(d.total != null ? d.total : (sale + jeonse + wolse)) };
    }).sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
  }
  function slDays(){ return slNorm(SL.data && SL.data.days); }        // 표·핵심 지표 = 일별 파일(2026-12-01~)
  function slHistDays(){ return slNorm(SL.hist && SL.hist.days); }    // 그래프 = 장기 실측 파일(2023-01-01~)

  /* 집계 단위 — 일별(실측 그대로) / 주별(ISO 주차 주 평균·반올림) / 월별(월 평균·반올림) */
  function slAggregate(days, unit){
    if (unit === 'day' || !days.length) {
      return days.map(function (d) { return { date: d.date, from: d.date, to: d.date, n: 1, sale: d.sale, jeonse: d.jeonse, wolse: d.wolse, total: d.total }; });
    }
    var keys = [], map = {};
    days.forEach(function (d) {
      var k = unit === 'week' ? slWeekStart(d.date) : d.date.slice(0, 7);
      if (!map[k]) { map[k] = []; keys.push(k); }
      map[k].push(d);
    });
    return keys.map(function (k) {
      var arr = map[k], cnt = arr.length;
      var mean = function (key) { return Math.round(arr.reduce(function (a, b) { return a + b[key]; }, 0) / cnt); };
      var sale = mean('sale'), jeonse = mean('jeonse'), wolse = mean('wolse');
      return { date: arr[0].date, from: arr[0].date, to: arr[cnt - 1].date, n: cnt, sale: sale, jeonse: jeonse, wolse: wolse, total: sale + jeonse + wolse };
    }).sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
  }

  function slRangeCutoff(range, latest){
    if (range === 'dec') return SL.dailyBase || '2026-12-01';
    if (range === '6m') { var d1 = new Date(latest + 'T12:00:00'); d1.setMonth(d1.getMonth() - 6); return iso(d1); }
    if (range === '1y') { var d2 = new Date(latest + 'T12:00:00'); d2.setFullYear(d2.getFullYear() - 1); return iso(d2); }
    return null;
  }
  function slFullSeries(){ var h = slHistDays(); return h.length ? h : slDays(); }
  function slChartDays(){
    var all = slFullSeries();
    if (!all.length) return [];
    var agg = slAggregate(all, SL.unit);
    if (SL.range === 'all') return agg;
    var cut = slRangeCutoff(SL.range, all[all.length - 1].date);
    var out = agg.filter(function (p) { return SL.range === 'dec' ? p.to >= cut : p.to > cut; });
    return out.length ? out : agg.slice(-1);
  }
  function slIsShort(days){ return SL.unit === 'day' && days.length > 1 && days.length <= 45; }
  function slXMap(days, pL, pR){
    var n = days.length;
    if (slIsShort(days)) { var slot = (pR - pL) / n; return { short: true, slot: slot, x: function (i) { return pL + slot * (i + 0.5); } }; }
    var a = slDN(days[0].date), b = slDN(days[n - 1].date), span = Math.max(1, b - a);
    return { short: false, a: a, b: b, span: span, x: function (i) { return pL + 1 + (slDN(days[i].date) - a) / span * (pR - pL - 2); } };
  }
  function slIdxAtX(days, x, pL, pR){
    var n = days.length; if (!n) return -1;
    if (x < pL - 6 || x > pR + 6) return -1;
    if (slIsShort(days)) { var slot = (pR - pL) / n; return Math.max(0, Math.min(n - 1, Math.floor((x - pL) / slot))); }
    if (n === 1) return 0;
    var a = slDN(days[0].date), b = slDN(days[n - 1].date), span = Math.max(1, b - a);
    var target = a + (Math.max(pL, Math.min(pR, x)) - pL - 1) / Math.max(1, pR - pL - 2) * span;
    var lo = 0, hi = n - 1;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (slDN(days[m].date) <= target) lo = m; else hi = m; }
    return Math.abs(slDN(days[lo].date) - target) <= Math.abs(slDN(days[hi].date) - target) ? lo : hi;
  }

  function slUnitHow(){
    return SL.unit === 'week' ? '주 평균(ISO 주차·반올림)' : (SL.unit === 'month' ? '월 평균(반올림)' : '일별 실측');
  }
  function slUnitShort(){
    return SL.unit === 'week' ? '주 평균' : (SL.unit === 'month' ? '월 평균' : '일별');
  }

  /* 관심 아파트 '주간 변동률'(#seoulListingsWeekly) ↔ '아파트 경매'(#seoulListingsAuction) 노드 재사용 */
  function slMountHome() {
    var host = $('#seoulListingsWeekly'), el = $('#slBundle') || $('#seoulListings');
    if (host && el && el.parentNode !== host) host.appendChild(el);
  }
  function slMountAuction() {
    var host = $('#seoulListingsAuction'), el = $('#slBundle') || $('#seoulListings');
    if (host && el && el.parentNode !== host) host.appendChild(el);
  }

  function slTableRender(){
    var el = $('#slTable'); if (!el) return;
    var days = slDays(), n = days.length;
    if (!n) { el.innerHTML = '<div class="sl-empty">일별 매물 데이터가 없습니다.</div>'; return; }
    var idxAll = [];
    for (var i = n - 1; i >= 0; i--) idxAll.push(i);          // 최신일 위
    var show = SL.all ? idxAll : idxAll.slice(0, 10);
    function cell(d, p, key, cls) {
      var dd = '<small class="dd na">—</small>';
      if (p) {
        var diff = d[key] - p[key];
        dd = diff === 0 ? '<small class="dd eq">0</small>'
          : '<small class="dd ' + slDir(diff) + '">' + slArrow(diff) + slFmt(Math.abs(diff)) + '</small>';
      }
      return '<span class="' + cls + '"><b>' + slFmt(d[key]) + '</b>' + dd + '</span>';
    }
    var html = '';
    show.forEach(function (i) {
      var d = days[i], p = i > 0 ? days[i - 1] : null;
      var tag = i === n - 1 ? '최신' : (i === 0 ? '시작' : '');
      html += '<div class="sl-row' + (i === n - 1 ? ' newest' : '') + '" title="' + esc(d.date) + ' 기준 · 전일 대비">' +
        '<span class="c-date"><b>' + slShort(d.date) + '</b><small>' + tag + '</small></span>' +
        cell(d, p, 'sale', 'c-sale') + cell(d, p, 'jeonse', 'c-jeonse') +
        cell(d, p, 'wolse', 'c-wolse') + cell(d, p, 'total', 'c-total') + '</div>';
    });
    el.innerHTML = html;
    var meta = $('#slTableMeta');
    if (meta) meta.textContent = (SL.all ? '전체 ' + n + '일' : '최근 ' + Math.min(10, n) + '일') + ' · 최신일 위 · 단위 건';
    var more = $('#slMore');
    if (more) {
      more.hidden = n <= 10;
      more.setAttribute('aria-expanded', SL.all ? 'true' : 'false');
      if (!SL.all) more.innerHTML = '전체 기간 펼치기 (' + n + '일) <span>' + slShort(days[0].date) + '~' + slShort(days[n - 1].date) + '</span> ▾';
      else more.innerHTML = '접기 ▲ <span>최근 10일만 보기</span>';
    }
  }

  /* 눈금 — 값 범위를 4~5칸으로 나누는 보기 좋은 간격 (바닥에 최소값이 붙지 않게 한 칸 여유) */
  function slScale(minV, maxV){
    if (!(minV > 0)) minV = 0;
    var steps = [500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000];
    for (var k = 0; k < steps.length; k++) {
      var st = steps[k];
      var lo = Math.floor(minV / st) * st, hi = Math.ceil(maxV / st) * st;
      if (hi === lo) hi = lo + st;
      if ((hi - lo) / st > 5) continue;
      if (minV - lo < (hi - lo) * 0.15 && lo - st >= 0) lo -= st;
      if ((hi - lo) / st > 5) continue;
      return { lo: lo, hi: hi, st: st };
    }
    var st2 = steps[steps.length - 1];
    var lo2 = Math.floor(minV / st2) * st2, hi2 = Math.ceil(maxV / st2) * st2;
    if (hi2 === lo2) hi2 = lo2 + st2;
    return { lo: lo2, hi: hi2, st: st2 };
  }

  function slChartLegend(){
    var leg = $('#slChartLeg'), meta = $('#slChartMeta');
    var days = slChartDays(), n = days.length;
    if (!n) { if (leg) leg.innerHTML = ''; return; }
    var u = SL.unit === 'week' ? '주' : (SL.unit === 'month' ? '개월' : '일');
    if (meta) meta.textContent = slShortD(days[0].date) + '~' + slShortD(days[n - 1].to) + ' · ' + n + u + ' · ' + slUnitShort();
    if (!leg) return;
    if (SL.chart === 'stack') {
      leg.innerHTML = '<span class="lg"><i style="background:#7FA1C3"></i>매매</span>' +
        '<span class="lg"><i style="background:#67A6A4"></i>전세</span>' +
        '<span class="lg"><i style="background:#DFBE7A"></i>월세</span>' +
        '<small>' + (slIsShort(days) || n === 1 ? '막대 높이 = 총매물 (스택)' : '영역 = 총매물 (스택)') + ' · ' + slUnitHow() + '</small>';
    } else {
      leg.innerHTML = '<span class="lg line"><i></i>매매 매물</span><small>딥네이비 라인 + 은은한 채우기 · ' + slUnitHow() + '</small>';
    }
  }

  function slTipFill(i){
    var tip = $('#slTip'); if (!tip) return false;
    var days = slChartDays(), n = days.length, d = days[i];
    if (!d) { tip.hidden = true; return false; }
    var p = i > 0 ? days[i - 1] : null;
    function row(c, k, v) { return '<div class="t-r"><i style="background:' + c + '"></i><span>' + k + '</span><b>' + slFmt(v) + '</b></div>'; }
    var h;
    if (SL.unit === 'week') {
      var t1 = d.from.slice(2).replace(/-/g, '.') + '~' + d.to.slice(5).replace(/-/g, '.');
      h = '<div class="t-h"><b>' + esc(t1) + '</b></div><div class="t-sub">' + slISOWeek(d.date) + ' · 주 평균 · ' + d.n + '일</div>';
    } else if (SL.unit === 'month') {
      h = '<div class="t-h"><b>' + esc(d.date.slice(0, 7).replace(/-/g, '.')) + '</b><span>월 평균 · ' + d.n + '일</span></div>';
    } else {
      h = '<div class="t-h"><b>' + esc(d.date.replace(/-/g, '.')) + '</b><span>' + slWd(d.date) + (i === n - 1 ? ' · 최신' : '') + '</span></div>';
    }
    h += row(SL_C.sale, '매매', d.sale) + row(SL_C.jeonse, '전세', d.jeonse) + row(SL_C.wolse, '월세', d.wolse) + row(SL_C.gold, '총매물', d.total);
    if (p) {
      var diff = d.total - p.total;
      var lbl = SL.unit === 'week' ? '전주' : (SL.unit === 'month' ? '전월' : '전일');
      h += '<div class="t-d">총매물 ' + lbl + ' ' + (diff === 0 ? '보합' : '<em class="' + slDir(diff) + '">' + slArrow(diff) + ' ' + slFmt(Math.abs(diff)) + ' · ' + slPctTxt(diff, p.total) + '</em>') + '</div>';
    }
    tip.innerHTML = h; tip.hidden = false;
    return true;
  }

  function slChartDraw(){
    var box = $('#slChartBox'), svg = $('#slChartSvg'); if (!box || !svg) return;
    var days = slChartDays(), n = days.length; if (!n) { svg.innerHTML = ''; return; }
    var W = Math.round(box.clientWidth || 0);
    if (W < 80) return;                                   // 숨겨진 패인에서는 그리지 않는다
    var wide = W >= 600, H = wide ? 300 : 232;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    var isStack = SL.chart === 'stack';
    var unitTxt = SL_UNIT_TXT[SL.unit] || '일별';
    svg.setAttribute('aria-label', '서울 일별 매물 건수 ' + unitTxt + ' ' + (isStack ? '총매물 스택' : '매매 추이') + ' 그래프');
    var L = wide ? 64 : 47, R = wide ? 14 : 8, T = wide ? 44 : 34, B = wide ? 30 : 22;
    var pL = L, pR = W - R, pT = T, pB = H - B, pW = pR - pL, pH = pB - pT;
    var short = slIsShort(days);
    var bars = isStack && (short || n === 1);
    var xm = slXMap(days, pL, pR);
    function cx(i) { return xm.x(i); }
    var vals = days.map(function (d) { return isStack ? d.total : d.sale; });
    var minV = Math.min.apply(null, vals), maxV = Math.max.apply(null, vals);
    var scaleMin = (isStack && !bars) ? Math.min.apply(null, days.map(function (d) { return d.sale; })) : minV;
    var sc = slScale(scaleMin, maxV);
    function yv(v) { return pB - (v - sc.lo) / (sc.hi - sc.lo) * pH; }
    var minIdx = vals.indexOf(minV), maxIdx = vals.indexOf(maxV);
    var fsAx = wide ? 12 : 10, fsLab = wide ? 13.5 : 10.5, fsVal = wide ? 15.5 : 12;
    var slot = short ? (pR - pL) / n : (pW / n);
    var bw = Math.max(6, Math.min(wide ? 30 : 15, slot * (short ? 0.62 : 0.22)));
    var s = '', defs = '';

    /* 가로 눈금선 + y축 값 */
    for (var v = sc.lo; v <= sc.hi + 1e-6; v += sc.st) {
      var yy = yv(v).toFixed(1);
      s += '<line x1="' + pL + '" y1="' + yy + '" x2="' + pR + '" y2="' + yy + '" stroke="' + (v === sc.lo ? '#D9D2C4' : '#EAE5DC') + '" stroke-width="1"/>';
      s += '<text x="' + (pL - 5) + '" y="' + (+yy + (wide ? 4.2 : 3.4)).toFixed(1) + '" text-anchor="end" font-size="' + fsAx + '" font-weight="700" fill="#8C8371">' + slFmt(v) + '</text>';
    }

    if (bars) {
      /* 총매물 스택 막대 — 보이는 구간(sc.lo~total)을 매매·전세·월세 구성 비율로 나눠 쌓는다 (일별 12월~ / 한 점일 때) */
      var barW = (n === 1) ? Math.min(wide ? 76 : 46, pW * 0.3) : bw;
      days.forEach(function (d, i) {
        var top = yv(d.total), h = pB - top;
        if (h <= 0.5) return;
        var x = (n === 1 ? (pL + pW / 2) : cx(i)) - barW / 2;
        var hw = d.total ? h * d.wolse / d.total : 0;
        var hj = d.total ? h * d.jeonse / d.total : 0;
        var yW = pB - h, yJ = yW + hw, yS = yJ + hj;
        var dim = SL.hover >= 0 && SL.hover !== i;
        defs += '<clipPath id="slClip' + i + '"><rect x="' + x.toFixed(1) + '" y="' + yW.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + (h + 0.5).toFixed(1) + '" rx="' + (wide ? 5 : 3.5) + '"/></clipPath>';
        s += '<g opacity="' + (dim ? 0.38 : 1) + '" clip-path="url(#slClip' + i + ')">';
        s += '<rect x="' + x.toFixed(1) + '" y="' + yS.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + (pB - yS + 1).toFixed(1) + '" fill="' + SL_C.sale + '"/>';
        s += '<rect x="' + x.toFixed(1) + '" y="' + yJ.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + (hj + 0.5).toFixed(1) + '" fill="' + SL_C.jeonse + '"/>';
        s += '<rect x="' + x.toFixed(1) + '" y="' + yW.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + (hw + 0.5).toFixed(1) + '" fill="' + SL_C.wolse + '"/>';
        s += '</g>';
      });
    } else if (isStack) {
      /* 부드러운 스택 영역 — 매매(아래) · 전세 · 월세(위) + 총매물 딥네이비 외곽선 */
      var areaPath = function (topFn, botFn) {
        var d = '';
        for (var i = 0; i < n; i++) d += (i ? ' L' : 'M') + cx(i).toFixed(1) + ' ' + topFn(days[i]).toFixed(1);
        for (var j = n - 1; j >= 0; j--) d += ' L' + cx(j).toFixed(1) + ' ' + botFn(days[j]).toFixed(1);
        return d + ' Z';
      };
      var ySale = function (d) { return yv(d.sale); }, ySaleJe = function (d) { return yv(d.sale + d.jeonse); }, yTot = function (d) { return yv(d.total); }, yBase = function () { return pB; };
      s += '<path d="' + areaPath(ySale, yBase) + '" fill="' + SL_C.sale + '"/>';
      s += '<path d="' + areaPath(ySaleJe, ySale) + '" fill="' + SL_C.jeonse + '"/>';
      s += '<path d="' + areaPath(yTot, ySaleJe) + '" fill="' + SL_C.wolse + '"/>';
      var topLine = '', b1 = '', b2 = '';
      for (var i1 = 0; i1 < n; i1++) {
        var x1 = cx(i1).toFixed(1);
        topLine += (i1 ? ' L' : 'M') + x1 + ' ' + yTot(days[i1]).toFixed(1);
        b1 += (i1 ? ' L' : 'M') + x1 + ' ' + ySale(days[i1]).toFixed(1);
        b2 += (i1 ? ' L' : 'M') + x1 + ' ' + ySaleJe(days[i1]).toFixed(1);
      }
      s += '<path d="' + b1 + '" fill="none" stroke="#FFFDF8" stroke-width="0.8" opacity=".5"/>';
      s += '<path d="' + b2 + '" fill="none" stroke="#FFFDF8" stroke-width="0.8" opacity=".5"/>';
      s += '<path d="' + topLine + '" fill="none" stroke="#1B365D" stroke-width="' + (wide ? 2.4 : 2) + '" stroke-linejoin="round" stroke-linecap="round"/>';
    } else {
      /* 매매 추이 — 딥네이비 라인 + 은은한 채우기 (점은 12월~ 일별에서만 모두 표시) */
      var pts = days.map(function (d, i) { return [cx(i), yv(d.sale)]; });
      var line = '';
      pts.forEach(function (p, i) { line += (i ? ' L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); });
      var area = line + ' L' + pts[n - 1][0].toFixed(1) + ' ' + pB.toFixed(1) + ' L' + pts[0][0].toFixed(1) + ' ' + pB.toFixed(1) + ' Z';
      defs += '<linearGradient id="slAreaGrad" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0%" stop-color="#1B365D" stop-opacity="0.20"/><stop offset="100%" stop-color="#1B365D" stop-opacity="0.01"/></linearGradient>';
      if (n > 1) s += '<path d="' + area + '" fill="url(#slAreaGrad)"/>';
      s += '<path d="' + line + '" fill="none" stroke="#1B365D" stroke-width="' + (wide ? 3 : 2.2) + '" stroke-linejoin="round" stroke-linecap="round"/>';
      pts.forEach(function (p, i) {
        var last = i === n - 1;
        if (!short && !last) return;
        var hov = SL.hover === i;
        var r = hov ? (wide ? 6.5 : 5.2) : (last ? (wide ? 5.5 : 4.4) : (wide ? 3.4 : 2.6));
        s += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="' + r + '" fill="' + ((last || hov) ? '#1B365D' : '#FFFFFF') + '" stroke="#1B365D" stroke-width="' + ((last || hov) ? 2 : 1.5) + '"/>';
      });
    }

    /* 호버/탭 강조 — 세로 안내선 + 선택 지점 표시 */
    if (SL.hover >= 0 && SL.hover < n) {
      var hx = cx(SL.hover);
      if (bars && n > 1) {
        var yTop = yv(days[SL.hover].total);
        s += '<rect x="' + (hx - bw / 2 - 2).toFixed(1) + '" y="' + (yTop - 2).toFixed(1) + '" width="' + (bw + 4).toFixed(1) + '" height="' + (pB - yTop + 2).toFixed(1) + '" rx="' + (wide ? 8 : 5.5) + '" fill="none" stroke="#1B365D" stroke-width="1.5" opacity=".6"/>';
      } else if (!bars) {
        var hy = isStack ? yv(days[SL.hover].total) : yv(days[SL.hover].sale);
        s += '<circle cx="' + hx.toFixed(1) + '" cy="' + hy.toFixed(1) + '" r="' + (wide ? 6 : 4.8) + '" fill="#1B365D" stroke="#FFFDF8" stroke-width="2"/>';
      }
      s += '<line x1="' + hx.toFixed(1) + '" y1="' + pT + '" x2="' + hx.toFixed(1) + '" y2="' + pB + '" stroke="#1B365D" stroke-width="1.1" stroke-dasharray="3 3" opacity=".5"/>';
    }

    /* x축 날짜 라벨 — 같은 비율 위치의 점에 붙인다 (연속 일별·주별·월별 모두 동일) */
    var lidx = [];
    if (n === 1) { /* 한 점이면 축 라벨 생략 */ }
    else if (n <= 5) { for (var i2 = 0; i2 < n; i2++) lidx.push(i2); }
    else {
      var cnt = wide ? 8 : 4;
      for (var k2 = 0; k2 <= cnt; k2++) { var ik = Math.round(k2 * (n - 1) / cnt); if (lidx.indexOf(ik) < 0) lidx.push(ik); }
      lidx.sort(function (x, y) { return x - y; });
    }
    var spanD = n > 1 ? (slDN(days[n - 1].date) - slDN(days[0].date)) : 0;
    var axTxt = function (ds) { return (SL.unit === 'month' || spanD > 200) ? slYM(ds) : slShort(ds); };
    lidx.forEach(function (i) {
      var first = i === 0, last = i === n - 1;
      var x = first ? pL : (last ? pR : cx(i));
      s += '<text x="' + x.toFixed(1) + '" y="' + (H - 5) + '" text-anchor="' + (first ? 'start' : (last ? 'end' : 'middle')) + '" font-size="' + fsAx + '" font-weight="800" fill="' + (last ? '#1B365D' : '#8C8371') + '">' + axTxt(days[i].date) + '</text>';
    });

    /* 상단 직표 라벨 — 기간 내 최저·최고·시작·최신 */
    function halo(x, yy, str, anchor, size, color, weight) {
      return '<text x="' + x.toFixed(1) + '" y="' + yy.toFixed(1) + '" text-anchor="' + anchor + '" font-size="' + size + '" font-weight="' + weight + '" fill="' + color + '" stroke="#FFFDF8" stroke-width="' + (wide ? 5 : 3.4) + '" stroke-linejoin="round" paint-order="stroke">' + esc(str) + '</text>';
    }
    var topY = wide ? 20 : 15;
    var sameYear = days[0].date.slice(0, 4) === days[n - 1].to.slice(0, 4);
    var labTxt = function (d) { return SL.unit === 'month' ? slYM(d.date) : (sameYear ? slShort(d.date) : slShortD(d.date)); };
    if (n === 1) {
      s += halo(pR, topY, labTxt(days[0]) + ' · ' + slFmt(vals[0]), 'end', fsVal, '#1B365D', 900);
    } else {
      var sTag = minIdx === 0 ? '최저 ' : (maxIdx === 0 ? '최고 ' : '');
      var eTag = maxIdx === n - 1 ? '최고 ' : (minIdx === n - 1 ? '최저 ' : '');
      s += halo(pL, topY, '시작 ' + labTxt(days[0]) + ' · ' + sTag + slFmt(vals[0]), 'start', fsLab, '#6B655B', 800);
      s += halo(pR, topY, '최신 ' + labTxt(days[n - 1]) + ' · ' + eTag + slFmt(vals[n - 1]), 'end', fsVal, '#1B365D', 900);
      /* 시작·끝이 아닌 내부에 최저/최고가 있으면 그 지점에도 표시 */
      if (minIdx > 0 && minIdx < n - 1) s += halo(cx(minIdx), Math.min(pB - 4, yv(minV) + (wide ? 20 : 16)), '최저 ' + slFmt(minV), 'middle', fsLab, '#1565C0', 800);
      if (maxIdx > 0 && maxIdx < n - 1) s += halo(cx(maxIdx), Math.max(pT - 6, yv(maxV) - (wide ? 10 : 8)), '최고 ' + slFmt(maxV), 'middle', fsLab, '#1B365D', 800);
    }

    svg.innerHTML = '<defs>' + defs + '</defs>' + s;

    /* 그래프 아래 안내 */
    var note = $('#slChartNote');
    if (note) {
      var scTxt = sc.lo > 0 ? ('세로축 <b>' + slFmt(sc.lo) + '건</b>부터 확대한 눈금입니다') : '세로축 <b>0건</b>부터 보여 줍니다';
      var howTxt = SL.unit === 'week' ? '주별은 ISO 주차별 <b>주 평균</b>(반올림 정수), ' : (SL.unit === 'month' ? '월별은 <b>월 평균</b>(반올림 정수), ' : '');
      var dimTxt = SL.unit === 'day' ? '날' : (SL.unit === 'week' ? '주' : '월');
      var tapTxt = isStack
        ? ((bars) ? '막대를' : '영역을') + ' 누르거나 마우스를 올리면 그 ' + dimTxt + '의 매매·전세·월세·총매물을 보여 줍니다.'
        : '점을 누르거나 마우스를 올리면 그 ' + dimTxt + '의 수치를 보여 줍니다.';
      note.innerHTML = scTxt + ' · ' + howTxt + tapTxt +
        (SL.unit !== 'day' ? (SL.unit === 'week' ? ' 마지막 주는' : ' 마지막 월은') + ' 아직 끝나지 않은 기간의 평균입니다.' : '');
    }

    /* 툴팁 위치 */
    if (SL.hover >= 0 && SL.hover < n) {
      if (slTipFill(SL.hover)) {
        var tip = $('#slTip'), rect = svg.getBoundingClientRect();
        var rw = rect.width || W;
        var px = (cx(SL.hover) / W) * rw;
        var tw = tip.offsetWidth || 132;
        var left = (px + 12 + tw > rw - 2) ? Math.max(2, px - 12 - tw) : px + 12;
        tip.style.left = Math.round(left) + 'px';
        tip.style.top = '2px';
      }
    } else { var tipOff = $('#slTip'); if (tipOff) tipOff.hidden = true; }
  }

  function slSyncSegs(){
    $$('#slUnitSeg [data-sl-unit]').forEach(function (x) {
      var on = x.getAttribute('data-sl-unit') === SL.unit;
      x.classList.toggle('on', on); x.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('#slRangeSeg [data-sl-range]').forEach(function (x) {
      var on = x.getAttribute('data-sl-range') === SL.range;
      x.classList.toggle('on', on); x.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('#slSeg [data-sl-chart]').forEach(function (x) {
      var on = x.getAttribute('data-sl-chart') === SL.chart;
      x.classList.toggle('on', on); x.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  function slSetChart(mode){
    if (SL.chart === mode) return;
    SL.chart = mode; SL.hover = -1;
    slSyncSegs(); slChartLegend(); slChartDraw();
  }
  function slSetUnit(u){
    if (SL.unit === u) return;
    SL.unit = u; SL.hover = -1;
    slSyncSegs(); slChartLegend(); slChartDraw();
  }
  function slSetRange(r){
    if (SL.range === r) return;
    SL.range = r; SL.hover = -1;
    slSyncSegs(); slChartLegend(); slChartDraw();
  }
  $$('#slSeg [data-sl-chart]').forEach(function (b) {
    b.addEventListener('click', function () { slSetChart(b.getAttribute('data-sl-chart')); });
  });
  $$('#slUnitSeg [data-sl-unit]').forEach(function (b) {
    b.addEventListener('click', function () { slSetUnit(b.getAttribute('data-sl-unit')); });
  });
  $$('#slRangeSeg [data-sl-range]').forEach(function (b) {
    b.addEventListener('click', function () { slSetRange(b.getAttribute('data-sl-range')); });
  });
  (function () {
    var more = $('#slMore');
    if (more) more.addEventListener('click', function () { SL.all = !SL.all; slTableRender(); });
  })();

  (function slChartEvents(){
    var box = $('#slChartBox'); if (!box) return;
    function geom(){
      var svg = $('#slChartSvg'), W = Math.round(box.clientWidth || 0);
      if (!svg || !W) return null;
      var rect = svg.getBoundingClientRect(); if (!rect.width) return null;
      var wide = W >= 600, L = wide ? 64 : 47, R = wide ? 14 : 8;
      var days = slChartDays();
      return { svg: svg, rect: rect, W: W, pL: L, pR: W - R, n: days.length, days: days };
    }
    function idxAt(clientX){
      var g = geom(); if (!g || !g.n) return -1;
      var x = (clientX - g.rect.left) / g.rect.width * g.W;
      return slIdxAtX(g.days, x, g.pL, g.pR);
    }
    function setHover(i, toggle){
      if (toggle && SL.hover === i) i = -1;
      if (SL.hover === i) return;
      SL.hover = i;
      slChartDraw();
    }
    var down = null;
    box.addEventListener('pointerdown', function (e) {
      down = { x: e.clientX, y: e.clientY, type: e.pointerType, id: e.pointerId };
      if (e.pointerType === 'mouse') { var i = idxAt(e.clientX); if (i >= 0) setHover(i, false); }
    });
    box.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      var i = idxAt(e.clientX);
      if (i >= 0) { if (i !== SL.hover) setHover(i, false); }
      else if (SL.hover >= 0) setHover(-1, false);
    });
    box.addEventListener('pointerup', function (e) {
      if (!down || down.id !== e.pointerId) return;
      var moved = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y);
      var tap = down.type !== 'mouse' && moved < 10;
      down = null;
      if (tap) { var i = idxAt(e.clientX); if (i >= 0) setHover(i, true); else if (SL.hover >= 0) setHover(-1, false); }
    });
    box.addEventListener('pointercancel', function () { down = null; });
    box.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && SL.hover >= 0) setHover(-1, false); });
    if (typeof ResizeObserver !== 'undefined') {
      var lastW = 0, raf = 0;
      new ResizeObserver(function () {
        var w = Math.round(box.clientWidth || 0);
        if (!w || w === lastW) return;
        lastW = w;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () { if (SL.shown) slChartDraw(); });
      }).observe(box);
    }
  })();

  function slRender(){
    var box = $('#seoulListings'); if (!box) return;
    var days = slDays(), n = days.length;
    if (!n) { var el0 = $('#slTable'); if (el0) el0.innerHTML = '<div class="sl-empty">서울 일별 매물 데이터가 없습니다.</div>'; return; }
    SL.dailyBase = (SL.data && SL.data.baselineDate) || '2026-12-01';
    var hasHist = slHistDays().length > 0;
    var useg = $('#slUnitSeg'), rseg = $('#slRangeSeg');
    if (useg) useg.hidden = !hasHist;
    if (rseg) rseg.hidden = !hasHist;
    if (!hasHist && SL.unit !== 'day') { SL.unit = 'day'; SL.range = 'dec'; }
    slSyncSegs();
    var last = days[n - 1], prev = n > 1 ? days[n - 2] : null, base = days[0];
    var badge = $('#slBadge'); if (badge) badge.textContent = '기준일 ' + slYYMMDD(last.date);
    var sub = $('#slSub'); if (sub) sub.textContent = '아실 일별 온라인집계 · ' + slShort(base.date) + '~' + slShort(last.date) + ' (' + n + '일) · 총매물수 = 매매 + 전세 + 월세';
    var qm = $('#slQMeta'); if (qm) qm.textContent = last.date.replace(/-/g, '.') + ' 기준';
    function dayDesc(key) {
      if (!prev) return '전일 비교 없음';
      var diff = last[key] - prev[key];
      if (!diff) return '전일 보합';
      return '전일 <span class="' + slDir(diff) + '">' + slArrow(diff) + ' ' + slFmt(Math.abs(diff)) + '건 · ' + slPctTxt(diff, prev[key]) + '</span>';
    }
    function kpi(id, did, key) {
      var iv = $(id), de = $(did); if (!iv) return;
      iv.innerHTML = slFmt(last[key]) + '<em>건</em>';
      if (!de) return;
      if (key === 'total') {
        if (n < 2) { de.textContent = '비교할 기준일 없음'; return; }
        var diff = last.total - base.total;
        de.innerHTML = slShort(base.date) + ' 대비 ' + (diff === 0 ? '보합' : '<span class="' + slDir(diff) + '">' + slArrow(diff) + ' ' + slFmt(Math.abs(diff)) + '건 · ' + slPctTxt(diff, base.total) + '</span>');
      } else de.innerHTML = dayDesc(key);
    }
    kpi('#slSale', '#slSaleDesc', 'sale');
    kpi('#slJeonse', '#slJeonseDesc', 'jeonse');
    kpi('#slWolse', '#slWolseDesc', 'wolse');
    kpi('#slTotal', '#slTotalDesc', 'total');
    slTableRender();
    slChartLegend();
    requestAnimationFrame(slChartDraw);
    var foot = $('#slFoot');
    if (foot) {
      var h = SL.hist || {};
      var histLine = hasHist
        ? '<div class="sl-hist">그래프: 서울 일별 매물 ' + esc(h.baselineDate || '2023-01-01') + '~' + esc(h.latestDate || last.date) +
          ' · 실측 ' + slFmt((h.days || []).length) + '일' +
          (h.missingCount ? ' (아실 원천에 값이 없는 ' + slFmt(h.missingCount) + '일은 비워 둠)' : '') + '</div>'
        : '';
      foot.innerHTML = '<div class="sl-src">' + esc((SL.data && SL.data.source) || '아실 (asil.kr) · APT 매물 추이 일별 온라인집계') + '</div>' +
        histLine + '<div>' + esc((SL.data && SL.data.note) || '') + '</div>';
    }
  }

  function slApply(j, save){
    if (!slValid(j)) return false;
    SL.data = j; SL.shown = true;
    slRender();
    if (save !== false) { try { localStorage.setItem(SL_KEY, JSON.stringify(j)); } catch (e) {} }
    return true;
  }
  function slApplyHist(j, save){
    if (!slValid(j)) return false;
    SL.hist = j;
    if (SL.shown) slRender();
    if (save !== false) { try { localStorage.setItem(SL_HIST_KEY, JSON.stringify(j)); } catch (e) {} }
    return true;
  }
  function slRestore(){
    if (SL.shown) return;
    var rawH = null, raw = null;
    try { rawH = JSON.parse(localStorage.getItem(SL_HIST_KEY) || 'null'); } catch (e) { rawH = null; }
    if (rawH && slValid(rawH)) SL.hist = rawH;
    try { raw = JSON.parse(localStorage.getItem(SL_KEY) || 'null'); } catch (e) { raw = null; }
    if (raw) slApply(raw, false);
  }
  function slTryJson(url, what){
    return withTimeout(fetch(url + (url.indexOf('?') < 0 ? '?t=' : '&t=') + Date.now(), { cache: 'no-store' }), 8000)
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (j) { if (!slValid(j)) throw new Error('invalid ' + (what || 'seoul_listings_daily.json')); return j; });
  }
  function slEnsure(){
    if (SL.loading) return;
    if (!SL.shown) slRestore();
    if (SL.at && Date.now() - SL.at < 5 * 60000) { slRender(); return; }   // 5분 안에 받았으면 그대로
    SL.loading = true;
    var pDaily = slTryJson(SL_URL, 'seoul_listings_daily.json').catch(function () { return slTryJson(SL_LOCAL, 'seoul_listings_daily.json'); });
    var pHist = slTryJson(SL_HIST_URL, 'seoul_listings_history.json').catch(function () { return slTryJson(SL_HIST_LOCAL, 'seoul_listings_history.json'); })
      .catch(function () { return null; });
    Promise.all([pDaily.catch(function () { return null; }), pHist])
      .then(function (res) {
        SL.loading = false; SL.at = Date.now(); SL.loaded = true;
        if (res[1]) slApplyHist(res[1], true);
        if (res[0]) slApply(res[0], true);
        else if (SL.shown) slRender();
        else {
          var el = $('#slTable');
          if (el) el.innerHTML = '<div class="sl-empty">서울 일별 매물 건수 데이터를 불러오지 못했어요.<br>잠시 후 새로고침해 주세요.</div>';
        }
      })
      .catch(function () {
        SL.loading = false;
        if (!SL.shown) {
          var el2 = $('#slTable');
          if (el2) el2.innerHTML = '<div class="sl-empty">서울 일별 매물 건수 데이터를 불러오지 못했어요.<br>잠시 후 새로고침해 주세요.</div>';
        }
      });
  }



  /* ══════════════════════════════════════════════════════════════════════
     📈 서울 주간 아파트 전세가격지수 변동률 + 🏠 서울 아파트 전세 매물 건수 추이
     — 2026-12-24 사용자 요청: "이 자료도 비서실에 넣어야겠어. 2025년부터 가능하면 그래프 완성해줘"
       + "전세 매물 그래프도 함께" + "아실 데이터 기반으로 2023년부터" + "서울 일별 매물 건수 그래프 아래에"
     · 위 그래프 = data/seoul_jeonse_weekly.json
          한국부동산원 R-ONE 주간 아파트가격 동향조사 · 전세가격지수 전기대비 변동률(%) · 2023-01-02~2026-12-21 (206주)
     · 아래 그래프 = data/seoul_listings_history.json 의 jeonse 일별 실측 → 월~일(ISO 주차) 주 평균(반올림)
     · 기간 칩(2023년~ 기본 · 2025년~ · 2026년 · 6개월)은 두 그래프 공통 연동 · 비교 토글(서울만 / 서울·수도권·전국)
     ══════════════════════════════════════════════════════════════════════ */
  var SJ_PRICE_URLS = ['https://jongringer.github.io/auction/data/seoul_jeonse_weekly.json', 'data/seoul_jeonse_weekly.json'];
  var SJ_HIST_URLS = ['https://jongringer.github.io/auction/data/seoul_listings_history.json', 'data/seoul_listings_history.json'];
  var SJ = { price: null, hist: null, loaded: false, loading: false, at: 0, all: false, range: '6m', cmp: 'seoul', hover: -1 };
  var SJ_C = { seoul: '#1B365D', list: '#2F8583', listSoft: '#67A6A4', capital: '#6F9BC9', nation: '#C9A04A', gold: '#E6C27A' };
  var SJ_RANGE_TXT = { y2023: '2023년~', y2025: '2025년~', y2026: '2026년', '6m': '최근 6개월' };

  function sjValidPrice(j){ return !!(j && typeof j === 'object' && Array.isArray(j.weeks) && j.weeks.length); }
  function sjValidHist(j){ return !!(j && typeof j === 'object' && Array.isArray(j.days) && j.days.length); }
  function sjPriceWeeks(){
    var arr = (SJ.price && SJ.price.weeks) || [], out = [];
    arr.forEach(function (w) {
      if (!w || !w.date || w.seoul == null || !isFinite(+w.seoul)) return;
      out.push({ date: String(w.date), seoul: +w.seoul, capital: (w.capital != null && isFinite(+w.capital)) ? +w.capital : null, nationwide: (w.nationwide != null && isFinite(+w.nationwide)) ? +w.nationwide : null });
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
  }
  function sjListWeeks(){
    var days = (SJ.hist && SJ.hist.days) || [], map = {}, keys = [];
    days.forEach(function (d) {
      if (!d || !d.date || d.jeonse == null || !isFinite(+d.jeonse)) return;
      var k = slWeekStart(d.date);
      if (!map[k]) { map[k] = []; keys.push(k); }
      map[k].push(+d.jeonse);
    });
    keys.sort();
    var out = keys.map(function (k) {
      var a = map[k], sum = 0;
      for (var i = 0; i < a.length; i++) sum += a[i];
      return { date: k, avg: Math.round(sum / a.length), n: a.length };
    });
    var pw = sjPriceWeeks();
    if (pw.length) {
      var lo = pw[0].date, hi = pw[pw.length - 1].date;
      out = out.filter(function (w) { return w.date >= lo && w.date <= hi; });
    }
    return out;
  }
  function sjISO(d){ return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function sjCutoff(range, latest){
    if (range === 'y2025') return '2025-01-01';
    if (range === 'y2026') return '2026-01-01';
    if (range === '6m') { var d = new Date(latest + 'T12:00:00'); d.setMonth(d.getMonth() - 6); return sjISO(d); }
    return null;
  }
  function sjRangePrice(){
    var all = sjPriceWeeks(); if (!all.length) return [];
    var cut = sjCutoff(SJ.range, all[all.length - 1].date);
    return cut ? all.filter(function (w) { return w.date >= cut; }) : all;
  }
  function sjRangeList(){
    var all = sjListWeeks(); if (!all.length) return [];
    var pw = sjPriceWeeks();
    var latest = pw.length ? pw[pw.length - 1].date : all[all.length - 1].date;
    var cut = sjCutoff(SJ.range, latest);
    return cut ? all.filter(function (w) { return w.date >= cut; }) : all;
  }
  function sjNum(n){ return (n == null || !isFinite(n)) ? '—' : Math.round(n).toLocaleString('ko-KR'); }
  function sjPct(v){ if (v == null || !isFinite(v)) return '—'; var s = Math.abs(v).toFixed(2); return (v > 0 ? '+' : (v < 0 ? '−' : '')) + s + '%'; }
  function sjPctHtml(v){ if (v == null || !isFinite(v)) return '—'; var s = Math.abs(v).toFixed(2); return (v > 0 ? '+' : (v < 0 ? '−' : '')) + s + '<em>%</em>'; }
  function sjPp(d){ if (d == null || !isFinite(d)) return '—'; var s = Math.abs(d).toFixed(2); return (d > 0 ? '▲ ' : (d < 0 ? '▼ ' : '')) + s + '%p'; }
  function sjYMd(ds){ var m = String(ds || '').match(/^\d{4}-(\d{2})-(\d{2})/); return m ? m[1] + '/' + m[2] : String(ds || ''); }
  function sjDir(d){ return d > 0 ? 'up' : (d < 0 ? 'dn' : 'eq'); }
  function sjTick(v, dec){
    if (Math.abs(v) < 1e-9) return (0).toFixed(dec);
    return (v > 0 ? '+' : '−') + Math.abs(v).toFixed(dec);
  }
  function sjPctScale(minV, maxV){
    var lo0 = Math.min(0, minV), hi0 = Math.max(0, maxV);
    if (hi0 === lo0) { hi0 += 0.1; lo0 -= 0.1; }
    var pad = (hi0 - lo0) * 0.14; lo0 -= pad; hi0 += pad;
    var steps = [0.05, 0.1, 0.2, 0.25, 0.5, 1.0, 2.0];
    for (var k = 0; k < steps.length; k++) {
      var st = steps[k];
      var lo = Math.floor(lo0 / st + 1e-9) * st, hi = Math.ceil(hi0 / st - 1e-9) * st;
      var cnt = Math.round((hi - lo) / st);
      if (cnt >= 3 && cnt <= 6) return { lo: +lo.toFixed(4), hi: +hi.toFixed(4), st: st, cnt: cnt };
    }
    return { lo: Math.floor(lo0), hi: Math.ceil(hi0), st: 1, cnt: Math.max(1, Math.ceil(hi0) - Math.floor(lo0)) };
  }
  function sjIdxAtX(w, x, pL, pR){
    var n = w.length; if (!n) return -1;
    if (x < pL - 8 || x > pR + 8) return -1;
    if (n === 1) return 0;
    var a = slDN(w[0].date), b = slDN(w[n - 1].date), span = Math.max(1, b - a);
    var t = a + (Math.max(pL, Math.min(pR, x)) - pL - 1) / Math.max(1, pR - pL - 2) * span;
    var lo = 0, hi = n - 1;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (slDN(w[m].date) <= t) lo = m; else hi = m; }
    return Math.abs(slDN(w[lo].date) - t) <= Math.abs(slDN(w[hi].date) - t) ? lo : hi;
  }
  function sjHalo(x, yy, str, anchor, size, color, weight, haloW){
    return '<text x="' + x.toFixed(1) + '" y="' + yy.toFixed(1) + '" text-anchor="' + anchor + '" font-size="' + size + '" font-weight="' + weight + '" fill="' + color + '" stroke="#FFFDF8" stroke-width="' + haloW + '" stroke-linejoin="round" paint-order="stroke">' + esc(str) + '</text>';
  }
  function sjAxisLabels(w, cx, pL, pR, H, fsAx, wide, spanD){
    var n = w.length, lidx = [];
    if (n <= 5) { for (var i = 0; i < n; i++) lidx.push(i); }
    else {
      var cnt = wide ? 8 : 4;
      for (var k = 0; k <= cnt; k++) { var ii = Math.round(k * (n - 1) / cnt); if (lidx.indexOf(ii) < 0) lidx.push(ii); }
      lidx.sort(function (x, y) { return x - y; });
    }
    var axTxt = function (ds) { return spanD > 200 ? slYM(ds) : slShort(ds); };
    var s = '';
    lidx.forEach(function (i) {
      var first = i === 0, last = i === n - 1;
      var x = first ? pL : (last ? pR : cx(i));
      s += '<text x="' + x.toFixed(1) + '" y="' + (H - 5) + '" text-anchor="' + (first ? 'start' : (last ? 'end' : 'middle')) + '" font-size="' + fsAx + '" font-weight="800" fill="' + (last ? '#1B365D' : '#8C8371') + '">' + axTxt(w[i].date) + '</text>';
    });
    return s;
  }

  /* ── 통합 그래프: 좌축 = 전세가격지수 변동률(%), 우축 = 전세 매물 건수(건) ── */
  function sjAllWeeks(){
    var pw = sjPriceWeeks(), lw = sjListWeeks();
    if (!pw.length) return [];
    var pmap = {}, lmap = {};
    pw.forEach(function (x) { pmap[x.date] = x; });
    lw.forEach(function (x) { lmap[x.date] = x; });
    var lo = pw[0].date, hi = pw[pw.length - 1].date;
    var cut = sjCutoff(SJ.range, hi);
    if (cut && cut > lo) lo = cut;
    var dm = {};
    Object.keys(pmap).forEach(function (d) { if (d >= lo && d <= hi) dm[d] = 1; });
    Object.keys(lmap).forEach(function (d) { if (d >= lo && d <= hi) dm[d] = 1; });
    return Object.keys(dm).sort().map(function (d) { return { date: d, price: pmap[d] || null, list: lmap[d] || null }; });
  }
  function sjCountScale(minV, maxV){
    if (!(minV > 0)) minV = 0;
    var steps = [1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000, 200000, 500000];
    for (var k = 0; k < steps.length; k++) {
      var st = steps[k];
      var lo = Math.floor(minV / st) * st, hi = Math.ceil(maxV / st) * st;
      if (hi === lo) hi = lo + st;
      var cnt = Math.round((hi - lo) / st);
      if (cnt >= 3 && cnt <= 5) return { lo: lo, hi: hi, st: st, cnt: cnt };
    }
    var st2 = 10000, lo2 = Math.floor(minV / st2) * st2, hi2 = Math.ceil(maxV / st2) * st2;
    if (hi2 === lo2) hi2 = lo2 + st2;
    return { lo: lo2, hi: hi2, st: st2, cnt: Math.round((hi2 - lo2) / st2) };
  }
  function sjDualLegend(){
    var leg = $('#sjLeg'), meta = $('#sjChartMeta'); if (!leg) return;
    var w = sjAllWeeks(), n = w.length; if (!n) { leg.innerHTML = ''; return; }
    if (meta) meta.textContent = slShortD(w[0].date) + '~' + slShortD(w[n - 1].date) + ' · ' + n + '주';
    var h = '<span class="lg line a"><i style="background:' + SJ_C.seoul + '"></i>왼쪽 축: 전세가격 변동률 <b>(%)</b></span>' +
      '<span class="lg line b"><i style="background:' + SJ_C.list + '"></i>오른쪽 축: 전세 매물 건수 <b>(건)</b></span>';
    if (SJ.cmp === 'all') {
      h += '<span class="lg line"><i style="background:' + SJ_C.capital + '"></i>수도권 <b>(%)</b></span>' +
        '<span class="lg line"><i style="background:' + SJ_C.nation + '"></i>전국 <b>(%)</b></span>' +
        '<small>비교 모드에서는 전세 매물 선을 옅은 점선으로 유지합니다.</small>';
    } else {
      h += '<small>전세가격 = 한국부동산원 R-ONE 전주 대비 변동률 · 전세 매물 = 아실 주 평균(월~일)</small>';
    }
    leg.innerHTML = h;
  }
  function sjDualTipFill(i){
    var tip = $('#sjTip'); if (!tip) return false;
    var w = sjAllWeeks(), d = w[i]; if (!d) { tip.hidden = true; return false; }
    var h = '<div class="t-h"><b>' + esc(d.date.replace(/-/g, '.')) + '</b><span>월요일' + (i === w.length - 1 ? ' · 최신' : '') + '</span></div>';
    h += '<div class="t-sub">' + slISOWeek(d.date) + ' 주차 · 좌우 이중축</div>';
    var pl = null; for (var k = i - 1; k >= 0; k--) { if (w[k].price) { pl = w[k].price; break; } }
    if (d.price) {
      h += '<div class="t-r"><i style="background:' + SJ_C.seoul + '"></i><span>서울 전세 변동률</span><b>' + sjPct(d.price.seoul) + '</b></div>';
      if (SJ.cmp === 'all') {
        h += '<div class="t-r"><i style="background:' + SJ_C.capital + '"></i><span>수도권</span><b>' + sjPct(d.price.capital) + '</b></div>';
        h += '<div class="t-r"><i style="background:' + SJ_C.nation + '"></i><span>전국</span><b>' + sjPct(d.price.nationwide) + '</b></div>';
      }
      if (pl) {
        var df = d.price.seoul - pl.seoul;
        h += '<div class="t-d">전주 ' + sjPct(pl.seoul) + ' → <em class="' + sjDir(df) + '">' + sjPp(df) + '</em></div>';
      } else h += '<div class="t-d">전주 비교 없음</div>';
    } else {
      h += '<div class="t-r"><i style="background:' + SJ_C.seoul + '"></i><span>서울 전세 변동률</span><b>공표값 없음</b></div>';
    }
    var ll = null; for (var j = i - 1; j >= 0; j--) { if (w[j].list) { ll = w[j].list; break; } }
    if (d.list) {
      h += '<div class="t-r t-list"><i style="background:' + SJ_C.list + '"></i><span>전세 매물</span><b>' + sjNum(d.list.avg) + '건</b></div>';
      if (ll) {
        var ld = d.list.avg - ll.avg, pc = ll.avg ? ld / ll.avg * 100 : 0;
        h += '<div class="t-d">전주 ' + sjNum(ll.avg) + '건 → <em class="' + sjDir(ld) + '">' + (ld === 0 ? '보합' : (slArrow(ld) + ' ' + sjNum(Math.abs(ld)) + '건 (' + (pc > 0 ? '+' : (pc < 0 ? '−' : '')) + Math.abs(pc).toFixed(1) + '%)')) + '</em>' + (d.list.n < 7 ? ' · ' + d.list.n + '일 집계' : '') + '</div>';
      } else h += '<div class="t-d">전주 비교 없음</div>';
    } else {
      h += '<div class="t-r t-list"><i style="background:' + SJ_C.list + '"></i><span>전세 매물</span><b>집계 없음</b></div>';
    }
    tip.innerHTML = h; tip.hidden = false; return true;
  }
  function sjDrawDual(){
    var box = $('#sjBox'), svg = $('#sjSvg'); if (!box || !svg) return;
    var w = sjAllWeeks(), n = w.length; if (!n) { svg.innerHTML = ''; return; }
    var W = Math.round(box.clientWidth || 0); if (W < 80) return;
    var wide = W >= 600, H = wide ? 320 : 258;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    svg.setAttribute('aria-label', '서울 주간 아파트 전세가격지수 변동률과 전세 매물 건수 ' + SJ_RANGE_TXT[SJ.range] + ' 좌우 이중축 통합 그래프');
    var L = wide ? 60 : 46, R = wide ? 66 : 54, B = wide ? 30 : 22;
    /* 2026-12-31 v453: 390px 폭에서 상단 '시작 · 최신' 두 값 줄이 서로 맞붙던 문제 → 좁은 화면은 '% 줄 / 건 줄' 두 줄로 나눈다 */
    var stackCue = !wide && (W - L - R) < 340;
    var T = wide ? 54 : (stackCue ? 76 : 58);
    var pL = L, pR = W - R, pT = T, pB = H - B, pW = pR - pL, pH = pB - pT;

    var pv = [], lv = [];
    w.forEach(function (x) {
      if (x.price && x.price.seoul != null && isFinite(+x.price.seoul)) pv.push(+x.price.seoul);
      if (x.list && x.list.avg != null && isFinite(+x.list.avg)) lv.push(+x.list.avg);
    });
    if (!pv.length) { svg.innerHTML = ''; return; }
    var hasList = lv.length > 0;
    var pMin = Math.min.apply(null, pv), pMax = Math.max.apply(null, pv);
    var scP = sjPctScale(pMin, pMax);
    var scL = hasList ? sjCountScale(Math.min.apply(null, lv), Math.max.apply(null, lv)) : null;
    var yP = function (v) { return pB - (v - scP.lo) / (scP.hi - scP.lo) * pH; };
    var yL = function (v) { return scL ? pB - (v - scL.lo) / (scL.hi - scL.lo) * pH : pB; };
    var a = slDN(w[0].date), b = slDN(w[n - 1].date), span = Math.max(1, b - a);
    var cx = function (i) { return pL + 1 + (slDN(w[i].date) - a) / span * (pR - pL - 2); };
    var fsAx = wide ? 12 : 10, fsSmall = wide ? 12 : 9.4, fsVal = wide ? 16 : 11.4;
    var dec = scP.st < 0.1 ? 2 : (scP.st < 1 ? 1 : 0);
    var s = '', defs = '';

    /* 왼쪽 축 (%) 눈금 + 가로 그리드 */
    for (var k = 0; k <= scP.cnt; k++) {
      var v = scP.lo + k * scP.st; if (Math.abs(v) < 1e-9) v = 0;
      var yy = yP(v), zero = Math.abs(v) < 1e-9;
      if (zero) s += '<line x1="' + pL + '" y1="' + yy.toFixed(1) + '" x2="' + pR + '" y2="' + yy.toFixed(1) + '" stroke="#1B365D" stroke-width="1.3" stroke-dasharray="5 4" opacity=".45"/>';
      else s += '<line x1="' + pL + '" y1="' + yy.toFixed(1) + '" x2="' + pR + '" y2="' + yy.toFixed(1) + '" stroke="' + (k === 0 ? '#DDD6C8' : '#ECE7DE') + '" stroke-width="1"/>';
      s += '<text x="' + (pL - 5) + '" y="' + (yy + (wide ? 4.2 : 3.4)).toFixed(1) + '" text-anchor="end" font-size="' + fsAx + '" font-weight="' + (zero ? 900 : 800) + '" fill="#1B365D"' + (zero ? '' : ' fill-opacity=".86"') + '>' + sjTick(v, dec) + '</text>';
    }
    /* 좌·우 세로축 기준선 */
    s += '<line x1="' + pL + '" y1="' + pT + '" x2="' + pL + '" y2="' + pB + '" stroke="#1B365D" stroke-width="1" opacity=".22"/>';
    s += '<line x1="' + pR + '" y1="' + pT + '" x2="' + pR + '" y2="' + pB + '" stroke="#2F8583" stroke-width="1" opacity=".28"/>';
    /* 오른쪽 축 (건) 눈금 — 색은 티얼 */
    if (scL) {
      for (var q = 0; q <= scL.cnt; q++) {
        var lvq = scL.lo + q * scL.st, yq = yL(lvq);
        s += '<line x1="' + pR + '" y1="' + yq.toFixed(1) + '" x2="' + (pR + 3.5) + '" y2="' + yq.toFixed(1) + '" stroke="#2F8583" stroke-width="1.3" opacity=".7"/>';
        s += '<text x="' + (pR + 6) + '" y="' + (yq + (wide ? 4.2 : 3.4)).toFixed(1) + '" text-anchor="start" font-size="' + fsAx + '" font-weight="800" fill="#2F8583">' + sjNum(lvq) + '</text>';
      }
    }

    /* 선로 만들기 (값이 없는 주차는 건너뛰고 이어 그림) */
    var buildPath = function (key) {
      var d = '', started = false;
      for (var i = 0; i < n; i++) {
        var it = w[i], val = null;
        if (key === 'price') val = (it.price && isFinite(+it.price.seoul)) ? +it.price.seoul : null;
        else val = (it.list && isFinite(+it.list.avg)) ? +it.list.avg : null;
        if (val == null) continue;
        var yv = key === 'price' ? yP(val) : yL(val);
        d += (started ? ' L' : 'M') + cx(i).toFixed(1) + ' ' + yv.toFixed(1);
        started = true;
      }
      return d;
    };
    var dPrice = buildPath('price'), dList = hasList ? buildPath('list') : '';
    var firstIdx = -1, lastIdx = -1, lfIdx = -1, llIdx = -1;
    for (var i1 = 0; i1 < n; i1++) {
      if (w[i1].price && isFinite(+w[i1].price.seoul)) { if (firstIdx < 0) firstIdx = i1; lastIdx = i1; }
      if (w[i1].list && isFinite(+w[i1].list.avg)) { if (lfIdx < 0) lfIdx = i1; llIdx = i1; }
    }
    defs += '<linearGradient id="sjDualGradP" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#1B365D" stop-opacity="0.09"/><stop offset="100%" stop-color="#1B365D" stop-opacity="0.01"/></linearGradient>';
    defs += '<linearGradient id="sjDualGradL" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2F8583" stop-opacity="0.05"/><stop offset="100%" stop-color="#2F8583" stop-opacity="0"/></linearGradient>';

    /* 아주 옅은 영역 채우기 */
    var yZero = yP(0);
    if (n > 1 && firstIdx >= 0 && lastIdx > firstIdx) {
      s += '<path d="' + dPrice + ' L' + cx(lastIdx).toFixed(1) + ' ' + yZero.toFixed(1) + ' L' + cx(firstIdx).toFixed(1) + ' ' + yZero.toFixed(1) + ' Z" fill="url(#sjDualGradP)"/>';
    }
    if (hasList && n > 1 && lfIdx >= 0 && llIdx > lfIdx) {
      s += '<path d="' + dList + ' L' + cx(llIdx).toFixed(1) + ' ' + pB.toFixed(1) + ' L' + cx(lfIdx).toFixed(1) + ' ' + pB.toFixed(1) + ' Z" fill="url(#sjDualGradL)"/>';
    }

    /* 비교 모드: 수도권·전국 (%) */
    if (SJ.cmp === 'all') {
      [['capital', SJ_C.capital], ['nationwide', SJ_C.nation]].forEach(function (kv) {
        var key = kv[0], col = kv[1], dd = '', started = false;
        for (var j = 0; j < n; j++) {
          var vv = w[j].price ? w[j].price[key] : null;
          if (vv == null || !isFinite(+vv)) continue;
          dd += (started ? ' L' : 'M') + cx(j).toFixed(1) + ' ' + yP(+vv).toFixed(1);
          started = true;
        }
        if (dd) s += '<path d="' + dd + '" fill="none" stroke="' + col + '" stroke-width="' + (wide ? 2.0 : 1.6) + '" stroke-linejoin="round" stroke-linecap="round"/>';
      });
    }

    /* 오른쪽 축: 전세 매물 건수 — 티얼 실선 (비교 모드에서는 옅은 점선) */
    if (hasList) {
      if (SJ.cmp === 'all') s += '<path d="' + dList + '" fill="none" stroke="' + SJ_C.listSoft + '" stroke-width="' + (wide ? 2.0 : 1.8) + '" stroke-dasharray="5 4" stroke-linejoin="round" stroke-linecap="round" opacity=".9"/>';
      else s += '<path d="' + dList + '" fill="none" stroke="' + SJ_C.list + '" stroke-width="' + (wide ? 2.5 : 2.1) + '" stroke-linejoin="round" stroke-linecap="round"/>';
    }
    /* 왼쪽 축: 전세가격지수 변동률 — 딥네이비 굵은 실선 */
    s += '<path d="' + dPrice + '" fill="none" stroke="#1B365D" stroke-width="' + (wide ? 2.9 : 2.4) + '" stroke-linejoin="round" stroke-linecap="round"/>';

    if (n <= 30) w.forEach(function (x, j) {
      if (x.list && hasList) s += '<circle cx="' + cx(j).toFixed(1) + '" cy="' + yL(+x.list.avg).toFixed(1) + '" r="' + (wide ? 3.4 : 2.6) + '" fill="#FFFDF8" stroke="#2F8583" stroke-width="1.6"/>';
      if (x.price) s += '<circle cx="' + cx(j).toFixed(1) + '" cy="' + yP(+x.price.seoul).toFixed(1) + '" r="' + (wide ? 3.6 : 2.7) + '" fill="#FFFDF8" stroke="#1B365D" stroke-width="1.6"/>';
    });

    /* 터치·호버: 세로 기준선 + 두 선의 점을 함께 강조 */
    if (SJ.hover >= 0 && SJ.hover < n) {
      var hi = SJ.hover, hx = cx(hi);
      s += '<line x1="' + hx.toFixed(1) + '" y1="' + pT + '" x2="' + hx.toFixed(1) + '" y2="' + pB + '" stroke="#1B365D" stroke-width="1.1" stroke-dasharray="3 3" opacity=".5"/>';
      if (SJ.cmp === 'all' && w[hi].price) {
        [['capital', SJ_C.capital], ['nationwide', SJ_C.nation]].forEach(function (kv) {
          var vv = w[hi].price[kv[0]]; if (vv == null || !isFinite(+vv)) return;
          s += '<circle cx="' + hx.toFixed(1) + '" cy="' + yP(+vv).toFixed(1) + '" r="' + (wide ? 4.4 : 3.6) + '" fill="' + kv[1] + '" stroke="#FFFDF8" stroke-width="1.8"/>';
        });
      }
      if (w[hi].list && hasList) s += '<circle cx="' + hx.toFixed(1) + '" cy="' + yL(+w[hi].list.avg).toFixed(1) + '" r="' + (wide ? 5.4 : 4.5) + '" fill="' + SJ_C.list + '" stroke="#FFFDF8" stroke-width="2"/>';
      if (w[hi].price) s += '<circle cx="' + hx.toFixed(1) + '" cy="' + yP(+w[hi].price.seoul).toFixed(1) + '" r="' + (wide ? 5.8 : 4.9) + '" fill="#1B365D" stroke="#FFFDF8" stroke-width="2"/>';
    }

    var spanD = n > 1 ? (slDN(w[n - 1].date) - slDN(w[0].date)) : 0;
    var labDate = function (ds) { return spanD > 200 ? slShortD(ds) : slShort(ds); };
    s += sjAxisLabels(w, cx, pL, pR, H, fsAx, wide, spanD);

    /* 상단 콜아웃: 왼쪽 = 시작 값(두 축), 오른쪽 = 최신 값(두 축) — 색으로 축 구분 */
    var topY = wide ? 17 : 14, topY2 = wide ? 35 : 32, topY3 = wide ? 52 : (stackCue ? 47 : 47);
    if (firstIdx >= 0 && lastIdx >= 0) {
      var subSize = wide ? 14 : 10.4;
      var haloW = wide ? 4.5 : 3;
      if (firstIdx === lastIdx) {
        s += '<text x="' + pR + '" y="' + topY2 + '" text-anchor="end" font-size="' + fsVal + '" font-weight="900" stroke="#FFFDF8" stroke-width="' + haloW + '" stroke-linejoin="round" paint-order="stroke"><tspan fill="#1B365D">' + labDate(w[firstIdx].date) + ' · ' + sjPct(w[firstIdx].price.seoul) + '</tspan>' + (lfIdx >= 0 ? '<tspan fill="#2F8583" font-size="' + subSize + '"> · ' + sjNum(w[lfIdx].list.avg) + '건</tspan>' : '') + '</text>';
      } else {
        s += '<text x="' + pL + '" y="' + topY + '" text-anchor="start" font-size="' + fsSmall + '" font-weight="800" fill="#8C8371">시작 ' + labDate(w[firstIdx].date) + '</text>';
        if (stackCue) {
          s += '<text x="' + pR + '" y="' + topY + '" text-anchor="end" font-size="' + fsSmall + '" font-weight="800" fill="#8C8371">최신 ' + labDate(w[lastIdx].date) + '</text>';
          s += '<text x="' + pL + '" y="' + topY2 + '" text-anchor="start" font-size="' + fsVal + '" font-weight="900" stroke="#FFFDF8" stroke-width="' + haloW + '" stroke-linejoin="round" paint-order="stroke" fill="#1B365D">' + sjPct(w[firstIdx].price.seoul) + '</text>';
          s += '<text x="' + pR + '" y="' + topY2 + '" text-anchor="end" font-size="' + fsVal + '" font-weight="900" stroke="#FFFDF8" stroke-width="' + haloW + '" stroke-linejoin="round" paint-order="stroke" fill="#1B365D">' + sjPct(w[lastIdx].price.seoul) + '</text>';
          s += '<text x="' + pL + '" y="' + topY3 + '" text-anchor="start" font-size="' + subSize + '" font-weight="900" fill="#2F8583">' + (lfIdx >= 0 ? '전세 매물 ' + sjNum(w[lfIdx].list.avg) + '건' : '') + '</text>';
          s += '<text x="' + pR + '" y="' + topY3 + '" text-anchor="end" font-size="' + subSize + '" font-weight="900" fill="#2F8583">' + (llIdx >= 0 ? '전세 매물 ' + sjNum(w[llIdx].list.avg) + '건' : '') + '</text>';
        } else {
          s += '<text x="' + pL + '" y="' + topY2 + '" text-anchor="start" font-size="' + fsVal + '" font-weight="900" stroke="#FFFDF8" stroke-width="' + haloW + '" stroke-linejoin="round" paint-order="stroke"><tspan fill="#1B365D">' + sjPct(w[firstIdx].price.seoul) + '</tspan>' + (lfIdx >= 0 ? '<tspan fill="#2F8583" font-size="' + subSize + '"> · ' + sjNum(w[lfIdx].list.avg) + '건</tspan>' : '') + '</text>';
          s += '<text x="' + pR + '" y="' + topY + '" text-anchor="end" font-size="' + fsSmall + '" font-weight="800" fill="#8C8371">최신 ' + labDate(w[lastIdx].date) + '</text>';
          s += '<text x="' + pR + '" y="' + topY2 + '" text-anchor="end" font-size="' + fsVal + '" font-weight="900" stroke="#FFFDF8" stroke-width="' + haloW + '" stroke-linejoin="round" paint-order="stroke"><tspan fill="#1B365D">' + sjPct(w[lastIdx].price.seoul) + '</tspan>' + (llIdx >= 0 ? '<tspan fill="#2F8583" font-size="' + subSize + '"> · ' + sjNum(w[llIdx].list.avg) + '건</tspan>' : '') + '</text>';
        }
      }
    }
    svg.innerHTML = '<defs>' + defs + '</defs>' + s;

    var note = $('#sjNote');
    if (note) {
      var gaps = [];
      w.forEach(function (x) { if (!x.price && x.list) gaps.push(slShort(x.date)); });
      note.innerHTML = '<b style="color:#1B365D">왼쪽 축(딥네이비) = 전세가격지수 전주 대비 변동률</b> <b>' + sjPct(scP.lo) + '~' + sjPct(scP.hi) + '</b> · <b style="color:#2F8583">오른쪽 축(티얼) = 전세 매물 주 평균</b> <b>' + (scL ? sjNum(scL.lo) + '~' + sjNum(scL.hi) + '건' : '—') + '</b> · 점선 = <b>0.00% 기준선</b> · 라인을 누르거나 마우스를 올리면 두 값을 한 번에 보여 줍니다.' +
        (SJ.cmp === 'all' ? ' · 비교 모드에서는 전세 매물 선을 옅은 점선으로 유지합니다.' : '') +
        (gaps.length ? ' · R-ONE 공표값이 없는 주차(' + gaps.join(', ') + ')는 변동률만 비어 있습니다.' : '') +
        ' · 전세 매물 주별 = 월~일 주 평균(반올림), 마지막 주는 아직 끝나지 않은 일수 평균입니다.';
    }
    if (SJ.hover >= 0 && SJ.hover < n) {
      if (sjDualTipFill(SJ.hover)) {
        var tip = $('#sjTip'), rect = svg.getBoundingClientRect();
        var rw = rect.width || W, px = (cx(SJ.hover) / W) * rw, tw = tip.offsetWidth || 150;
        var left = (px + 12 + tw > rw - 2) ? Math.max(2, px - 12 - tw) : px + 12;
        tip.style.left = Math.round(left) + 'px'; tip.style.top = '2px';
      }
    } else { var tip0 = $('#sjTip'); if (tip0) tip0.hidden = true; }
  }

  /* ── 최근 10주 요약 표 ── */
  function sjTableRender(){
    var el = $('#sjTable'); if (!el) return;
    var pw = sjRangePrice(), lw = sjRangeList(), n = pw.length;
    if (!n) { el.innerHTML = '<div class="sj-empty">전세가격지수 데이터가 없습니다.</div>'; return; }
    var lmap = {}, lprev = {};
    lw.forEach(function (x, i) { lmap[x.date] = x; if (i > 0) lprev[x.date] = lw[i - 1]; });
    var idxAll = [];
    for (var i = n - 1; i >= 0; i--) idxAll.push(i);
    var show = SJ.all ? idxAll : idxAll.slice(0, 10);
    var html = '';
    show.forEach(function (i) {
      var d = pw[i], p = i > 0 ? pw[i - 1] : null, L = lmap[d.date], LP = lprev[d.date];
      var tag = i === n - 1 ? '최신' : (i === 0 ? '시작' : '');
      var diff = p ? d.seoul - p.seoul : null;
      var dtxt = diff == null ? '—' : (diff === 0 ? '0.00%p' : slArrow(diff) + ' ' + Math.abs(diff).toFixed(2) + '%p');
      var dcls = diff == null ? 'eq' : sjDir(diff);
      var ldiff = (L && LP) ? L.avg - LP.avg : null;
      var ldd = ldiff == null ? '<small class="dd na">—</small>'
        : (ldiff === 0 ? '<small class="dd eq">0</small>' : '<small class="dd ' + sjDir(ldiff) + '">' + slArrow(ldiff) + ' ' + sjNum(Math.abs(ldiff)) + '</small>');
      html += '<div class="sj-row' + (i === n - 1 ? ' newest' : '') + '" title="' + esc(d.date) + ' 주 · 전주 대비">' +
        '<span class="c-date"><b>' + slShort(d.date) + '</b><small>' + tag + '</small></span>' +
        '<span class="c-seoul"><b>' + sjPct(d.seoul) + '</b></span>' +
        '<span class="c-diff"><b class="' + dcls + '">' + dtxt + '</b></span>' +
        '<span class="c-list"><b>' + (L ? sjNum(L.avg) : '—') + '</b>' + ldd + '</span>' +
        '</div>';
    });
    el.innerHTML = html;
    var meta = $('#sjTableMeta');
    if (meta) meta.textContent = (SJ.all ? '전체 ' + n + '주' : '최근 ' + Math.min(10, n) + '주') + ' · 최신주 위 · 단위 % · 건';
    var more = $('#sjMore');
    if (more) {
      more.hidden = n <= 10;
      more.setAttribute('aria-expanded', SJ.all ? 'true' : 'false');
      if (!SJ.all) more.innerHTML = '전체 기간 펼치기 (' + n + '주) <span>' + slShort(pw[0].date) + '~' + slShort(pw[n - 1].date) + '</span> ▾';
      else more.innerHTML = '접기 ▲ <span>최근 10주만 보기</span>';
    }
  }

  function sjRender(){
    var box = $('#seoulJeonse'); if (!box) return;
    var pw = sjRangePrice(), lw = sjRangeList(), n = pw.length;
    if (!n) return;
    var last = pw[n - 1], prev = n > 1 ? pw[n - 2] : null;
    var badge = $('#sjBadge'); if (badge) badge.textContent = '기준 ' + slYYMMDD(last.date);
    var sub = $('#sjSub'); if (sub) sub.textContent = '한국부동산원 R-ONE 주간 전세가격지수 전주 대비 변동률 · 아실 전세 매물 주 평균 · ' + SJ_RANGE_TXT[SJ.range];
    var rm = $('#sjRangeMeta'); if (rm) rm.textContent = slShortD(pw[0].date) + '~' + slShortD(last.date) + ' · ' + n + '주';
    var qm = $('#sjQMeta'); if (qm) qm.textContent = last.date.replace(/-/g, '.') + ' 기준';

    var maxW = pw[0], minW = pw[0];
    pw.forEach(function (x) { if (x.seoul > maxW.seoul) maxW = x; if (x.seoul < minW.seoul) minW = x; });
    var k4 = Math.min(4, n), sum4 = 0;
    for (var i = n - k4; i < n; i++) sum4 += pw[i].seoul;
    var avg4 = sum4 / k4;
    var el;
    el = $('#sjQLatest'); if (el) el.innerHTML = sjPctHtml(last.seoul);
    el = $('#sjQLatestDesc'); if (el) el.innerHTML = prev ? ('전주 ' + sjPct(prev.seoul) + ' → <span class="' + sjDir(last.seoul - prev.seoul) + '">' + sjPp(last.seoul - prev.seoul) + '</span>') : '전주 비교 없음';
    el = $('#sjQMax'); if (el) el.innerHTML = sjPctHtml(maxW.seoul);
    el = $('#sjQMaxDesc'); if (el) el.textContent = sjYMd(maxW.date) + ' · ' + SJ_RANGE_TXT[SJ.range] + ' 최고';
    el = $('#sjQMin'); if (el) el.innerHTML = sjPctHtml(minW.seoul);
    el = $('#sjQMinDesc'); if (el) el.textContent = sjYMd(minW.date) + ' · ' + SJ_RANGE_TXT[SJ.range] + ' 최저';
    el = $('#sjQAvg4'); if (el) el.innerHTML = sjPctHtml(avg4);
    el = $('#sjQAvg4Desc'); if (el) el.textContent = '최근 ' + k4 + '주(' + sjYMd(pw[n - k4].date) + '~' + sjYMd(last.date) + ') 평균';

    if (lw.length) {
      var ln = lw.length, ll = lw[ln - 1], lp = ln > 1 ? lw[ln - 2] : null;
      var lmax = lw[0], lmin = lw[0];
      lw.forEach(function (x) { if (x.avg > lmax.avg) lmax = x; if (x.avg < lmin.avg) lmin = x; });
      var lk = Math.min(4, ln), lsum = 0;
      for (var j = ln - lk; j < ln; j++) lsum += lw[j].avg;
      var lavg4 = lsum / lk;
      el = $('#sjLQLatest'); if (el) el.innerHTML = sjNum(ll.avg) + '<em>건</em>';
      el = $('#sjLQLatestDesc');
      if (el) {
        if (lp) {
          var ld = ll.avg - lp.avg;
          el.innerHTML = '전주 ' + sjNum(lp.avg) + ' → <span class="' + sjDir(ld) + '">' + slArrow(ld) + ' ' + sjNum(Math.abs(ld)) + '건</span>' + (ll.n < 7 ? ' · ' + ll.n + '일 집계' : '');
        } else el.textContent = '전주 비교 없음';
      }
      el = $('#sjLQMax'); if (el) el.innerHTML = sjNum(lmax.avg) + '<em>건</em>';
      el = $('#sjLQMaxDesc'); if (el) el.textContent = sjYMd(lmax.date) + ' · ' + SJ_RANGE_TXT[SJ.range] + ' 최고';
      el = $('#sjLQMin'); if (el) el.innerHTML = sjNum(lmin.avg) + '<em>건</em>';
      el = $('#sjLQMinDesc'); if (el) el.textContent = sjYMd(lmin.date) + ' · ' + SJ_RANGE_TXT[SJ.range] + ' 최저';
      el = $('#sjLQAvg4'); if (el) el.innerHTML = sjNum(lavg4) + '<em>건</em>';
      el = $('#sjLQAvg4Desc'); if (el) el.textContent = '최근 ' + lk + '주(' + sjYMd(lw[ln - lk].date) + '~' + sjYMd(ll.date) + ') 평균';
    }

    sjSyncSegs();
    sjDualLegend();
    sjTableRender();
    requestAnimationFrame(sjDrawDual);

    var foot = $('#sjFoot');
    if (foot) {
      var pr = SJ.price || {}, hs = SJ.hist || {};
      var miss = Array.isArray(pr.missingWeeks) ? pr.missingWeeks : [];
      foot.innerHTML =
        '<div class="sj-src">' + esc(pr.source || '한국부동산원 R-ONE 주간 아파트가격 동향조사 (전세가격지수 전기대비증감률)') + '</div>' +
        (pr.verification ? '<div class="sj-verify">' + esc(pr.verification) + '</div>' : '') +
        '<div>전세 매물 = ' + esc(hs.source || '아실 (asil.kr) · APT 매물 추이 일별 온라인집계') + ' 의 jeonse 일별 실측 → 월~일 주 평균(반올림) · ' + esc(hs.baselineDate || '2023-01-01') + '~' + esc(hs.latestDate || '') + '</div>' +
        '<div>' + esc(pr.note || '') + (miss.length ? ' 비어 있는 주차: ' + esc(miss.join(', ')) + ' (R-ONE 공표값 없음).' : '') + '</div>';
    }
  }

  function sjSyncSegs(){
    document.querySelectorAll('#sjRangeSeg [data-sj-range]').forEach(function (x) {
      var on = x.getAttribute('data-sj-range') === SJ.range;
      x.classList.toggle('on', on); x.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('#sjCmpSeg [data-sj-cmp]').forEach(function (x) {
      var on = x.getAttribute('data-sj-cmp') === SJ.cmp;
      x.classList.toggle('on', on); x.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  function sjSetRange(r){ if (SJ.range === r) return; SJ.range = r; SJ.all = false; SJ.hover = -1; sjRender(); }
  function sjSetCmp(c){ if (SJ.cmp === c) return; SJ.cmp = c; SJ.hover = -1; sjRender(); }

  document.querySelectorAll('#sjRangeSeg [data-sj-range]').forEach(function (b) {
    b.addEventListener('click', function () { sjSetRange(b.getAttribute('data-sj-range')); });
  });
  document.querySelectorAll('#sjCmpSeg [data-sj-cmp]').forEach(function (b) {
    b.addEventListener('click', function () { sjSetCmp(b.getAttribute('data-sj-cmp')); });
  });
  var sjMoreBtn = $('#sjMore');
  if (sjMoreBtn) sjMoreBtn.addEventListener('click', function () { SJ.all = !SJ.all; sjTableRender(); });

  function sjBindChart(boxSel, hoverKey, getWeeks, drawFn, lead){
    var box = $(boxSel); if (!box) return;
    function geom(){
      var svg = box.querySelector('svg'), W = Math.round(box.clientWidth || 0);
      if (!svg || !W) return null;
      var rect = svg.getBoundingClientRect(); if (!rect.width) return null;
      var wide = W >= 600, L = wide ? lead.wideL : lead.L, R = wide ? lead.wideR : lead.R;
      return { W: W, rect: rect, pL: L, pR: W - R, w: getWeeks() };
    }
    function idxAt(clientX){
      var g = geom(); if (!g || !g.w.length) return -1;
      var x = (clientX - g.rect.left) / g.rect.width * g.W;
      return sjIdxAtX(g.w, x, g.pL, g.pR);
    }
    function setHover(i, toggle){
      if (toggle && SJ[hoverKey] === i) i = -1;
      if (SJ[hoverKey] === i) return;
      SJ[hoverKey] = i; drawFn();
    }
    var down = null;
    box.addEventListener('pointerdown', function (e) {
      down = { x: e.clientX, y: e.clientY, type: e.pointerType, id: e.pointerId };
      if (e.pointerType === 'mouse') { var i = idxAt(e.clientX); if (i >= 0) setHover(i, false); }
    });
    box.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      var i = idxAt(e.clientX);
      if (i >= 0) { if (i !== SJ[hoverKey]) setHover(i, false); }
      else if (SJ[hoverKey] >= 0) setHover(-1, false);
    });
    box.addEventListener('pointerup', function (e) {
      if (!down || down.id !== e.pointerId) return;
      var moved = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y);
      var tap = down.type !== 'mouse' && moved < 10;
      down = null;
      if (tap) { var i = idxAt(e.clientX); if (i >= 0) setHover(i, true); else if (SJ[hoverKey] >= 0) setHover(-1, false); }
    });
    box.addEventListener('pointercancel', function () { down = null; });
    box.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && SJ[hoverKey] >= 0) setHover(-1, false); });
    if (typeof ResizeObserver !== 'undefined') {
      var lastW = 0, raf = 0;
      new ResizeObserver(function () {
        var ww = Math.round(box.clientWidth || 0);
        if (!ww || ww === lastW) return;
        lastW = ww;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () { if (SJ.loaded) drawFn(); });
      }).observe(box);
    }
  }
  sjBindChart('#sjBox', 'hover', sjAllWeeks, sjDrawDual, { L: 46, R: 54, wideL: 60, wideR: 66 });

  function sjFetchFirst(urls, valid){
    var p = Promise.reject(new Error('none'));
    urls.forEach(function (u) {
      p = p.catch(function () {
        return fetch(u + (u.indexOf('?') < 0 ? '?t=' : '&t=') + Date.now(), { cache: 'no-store' })
          .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
          .then(function (j) { if (!valid(j)) throw new Error('invalid'); return j; });
      });
    });
    return p;
  }
  function sjEnsure(){
    if (SJ.loading) return;
    if (SJ.loaded && SJ.at && Date.now() - SJ.at < 5 * 60000) { sjRender(); return; }
    SJ.loading = true;
    var pPrice = sjFetchFirst(SJ_PRICE_URLS, sjValidPrice).catch(function () { return null; });
    var pHist = sjFetchFirst(SJ_HIST_URLS, sjValidHist).catch(function () { return null; });
    Promise.all([pPrice, pHist]).then(function (res) {
      SJ.loading = false; SJ.at = Date.now();
      if (res[0]) SJ.price = res[0];
      if (res[1]) SJ.hist = res[1];
      if (SJ.price) { SJ.loaded = true; sjRender(); }
      else {
        var t = $('#sjTable');
        if (t) t.innerHTML = '<div class="sj-empty">서울 전세가격 변동률 데이터를 불러오지 못했어요.<br>잠시 후 새로고침해 주세요.</div>';
      }
    });
  }
  sjEnsure();

  /* 📈 전세가격지수 변동률·전세 매물 섹션 — #slBundle(일별 매물 + 전세 카드)을 두 화면에서 재사용 */
  function sjMountHome() {
    var host = $('#seoulListingsWeekly'), el = $('#slBundle') || $('#seoulJeonse');
    if (host && el && el.parentNode !== host) host.appendChild(el);
  }
  function sjMountAuction() {
    var host = $('#seoulListingsAuction'), el = $('#slBundle') || $('#seoulJeonse');
    if (host && el && el.parentNode !== host) host.appendChild(el);
  }


  /* ══════════════════════════════════════════════════════════════════════
     📊 서울 아파트 매매수급지수 (주간 · R-ONE) + KB 매수우위지수 이중축 그래프 · 시그널 (2026-12-30 사용자 요청 · 2026-12-31 v452 이중축 중첩+핀치 줌)
     — 관심 아파트 '주간 변동률' 화면 맨 아래에 R-ONE 실측 그래프(왼쪽 축) + KB 매수우위지수(오른쪽 축) 중첩 그래프 · 간략 비교·시그널 카드
     · 핀치 줌(두 손가락) · 확대 후 한 손가락 좌우 패닝 · 휠 줌 · −/＋/전체 버튼 · R-ONE/KB 표시 토글 · 최대 16주 구간까지 확대
     · data/rone_supply_index.json = 한국부동산원 R-ONE 「(주) 매매수급동향」(서울) 2020-12-28~2026-12-21 (313주 · 결측 2주 null)
     · data/kb_buy_index.json = KB부동산 서울 주간 매수우위지수 실측 (2026-12-21 · 40.24 · weekly.dates/values 또는 평면 dates/values)
     · 시그널: 본격 하락 = R-ONE ≤ 95 & KB ≤ 30 / 관심 = KB ≤ 20 / 매수 시그널 = 바닥 후 반등
     ══════════════════════════════════════════════════════════════════════ */
  /* 독립 공개판: 공개 auction 저장소 시계열을 우선 쓰고(같은 github.io · 하루 여러 번 갱신), 막히면 이 저장소 data/ 사본으로 */
  var SP_RONE_URLS = ['data/rone_supply_index.json'];   /* 공개 auction 판은 series 스키마라 이 페이지(weeks)에는 이 저장소 사본만 쓴다 */
  var SP_KB_URLS = ['https://jongringer.github.io/auction/data/kb_buy_index.json', 'data/kb_buy_index.json'];
  var SP = { rone: null, kb: null, loaded: false, loading: false, at: 0, hover: -1, t0: null, t1: null, show: { rone: true, kb: true } };
  var SP_C = { line: '#1B365D', eq: '#C62828', edge: '#1B365D', up: '#E8963C', dn: '#5B8FD9', kb: '#1D6FD6', kbEdge: '#7FA9E8', kbTick: '#2F6FC4' };
  var SP_LO = 60, SP_HI = 120;      /* 왼쪽 Y축 = R-ONE 매매수급지수 (60~120) */
  var SP_KLO = 0, SP_KHI = 120;     /* 오른쪽 Y축 = KB 매수우위지수 (0~120 · 실측 15.8~99.35) */
  var SP_MINW = 16;                 /* 최대 확대 = 화면에 16주까지 */

  function spValidRone(j){ return !!(j && typeof j === 'object' && Array.isArray(j.weeks) && j.weeks.length); }
  function spValidKb(j){ return !!(j && typeof j === 'object' && ((j.weekly && Array.isArray(j.weekly.dates)) || Array.isArray(j.dates))); }
  function spWeeks(){
    var arr = (SP.rone && SP.rone.weeks) || [], out = [];
    arr.forEach(function (w) {
      if (!w || !w.date) return;
      var v = (w.value == null || w.value === '' || !isFinite(+w.value)) ? null : +w.value;
      out.push({ date: String(w.date), value: v });
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
  }
  function spKbList(){
    var j = SP.kb || {}, w = j.weekly || j;
    var ds = (w && w.dates) || [], vs = (w && w.values) || [], out = [];
    for (var i = 0; i < ds.length && i < vs.length; i++) {
      if (!ds[i] || vs[i] == null || !isFinite(+vs[i])) continue;
      out.push({ date: String(ds[i]), value: +vs[i] });
    }
    return out.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
  }
  function spKbMap(){
    var m = {}; spKbList().forEach(function (x) { m[x.date] = x.value; }); return m;
  }
  function spPct1(v){ return (v == null || !isFinite(v)) ? '—' : (+v).toFixed(1); }
  function spSigned1(v){ if (v == null || !isFinite(v)) return '—'; var s = Math.abs(v).toFixed(1); return (v > 0 ? '▲ ' : (v < 0 ? '▼ ' : '')) + s; }
  function spYMdDot(ds){ return String(ds || '').replace(/-/g, '.'); }
  function spYMD(ds){ var m = String(ds || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); return m ? m[1].slice(2) + '.' + ('0' + (+m[2])).slice(-2) + '.' + ('0' + (+m[3])).slice(-2) : String(ds || ''); }
  function spStateOf(v){ return v == null ? '' : (v > 100 ? '매수 우위' : (v < 100 ? '매도 우위' : '수급 균형')); }
  function spKbLv(kb){
    if (kb == null || !isFinite(kb)) return { key: 'na', label: '—' };
    if (kb <= 20) return { key: 'watch', label: '관심' };
    if (kb <= 30) return { key: 'near', label: '하락 경계' };
    return { key: 'neutral', label: '중립' };
  }
  function spPad(W){
    var wide = W >= 600;
    return { wide: wide, L: wide ? 48 : 30, R: wide ? 62 : 32, T: wide ? 50 : 44, B: wide ? 30 : 24, H: wide ? 336 : 276 };
  }

  /* ── 보기 구간(확대·좌우 이동) — 날짜(일 번호, slDN) 기준 t0~t1 ─────────────────────── */
  function spDom(w){ return { a: slDN(w[0].date), b: slDN(w[w.length - 1].date) }; }
  function spMinSpan(w){ var d = spDom(w); return (d.b - d.a) * SP_MINW / Math.max(1, w.length - 1); }
  function spView(w){
    var d = spDom(w);
    if (SP.t0 == null || SP.t1 == null) return { t0: d.a, t1: d.b, a: d.a, b: d.b, zoom: 1, zoomed: false };
    var t0 = Math.max(d.a, Math.min(d.b - 1, SP.t0));
    var t1 = Math.max(t0 + 1, Math.min(d.b, SP.t1));
    var z = (d.b - d.a) / Math.max(1, t1 - t0);
    return { t0: t0, t1: t1, a: d.a, b: d.b, zoom: z, zoomed: z > 1.02 };
  }
  function spSetWindow(w, t0, t1){
    var d = spDom(w), full = d.b - d.a;
    if (t1 - t0 >= full * 0.995) { SP.t0 = null; SP.t1 = null; return; }
    var minS = Math.min(full, spMinSpan(w));
    if (t1 - t0 < minS) { var mid = (t0 + t1) / 2; t0 = mid - minS / 2; t1 = mid + minS / 2; }
    if (t0 < d.a) { t1 += d.a - t0; t0 = d.a; }
    if (t1 > d.b) { t0 -= t1 - d.b; t1 = d.b; }
    SP.t0 = Math.max(d.a, t0); SP.t1 = Math.min(d.b, t1);
  }
  function spZoomAt(frac, factor){
    var w = spWeeks(); if (!w.length) return;
    var v = spView(w), span = v.t1 - v.t0;
    var ns = Math.max(spMinSpan(w), Math.min(v.b - v.a, span / factor));
    var c = v.t0 + frac * span;
    var n0 = c - frac * ns, n1 = n0 + ns;
    spSetWindow(w, n0, n1);
    SP.hover = -1; spDraw();
  }
  function spResetZoom(){ SP.t0 = null; SP.t1 = null; SP.hover = -1; spDraw(); }
  function spRangeLabel(v){
    var a = new Date(Math.round(v.t0) * 86400000), b = new Date(Math.round(v.t1) * 86400000);
    return String(a.getUTCFullYear()).slice(2) + '.' + ('0' + (a.getUTCMonth() + 1)).slice(-2) + '~' + String(b.getUTCFullYear()).slice(2) + '.' + ('0' + (b.getUTCMonth() + 1)).slice(-2);
  }
  /* 라벨 폭 어림 (한글 = 전각, 숫자·영문 = 반각) — 그래프 밖으로 넘치지 않게 앵커를 뒤집는 데 쓴다 */
  function spEstW(str, fs){
    var tw = 0; str = String(str);
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c >= 0x2E80) tw += fs;
      else if (c === 32) tw += fs * 0.32;
      else if (c >= 48 && c <= 57) tw += fs * 0.58;
      else tw += fs * 0.52;
    }
    return tw;
  }

  /* X축 날짜 라벨 — 보기 구간 길이에 따라 연도 → 분기 → 월 → 격주/매주 자동 전환 */
  function spXTicks(v, pL, pR, fsAx, wide, H, pB){
    var spanD = Math.max(1, v.t1 - v.t0), out = '', lastX = -1e9;
    var minGap = wide ? 54 : 44;
    function pad2(n){ return (n < 10 ? '0' : '') + n; }
    function ymdOf(dn){ var dt = new Date(Math.round(dn) * 86400000); return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() }; }
    function put(dn, label, gap){
      if (dn < v.t0 || dn > v.t1) return;
      var x = pL + (dn - v.t0) / spanD * (pR - pL);
      if (x < pL - 2 || x > pR + 2) return;
      if (x - lastX < (gap || minGap)) return;
      lastX = x;
      out += '<line x1="' + x.toFixed(1) + '" y1="' + pB + '" x2="' + x.toFixed(1) + '" y2="' + (pB + 3) + '" stroke="#B5AC9A" stroke-width="1"/>';
      out += '<text x="' + x.toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle" font-size="' + fsAx + '" font-weight="800" fill="#8C8371">' + esc(label) + '</text>';
    }
    if (spanD > 1100) {
      var y0 = ymdOf(v.t0).y, y1 = ymdOf(v.t1).y;
      var gapY = wide ? 46 : 34;
      for (var y = y0; y <= y1; y++) put(slDN(y + '-01-01'), wide ? String(y) : String(y).slice(2), gapY);
    } else if (spanD > 240) {
      var a = ymdOf(v.t0), b = ymdOf(v.t1);
      var m0 = a.y * 12 + (a.m - 1), m1 = b.y * 12 + (b.m - 1);
      for (var k = Math.floor(m0 / 3) * 3; k <= m1; k += 3) {
        var mm = (k % 12) + 1;
        if ((mm - 1) % 3 === 0) put(slDN(Math.floor(k / 12) + '-' + pad2(mm) + '-01'), String(Math.floor(k / 12)).slice(2) + '.' + pad2(mm));
      }
    } else if (spanD > 70) {
      var a2 = ymdOf(v.t0), b2 = ymdOf(v.t1);
      var k0 = a2.y * 12 + (a2.m - 1), k1 = b2.y * 12 + (b2.m - 1);
      for (var k2 = k0; k2 <= k1; k2++) {
        var yy2 = Math.floor(k2 / 12), mm2 = (k2 % 12) + 1;
        put(slDN(yy2 + '-' + pad2(mm2) + '-01'), String(yy2).slice(2) + '.' + pad2(mm2));
      }
    } else {
      var step = spanD > 30 ? 14 : 7;
      var d0 = new Date(Math.round(v.t0) * 86400000).getUTCDay();
      var t = Math.round(v.t0) + ((8 - d0) % 7);
      for (; t <= v.t1; t += step) { var q = ymdOf(t); put(t, pad2(q.m) + '.' + pad2(q.d)); }
    }
    return out;
  }

  function spStats(){
    var w = spWeeks(), vals = [];
    w.forEach(function (x) { if (x.value != null) vals.push(x); });
    if (!vals.length) return null;
    var last = vals[vals.length - 1], prev = vals.length > 1 ? vals[vals.length - 2] : null;
    var maxV = -Infinity, minV = Infinity, maxDates = [], minDates = [];
    vals.forEach(function (x) {
      if (x.value > maxV) { maxV = x.value; maxDates = [x.date]; }
      else if (x.value === maxV) maxDates.push(x.date);
      if (x.value < minV) { minV = x.value; minDates = [x.date]; }
      else if (x.value === minV) minDates.push(x.date);
    });
    var streak = 0;
    for (var i = vals.length - 1; i > 0; i--) { if (vals[i].value < vals[i - 1].value) streak++; else break; }
    var exit = null;
    for (var k = 1; k < vals.length; k++) {
      if (vals[k].date.indexOf('2021-11') === 0 && vals[k - 1].value >= 100 && vals[k].value < 100) { exit = { date: vals[k].date, value: vals[k].value, prevDate: vals[k - 1].date, prevValue: vals[k - 1].value }; break; }
    }
    var best = 0, cur = 0, bs = null, bestRange = null;
    vals.forEach(function (x) {
      if (x.value < 100) { cur++; if (cur === 1) bs = x.date; if (cur > best) { best = cur; bestRange = { from: bs, to: x.date }; } }
      else cur = 0;
    });
    return { w: w, vals: vals, last: last, prev: prev, maxV: maxV, maxDates: maxDates, minV: minV, minDates: minDates, streak: streak, exit: exit, belowBest: best, belowRange: bestRange };
  }

  function spRender(){
    var box = $('#seoulSupply'); if (!box || !SP.rone) return;
    var st = spStats(); if (!st) return;
    var last = st.last, prev = st.prev;
    var kb = spKbList();
    var kbLast = kb.length ? kb[kb.length - 1] : null, kbPrev = kb.length > 1 ? kb[kb.length - 2] : null;
    var kbv = kbLast ? kbLast.value : null, ks = spKbLv(kbv);
    var lastTag = prev ? (last.value > prev.value ? '1주↑' : (last.value < prev.value ? st.streak + '주↓' : '보합')) : '';

    var pillR = $('#spPillRone');
    if (pillR) pillR.textContent = 'R-ONE ' + spPct1(last.value) + ' (' + slShort(last.date).replace(/\//g, '.') + (lastTag ? ' · ' + lastTag : '') + ')';
    var pillK = $('#spPillKb');
    if (pillK) {
      pillK.textContent = 'KB ' + spPct1(kbv) + ' (' + ks.label + ')';
      pillK.classList.toggle('warn', ks.key === 'watch' || ks.key === 'near');
    }
    var downMet = (last.value <= 95) && (kbv != null && kbv <= 30);
    var watchMet = (kbv != null && kbv <= 20);
    var buyMet = false;
    if (st.vals.length >= 5 && kb.length >= 5) {
      var r0 = st.vals[st.vals.length - 1].value, r4 = st.vals[st.vals.length - 5].value;
      var k0 = kb[kb.length - 1].value, k4 = kb[kb.length - 5].value;
      buyMet = (r0 <= 95) && (r0 > r4) && (k0 > k4);
    }
    var pillC = $('#spPillCond');
    if (pillC) {
      pillC.textContent = '본격 하락 조건 (R-ONE≤95 & KB≤30): ' + (downMet ? '충족' : '미충족');
      pillC.classList.toggle('met', downMet);
    }
    var curState = downMet ? '본격 하락' : (watchMet ? '관심' : (buyMet ? '매수 시그널' : '중립'));
    var sigMeta = $('#spSigMeta'); if (sigMeta) sigMeta.textContent = '현재: ' + curState;
    function setSig(id, met, metTxt, noTxt) {
      var el = $(id); if (!el) return;
      el.textContent = met ? metTxt : noTxt;
      el.classList.toggle('on', !!met);
    }
    setSig('#spSigDownSt', downMet, '충족', '미충족');
    setSig('#spSigWatchSt', watchMet, '충족', '미충족');
    setSig('#spSigBuySt', buyMet, '충족', '미발생');

    var sub = $('#spSub');
    if (sub) sub.textContent = '한국부동산원 R-ONE 매매수급동향 + KB부동산 매수우위지수 · 서울 주간 · ' + st.w[0].date + '~' + last.date + ' · 100 = 수급 균형';
    var mm = $('#spMarkMeta'); if (mm) mm.textContent = 'R-ONE 실측 · ' + spYMdDot(last.date) + ' 기준';

    /* 핵심 시점 2×2 */
    var el;
    el = $('#spQLow'); if (el) el.innerHTML = spPct1(st.minV) + '<em>지수</em>';
    el = $('#spQLowDesc'); if (el) el.textContent = spYMD(st.minDates[0]) + ' · ' + st.w[0].date.slice(0, 7) + ' 이후 최저';
    el = $('#spQHigh'); if (el) el.innerHTML = spPct1(st.maxV) + '<em>지수</em>';
    el = $('#spQHighDesc');
    if (el) {
      var hd = spYMD(st.maxDates[st.maxDates.length - 1]);
      el.textContent = hd + ' · ' + (st.maxDates.length > 1 ? '같은 고점 ' + spYMD(st.maxDates[0]) : '기간 최고');
    }
    el = $('#spQExit'); if (el) el.innerHTML = st.exit ? (spPct1(st.exit.value) + '<em>지수</em>') : '—';
    el = $('#spQExitDesc'); if (el) el.textContent = st.exit ? (spYMD(st.exit.date) + ' · 최장 ' + st.belowBest + '주 100 미만') : '100 이탈 없음';
    el = $('#spQLatest'); if (el) el.innerHTML = spPct1(last.value) + '<em>지수</em>';
    el = $('#spQLatestDesc');
    if (el) el.innerHTML = spYMD(last.date) + ' · 전주 ' + (prev ? spPct1(prev.value) : '—') + ' → <span class="' + sjDir(last.value - (prev ? prev.value : last.value)) + '">' + (prev ? spSigned1(last.value - prev.value) : '—') + '</span>' + (st.streak > 0 ? ' · ' + st.streak + '주 연속↓' : '');

    requestAnimationFrame(spDraw);

    var foot = $('#spFoot');
    if (foot) {
      var pr = SP.rone || {}, kobj = SP.kb || {};
      var miss = Array.isArray(pr.missingWeeks) ? pr.missingWeeks : [];
      var kbFrom = kobj.source || 'KB부동산 데이터허브 주택가격동향조사 주간 매수우위지수(서울)';
      foot.innerHTML =
        '<div class="sj-src">' + esc(pr.source || '한국부동산원 R-ONE 주간아파트동향 「(주) 매매수급동향」') + ' · ' + esc(pr.rangeStart || (st.w[0] && st.w[0].date) || '') + '~' + esc(last.date) + ' (' + st.w.length + '주)' + '</div>' +
        '<div>KB 매수우위 = ' + esc(kbFrom) + (kbLast ? ' · ' + esc(kbLast.date) + ' 기준 (' + spPct1(kbv) + ')' : '') + '</div>' +
        (pr.verification ? '<div class="sj-verify">' + esc(pr.verification) + '</div>' : '') +
        '<div>' + esc(pr.note || '') + (miss.length ? ' 값이 없는 주차: ' + esc(miss.join(', ')) + '.' : '') + '</div>';
    }
  }

  function spTipFill(i){
    var tip = $('#spTip'); if (!tip) return false;
    var w = spWeeks(), d = w[i]; if (!d) { tip.hidden = true; return false; }
    var kb = spKbList(), kbMap = {}, kbPrev = {};
    kb.forEach(function (x, j) { kbMap[x.date] = x.value; if (j > 0) kbPrev[x.date] = kb[j - 1].value; });
    var h = '<div class="t-h"><b>' + esc(spYMdDot(d.date)) + '</b><span>' + slWd(d.date) + (i === w.length - 1 ? ' · 최신' : '') + '</span></div>';
    if (d.value != null) {
      var pv = null; for (var k = i - 1; k >= 0; k--) { if (w[k].value != null) { pv = w[k].value; break; } }
      h += '<div class="t-r"><i style="background:' + SP_C.line + '"></i><span>R-ONE 서울 매매수급</span><b>' + spPct1(d.value) + '</b></div>';
      if (pv != null) {
        var df = d.value - pv;
        h += '<div class="t-d">전주 ' + spPct1(pv) + ' → <em' + (df < 0 ? ' class="dn"' : '') + '>' + spSigned1(df) + '</em> · ' + spStateOf(d.value) + '</div>';
      } else h += '<div class="t-d">' + spStateOf(d.value) + '</div>';
    } else {
      h += '<div class="t-r"><i style="background:' + SP_C.line + '"></i><span>R-ONE 서울 매매수급</span><b>공표값 없음</b></div>';
    }
    if (kbMap.hasOwnProperty(d.date)) {
      var kv = kbMap[d.date], kp = kbPrev.hasOwnProperty(d.date) ? kbPrev[d.date] : null;
      h += '<div class="t-r t-list"><i style="background:#5B9BF0"></i><span>KB 서울 매수우위</span><b>' + spPct1(kv) + '</b></div>';
      if (kp != null) {
        var kd = kv - kp;
        h += '<div class="t-d">전주 ' + spPct1(kp) + ' → <em' + (kd < 0 ? ' class="dn"' : '') + '>' + spSigned1(kd) + '</em> · ' + spKbLv(kv).label + '</div>';
      } else h += '<div class="t-d">' + spKbLv(kv).label + '</div>';
    } else {
      h += '<div class="t-r t-list"><i style="background:#5B9BF0"></i><span>KB 서울 매수우위</span><b>공표 없음</b></div>';
    }
    tip.innerHTML = h; tip.hidden = false; return true;
  }

  function spDraw(){
    var box = $('#spBox'), svg = $('#spSvg'); if (!box || !svg) return;
    var w = spWeeks(), n = w.length; if (!n) { svg.innerHTML = ''; return; }
    var W = Math.round(box.clientWidth || 0); if (W < 80) return;
    var pd = spPad(W), wide = pd.wide, H = pd.H;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    var v = spView(w);
    var pL = pd.L, pR = W - pd.R, pT = pd.T, pB = H - pd.B, pW = pR - pL, pH = pB - pT;
    var kbArr = spKbList(), kbMap = spKbMap();
    var showR = !!SP.show.rone, showK = !!SP.show.kb && kbArr.length > 0;
    box.classList.toggle('zoomed', v.zoomed);
    box.style.touchAction = v.zoomed ? 'none' : 'pan-y';
    svg.style.touchAction = v.zoomed ? 'none' : 'pan-y';
    svg.setAttribute('aria-label', '서울 아파트 매매수급지수(R-ONE)와 KB 매수우위지수 주간 이중축 그래프 ' + (v.zoomed ? spRangeLabel(v) + ' 확대 보기' : w[0].date + '~' + w[n - 1].date));
    var xv = function (dn) { return pL + (dn - v.t0) / Math.max(1, v.t1 - v.t0) * pW; };
    var yv = function (val) { return pB - (val - SP_LO) / (SP_HI - SP_LO) * pH; };
    var yk = function (val) { return pB - (val - SP_KLO) / (SP_KHI - SP_KLO) * pH; };
    var inView = function (dn) { return dn >= v.t0 && dn <= v.t1; };
    var fsAx = wide ? 12 : 10, fsLab = wide ? 12.5 : 9.6, fsSm = wide ? 11.5 : 8.6;
    var haloW = wide ? 4 : 3;
    var s = '<defs><clipPath id="spClip"><rect x="' + pL + '" y="' + pT + '" width="' + pW + '" height="' + pH + '"/></clipPath></defs>';

    /* 배경(R-ONE 왼쪽 축): 100 위 = 매수 우위(연한 오렌지) / 아래 = 매도 우위(연한 블루) */
    if (showR) {
      var y100b = yv(100);
      s += '<rect x="' + pL + '" y="' + pT + '" width="' + pW + '" height="' + (y100b - pT).toFixed(1) + '" fill="#FDF1E3"/>';
      s += '<rect x="' + pL + '" y="' + y100b.toFixed(1) + '" width="' + pW + '" height="' + (pB - y100b).toFixed(1) + '" fill="#EAF2FB"/>';
      /* 왼쪽 Y축 눈금 (60~120, 10 간격) + 가로 그리드 */
      for (var gv = SP_LO; gv <= SP_HI; gv += 10) {
        var gy = yv(gv);
        if (gv !== 100) s += '<line x1="' + pL + '" y1="' + gy.toFixed(1) + '" x2="' + pR + '" y2="' + gy.toFixed(1) + '" stroke="#E6E0D4" stroke-width="1" opacity="' + (gv === SP_LO ? '1' : '.6') + '"/>';
        s += '<text x="' + (pL - 5) + '" y="' + (gy + (wide ? 4 : 3.3)).toFixed(1) + '" text-anchor="end" font-size="' + fsAx + '" font-weight="' + (gv === 100 ? '900' : '800') + '" fill="' + (gv === 100 ? SP_C.eq : '#8C8371') + '">' + gv + '</text>';
      }
    } else if (showK) {
      for (var kg = SP_KLO; kg <= SP_KHI; kg += 20) {
        var kgy = yk(kg);
        if (kg > SP_KLO) s += '<line x1="' + pL + '" y1="' + kgy.toFixed(1) + '" x2="' + pR + '" y2="' + kgy.toFixed(1) + '" stroke="#E6E0D4" stroke-width="1" opacity=".6"/>';
      }
    }
    /* 세로축 기준선 · 아래축 */
    s += '<line x1="' + pL + '" y1="' + pT + '" x2="' + pL + '" y2="' + pB + '" stroke="#1B365D" stroke-width="1" opacity=".22"/>';
    s += '<line x1="' + pL + '" y1="' + pB + '" x2="' + pR + '" y2="' + pB + '" stroke="#D5CEC0" stroke-width="1"/>';

    /* 오른쪽 Y축: KB 매수우위지수 (0~120, 20 간격) */
    if (showK) {
      for (var kv = SP_KLO; kv <= SP_KHI; kv += 20) {
        var ky = yk(kv);
        s += '<line x1="' + pR + '" y1="' + ky.toFixed(1) + '" x2="' + (pR + 3) + '" y2="' + ky.toFixed(1) + '" stroke="' + SP_C.kb + '" stroke-width="1" opacity=".45"/>';
        s += '<text x="' + (pR + 5) + '" y="' + (ky + (wide ? 4 : 3.3)).toFixed(1) + '" text-anchor="start" font-size="' + fsAx + '" font-weight="800" fill="' + (kv === SP_KLO ? '#8C8371' : SP_C.kbTick) + '">' + kv + '</text>';
      }
      s += '<line x1="' + pR + '" y1="' + pT + '" x2="' + pR + '" y2="' + pB + '" stroke="' + SP_C.kb + '" stroke-width="1" opacity=".28"/>';
    }

    /* 기준선: R-ONE 100 균형(빨강 점선) · 95 경계(진한 점선) */
    if (showR) {
      var y100 = yv(100), y95 = yv(95);
      s += '<line x1="' + pL + '" y1="' + y100.toFixed(1) + '" x2="' + pR + '" y2="' + y100.toFixed(1) + '" stroke="' + SP_C.eq + '" stroke-width="' + (wide ? 1.9 : 1.6) + '" stroke-dasharray="6 4"/>';
      s += '<line x1="' + pL + '" y1="' + y95.toFixed(1) + '" x2="' + pR + '" y2="' + y95.toFixed(1) + '" stroke="' + SP_C.edge + '" stroke-width="' + (wide ? 1.7 : 1.4) + '" stroke-dasharray="3 3" opacity=".85"/>';
      s += '<text x="' + (pL - 5) + '" y="' + (y95 + (wide ? 3.6 : 3)).toFixed(1) + '" text-anchor="end" font-size="' + (fsAx - 0.8) + '" font-weight="900" fill="' + SP_C.edge + '">95</text>';
    }
    /* 기준선: KB 20·30 경계 (연한 파랑 보조 점선) */
    if (showK) {
      [20, 30].forEach(function (kk) {
        var ky2 = yk(kk);
        s += '<line x1="' + pL + '" y1="' + ky2.toFixed(1) + '" x2="' + pR + '" y2="' + ky2.toFixed(1) + '" stroke="' + SP_C.kbEdge + '" stroke-width="' + (kk === 30 ? 1.5 : 1.2) + '" stroke-dasharray="2 4" opacity=".95"/>';
        s += sjHalo(pR - 3, ky2 - 3, 'KB ' + kk, 'end', fsSm, '#3B7BD0', '900', haloW);
      });
    }

    /* 라인 — 보기 구간 밖은 clipPath로 잘라 낸다 */
    var g = '<g clip-path="url(#spClip)">';
    if (showR) {
      var dR = '', stR = false;
      for (var i = 0; i < n; i++) {
        if (w[i].value == null) continue;
        dR += (stR ? ' L' : 'M') + xv(slDN(w[i].date)).toFixed(1) + ' ' + yv(w[i].value).toFixed(1);
        stR = true;
      }
      g += '<path d="' + dR + '" fill="none" stroke="' + SP_C.line + '" stroke-width="' + (wide ? 2.9 : 2.3) + '" stroke-linejoin="round" stroke-linecap="round"/>';
    }
    if (showK) {
      var dK = '', stK = false;
      for (var j = 0; j < n; j++) {
        if (!kbMap.hasOwnProperty(w[j].date)) continue;
        dK += (stK ? ' L' : 'M') + xv(slDN(w[j].date)).toFixed(1) + ' ' + yk(kbMap[w[j].date]).toFixed(1);
        stK = true;
      }
      g += '<path d="' + dK + '" fill="none" stroke="' + SP_C.kb + '" stroke-width="' + (wide ? 2.6 : 2.0) + '" stroke-linejoin="round" stroke-linecap="round" opacity=".95"/>';
    }

    /* R-ONE 핵심 인덱스: 2021-11 100 이탈 · 저점 · 고점 · 최신 */
    var rlow = -1, rhigh = -1, rexit = -1, rlast = -1, rmin = Infinity, rmax = -Infinity, prevV = null;
    for (var i2 = 0; i2 < n; i2++) {
      if (w[i2].value == null) continue;
      if (w[i2].value < rmin) { rmin = w[i2].value; rlow = i2; }
      if (w[i2].value >= rmax) { rmax = w[i2].value; rhigh = i2; }
      if (rexit < 0 && w[i2].date.indexOf('2021-11') === 0 && prevV != null && prevV >= 100 && w[i2].value < 100) rexit = i2;
      rlast = i2;
      prevV = w[i2].value;
    }
    /* KB 핵심 인덱스: 저점 · 최신 */
    var klow = -1, klast = kbArr.length ? kbArr.length - 1 : -1, kminv = Infinity;
    for (var k3 = 0; k3 < kbArr.length; k3++) { if (kbArr[k3].value < kminv) { kminv = kbArr[k3].value; klow = k3; } }

    function dot(x, y, r, fill, stroke, sw) {
      return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + sw + '"/>';
    }
    if (showR) {
      if (rexit >= 0 && inView(slDN(w[rexit].date))) g += dot(xv(slDN(w[rexit].date)), yv(w[rexit].value), wide ? 3.6 : 3.2, '#FFFDF8', SP_C.eq, 1.8);
      if (rlow >= 0 && inView(slDN(w[rlow].date))) g += dot(xv(slDN(w[rlow].date)), yv(w[rlow].value), wide ? 4.2 : 3.5, '#FFFDF8', SP_C.line, 2);
      if (rhigh >= 0 && inView(slDN(w[rhigh].date))) g += dot(xv(slDN(w[rhigh].date)), yv(w[rhigh].value), wide ? 4.2 : 3.5, '#FFFDF8', SP_C.eq, 2);
      if (rlast >= 0 && inView(slDN(w[rlast].date))) g += dot(xv(slDN(w[rlast].date)), yv(w[rlast].value), wide ? 5.4 : 4.6, SP_C.eq, '#FFFDF8', 2);
    }
    if (showK) {
      if (klow >= 0 && inView(slDN(kbArr[klow].date))) g += dot(xv(slDN(kbArr[klow].date)), yk(kbArr[klow].value), wide ? 4.2 : 3.5, '#FFFDF8', SP_C.kb, 2);
      if (klast >= 0 && inView(slDN(kbArr[klast].date))) g += dot(xv(slDN(kbArr[klast].date)), yk(kbArr[klast].value), wide ? 5.2 : 4.4, SP_C.kb, '#FFFDF8', 2);
    }

    /* 터치·호버: 세로 기준선 + 점 강조 */
    if (SP.hover >= 0 && SP.hover < n && inView(slDN(w[SP.hover].date))) {
      var hi2 = SP.hover, hx2 = xv(slDN(w[hi2].date));
      g += '<line x1="' + hx2.toFixed(1) + '" y1="' + pT + '" x2="' + hx2.toFixed(1) + '" y2="' + pB + '" stroke="#1B365D" stroke-width="1.1" stroke-dasharray="3 3" opacity=".5"/>';
      if (showR && w[hi2].value != null) g += dot(hx2, yv(w[hi2].value), wide ? 5.8 : 4.8, '#1B365D', '#FFFDF8', 2);
      if (showK && kbMap.hasOwnProperty(w[hi2].date)) g += dot(hx2, yk(kbMap[w[hi2].date]), wide ? 5.6 : 4.6, SP_C.kb, '#FFFDF8', 2);
    }
    g += '</g>';
    s += g;

    /* X축 날짜 눈금 (확대 구간에 맞춰 자동 전환) */
    s += spXTicks(v, pL, pR, fsAx, wide, H, pB);

    /* 라벨 — 그래프 밖으로 넘치지 않게 앵커를 뒤집어 배치 */
    function lab(x, yy, txt, anchor, color, fs) {
      var tw = spEstW(txt, fs), ax = x, an = anchor;
      if (an === 'start') {
        if (ax + tw > pR - 2) { an = 'end'; ax = Math.min(pR - 2, ax); if (ax - tw < pL + 2) ax = pL + 2 + tw; }
      } else {
        if (ax - tw < pL + 2) { an = 'start'; ax = Math.max(pL + 2, ax); if (ax + tw > pR - 2) ax = pR - 2 - tw; }
      }
      return sjHalo(ax, yy, txt, an, fs, color, '900', haloW);
    }
    /* 최신값 태그 — 오른쪽 가장자리 점 옆에 바탕색 캡슐로 얹어 선과 겹쳐도 읽히게 */
    function tag(xr, ym, txt, color, fs) {
      var tw = spEstW(txt, fs) + 9, th = fs + 5.5;
      var x0 = Math.max(pL + 2, xr - tw);
      return '<rect x="' + x0.toFixed(1) + '" y="' + (ym - th / 2).toFixed(1) + '" width="' + tw.toFixed(1) + '" height="' + th.toFixed(1) + '" rx="4" fill="#FFFDF8" fill-opacity=".92" stroke="' + color + '" stroke-opacity=".5" stroke-width="1"/>' +
        '<text x="' + (x0 + tw - 4.5).toFixed(1) + '" y="' + (ym + fs * 0.36).toFixed(1) + '" text-anchor="end" font-size="' + fs + '" font-weight="900" fill="' + color + '">' + esc(txt) + '</text>';
    }
    if (showR) {
      if (rexit >= 0 && inView(slDN(w[rexit].date))) s += lab(xv(slDN(w[rexit].date)) + 6, y100 - (wide ? 8 : 7), '2021.11 100 이탈', 'start', SP_C.eq, fsLab);
      if (rhigh >= 0 && inView(slDN(w[rhigh].date))) s += lab(xv(slDN(w[rhigh].date)) - 4, yv(w[rhigh].value) - (wide ? 9 : 8), '고점 ' + spPct1(w[rhigh].value) + ' (' + spYMD(w[rhigh].date) + ')', 'end', SP_C.eq, fsLab);
      if (rlow >= 0 && inView(slDN(w[rlow].date))) s += lab(xv(slDN(w[rlow].date)) + 7, pB - (wide ? 4 : 2.5), 'R-ONE 저점 ' + spPct1(w[rlow].value) + ' (' + spYMD(w[rlow].date) + ')', 'start', SP_C.line, fsLab);
      if (rlast >= 0 && inView(slDN(w[rlast].date))) s += tag(pR - 8, yv(w[rlast].value), 'R-ONE ' + spPct1(w[rlast].value), SP_C.line, fsSm);
    }
    if (showK) {
      if (klow >= 0 && inView(slDN(kbArr[klow].date))) s += lab(xv(slDN(kbArr[klow].date)) + 6, yk(kbArr[klow].value) - 6, 'KB 저점 ' + spPct1(kbArr[klow].value) + ' (' + spYMD(kbArr[klow].date) + ')', 'start', '#1A5FC4', fsLab);
      if (klast >= 0 && inView(slDN(kbArr[klast].date))) s += tag(pR - 8, yk(kbArr[klast].value), 'KB ' + spPct1(kbArr[klast].value), '#1A5FC4', fsSm);
    }
    svg.innerHTML = s;

    /* 확대 상태 표시 · 버튼 상태 */
    var zi = $('#spZInfo');
    if (zi) {
      if (v.zoomed) { zi.textContent = spRangeLabel(v) + ' · ×' + v.zoom.toFixed(1); zi.classList.add('zoom'); }
      else { zi.textContent = '전체 ' + n + '주'; zi.classList.remove('zoom'); }
    }
    var bIn = $('#spZoomIn'), bOut = $('#spZoomOut'), bRst = $('#spZoomReset');
    if (bIn) bIn.disabled = (v.t1 - v.t0) <= spMinSpan(w) * 1.01;
    if (bOut) bOut.disabled = !v.zoomed;
    if (bRst) bRst.classList.toggle('on', !v.zoomed);
    var bR = document.querySelector('#spCtrl [data-sp-eye="rone"]'), bK = document.querySelector('#spCtrl [data-sp-eye="kb"]');
    if (bR) { bR.classList.toggle('on', !!SP.show.rone); bR.setAttribute('aria-pressed', SP.show.rone ? 'true' : 'false'); }
    if (bK) { bK.classList.toggle('on', !!SP.show.kb); bK.setAttribute('aria-pressed', SP.show.kb ? 'true' : 'false'); }

    var note = $('#spNote');
    if (note) {
      var miss = [];
      w.forEach(function (x) { if (x.value == null) miss.push(slShortD(x.date)); });
      note.innerHTML = '<b style="color:#1B365D">딥네이비 실선 = R-ONE 서울 매매수급지수(좌축)</b> · <b style="color:#1D6FD6">파랑 실선 = KB 서울 매수우위지수(우축)</b> · <b style="color:#C62828">빨간 점선 = R-ONE 100 균형</b>(위 오렌지 = 매수 우위 / 아래 블루 = 매도 우위) · <b style="color:#1B365D">진한 점선 = R-ONE 95 경계</b> · <b style="color:#3B7BD0">연한 점선 = KB 20·30 경계</b> · KB 매수우위는 R-ONE보다 통상 약 1개월 선행합니다(2022년 저점: KB 22.11.28 → R-ONE 22.12.26). · 두 손가락 핀치로 확대·축소, 확대 후 한 손가락 좌우 드래그로 이동, 라인을 누르거나 마우스를 올리면 날짜·지수(R-ONE·KB)를 보여 줍니다.' +
        (miss.length ? ' · R-ONE 공표값이 없는 주차(' + miss.join(', ') + ')는 건너뛰고 이어 그렸습니다.' : '');
    }
    if (SP.hover >= 0 && SP.hover < n && inView(slDN(w[SP.hover].date))) {
      if (spTipFill(SP.hover)) {
        var tip = $('#spTip'), rect = svg.getBoundingClientRect();
        var rw = rect.width || W, px = (xv(slDN(w[SP.hover].date)) / W) * rw, tw = tip.offsetWidth || 150;
        var left = (px + 12 + tw > rw - 2) ? Math.max(2, px - 12 - tw) : px + 12;
        tip.style.left = Math.round(left) + 'px'; tip.style.top = '2px';
      }
    } else { var tip0 = $('#spTip'); if (tip0) tip0.hidden = true; }
  }

  (function spBindChart(){
    var box = $('#spBox'); if (!box) return;
    function geom(){
      var w = spWeeks(), n = w.length; if (!n) return null;
      var S = $('#spSvg'); if (!S) return null;
      var rect = S.getBoundingClientRect(); if (!rect.width) return null;
      var W = Math.round(box.clientWidth || 0); if (!W) return null;
      var pd = spPad(W);
      return { w: w, n: n, rect: rect, W: W, pL: pd.L, pR: W - pd.R };
    }
    function fracAt(clientX){
      var g = geom(); if (!g) return 0.5;
      var x = (clientX - g.rect.left) / g.rect.width * g.W;
      return Math.max(0, Math.min(1, (x - g.pL) / Math.max(1, g.pR - g.pL)));
    }
    function idxAt(clientX){
      var g = geom(); if (!g) return -1;
      var x = (clientX - g.rect.left) / g.rect.width * g.W;
      if (x < g.pL - 8 || x > g.pR + 8) return -1;
      var v = spView(g.w);
      var t = v.t0 + (Math.max(g.pL, Math.min(g.pR, x)) - g.pL) / Math.max(1, g.pR - g.pL) * (v.t1 - v.t0);
      var lo = 0, hi = g.n - 1;
      while (hi - lo > 1) { var m = (lo + hi) >> 1; if (slDN(g.w[m].date) <= t) lo = m; else hi = m; }
      return Math.abs(slDN(g.w[lo].date) - t) <= Math.abs(slDN(g.w[hi].date) - t) ? lo : hi;
    }
    function setHover(i, toggle){
      if (toggle && SP.hover === i) i = -1;
      if (SP.hover === i) return;
      SP.hover = i; spDraw();
    }

    /* PC 마우스: 호버·클릭 */
    var mDown = null;
    box.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch') return;
      mDown = { x: e.clientX, y: e.clientY };
      if (e.pointerType === 'mouse') { var i = idxAt(e.clientX); if (i >= 0) setHover(i, false); }
    });
    box.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      var i = idxAt(e.clientX);
      if (i >= 0) { if (i !== SP.hover) setHover(i, false); }
      else if (SP.hover >= 0) setHover(-1, false);
    });
    box.addEventListener('pointerup', function (e) {
      if (e.pointerType === 'touch') return;
      var was = mDown; mDown = null;
      if (!was || e.pointerType === 'mouse') return;
      if (Math.abs(e.clientX - was.x) + Math.abs(e.clientY - was.y) < 12) {
        var i = idxAt(e.clientX);
        if (i >= 0) setHover(i, true); else if (SP.hover >= 0) setHover(-1, false);
      }
    });
    box.addEventListener('pointercancel', function () { mDown = null; });
    box.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && SP.hover >= 0) { SP.hover = -1; spDraw(); } });

    /* 모바일: 두 손가락 핀치 줌 · 확대 후 한 손가락 좌우 패닝 · 한 손가락 탭 = 툴팁 · 더블탭 = 확대/리셋 */
    var pinch = null, pan = null, tap = null, lastTapT = 0, lastTapX = 0, lastTapY = 0;
    box.addEventListener('touchstart', function (e) {
      if (e.touches.length === 2) {
        if (e.cancelable) e.preventDefault();
        var g = geom(); if (!g) return;
        var v = spView(g.w);
        var a = e.touches[0], b = e.touches[1];
        var midX = (a.clientX + b.clientX) / 2;
        pinch = {
          d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
          t0: v.t0, t1: v.t1, frac: fracAt(midX)
        };
        pan = null; tap = null;
      } else if (e.touches.length === 1) {
        var t = e.touches[0];
        tap = { x: t.clientX, y: t.clientY, moved: false };
        var g2 = geom(), v2 = g2 ? spView(g2.w) : null;
        if (v2 && v2.zoomed) pan = { x: t.clientX, t0: v2.t0, t1: v2.t1, moved: false };
        else pan = null;
      }
    }, { passive: false });
    box.addEventListener('touchmove', function (e) {
      if (e.touches.length === 2 && pinch) {
        if (e.cancelable) e.preventDefault();
        var w = spWeeks(); if (!w.length) return;
        var a = e.touches[0], b = e.touches[1];
        var d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;
        var baseSpan = pinch.t1 - pinch.t0;
        var span = baseSpan * (pinch.d / d);
        var c = pinch.t0 + pinch.frac * baseSpan;
        var n0 = c - pinch.frac * span, n1 = n0 + span;
        spSetWindow(w, n0, n1);
        SP.hover = -1;
        spDraw();
      } else if (e.touches.length === 1 && pan) {
        var t = e.touches[0];
        var dx = t.clientX - pan.x;
        if (Math.abs(dx) > 5) pan.moved = true;
        if (pan.moved) {
          if (e.cancelable) e.preventDefault();
          if (tap) tap.moved = true;
          var g = geom(); if (!g) return;
          var pw = Math.max(1, g.pR - g.pL);
          var shift = -(dx / pw) * (pan.t1 - pan.t0);
          spSetWindow(spWeeks(), pan.t0 + shift, pan.t1 + shift);
          SP.hover = -1;
          spDraw();
        }
      } else if (e.touches.length === 1 && tap) {
        var t2 = e.touches[0];
        if (Math.abs(t2.clientX - tap.x) + Math.abs(t2.clientY - tap.y) > 10) tap.moved = true;
      }
    }, { passive: false });
    box.addEventListener('touchend', function (e) {
      if (e.touches.length < 2) pinch = null;
      if (e.touches.length === 0) {
        var wasPan = !!(pan && pan.moved), tt = tap;
        pan = null; tap = null;
        if (tt && !tt.moved && !wasPan) {
          var now = Date.now();
          if (now - lastTapT < 300 && Math.abs(tt.x - lastTapX) < 30 && Math.abs(tt.y - lastTapY) < 30) {
            lastTapT = 0;
            var g = geom();
            if (g) { if (spView(g.w).zoomed) spResetZoom(); else spZoomAt(fracAt(tt.x), 2.5); }
            return;
          }
          lastTapT = now; lastTapX = tt.x; lastTapY = tt.y;
          var i = idxAt(tt.x);
          if (i >= 0) setHover(i, true); else if (SP.hover >= 0) setHover(-1, false);
        }
      }
    });
    box.addEventListener('touchcancel', function () { pinch = null; pan = null; tap = null; });

    /* PC 휠 줌 */
    box.addEventListener('wheel', function (e) {
      if (!SP.loaded) return;
      e.preventDefault();
      spZoomAt(fracAt(e.clientX), e.deltaY < 0 ? 1.3 : 1 / 1.3);
    }, { passive: false });

    /* 상단 버튼: − ＋ 전체 · R-ONE/KB 표시 토글 */
    var bIn = $('#spZoomIn'), bOut = $('#spZoomOut'), bRst = $('#spZoomReset');
    if (bIn) bIn.addEventListener('click', function () { spZoomAt(0.5, 1.7); });
    if (bOut) bOut.addEventListener('click', function () { spZoomAt(0.5, 1 / 1.7); });
    if (bRst) bRst.addEventListener('click', function () { spResetZoom(); });
    var togs = document.querySelectorAll('#spCtrl [data-sp-eye]');
    for (var ti = 0; ti < togs.length; ti++) {
      (function (b) {
        b.addEventListener('click', function () {
          var k = b.getAttribute('data-sp-eye'), other = (k === 'rone') ? 'kb' : 'rone';
          var next = !SP.show[k];
          if (!next && !SP.show[other]) return;   /* 둘 다 끄지는 않는다 */
          SP.show[k] = next;
          spDraw();
        });
      })(togs[ti]);
    }

    if (typeof ResizeObserver !== 'undefined') {
      var lastW = 0, raf = 0;
      new ResizeObserver(function () {
        var ww = Math.round(box.clientWidth || 0);
        if (!ww || ww === lastW) return;
        lastW = ww;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () { if (SP.loaded) spDraw(); });
      }).observe(box);
    }
  })();

  function spFetchJson(url){
    return fetch(url + (url.indexOf('?') < 0 ? '?t=' : '&t=') + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); });
  }
  function spEnsure(){
    if (SP.loading) return;
    if (SP.loaded && SP.at && Date.now() - SP.at < 5 * 60000) { spRender(); return; }
    SP.loading = true;
    /* 독립 공개판: 공개 auction 판 rone_supply_index.json 은 스키마가 series 라 spValidRone(weeks) 에서 걸러진다 → 곧바로 이 저장소 사본(data/ · weeks 스키마)으로 내려간다 */
    function spFetchAny(urls, ok) {
      var i = 0;
      function next() {
        if (i >= urls.length) return Promise.resolve(null);
        var u = urls[i++];
        return spFetchJson(u).then(function (j) { if (!ok(j)) throw new Error('invalid'); return j; }).catch(next);
      }
      return next();
    }
    var pR = spFetchAny(SP_RONE_URLS, spValidRone);
    var pK = spFetchAny(SP_KB_URLS, spValidKb);
    Promise.all([pR, pK]).then(function (res) {
      SP.loading = false; SP.at = Date.now();
      if (res[0]) SP.rone = res[0];
      if (res[1]) SP.kb = res[1];
      if (SP.rone) { SP.loaded = true; spRender(); }
      else {
        var t = $('#spSub');
        if (t) t.textContent = '매매수급지수 데이터를 불러오지 못했어요. 잠시 후 새로고침해 주세요.';
      }
    });
  }
  spEnsure();

  /* 🏢 수도권 아파트 경매 진행 건수 (2026-12-14 사용자 요청) — data.json 의 aptAuction(AUCT)
     값을 '관심 아파트' 맨 상단 카드에 찍는다. 카드는 <a> 라서 누르면 AUCT 아파트 목록이 새 탭으로 열린다. */
  function aptNum(n) {
    var v = Number(n);
    if (!isFinite(v)) return '—';
    return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function aptRenderAuction() {
    var box = $('#aptAuction'), mini = $('#apmText');
    if (!box && !mini) return;
    var a = (data && (data.aptAuction || (data.homeApt && data.homeApt.auctionSummary))) || {};
    var hasSeoul = a.seoul != null, hasGg = a.gyeonggi != null, hasIc = a.incheon != null;
    var total = (a.total != null) ? Number(a.total) : ((Number(a.seoul) || 0) + (Number(a.gyeonggi) || 0) + (Number(a.incheon) || 0));
    var has = hasSeoul || hasGg || hasIc || a.total != null;
    var tot = $('#apaTotal'), sido = $('#apaSido'), asof = $('#apaAsOf');
    if (tot) tot.textContent = has ? aptNum(total) + '건' : '—';
    if (sido) {
      sido.style.display = '';
      var koDate = '';
      if (a.updatedAt) {
        var dp = String(a.updatedAt).split('-');
        if (dp.length === 3) koDate = dp[0] + '년 ' + (+dp[1]) + '월 ' + (+dp[2]) + '일 기준';
      }
      sido.innerHTML = has
        ? (koDate ? '<span style="font-size:13px;font-weight:700;color:#5A5343">' + esc(koDate) + '</span>' : 'AUCT 기준')
        : 'AUCT 기준 · 다음 갱신 때 채워집니다';
    }
    if (asof) asof.textContent = (has && a.updatedAt) ? (String(a.updatedAt).slice(5).replace('-', '.') + ' AUCT ›') : 'AUCT ›';
    if (mini) {
      mini.textContent = has
        ? ('수도권 아파트 경매 ' + aptNum(total) + '건 (서울 ' + aptNum(a.seoul || 0) + '·경기 ' + aptNum(a.gyeonggi || 0) + '·인천 ' + aptNum(a.incheon || 0) + ')')
        : '수도권 아파트 경매 통계';
    }
    if (box) box.classList.toggle('empty', !has);
    var strip = $('#apaDailyStrip');
    if (strip) {
      var ds = (a.dailySamples || []).slice().filter(function (x) { return x && x.date; });
      ds.sort(function (p, q) { return String(p.date) < String(q.date) ? -1 : (String(p.date) > String(q.date) ? 1 : 0); });
      var curD = ds.length ? ds[ds.length - 1] : null;
      var prevD = ds.length >= 2 ? ds[ds.length - 2] : null;
      var sVal = curD && curD.seoul != null ? +curD.seoul : (hasSeoul ? +a.seoul : null);
      var gVal = curD && curD.gyeonggi != null ? +curD.gyeonggi : (hasGg ? +a.gyeonggi : null);
      var iVal = curD && curD.incheon != null ? +curD.incheon : (hasIc ? +a.incheon : null);
      var tVal = curD && curD.total != null ? +curD.total : (has ? total : null);
      if (has && (sVal != null || gVal != null || iVal != null)) {
        function dsCell(val, prevVal) {
          var vStr = val != null ? aptNum(val) : '—';
          var d = (val != null && prevVal != null) ? (val - prevVal) : null;
          var cls = d == null ? 'na' : (d > 0 ? 'up' : (d < 0 ? 'dn' : 'eq'));
          var dStr = d == null ? '—' : (d > 0 ? '▲' + aptNum(d) : (d < 0 ? '▼' + aptNum(Math.abs(d)) : '0'));
          return '<div class="apa-ds-td"><b>' + vStr + '</b><span class="dd ' + cls + '">' + dStr + '</span></div>';
        }
        strip.innerHTML = '<div class="apa-ds-grid">' +
          '<div class="apa-ds-th">서울</div><div class="apa-ds-th">경기</div><div class="apa-ds-th">인천</div><div class="apa-ds-th">합계</div>' +
          dsCell(sVal, prevD && prevD.seoul != null ? +prevD.seoul : null) +
          dsCell(gVal, prevD && prevD.gyeonggi != null ? +prevD.gyeonggi : null) +
          dsCell(iVal, prevD && prevD.incheon != null ? +prevD.incheon : null) +
          dsCell(tVal, prevD && prevD.total != null ? +prevD.total : null) +
          '</div>';
        strip.hidden = false;
      } else {
        strip.hidden = true;
      }
    }
  }


  /* ══════════════════════════════════════════════════════════════════════════
     📡 경매 데이터 원격 소스 (2026-12-14 사용자 요청 #40658)
     `jongringer/auction` 저장소의 `data/auction_data.json`(aptAuction 객체)을 우선 쓰고,
     실패하면 이 기기에 마지막으로 받아 둔 사본 → data.json 순으로 내려간다.
     ══════════════════════════════════════════════════════════════════════════ */
  var AUC_URLS = ['https://jongringer.github.io/auction/data/auction_data.json', 'data/auction_data.json'];
  var AUC_KEY = 'graph_auction_remote.v1';
  var AUCL = { loading: false, at: 0, src: '' };

  function aptAuctionApply(obj, src) {
    var a = (obj && obj.aptAuction) || obj;
    if (!a || typeof a !== 'object') return false;
    if (a.total == null && !(a.history && a.history.counts)) return false;
    if (!data) return false;
    /* 이미 더 새로운 값(예: 06:05 루틴이 오늘 data.json에 쓴 값)이 있으면 낡은 원격분으로 되돌리지 않는다 */
    var cur = data.aptAuction;
    if (src !== 'force' && cur && cur.updatedAt && a.updatedAt && String(a.updatedAt) < String(cur.updatedAt)) return false;
    data.aptAuction = a;
    AUCL.src = src || 'remote';
    AUCL.at = Date.now();
    try { localStorage.setItem(AUC_KEY, JSON.stringify({ at: AUCL.at, data: a })); } catch (e) {}
    aptRenderAuction();
    if ($('#aptChartCard')) apcRender();
    var t = $('#apcTbl');
    if (t && t.classList.contains('open')) apcTblRender();
    var d = $('#apcDailySheet');
    if (d && d.classList.contains('open')) apcDailyRender();
    return true;
  }
  function aptAuctionCache() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(AUC_KEY) || 'null'); } catch (e) { raw = null; }
    if (raw && raw.data) aptAuctionApply(raw.data, 'saved');
  }
  function aptAuctionFetch(force) {
    if (AUCL.loading) return;
    if (!force && AUCL.at && Date.now() - AUCL.at < 5 * 60000) return;   // 5분 안에 받았으면 그대로
    AUCL.loading = true;
    var ai = 0;
    function aucNext() {
      if (ai >= AUC_URLS.length) { AUCL.loading = false; return; }   // 실패하면 지금 값을 그대로 둔다
      var u = AUC_URLS[ai++];
      withTimeout(fetch(u + '?t=' + Date.now(), { cache: 'no-store' }), 8000)
        .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
        .then(function (j) { AUCL.loading = false; if (aptAuctionApply(j, 'auction') === false) aucNext(); })
        .catch(function () { aucNext(); });
    }
    aucNext();
  }

  /* ══════════════════════════════════════════════════════════════════════════
     📈 경매 진행건수 · 기준금리 · 예상대출금리 추이 차트 (2026-12-14, v244)
     값은 data.aptAuction 에서만 온다(auction 저장소 값이 오면 그걸로 대체된다):
       history { from, to, counts[], baseRates[], loanRates[] }  → 2006~2026.12 월별
       weeklyHistory [{ date, label, total, baseRate, loanRate }] → 마지막 달 평균(선의 끝점)
     weeklyHistory 가 늘면 끝점이 그 값으로 움직인다. 손가락으로 짚으면 그 달 수치를 보여 준다.
     ════════════════════════════════════════════ */
  var APC = { mode: 'wide', idx: -1, pts: null, base: null, geo: null };

  function apcMonthOf(i, fy, fm) {
    var m0 = (fm - 1) + i;
    return { y: fy + Math.floor(m0 / 12), m: (m0 % 12) + 1 };
  }
  function apcMiFromDate(dt, fy, fm) {
    var d = new Date(String(dt) + (String(dt).length <= 10 ? 'T12:00:00' : ''));
    if (isNaN(d)) return null;
    return (d.getFullYear() - fy) * 12 + (d.getMonth() + 1 - fm) + (d.getDate() - 1) / 30.44;
  }
  function apcBuild() {
    var a = (data && (data.aptAuction || (data.homeApt && data.homeApt.auctionSummary))) || {};
    var h = a.history || {};
    var f = String(h.from || '2002-01').split('-');
    var fy = +f[0] || 2002, fm = +f[1] || 1;
    var cs = h.counts || [], bs = h.baseRates || [], ls = h.loanRates || [];
    if (!cs.length) return null;
    var pts = [], i, ym;
    for (i = 0; i < cs.length; i++) {
      ym = apcMonthOf(i, fy, fm);
      pts.push({ mi: i, y: ym.y, m: ym.m, count: +cs[i], base: bs[i] != null ? +bs[i] : null, loan: ls[i] != null ? +ls[i] : null, wk: false });
    }
    var last = pts[pts.length - 1];
    var wk = (a.weeklyHistory || []).slice();
    if (!wk.length && a.total != null) {
      wk = [{ date: a.updatedAt || '', label: '주간', total: a.total, baseRate: a.baseRate, loanRate: a.loanRate }];
    }
    wk.sort(function (p, q) { return String(p.date) < String(q.date) ? -1 : 1; });
    wk.forEach(function (w) {
      var mi = apcMiFromDate((w.date || '') + 'T12:00:00', fy, fm);
      var b = w.baseRate != null ? +w.baseRate : (a.baseRate != null ? +a.baseRate : last.base);
      var l = w.loanRate != null ? +w.loanRate : (a.loanRate != null ? +a.loanRate : (b != null ? b + 1.55 : last.loan));
      /* 마지막 달(2026.12) 안의 주간 값은 새 점을 만들지 않고 그 달 평균점을 최신 값으로 바꾼다
         — 월별 표라서 점은 달마다 하나고, 끝점만 데이터에 따라 움직인다. */
      /* 독립 공개판(2026-12-31): 월별 표라서 점은 달마다 하나 — 마지막 달(2026.12) 안의 일별 값은
         새 달 점(2027.01)을 만들거나 월 평균점을 덮어쓰지 않고 '최신 일별값'으로만 기억한다.
         (v453 원문은 12/31 값이 2027.01 점으로 넘어가 KPI 가 '경매건수 평균 · 2027.01 1,837건' 으로 보였다 → 월평균 1,731건으로 바로잡음) */
      if (mi == null || mi < last.mi + 1) {
        last.base = b; last.loan = l;
        last.lastVal = +w.total; last.label = w.label || ''; last.wkDate = w.date;
        return;
      }
      var ym2 = apcMonthOf(Math.round(mi), fy, fm);
      pts.push({ mi: mi, y: ym2.y, m: ym2.m, count: +w.total, base: b, loan: l, wk: true, date: w.date, label: w.label });
    });
    /* 당월 누적 평균 — 마지막 달 dailySamples 의 평균을 그 달 점으로 쓴다(표와 1:1 일치) */
    var toKey = String(h.to || (last.y + '-' + pad(last.m))).slice(0, 7);
    var monthLast = null;
    pts.forEach(function (p) { if (!p.wk && (p.y + '-' + pad(p.m)) === toKey) monthLast = p; });
    var dsum = 0, dn = 0;
    (a.dailySamples || []).forEach(function (sm) {
      if (!sm || sm.total == null) return;
      if (String(sm.date).slice(0, 7) !== toKey) return;
      dsum += +sm.total; dn++;
    });
    if (monthLast && dn) monthLast.count = Math.round(dsum / dn);
    /* 2006~현재 전체 월 평균 — 차트에 가로 점선으로 깐다 */
    var mo = pts.filter(function (p) { return !p.wk; });
    var sumAll = 0;
    mo.forEach(function (p) { sumAll += p.count; });
    var avgAll = mo.length ? Math.round(sumAll / mo.length) : null;
    return { pts: pts, a: a, fy: fy, fm: fm, avgAll: avgAll, days: dn };
  }

  function apcKpis(a, pts, avgAll) {
    var box = $('#apcKpis');
    if (!box) return;
    var last = pts && pts.length ? pts[pts.length - 1] : null;
    var prev = null;
    if (pts) {
      for (var i = pts.length - 2; i >= 0; i--) { if (pts[i].wk) { prev = pts[i]; break; } }
    }
    var tot = (a && a.total != null) ? +a.total : (last ? last.count : null);
    var base = (a && a.baseRate != null) ? +a.baseRate : (last ? last.base : null);
    var loan = (a && a.loanRate != null) ? +a.loanRate : (last ? last.loan : null);
    var mLabel = last ? (last.y + '.' + pad(last.m)) : '';
    var diff = (last && avgAll != null) ? last.count - avgAll : null;
    var monthAvg = last ? last.count : tot;
    function cnt(n) { return n == null ? '—' : aptNum(n) + '<em>건</em>'; }
    function rate(n) { return n == null ? '—' : (Math.round(n * 100) / 100).toFixed(2) + '<em>%</em>'; }
    box.innerHTML =
      '<div class="apc-kpi main"><span>경매건수 월평균' + (mLabel ? ' · ' + esc(mLabel) : '') + '</span><b>' + cnt(monthAvg) + '</b></div>' +
      '<div class="apc-kpi c-wk"><span>장기 평균(2006~)</span><b>' +
        (avgAll != null ? aptNum(avgAll) + '건' : '—') +
        (diff != null && diff !== 0 ? ' <i class="' + (diff > 0 ? 'up' : 'down') + '">' + (diff > 0 ? '▲' : '▼') + aptNum(Math.abs(diff)) + '</i>' : '') +
      '</b></div>' +
      '<div class="apc-kpi c-loan"><span>예상대출금리</span><b>' + rate(loan) + '</b></div>' +
      '<div class="apc-kpi c-base"><span>기준금리</span><b>' + rate(base) + '</b></div>';
  }

  /* 이벤트 · 국면 · 진입/청산 표식 (첨부 그림의 흐름) */
  var APC_EVENTS = [
    { y: 2006, m: 5,  t: '버블세븐' },
    { y: 2008, m: 11, t: 'LTV·DTI 완화' },
    { y: 2014, m: 8,  t: 'LTV 활성화' },
    { y: 2020, m: 3,  t: '코로나' },
    { y: 2020, m: 8,  t: '0.5%' },
    { y: 2023, m: 1,  t: '고금리' },
    { y: 2024, m: 5,  t: 'DSR' }
  ];
  var APC_PHASES = [
    { y0: 2006, m0: 1, y1: 2008, m1: 10, t: '하락기', c: '#7E9CC0' },
    { y0: 2008, m0: 10, y1: 2012, m1: 9, t: '상승기', c: '#D9736B' },
    { y0: 2012, m0: 9, y1: 2015, m1: 6, t: '회복기', c: '#E39BB0' },
    { y0: 2015, m0: 6, y1: 2019, m1: 10, t: '침체기', c: '#6FA3A3' },
    { y0: 2019, m0: 10, y1: 2026, m1: 12, t: '약상승/반등', c: '#E8A08A' }
  ];
  var APC_STARS = [];

  function apcRender() {
    var canvas = $('#apcCanvas');
    if (!canvas) return;
    var built = apcBuild();
    if (!built) {
      canvas.innerHTML = '<p class="apc-empty">경매 추이 데이터가 아직 없어요.<br><span>다음 갱신 때 채워집니다.</span></p>';
      apcKpis({}, []);
      return;
    }
    var pts = built.pts, a = built.a, fy = built.fy, fm = built.fm;
    APC.pts = pts; APC.base = { fy: fy, fm: fm }; APC.avg = built.avgAll;
    apcKpis(a, pts, built.avgAll);

    var wide = APC.mode === 'wide';
    var W = wide ? 780 : 430, H = 300;
    var padL = 30, padR = 26, padT = 40, padB = 54;
    var pw = W - padL - padR, ph = H - padT - padB;
    var miMax = pts[pts.length - 1].mi || 1;
    var yMax = 3000, rMax = 9;
    function X(mi) { return padL + (mi / miMax) * pw; }
    function Y(v) { return padT + ph - (Math.max(0, Math.min(v, yMax)) / yMax) * ph; }
    function R(v) { return padT + ph - (Math.max(0, Math.min(v, rMax)) / rMax) * ph; }
    function miOf(y, m) { return (y - fy) * 12 + (m - fm); }
    function n0(v) { return String(Math.round(v)); }

    var s = [];
    s.push('<svg class="apc-svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="수도권 아파트 경매 진행건수와 기준금리·예상대출금리 추이">');
    s.push('<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#FAF7EE"/>');
    s.push('<rect x="' + padL + '" y="' + padT + '" width="' + pw + '" height="' + ph + '" fill="#FFFDF8"/>');

    /* 가로 눈금 + 축 라벨 */
    for (var g = 0; g <= yMax; g += 500) {
      var gy = Y(g);
      s.push('<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (padL + pw) + '" y2="' + gy.toFixed(1) + '" stroke="#EAE2D2" stroke-width="0.8"/>');
      s.push('<text x="' + (padL - 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="end" font-size="8" fill="#9A917F">' + n0(g).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '</text>');
    }
    for (var rg = 0; rg <= rMax; rg += 3) {
      var ry = R(rg);
      s.push('<text x="' + (padL + pw + 4) + '" y="' + (ry + 3).toFixed(1) + '" text-anchor="start" font-size="8" fill="#B08A45">' + rg + '%</text>');
    }

    /* 연도 세로 눈금 — 시작 연도(2006)부터 step 간격으로 (전체 모드는 4년, 확대 모드는 2년) */
    var step = wide ? 2 : 4;
    for (var yy = fy; yy <= 2026; yy += step) {
      var mx = X(miOf(yy, 1));
      if (mx < padL - 1 || mx > padL + pw + 1) continue;
      s.push('<line x1="' + mx.toFixed(1) + '" y1="' + padT + '" x2="' + mx.toFixed(1) + '" y2="' + (padT + ph) + '" stroke="#F1EADB" stroke-width="0.7"/>');
      s.push('<text x="' + mx.toFixed(1) + '" y="' + (H - padB + 30) + '" text-anchor="middle" font-size="8.5" fill="#9A917F">' + yy + '</text>');
    }

    /* 시장 국면 띠 */
    var phY = H - padB + 6, phH = 13;
    APC_PHASES.forEach(function (p0) {
      var x0 = X(miOf(p0.y0, p0.m0)), x1 = X(miOf(p0.y1, p0.m1));
      x0 = Math.max(padL, Math.min(x0, padL + pw)); x1 = Math.max(padL, Math.min(x1, padL + pw));
      if (x1 - x0 < 2) return;
      s.push('<rect x="' + x0.toFixed(1) + '" y="' + phY + '" width="' + (x1 - x0).toFixed(1) + '" height="' + phH + '" rx="4" fill="' + p0.c + '" opacity="0.92"/>');
      if (x1 - x0 > 26) s.push('<text x="' + ((x0 + x1) / 2).toFixed(1) + '" y="' + (phY + 9.6) + '" text-anchor="middle" font-size="7.6" font-weight="700" fill="#fff">' + esc(p0.t) + '</text>');
    });

    /* 이벤트 점선 + 라벨 */
    APC_EVENTS.forEach(function (ev, k) {
      var ex = X(miOf(ev.y, ev.m));
      if (ex < padL || ex > padL + pw) return;
      if (!wide && k % 2) return;
      s.push('<line x1="' + ex.toFixed(1) + '" y1="' + (padT - 2) + '" x2="' + ex.toFixed(1) + '" y2="' + (padT + ph) + '" stroke="#C8B98E" stroke-width="0.7" stroke-dasharray="2 3"/>');
      var lx = Math.min(Math.max(ex, padL + 18), padL + pw - 18);
      var ly = padT - 8 - (k % 2) * 11;      // 이웃한 이벤트 라벨이 겹치지 않게 두 줄로 번갈아
      s.push('<text x="' + lx.toFixed(1) + '" y="' + ly + '" text-anchor="middle" font-size="7.4" font-weight="700" fill="#8C7A4E">' + esc(ev.t) + '</text>');
    });

    /* 진행건수 — 딥네이비 실선 */
    if (built.avgAll != null) {
      var ay = Y(built.avgAll);
      s.push('<line x1="' + padL + '" y1="' + ay.toFixed(1) + '" x2="' + (padL + pw) + '" y2="' + ay.toFixed(1) + '" stroke="#8FB3D9" stroke-width="0.8" stroke-dasharray="5 4" opacity="0.85"/>');
      s.push('<rect x="' + (padL + pw - 92).toFixed(1) + '" y="' + (padT + 2) + '" width="88" height="15" rx="7.5" fill="#fff" opacity="0.92" stroke="#5F7A96" stroke-width="0.8"/><text x="' + (padL + pw - 48).toFixed(1) + '" y="' + (padT + 12.5) + '" text-anchor="middle" font-size="8.2" font-weight="800" fill="#4E6B86">장기 평균 ' + aptNum(built.avgAll) + '건</text>');
    }
    var cp = pts.map(function (p) { return X(p.mi).toFixed(1) + ',' + Y(p.count).toFixed(1); }).join(' ');
    s.push('<polyline points="' + cp + '" fill="none" stroke="#3E7CB1" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round"/>');

    /* 예상대출금리 — 진한 빨강 */
    var lp = pts.filter(function (p) { return p.loan != null; }).map(function (p) { return X(p.mi).toFixed(1) + ',' + R(p.loan).toFixed(1); }).join(' ');
    s.push('<polyline points="' + lp + '" fill="none" stroke="#E53935" stroke-width="0.9" stroke-linecap="round"/>');

    /* 기준금리 — 골드 계단선 */
    var bp = [], prevB = null;
    pts.forEach(function (p) {
      if (p.base == null) return;
      var x = X(p.mi), y = R(p.base);
      if (prevB != null) bp.push(x.toFixed(1) + ',' + R(prevB).toFixed(1));
      bp.push(x.toFixed(1) + ',' + y.toFixed(1));
      prevB = p.base;
    });
    s.push('<polyline points="' + bp.join(' ') + '" fill="none" stroke="#FFD400" stroke-width="0.9" stroke-linejoin="round"/>');

    /* 진입 · 청산 별 */
    APC_STARS.forEach(function (st) {
      var sx = X(miOf(st.y, st.m));
      if (sx < padL || sx > padL + pw) return;
      s.push('<text x="' + sx.toFixed(1) + '" y="' + (Y(1500) + 7) + '" text-anchor="middle" font-size="20" fill="' + st.c + '">★</text>');
      s.push('<text x="' + sx.toFixed(1) + '" y="' + (Y(1500) + 21) + '" text-anchor="middle" font-size="8.4" font-weight="800" fill="' + st.c + '">' + esc(st.t) + '</text>');
    });

    /* 마지막 점 강조 + 값 */
    var lastP = pts[pts.length - 1];
    var lx2 = X(lastP.mi), ly2 = Y(lastP.count);
    s.push('<circle cx="' + lx2.toFixed(1) + '" cy="' + ly2.toFixed(1) + '" r="3.4" fill="#1B365D"/>');
    s.push('<circle cx="' + lx2.toFixed(1) + '" cy="' + ly2.toFixed(1) + '" r="6.2" fill="none" stroke="#1B365D" stroke-width="0.8" opacity="0.35"/>');
    var anchor = lx2 > padL + pw - 44 ? 'end' : 'start';
    var offx = anchor === 'end' ? -7 : 7;
    s.push('<text x="' + (lx2 + offx).toFixed(1) + '" y="' + (ly2 - 5).toFixed(1) + '" text-anchor="' + anchor + '" font-size="9.6" font-weight="900" fill="#1B365D">월평균 ' + aptNum(lastP.count) + '건</text>');
    var lr = R(lastP.base);
    s.push('<circle cx="' + lx2.toFixed(1) + '" cy="' + lr.toFixed(1) + '" r="2.6" fill="#A8801F"/>');
    s.push('<text x="' + (lx2 + offx).toFixed(1) + '" y="' + (lr + 11).toFixed(1) + '" text-anchor="' + anchor + '" font-size="9" font-weight="900" fill="#A8801F">' + (Math.round(lastP.base * 100) / 100).toFixed(2) + '%</text>');

    /* 손가락 안내선 */
    s.push('<g id="apcGuide" style="display:none"><line x1="0" y1="' + padT + '" x2="0" y2="' + (padT + ph) + '" stroke="#1B365D" stroke-width="0.9" stroke-dasharray="3 2" opacity="0.55"/><circle r="3" fill="#1B365D"/></g>');
    s.push('<rect id="apcHit" x="' + padL + '" y="0" width="' + pw + '" height="' + H + '" fill="transparent" style="cursor:crosshair"/>');
    s.push('</svg>');

    canvas.innerHTML = s.join('');
    APC.geo = { W: W, padL: padL, pw: pw, miMax: miMax, H: H, padT: padT, ph: ph };
    var svg = canvas.querySelector('svg');
    if (svg) { svg.style.width = wide ? W + 'px' : '100%'; svg.style.height = 'auto'; }
    var sc = $('#apcScroll');
    if (sc && wide) { try { sc.scrollLeft = sc.scrollWidth; } catch (e) {} }
    apcBind();
  }

  function apcIdxAt(clientX) {
    var canvas = $('#apcCanvas'), svg = canvas && canvas.querySelector('svg'), g = APC.geo;
    if (!svg || !g) return -1;
    var r = svg.getBoundingClientRect();
    if (!r.width) return -1;
    var sx = (clientX - r.left) / r.width * g.W;                 // SVG 좌표
    var mi = (sx - g.padL) / g.pw * g.miMax;
    var best = 0, bd = 1e9;
    APC.pts.forEach(function (p, i) { var d = Math.abs(p.mi - mi); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  function apcShow(i) {
    var g = APC.geo, tip = $('#apcTip'), guide = $('#apcGuide');
    if (!g || !APC.pts || i < 0) return;
    var p = APC.pts[i];
    APC.idx = i;
    var svg = $('#apcCanvas svg');
    if (!svg || !tip) return;
    var X = g.padL + (p.mi / g.miMax) * g.pw;
    var pY = g.padT + g.ph - (Math.max(0, Math.min(p.count, 3000)) / 3000) * g.ph;
    if (guide) {
      guide.style.display = '';
      var ln = guide.querySelector('line'), c = guide.querySelector('circle');
      if (ln) { ln.setAttribute('x1', X.toFixed(1)); ln.setAttribute('x2', X.toFixed(1)); }
      if (c) { c.setAttribute('cx', X.toFixed(1)); c.setAttribute('cy', pY.toFixed(1)); }
    }
    var lab = (p.wk ? '주간 ' + (p.label || '') : (p.y + '.' + (p.m < 10 ? '0' : '') + p.m));
    tip.innerHTML = '<b>' + esc(lab) + '</b>' +
      '<span class="t-count">진행 ' + aptNum(p.count) + '건</span>' +
      '<span class="t-base">기준금리 ' + (p.base == null ? '—' : p.base.toFixed(2) + '%') + '</span>' +
      '<span class="t-loan">예상대출 ' + (p.loan == null ? '—' : p.loan.toFixed(2) + '%') + '</span>';
    tip.hidden = false;
    var box = $('#apcScroll').getBoundingClientRect();
    var r = svg.getBoundingClientRect();
    var px = r.left - box.left + X / g.W * r.width;
    var left = Math.max(6, Math.min(px + 10, box.width - 150));
    tip.style.left = left + 'px';
  }
  function apcHide() {
    var tip = $('#apcTip'), guide = $('#apcGuide');
    if (tip) tip.hidden = true;
    if (guide) guide.style.display = 'none';
  }
  function apcBind() {
    var sc = $('#apcScroll');
    if (!sc || sc._apcBound) return;
    sc._apcBound = true;
    var on = function (e) { var i = apcIdxAt(e.clientX); if (i >= 0) apcShow(i); };
    sc.addEventListener('pointerdown', function (e) { on(e); });
    sc.addEventListener('pointermove', function (e) { if (e.buttons || e.pointerType !== 'mouse') on(e); else on(e); });
    sc.addEventListener('pointerleave', apcHide);
    sc.addEventListener('touchstart', function (e) { if (e.touches[0]) on(e.touches[0]); }, { passive: true });
    sc.addEventListener('touchmove', function (e) { if (e.touches[0]) on(e.touches[0]); }, { passive: true });
  }
  /* 📊 엑셀표 모달 (2026-12-14 사용자 요청 #40507)
     최신 날짜가 맨 위, 그 아래로 2026.12 → 2002.01. 값은 전부 data.json 의
     aptAuction(dailySamples · history)에서 읽어 로우만 다시 그리면 끝난다. */
  function apcTblRows() {
    var a = (data && (data.aptAuction || (data.homeApt && data.homeApt.auctionSummary))) || {};
    var h = a.history || a.monthlyHistory || {};
    var f = String(h.from || '2006-01').split('-');
    var fy = +f[0] || 2006, fm = +f[1] || 1;
    var cs = h.counts || [], bs = h.baseRates || [], ls = h.loanRates || [];
    var rows = [], i, m;
    for (i = 0; i < cs.length; i++) {
      m = apcMonthOf(i, fy, fm);
      rows.push({
        kind: 'mon', date: m.y + '-' + (m.m < 10 ? '0' : '') + m.m,
        seoul: null, gyeonggi: null, incheon: null,
        total: +cs[i], base: bs[i] != null ? +bs[i] : null, loan: ls[i] != null ? +ls[i] : null
      });
    }
    /* 일별 표본은 당월 평균을 만드는 내부 값 — 맨 위 행(최신 달)만 가장 최근 표본으로 최신화한다 */
    var days = (a.dailySamples || []).slice().sort(function (p, q) { return String(p.date) < String(q.date) ? 1 : -1; });
    if (days.length && rows.length) {
      var d0 = days[0], key = String(d0.date).slice(0, 7);
      for (i = 0; i < rows.length; i++) {
        if (rows[i].date !== key) continue;
        if (d0.total != null) rows[i].total = +d0.total;
        if (d0.seoul != null) rows[i].seoul = +d0.seoul; else if (a.seoul != null) rows[i].seoul = +a.seoul;
        if (d0.gyeonggi != null) rows[i].gyeonggi = +d0.gyeonggi; else if (a.gyeonggi != null) rows[i].gyeonggi = +a.gyeonggi;
        if (d0.incheon != null) rows[i].incheon = +d0.incheon; else if (a.incheon != null) rows[i].incheon = +a.incheon;
        if (d0.baseRate != null) rows[i].base = +d0.baseRate;
        if (d0.loanRate != null) rows[i].loan = +d0.loanRate;
        rows[i].latest = true;
        break;
      }
    }
    rows.sort(function (p, q) { return p.date < q.date ? 1 : (p.date > q.date ? -1 : 0); });
    return rows;
  }
  function apcTblDate(d, kind) {
    var p = String(d).split('-');
    return kind === 'day' ? (p[0] + '.' + p[1] + '.' + p[2]) : (p[0] + '.' + p[1]);
  }
  function apcTblRender() {
    var body = $('#apcTblBody');
    if (!body) return;
    var rows = apcTblRows();
    function cell(v, cls) { return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + (v == null || v === '' ? '<span class="na">—</span>' : v) + '</td>'; }
    body.innerHTML = rows.map(function (r) {
      var tot = r.total != null ? aptNum(r.total) : null;
      return '<tr class="' + r.kind + (r.latest ? ' latest' : '') + '">' +
        '<td class="d">' + esc(apcTblDate(r.date, r.kind)) + '</td>' +
        cell(tot, 'sum') +
        cell(r.loan != null ? (Math.round(r.loan * 100) / 100).toFixed(2) + '%' : null, 'loan') +
        cell(r.base != null ? (Math.round(r.base * 100) / 100).toFixed(2) + '%' : null, 'rate') +
        '</tr>';
    }).join('');
    var sub = $('#apcTblSub');
    if (sub) {
      var a = (data && data.aptAuction) || {};
      var today = (a.dailySamples && a.dailySamples.length) ? a.dailySamples[a.dailySamples.length - 1] : null;
      sub.textContent = rows.length
        ? ('최신순 · ' + rows.length + '개월 · ' + apcTblDate(rows[0].date, rows[0].kind) + ' ~ ' + apcTblDate(rows[rows.length - 1].date, rows[rows.length - 1].kind))
        : '데이터 없음';
    }
    var wrap = $('#apcTblWrap');
    if (wrap) { try { wrap.scrollTop = 0; } catch (e) {} }
  }

  /* 📈 일간변동 엑셀표 모달 (2026-12-17 사용자 요청)
     dailySamples 에서 서울·경기·인천·합계와 전일 대비 증감을 월별 탭(이번 달·지난 달)으로 표시한다. */
  var APC_DAILY_YM = '';
  function apcPrevYm(ym) {
    var p = String(ym || '').split('-');
    var y = +p[0] || 2026, m = +p[1] || 12;
    m -= 1;
    if (m < 1) { m = 12; y -= 1; }
    return y + '-' + (m < 10 ? '0' : '') + m;
  }
  function apcDailyRender(reqYm) {
    var body = $('#apcDailyBody'), tabsEl = $('#apcDailyTabs'), sub = $('#apcDailySub'), foot = $('#apcDailyFoot');
    if (!body) return;
    var a = (data && (data.aptAuction || (data.homeApt && data.homeApt.auctionSummary))) || {};
    var rawDays = (a.dailySamples || []).slice().filter(function (x) { return x && x.date; });
    rawDays.sort(function (p, q) { return String(p.date) < String(q.date) ? -1 : (String(p.date) > String(q.date) ? 1 : 0); });
    // 날짜별 전일 대비 증감 계산 (전체 정렬 순서를 기준으로 직전 수집일과 비교)
    var enriched = rawDays.map(function (cur, idx) {
      var prev = idx > 0 ? rawDays[idx - 1] : null;
      return {
        date: String(cur.date),
        seoul: cur.seoul != null ? +cur.seoul : null,
        gyeonggi: cur.gyeonggi != null ? +cur.gyeonggi : null,
        incheon: cur.incheon != null ? +cur.incheon : null,
        total: cur.total != null ? +cur.total : null,
        dSeoul: (prev && cur.seoul != null && prev.seoul != null) ? (+cur.seoul - +prev.seoul) : null,
        dGyeonggi: (prev && cur.gyeonggi != null && prev.gyeonggi != null) ? (+cur.gyeonggi - +prev.gyeonggi) : null,
        dIncheon: (prev && cur.incheon != null && prev.incheon != null) ? (+cur.incheon - +prev.incheon) : null,
        dTotal: (prev && cur.total != null && prev.total != null) ? (+cur.total - +prev.total) : null
      };
    });
    // 월 탭 목록: 데이터가 있는 월 + 최신월과 그 전달(12월·11월) 항상 포함
    var ymSet = {}, i;
    var latestYm = enriched.length ? enriched[enriched.length - 1].date.slice(0, 7) : String(a.updatedAt || '2026-12-17').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(latestYm)) latestYm = '2026-12';
    ymSet[latestYm] = true;
    ymSet[apcPrevYm(latestYm)] = true;
    for (i = 0; i < enriched.length; i++) ymSet[enriched[i].date.slice(0, 7)] = true;
    var yms = Object.keys(ymSet).sort().reverse();
    var curYm = reqYm && ymSet[reqYm] ? reqYm : (APC_DAILY_YM && ymSet[APC_DAILY_YM] ? APC_DAILY_YM : yms[0]);
    APC_DAILY_YM = curYm;
    if (tabsEl) {
      tabsEl.innerHTML = yms.map(function (ym) {
        var p = ym.split('-'), label = (+p[1]) + '월' + (ym === latestYm ? ' (이번 달)' : '');
        return '<button type="button" class="apc-mtab' + (ym === curYm ? ' on' : '') + '" data-apc-ym="' + esc(ym) + '">' + esc(label) + '</button>';
      }).join('');
    }
    var monthRows = enriched.filter(function (r) { return r.date.slice(0, 7) === curYm; }).reverse();
    var wdays = ['일', '월', '화', '수', '목', '금', '토'];
    function fmtDay(ds) {
      var p = ds.split('-'), dt = new Date(+p[0], +p[1] - 1, +p[2]);
      var wd = isNaN(dt.getTime()) ? '' : '(' + wdays[dt.getDay()] + ')';
      return p[1] + '.' + p[2] + wd;
    }
    function fmtCell(val, diff, cls) {
      var vStr = val != null ? aptNum(val) : '—';
      var dHtml = '';
      if (diff == null) dHtml = '<span class="dd na">—</span>';
      else if (diff > 0) dHtml = '<span class="dd up">+' + aptNum(diff) + '</span>';
      else if (diff < 0) dHtml = '<span class="dd dn">' + aptNum(diff) + '</span>';
      else dHtml = '<span class="dd eq">0</span>';
      return '<td' + (cls ? ' class="' + cls + '"' : '') + '><span class="dv">' + vStr + '</span>' + dHtml + '</td>';
    }
    if (monthRows.length) {
      body.innerHTML = monthRows.map(function (r, idx) {
        return '<tr' + (idx === 0 && curYm === latestYm ? ' class="latest"' : '') + '>' +
          '<td class="d">' + esc(fmtDay(r.date)) + '</td>' +
          fmtCell(r.seoul, r.dSeoul, '') +
          fmtCell(r.gyeonggi, r.dGyeonggi, '') +
          fmtCell(r.incheon, r.dIncheon, '') +
          fmtCell(r.total, r.dTotal, 'sum') +
          '</tr>';
      }).join('');
    } else {
      // 해당 월 일간 데이터 없음 안내 + 월평균 참고값 표시
      var h = a.history || {};
      var refAvg = null;
      if (h.from && h.counts && h.counts.length) {
        var fp = String(h.from).split('-'), cp = curYm.split('-');
        var idxM = ((+cp[0]) - (+fp[0])) * 12 + ((+cp[1]) - (+fp[1]));
        if (idxM >= 0 && idxM < h.counts.length) refAvg = h.counts[idxM];
      }
      var mp = curYm.split('-');
      body.innerHTML = '<tr><td colspan="5" class="apc-daily-empty">' +
        '<b>' + (+mp[0]) + '년 ' + (+mp[1]) + '월은 일간 기록이 없습니다.</b><br>' +
        'AUCT 일별 자동 수집은 2026.12.14부터 시작됐어요.' +
        (refAvg != null ? '<br>(참고 · ' + (+mp[1]) + '월 평균 진행건수: <b>' + aptNum(refAvg) + '건</b>)' : '') +
        '</td></tr>';
    }
    if (sub) {
      sub.textContent = monthRows.length
        ? (monthRows.length + '일 누적 · 최신순')
        : '일간 수집 전';
    }
    if (foot) {
      foot.textContent = 'AUCT 일별 수집은 2026.12.14부터 시작되어 11월·12.01~12.13 일간 기록은 없습니다. 매일 아침 자동 누적됩니다.';
    }
    var wrap = $('#apcDailyWrap');
    if (wrap) { try { wrap.scrollTop = 0; } catch (e) {} }
  }

  /* 🖼️ 고해상도 PNG 저장 (2026-12-14 요청 #40569)
     화면에 그린 SVG는 벡터라, 같은 도면을 2400px 폭으로 다시 굽기만 하면 선과 글씨가 그대로 선명하다.
     SVG 문자열 → Image → canvas(2400×…) → PNG dataURL → <a download> 로 저장(모바일도 갤러리/다운로드에 저장됨). */
  function apcDownload() {
    /* 화면이 '전체 보기'면 이벤트 라벨이 일부 빠지므로, 저장할 때만 확대 보기 도면으로 다시 그려
       모든 라벨·2년 눈금을 담은 PNG를 굽고, 직렬화가 끝나면 화면은 원래 보기로 되돌린다. */
    var wasMode = APC.mode;
    function restoreView() {
      if (APC.mode === wasMode) return;
      APC.mode = wasMode;
      apcRender();
      var zb = $('#apcZoom');
      if (zb) zb.textContent = APC.mode === 'wide' ? '전체' : '확대';
    }
    if (APC.mode !== 'wide') { APC.mode = 'wide'; apcRender(); }
    var svgEl = $('#apcCanvas svg');
    if (!svgEl) { restoreView(); toast('차트를 먼저 불러와 주세요', 1900); return; }
    var g = APC.geo || {};
    var baseW = g.W || 780, baseH = g.H || 300;
    var OUT_W = 2400, OUT_H = Math.round(baseH * OUT_W / baseW);
    var clone = svgEl.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    clone.setAttribute('width', OUT_W);
    clone.setAttribute('height', OUT_H);
    clone.setAttribute('viewBox', '0 0 ' + baseW + ' ' + baseH);
    clone.setAttribute('font-family', "Pretendard, 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif");
    var hid = clone.querySelector('#apcGuide'); if (hid && hid.parentNode) hid.parentNode.removeChild(hid);
    var hit = clone.querySelector('#apcHit'); if (hit && hit.parentNode) hit.parentNode.removeChild(hit);
    var str = new XMLSerializer().serializeToString(clone);
    restoreView();                        // 도면을 떠 놨으니 화면은 원래 보기로
    var src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(str);
    toast('고해상도 이미지를 만드는 중…', 1400);
    var img = new Image();
    img.onload = function () {
      try {
        var cv = document.createElement('canvas');
        cv.width = OUT_W; cv.height = OUT_H;
        var ctx = cv.getContext('2d');
        ctx.fillStyle = '#FAF7EE';
        ctx.fillRect(0, 0, OUT_W, OUT_H);
        ctx.drawImage(img, 0, 0, OUT_W, OUT_H);
        var url = cv.toDataURL('image/png');
        var aEl = document.createElement('a');
        aEl.href = url;
        aEl.download = '수도권_아파트_경매진행건수_금리추이_2006_2026.png';
        document.body.appendChild(aEl);
        aEl.click();
        aEl.remove();
        toast('고해상도 PNG(' + OUT_W + '×' + OUT_H + ')로 저장했어요', 2600);
      } catch (e) {
        toast('이미지 저장이 막혔어요 · 브라우저 다운로드 설정을 확인해 주세요', 2800);
      }
    };
    img.onerror = function () { toast('이미지로 굽지 못했어요 · 잠시 뒤 다시 시도해 주세요', 2600); };
    img.src = src;
  }

  function apcToggle() {    APC.mode = APC.mode === 'wide' ? 'fit' : 'wide';
    var b = $('#apcZoom');
    if (b) b.textContent = APC.mode === 'wide' ? '전체' : '확대';
    apcRender();
    if (APC.mode === 'wide') toast('확대했어요 · 옆으로 밀어 2002년부터 볼 수 있어요', 2200);
  }


  /* ══════════════════════════════════════════════════════════════════════
     📊 주요지수 그래프 (2026-12-31 v453 사용자 요청)
     · 서랍 3선 메뉴 '주요지수 그래프' → view 'major'
     · 🏠 부동산: 관심 아파트·경매 화면이 쓰는 같은 DOM 노드(#seoulSupply·#seoulJeonse·#seoulListings·#aptChartCard)를
       이 화면으로 옮겨 끼워 렌더 함수를 그대로 재사용한다(majorMount / majorRestore).
     · 💰 금융자산: asset-monitor 의 킬 스위치 4종 + 위험·주의 감시 지수 8개.
       열자마자 MJ_SNAP(2026-12-31 07:06 KST 스냅샷)으로 채우고, 뒤에서 Yahoo spark(1y/3y) + CNBC 국채 API 로 갱신한다.
       기준값은 asset-monitor v62 (5단계: 미국채 10년물 4.85/5.00/5.20/5.40 · DXY 104.27/105.00/106.16/108.50 ·
       원/달러 1340/1360/1380/1420 · FR-DE 80/140/175bp · 달러/엔 158/162/164엔 · JP30Y 3.80/4.00/4.20% ·
       킬 스위치 ① US10Y>5.20 or DXY>108.5 ② FR-DE≥160 ③ USD/JPY≥164 ④ USD/KRW≥1380 & JP-KR 30Y≥+25bp ·
       그린라이트 US10Y<4.85 · DXY<104 · FR-DE<125 중 2개 이상).
     ══════════════════════════════════════════════════════════════════════ */
  var MJ = { tab: 're', at: 0, busy: 0, live: null };
  var MJ_SNAP = {"asOf":"12/31 07:06","us10y":{"v":5.056,"chg":-0.16,"hist":[4.13,4.179,4.187,4.231,4.239,4.241,4.21,4.172,4.079,4.033,4.056,4.136,4.285,4.281,4.328,4.319,4.291,4.256,4.25,4.31,4.378,4.392,4.481,4.667,4.493,4.455,4.552,4.487,4.451,4.392,4.485,4.539,4.545,4.628,4.641,4.686,4.66,4.641,4.653,4.639,4.796,4.806,4.961,4.998,5.162,5.237,5.277,5.217,5.136,4.988,4.929,4.837,4.998,5.103,4.918,5.054,5.004,4.883,4.971,5.028,5.056],"at":"12/30 미장 마감"},"dxy":{"v":106.979,"chg":0.16,"hist":[98.24,98.58,98.86,99.39,97.6,96.99,97.82,96.83,97.7,97.88,99.05,99.18,100.36,99.23,99.6,99.65,99.13,98.12,98.05,98.51,98.21,98.25,98.48,99.3,99.17,99.22,100.05,99.75,100.85,101.43,100.86,100.94,100.5,101.18,101.51,99.96,99.6,99.96,98.83,98.92,99.67,98.84,99.46,100.22,101.29,102.1,102.24,102.18,101.98,101.81,101.88,101.55,102.91,103.49,104.32,104.72,104.64,105.51,106.05,106.37,106.979],"at":"12/30 뉴욕 마감"},"jpy":{"v":162.356,"chg":-0.14,"hist":[156.013,156.626,158.149,157.535,158.501,153.096,156.917,154.482,153.609,154.635,156.633,157.534,159.206,159.795,158.718,158.579,159.683,159.68,159.161,159.747,160.184,156.508,157.671,158.861,158.954,159.353,159.99,160.527,160.6,161.599,162.628,162.088,161.878,162.512,163.832,163.3,157.6,159.265,159.34,159.139,160.122,155.66,154.482,156.014,157.464,157.404,157.963,158.203,157.806,156.494,157.833,158.469,158.705,159.523,158.931,159.561,160.935,161.094,162.144,161.609,162.356],"at":"12/30 뉴욕 마감"},"krw":{"v":1335.31,"chg":-0.14,"hist":[1434.71,1445.56,1455.24,1471.58,1463.26,1429.27,1460.11,1455.33,1440.23,1442.2,1438.5,1479.51,1470.58,1505.25,1497.31,1503.33,1507.85,1482.18,1465.15,1479.95,1487.38,1444.45,1492.99,1492.32,1514.79,1506.84,1533.07,1525.05,1525.42,1535.25,1548.61,1528.76,1498.48,1487.39,1474.04,1442.28,1421.16,1412.18,1414.73,1380.76,1377.11,1355.41,1348.17,1376.6,1350.36,1350.5,1343.75,1340.84,1333.43,1325.99,1340.34,1342.9,1341.91,1335.67,1344.31,1331.47,1316.39,1317.1,1353.2,1336.33,1335.31],"at":"12/30 서울 주간 종가"},"vix":{"v":16.82,"chg":8.17,"hist":[14.33,14.75,15.12,15.86,16.15,17.44,21.77,17.65,20.23,17.93,23.57,25.5,23.51,26.78,27.44,24.54,19.49,18.17,19.5,18.02,18.29,17.19,17.26,17.44,16.29,15.77,18.92,17.68,17.28,18.41,16.15,15.84,16.73,16.64,18.21,15.86,15.46,14.25,16.01,15.21,15.2,15.72,17.1,14.81,14.87,16.39,15.08,15.27,17.31,18.39,19.42,28.18,18.7,24.56,26.36,21.96,23.26,23.25,20.38,15.68,16.82],"at":"12/30 뉴욕 마감"},"frde":{"fr":4.7247,"de":3.2957,"bp":142.9,"at":"12/30 유럽 마감"},"jpkr":{"jp30":4.138,"kr30":3.825,"kr30date":"2026-12-22","bp":31.3,"at":"12/31 03:25 JP30Y"},"dxybtc":{"dxy":106.979,"btc":48979.47,"r60":-0.1813,"pr60":-0.9515,"dd":-60.7,"hist":[-0.284,-0.283,-0.288,-0.28,-0.288,-0.305,-0.326,-0.323,-0.309,-0.309,-0.312,-0.312,-0.303,-0.307,-0.338,-0.332,-0.331,-0.297,-0.288,-0.281,-0.274,-0.298,-0.284,-0.28,-0.265,-0.28,-0.271,-0.184,-0.201,-0.187,-0.192,-0.207,-0.21,-0.183,-0.112,-0.075,-0.078,-0.079,-0.004,0.002,-0.009,-0.026,0.04,0.012,0.003,-0.012,-0.11,-0.11,-0.112,-0.121,-0.11,-0.128,-0.122,-0.118,-0.128,-0.132,-0.156,-0.177,-0.179,-0.181],"at":"12/30"}};

  /* 독립 공개판: CNBC 공개 시세 한 번에 — 미 10Y · FR 10Y · DE 10Y · JP 30Y · DXY · VIX · USD/JPY · USD/KRW · BTC (CORS 허용) */
  var MJ_CNBC = 'https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=' + encodeURIComponent('US10Y-US|FR10Y-FR|DE10Y-DE|JP30Y-JP|.DXY|.VIX|JPY=|KRW=|BTC=') + '&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json';
  var MJ_Y1 = 'https://query1.finance.yahoo.com/v8/finance/spark?symbols=' + encodeURIComponent('^TNX,DX-Y.NYB,JPY=X,KRW=X,^VIX') + '&range=1y&interval=1d';
  var MJ_Y3 = 'https://query1.finance.yahoo.com/v8/finance/spark?symbols=' + encodeURIComponent('DX-Y.NYB,BTC-USD') + '&range=3y&interval=1d';

  /* 금융자산 8개 — cuts 는 asset-monitor 기준값 그대로. tiers=5 → 안정·경계·주의·위험·발작 / tiers=4 → 안정·주의·위험·발작 */
  var MJ_IDX = [
    { id: 'us10y', ic: '📜', name: '미국채 10년물', tag: 'US10Y', dec: 2, unit: '%',
      tiers: 5, cuts: [4.85, 5.00, 5.20, 5.40], names: ['안정', '경계', '주의', '위험', '발작'],
      g: { lo: 4.5, hi: 5.6, marks: [[4.85, 0], [5.00, 0], [5.20, 1], [5.40, 0]] },
      gt: ['경계 4.85', '킬① 5.20', '발작 5.40'], sparkTh: 5.20,
      sub: '킬 스위치 ① &gt; 5.20% · 그린라이트 &lt; 4.85%',
      desc: '<b>미국 장기금리의 기준.</b> 5.20%를 넘으면 글로벌 유동성 경보(킬 스위치 ①) — 주식·코인 신규 매수 중단, 단기 현금 비중 상향. 4.85% 아래면 매수 전환 그린라이트 조건 하나가 충족돼요.' },
    { id: 'dxy', ic: '💵', name: '달러 지수', tag: 'DXY', dec: 2, unit: '',
      tiers: 5, cuts: [104.27, 105.00, 106.16, 108.50], names: ['안정', '경계', '주의', '위험', '발작'],
      g: { lo: 103, hi: 110, marks: [[104.27, 0], [105.00, 0], [106.16, 0], [108.50, 1]] },
      gt: ['경계 104.27', '위험 106.16', '킬① 108.5'], sparkTh: 108.50,
      sub: '킬 스위치 ① &gt; 108.5 · 그린라이트 &lt; 104',
      desc: '<b>달러의 몸값.</b> 108.5를 넘으면 킬 스위치 ① 발동(신흥국·위험자산 압박). 104 아래면 그린라이트이고, 106.16 위는 위험 구간이에요.' },
    { id: 'frde', ic: '💶', name: 'FR vs DE 10Y', tag: '프랑스 − 독일 10년물', dec: 1, unit: 'bp',
      tiers: 4, cuts: [80, 140, 175], names: ['안정', '경계', '위험', '발작'],
      g: { lo: 50, hi: 190, marks: [[80, 0], [140, 0], [160, 1], [175, 0]] },
      gt: ['경계 80', '킬② 160', '발작 175'], sparkTh: null,
      sub: '킬 스위치 ② ≥ 160bp · 그린라이트 &lt; 125bp',
      desc: '<b>프랑스 − 독일 10년물 금리차.</b> 유럽 재정 불안의 온도계예요. 160bp를 넘으면 킬 스위치 ② — 글로벌 위험자산·장기채 비중 20% 이상 축소. 175bp 이상은 발작 구간이에요.' },
    { id: 'jpy', ic: '💴', name: '달러/엔', tag: 'USD/JPY', dec: 2, unit: '엔',
      tiers: 4, cuts: [158, 162, 164], names: ['안정', '주의', '위험', '발작'],
      g: { lo: 150, hi: 168, marks: [[158, 0], [162, 0], [164, 1]] },
      gt: ['주의 158', '위험 162', '킬③ 164'], sparkTh: 164,
      sub: '킬 스위치 ③ ≥ 164엔 · 158엔부터 주의',
      desc: '<b>엔 캐리 청산의 신호탄.</b> 164엔을 넘으면 킬 스위치 ③ — 엔화 투자성 매수·일본 장기채 접근 전면 보류. 158엔부터 주의, 162엔부터 위험 구간이에요.' },
    { id: 'krw', ic: '🏦', name: '원/달러', tag: 'USD/KRW', dec: 2, unit: '원',
      tiers: 5, cuts: [1340, 1360, 1380, 1420], names: ['안정', '경계', '주의', '위험', '발작'],
      g: { lo: 1300, hi: 1440, marks: [[1340, 0], [1360, 0], [1380, 1], [1420, 0]] },
      gt: ['경계 1,340', '킬④ 1,380', '발작 1,420'], sparkTh: 1380,
      sub: '킬 스위치 ④ ≥ 1,380원 (+ JP-KR 30Y ≥ +25bp 동시)',
      desc: '<b>원화 수급의 체온계.</b> 1,380원 이상이면서 JP-KR 30Y 금리차가 +25bp 이상일 때 킬 스위치 ④ — 국내 주식·부동산 레버리지 확대 중단, 현금흐름 점검으로 전환해요.' },
    { id: 'jpkr', ic: '💱', name: 'JP vs KR 30Y', tag: '엔캐리 금리차', dec: 3, unit: '%p',
      tiers: 4, cuts: [3.80, 4.00, 4.20], names: ['안정', '주의', '위험', '발작'], lvBase: 'jp30',
      g: { lo: 3.2, hi: 4.5, marks: [[3.80, 0], [4.00, 0], [4.20, 0]] },
      gt: ['주의 3.80', '위험 4.00', '발작 4.20'], sparkTh: null,
      sub: '상태 기준 = 일본 30년물 금리(%) · 킬 스위치 ④ 금리차 ≥ +25bp',
      desc: '<b>일본 30년물 − 한국 30년물.</b> 일본 30년물이 4.0%를 넘으면 위험, 4.20% 이상이면 발작(엔 캐리 청산) 구간이에요. 금리차가 +25bp 이상이면 킬 스위치 ④의 두 번째 조건이 충족돼요.' },
    { id: 'dxybtc', ic: '🪙', name: 'DXY vs BTC', tag: '60일 롤링 상관 (역상관 감시)', dec: 2, unit: 'r',
      tiers: 5, cuts: [], names: ['안정', '경계', '주의', '위험', '발작'],
      g: { lo: -0.5, hi: 0.3, marks: [[-0.106, 0], [0.053, 0], [0.132, 0]] },
      gt: ['역상관 −0.11', '동조 +0.05', '위험 +0.13'], sparkTh: 0,
      sub: '경계 r ≥ −0.106 · 주의 ≥ +0.053 · 위험 ≥ +0.132 (동조일수록 위험)',
      desc: '<b>달러와 비트코인의 60일 롤링 상관계수(일간 수익률).</b> 원래는 역상관 — r이 플러스로 올라가면 둘이 같이 움직인다는 뜻이에요. DXY 106.16 이상·BTC 고점 대비 −60% 이하면 동반 붕괴(발작)로 봐요.' },
    { id: 'vix', ic: '📉', name: 'S&amp;P 500 VIX', tag: '공포지수 (참고)', dec: 2, unit: '',
      tiers: 4, cuts: [20, 30, 40], names: ['안정', '주의', '위험', '발작'],
      g: { lo: 10, hi: 45, marks: [[20, 0], [30, 0], [40, 0]] },
      gt: ['주의 20', '위험 30', '발작 40'], sparkTh: null,
      sub: '참고 지표 · 20 아래 잠잠, 30 위 위험, 40 위 발작 수준',
      desc: '<b>S&amp;P 500 공포지수(VIX).</b> 20 아래면 잠잠하고, 30 위는 위험, 40 위는 발작 수준의 변동성이에요. 어셋모니터에서는 VIX가 20 이상이거나 전일 +8% 이상이면 ‘급등’으로 봐요.' }
  ];
  var MJ_LV_CLASS = ['calm', 'warn', 'caut', 'risk', 'panic'];
  var MJ_COL = { calm: '#4F9E82', warn: '#D9A441', caut: '#D97A3A', risk: '#C94A45', panic: '#8B5CD6' };

  function mjTier(v, cuts) {
    if (v == null || !isFinite(v)) return null;
    if (cuts.length === 4) {
      if (v >= cuts[3]) return 'panic';
      if (v >= cuts[2]) return 'risk';
      if (v >= cuts[1]) return 'caut';
      if (v >= cuts[0]) return 'warn';
      return 'calm';
    }
    if (v >= cuts[2]) return 'panic';
    if (v >= cuts[1]) return 'risk';
    if (v >= cuts[0]) return 'warn';
    return 'calm';
  }
  function mjLvName(cfg, lv) {
    if (!lv) return '—';
    if (cfg.tiers === 5) { if (lv === 'calm') return cfg.names[0]; if (lv === 'warn') return cfg.names[1]; if (lv === 'caut') return cfg.names[2]; if (lv === 'risk') return cfg.names[3]; return cfg.names[4]; }
    if (lv === 'calm') return cfg.names[0]; if (lv === 'warn') return cfg.names[1]; if (lv === 'risk') return cfg.names[2]; return cfg.names[3];
  }
  function mjLvPos(cfg, lv) {
    if (!lv) return 0;
    if (cfg.tiers === 5) return ({ calm: 0, warn: 1, caut: 2, risk: 3, panic: 4 })[lv] || 0;
    return ({ calm: 0, warn: 1, risk: 2, panic: 3 })[lv] || 0;
  }
  function mjFmt(v, d) {
    if (v == null || !isFinite(v)) return '—';
    var neg = v < 0, s = Math.abs(v).toFixed(d), p = s.split('.');
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '−' : '') + p.join('.');
  }
  function mjSigned(v, d) {
    if (v == null || !isFinite(v)) return '—';
    return (v > 0 ? '+' : (v < 0 ? '−' : '')) + Math.abs(v).toFixed(d);
  }
  function mjCorrLevel(dxy, r60, dd) {
    if (dxy == null || !isFinite(dxy)) return null;
    if (dxy >= 108.50 || (dxy >= 106.16 && dd != null && dd <= -60)) return 'panic';
    if (dxy >= 106.16 || (r60 != null && r60 >= 0.132) || (dd != null && dd <= -48.0)) return 'risk';
    if (dxy >= 105.00 || (r60 != null && r60 >= 0.053) || (dd != null && dd <= -35.9)) return 'caut';
    if (dxy >= 104.27 || (r60 != null && r60 >= -0.106) || (dd != null && dd <= -15.6)) return 'warn';
    return 'calm';
  }
  function mjVals() {
    var s = MJ_SNAP, l = MJ.live || {};
    function pick(k, f) { var a = l[k], b = s[k]; if (a && a[f] != null && isFinite(a[f])) return +a[f]; if (b && b[f] != null && isFinite(b[f])) return +b[f]; return null; }
    function hist(k) { var a = l[k]; if (a && a.hist && a.hist.length > 1) return a.hist; var b = s[k]; return (b && b.hist && b.hist.length > 1) ? b.hist : null; }
    function chg(k) { var a = l[k]; if (a && a.chg != null && isFinite(a.chg)) return +a.chg; var b = s[k]; return (b && b.chg != null && isFinite(b.chg)) ? +b.chg : null; }
    var v = {
      us10y: pick('us10y', 'v'), dxy: pick('dxy', 'v'), jpy: pick('jpy', 'v'), krw: pick('krw', 'v'), vix: pick('vix', 'v'),
      fr: pick('frde', 'fr'), de: pick('frde', 'de'), frde: pick('frde', 'bp'),
      jp30: pick('jpkr', 'jp30'), kr30: pick('jpkr', 'kr30'),
      btc: pick('dxybtc', 'btc'), r60: pick('dxybtc', 'r60'), pr60: pick('dxybtc', 'pr60'), dd: pick('dxybtc', 'dd'),
      chgUs10y: chg('us10y'), chgDxy: chg('dxy'), chgJpy: chg('jpy'), chgKrw: chg('krw'), chgVix: chg('vix'),
      histUs10y: hist('us10y'), histDxy: hist('dxy'), histJpy: hist('jpy'), histKrw: hist('krw'), histVix: hist('vix'), histCorr: hist('dxybtc'),
      kr30date: (l.jpkr && l.jpkr.kr30date) || (s.jpkr && s.jpkr.kr30date) || '',
      live: !!(MJ.live && MJ.live.at)
    };
    v.jpkrBp = (v.jp30 != null && v.kr30 != null) ? Math.round((v.jp30 - v.kr30) * 1000) / 10 : null;
    v.jpkrPx = (v.jp30 != null && v.kr30 != null) ? Math.round((v.jp30 - v.kr30) * 1000) / 1000 : null;
    return v;
  }

  function mjSparkSvg(arr, color, th) {
    if (!arr || arr.length < 2) return '';
    var lo = Math.min.apply(null, arr), hi = Math.max.apply(null, arr);
    var mn = lo, mx = hi;
    if (th != null && th >= lo && th <= hi) mx = Math.max(mx, th);
    var span = (mx - mn) || 1, n = arr.length, W = 100, H = 30, pad = 2.5;
    var pts = [];
    for (var i = 0; i < n; i++) {
      var x = pad + i / (n - 1) * (W - 2 * pad), y = H - pad - (arr[i] - mn) / span * (H - 2 * pad);
      pts.push(x.toFixed(1) + ',' + y.toFixed(1));
    }
    var s = '<svg class="mj-spark" viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label="최근 추이 스파크라인">';
    if (th != null && th >= lo && th <= hi) {
      var ty = (H - pad - (th - mn) / span * (H - 2 * pad)).toFixed(1);
      s += '<line x1="0" y1="' + ty + '" x2="100" y2="' + ty + '" stroke="#C94A45" stroke-width="1" stroke-dasharray="2.5 2.5" opacity=".75" vector-effect="non-scaling-stroke"/>';
    }
    s += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + color + '" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>';
    s += '</svg>';
    return s;
  }
  function mjGaugeHtml(id, v, lo, hi, marks, lv) {
    var pct = function (x) { return Math.max(0, Math.min(100, (x - lo) / (hi - lo) * 100)); };
    var at = (v == null || !isFinite(v)) ? null : pct(v);
    var col = MJ_COL[lv] || '#7FA1C3';
    var h = '<div class="mj-g"><div class="mj-g-track">';
    if (at != null) h += '<i class="mj-g-fill" style="width:' + at.toFixed(1) + '%;background:linear-gradient(90deg,#E4EDF5 0%,' + col + ' 100%)"></i>';
    (marks || []).forEach(function (mk) {
      h += '<span class="mj-g-cut' + (mk[1] ? ' kill' : '') + '" style="left:' + pct(mk[0]).toFixed(1) + '%"></span>';
    });
    if (at != null) h += '<b class="mj-g-pin" style="left:' + at.toFixed(1) + '%;border-color:' + col + '"></b>';
    h += '</div></div>';
    return h;
  }

  function mjCardHtml(cfg, V, lv) {
    var id = cfg.id, h = '';
    var badge = lv ? '<span class="mj-badge ' + lv + '">' + esc(mjLvName(cfg, lv)) + '</span>' : '<span class="mj-badge na">—</span>';
    var val = '', unit = '', chg = '', sub = '', gaugeV = null, hist = null, th = cfg.sparkTh, marks = cfg.g.marks;

    if (id === 'us10y') {
      val = mjFmt(V.us10y, 2); unit = '%'; gaugeV = V.us10y; hist = V.histUs10y;
      chg = V.chgUs10y == null ? '' : ('전일 ' + mjSigned(V.chgUs10y, 2) + '%');
      chg = chg ? '<span class="mj-fc-chg ' + (V.chgUs10y > 0 ? 'up' : (V.chgUs10y < 0 ? 'dn' : '')) + '">' + chg + '</span>' : '';
      sub = cfg.sub;
    } else if (id === 'dxy') {
      val = mjFmt(V.dxy, 2); gaugeV = V.dxy; hist = V.histDxy;
      chg = V.chgDxy == null ? '' : ('전일 ' + mjSigned(V.chgDxy, 2) + '%');
      chg = chg ? '<span class="mj-fc-chg ' + (V.chgDxy > 0 ? 'up' : (V.chgDxy < 0 ? 'dn' : '')) + '">' + chg + '</span>' : '';
      sub = cfg.sub;
    } else if (id === 'frde') {
      val = mjFmt(V.frde, 1); unit = 'bp'; gaugeV = V.frde;
      sub = '프랑스 10Y <b>' + mjFmt(V.fr, 4) + '%</b> − 독일 10Y <b>' + mjFmt(V.de, 4) + '%</b> · ' + cfg.sub;
    } else if (id === 'jpy') {
      val = mjFmt(V.jpy, 2); unit = '엔'; gaugeV = V.jpy; hist = V.histJpy;
      chg = V.chgJpy == null ? '' : ('전일 ' + mjSigned(V.chgJpy, 2) + '%');
      chg = chg ? '<span class="mj-fc-chg ' + (V.chgJpy > 0 ? 'up' : (V.chgJpy < 0 ? 'dn' : '')) + '">' + chg + '</span>' : '';
      sub = cfg.sub;
    } else if (id === 'krw') {
      val = mjFmt(V.krw, 2); unit = '원'; gaugeV = V.krw; hist = V.histKrw;
      chg = V.chgKrw == null ? '' : ('전일 ' + mjSigned(V.chgKrw, 2) + '%');
      chg = chg ? '<span class="mj-fc-chg ' + (V.chgKrw > 0 ? 'up' : (V.chgKrw < 0 ? 'dn' : '')) + '">' + chg + '</span>' : '';
      sub = cfg.sub;
    } else if (id === 'jpkr') {
      val = mjSigned(V.jpkrPx, 3); unit = '%p'; gaugeV = V.jp30;
      var bpt = V.jpkrBp == null ? '—' : (mjSigned(V.jpkrBp, 1) + 'bp');
      chg = '<span class="mj-fc-chg ' + (V.jpkrBp >= 25 ? 'up' : '') + '">' + bpt + '</span>';
      sub = 'JP 30Y <b>' + mjFmt(V.jp30, 3) + '%</b> − KR 30Y <b>' + mjFmt(V.kr30, 3) + '%</b> (' + esc(String(V.kr30date).slice(5).replace('-', '/')) + ' 기준) · 게이지 = 일본 30년물 금리';
    } else if (id === 'dxybtc') {
      val = mjSigned(V.r60, 2); unit = 'r'; gaugeV = V.r60; hist = V.histCorr;
      sub = 'DXY <b>' + mjFmt(V.dxy, 2) + '</b> · BTC <b>$' + mjFmt(V.btc, 0) + '</b> (3년 고점 대비 <b>' + mjSigned(V.dd, 1) + '%</b>) · 가격 r ' + mjSigned(V.pr60, 2) + ' · ' + cfg.sub;
    } else if (id === 'vix') {
      val = mjFmt(V.vix, 2); gaugeV = V.vix; hist = V.histVix;
      chg = V.chgVix == null ? '' : ('전일 ' + mjSigned(V.chgVix, 2) + '%');
      chg = chg ? '<span class="mj-fc-chg ' + (V.chgVix > 0 ? 'up' : (V.chgVix < 0 ? 'dn' : '')) + '">' + chg + '</span>' : '';
      sub = cfg.sub;
    }

    h += '<article class="mj-fc lv-' + (lv || 'na') + '" id="mjFc-' + id + '">';
    h += '<div class="mj-fc-top"><div class="mj-fc-name"><span aria-hidden="true">' + cfg.ic + '</span><b>' + cfg.name + '</b><small>' + cfg.tag + '</small></div>' + badge + '</div>';
    h += '<div class="mj-fc-val"><b>' + val + '</b>' + (unit ? '<em>' + unit + '</em>' : '') + chg + '</div>';
    h += '<p class="mj-fc-sub">' + sub + '</p>';
    h += mjGaugeHtml(id, gaugeV, cfg.g.lo, cfg.g.hi, marks, lv);
    h += '<div class="mj-g-txt"><span>' + cfg.gt[0] + '</span><span class="kill">' + cfg.gt[1] + '</span><span>' + cfg.gt[2] + '</span></div>';
    h += mjSparkSvg(hist, MJ_COL[lv] || '#7FA1C3', th);
    h += '<p class="mj-fc-desc">' + cfg.desc + '</p>';
    h += '</article>';
    return h;
  }

  function mjKillHtml(V) {
    var box = $('#mjKsRules'); if (!box) return;
    var k1a = V.us10y != null ? V.us10y > 5.20 : null, k1b = V.dxy != null ? V.dxy > 108.5 : null;
    var hit1 = (k1a === true) || (k1b === true);
    var hit2 = V.frde != null ? V.frde >= 160 : false;
    var hit3 = V.jpy != null ? V.jpy >= 164 : false;
    var k4a = V.krw != null ? V.krw >= 1380 : null, k4b = V.jpkrBp != null ? V.jpkrBp >= 25 : null;
    var hit4 = (k4a === true) && (k4b === true), half4 = !hit4 && ((k4a === true) || (k4b === true));
    var rules = [
      { no: '①', name: '글로벌 유동성 경보', cond: 'US10Y &gt; 5.20% 또는 DXY &gt; 108.5', hit: hit1, cls: hit1 ? 'hit' : '',
        st: hit1 ? '발동' : '대기',
        detail: '미국채 10Y ' + (V.us10y == null ? '—' : V.us10y.toFixed(2) + '% (여유 ' + Math.abs(5.20 - V.us10y).toFixed(2) + '%p)') + ' · DXY ' + (V.dxy == null ? '—' : V.dxy.toFixed(2) + ' (여유 ' + Math.abs(108.5 - V.dxy).toFixed(2) + ')') },
      { no: '②', name: '유럽 재정 위기 전이 경보', cond: 'FR-DE 10Y ≥ 160bp', hit: hit2, cls: hit2 ? 'hit' : '',
        st: hit2 ? '발동' : '대기',
        detail: 'FR-DE 10Y ' + (V.frde == null ? '—' : V.frde.toFixed(1) + 'bp (여유 ' + Math.abs(160 - V.frde).toFixed(1) + 'bp)') },
      { no: '③', name: '일본발 환율·자본 역류 경보', cond: 'USD/JPY ≥ 164엔', hit: hit3, cls: hit3 ? 'hit' : '',
        st: hit3 ? '발동' : '대기',
        detail: '달러/엔 ' + (V.jpy == null ? '—' : V.jpy.toFixed(2) + '엔 (여유 ' + Math.abs(164 - V.jpy).toFixed(2) + '엔)') },
      { no: '④', name: '한국 수급 이탈 경보', cond: 'USD/KRW ≥ 1,380원 AND JP-KR 30Y ≥ +25bp', hit: hit4, cls: hit4 ? 'hit' : (half4 ? 'one' : ''),
        st: hit4 ? '발동' : (half4 ? '1/2 충족' : '대기'),
        detail: '원/달러 ' + (V.krw == null ? '—' : V.krw.toFixed(2) + '원 (여유 ' + Math.abs(1380 - V.krw).toFixed(2) + '원)') + ' · JP-KR 30Y ' + (V.jpkrBp == null ? '—' : mjSigned(V.jpkrBp, 1) + 'bp (' + (V.jpkrBp >= 25 ? '충족' : '여유 ' + Math.abs(25 - V.jpkrBp).toFixed(1) + 'bp') + ')') }
    ];
    var nHit = 0;
    rules.forEach(function (r) { if (r.hit) nHit++; });
    box.innerHTML = rules.map(function (r) {
      return '<div class="mj-ksr ' + r.cls + '"><span class="no" aria-hidden="true">' + r.no + '</span>' +
        '<div class="tx"><b>' + r.name + '</b><span>' + r.cond + '</span><span>' + r.detail + '</span></div>' +
        '<span class="st">' + r.st + '</span></div>';
    }).join('');

    var g1 = V.us10y != null && V.us10y < 4.85, g2 = V.dxy != null && V.dxy < 104, g3 = V.frde != null && V.frde < 125;
    var gN = (g1 ? 1 : 0) + (g2 ? 1 : 0) + (g3 ? 1 : 0);
    var ksN = $('#mjKsN'); if (ksN) ksN.textContent = nHit + '/4';
    var ksBox = $('#mjKs'); if (ksBox) { ksBox.classList.toggle('alert', nHit > 0); ksBox.classList.toggle('green', gN >= 2 && nHit === 0); }
    var glN = $('#mjGlN'); if (glN) glN.textContent = gN + '/3';
    var gl = $('#mjGl'); if (gl) gl.classList.toggle('on', gN >= 2);
    var glS = $('#mjGlS');
    if (glS) glS.innerHTML = '미국채 10Y &lt; 4.85% · DXY &lt; 104 · FR-DE &lt; 125bp 중 2개 이상 충족이면 매수 전환 검토' +
      (gN >= 2 ? ' → <b style="color:#0F7A46">지금 ' + gN + '/3 충족 · 매수 전환 검토</b>' : '');
  }

  function mjFinRender() {
    var box = $('#mjCards'); if (!box) return;
    var V = mjVals();
    var lv = {
      us10y: mjTier(V.us10y, MJ_IDX[0].cuts),
      dxy: mjTier(V.dxy, MJ_IDX[1].cuts),
      frde: mjTier(V.frde, MJ_IDX[2].cuts),
      jpy: mjTier(V.jpy, MJ_IDX[3].cuts),
      krw: mjTier(V.krw, MJ_IDX[4].cuts),
      jpkr: mjTier(V.jp30, MJ_IDX[5].cuts),
      dxybtc: mjCorrLevel(V.dxy, V.r60, V.dd),
      vix: mjTier(V.vix, MJ_IDX[7].cuts)
    };
    box.innerHTML = MJ_IDX.map(function (c) { return mjCardHtml(c, V, lv[c.id]); }).join('');
    mjKillHtml(V);
    var asof = $('#mjAsOf');
    if (asof) {
      if (MJ.live && MJ.live.at) {
        var d = new Date(MJ.live.at);
        asof.textContent = '실시간 ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ' 갱신';
      } else {
        asof.textContent = '스냅샷 ' + MJ_SNAP.asOf + ' 기준';
      }
    }
  }

  /* 실시간 갱신 (독립 공개판, 2026-12-31)
     ① CNBC 공개 시세 API 한 번에: 미국 10Y·FR 10Y·DE 10Y·JP 30Y·DXY·VIX·USD/JPY·USD/KRW·BTC (CORS 허용)
     ② CNBC 가 막히면 공개 Yahoo spark(1년·3년)를 공개 CORS 프록시 체인으로 받아 계산(폴백)
     · 사설 Worker(/api/market-quote 등)는 쓰지 않는다 — 실패하면 조용히 MJ_SNAP 스냅샷을 그대로 둔다. */
  function mjNumOf(x) {
    var v = parseFloat(String(x == null ? '' : x).replace(/[%,+\s]/g, ''));
    return isFinite(v) ? v : null;
  }
  function mjCnbcApply(j, out) {
    var arr = (j && j.FormattedQuoteResult && j.FormattedQuoteResult.FormattedQuote) || [];
    var q = {};
    arr.forEach(function (x) { if (x && x.symbol) q[x.symbol] = x; });
    function last(s) { return mjNumOf(q[s] && q[s].last); }
    function pc(s) { return mjNumOf(q[s] && q[s].change_pct); }
    var us10 = last('US10Y-US'), fr = last('FR10Y-FR'), de = last('DE10Y-DE'), jp30 = last('JP30Y-JP');
    var dxy = last('.DXY'), vix = last('.VIX'), jpy = last('JPY='), krw = last('KRW='), btc = last('BTC=');
    if (us10 != null) out.us10y = { v: us10, chg: pc('US10Y-US'), hist: null };
    if (fr != null && de != null) out.frde = { fr: fr, de: de, bp: Math.round((fr - de) * 1000) / 10 };
    if (jp30 != null) out.jpkr = { jp30: jp30, kr30: MJ_SNAP.jpkr.kr30, kr30date: MJ_SNAP.jpkr.kr30date };
    if (dxy != null) out.dxy = { v: dxy, chg: pc('.DXY'), hist: null };
    if (vix != null) out.vix = { v: vix, chg: pc('.VIX'), hist: null };
    if (jpy != null) out.jpy = { v: jpy, chg: pc('JPY='), hist: null };
    if (krw != null) out.krw = { v: krw, chg: pc('KRW='), hist: null };
    if (dxy != null && btc != null) out.dxybtc = { dxy: dxy, btc: btc };
  }
  /* 폴백: 공개 Yahoo spark 1년(지수·환율·VIX) + 3년(DXY·BTC 60일 롤링 상관) — 공개 CORS 프록시 체인 경유 */
  function mjYahooApply(out) {
    var p1 = proxyGet(MJ_Y1 + '&_=' + Date.now(), 9000).then(function (d) {
      function take(key, sym, dec) {
        var node = d && d[sym]; if (!node) return null;
        var cl = (node.close || []).filter(function (x) { return x != null && isFinite(x); });
        if (cl.length < 2) return null;
        var v = +cl[cl.length - 1], pv = +cl[cl.length - 2];
        var hist = [], n = cl.length, step = Math.max(1, Math.floor(n / 60));
        for (var i = 0; i < n; i += step) hist.push(+cl[i]);
        if (hist[hist.length - 1] !== v) hist.push(v);
        out[key] = { v: Math.round(v * Math.pow(10, dec)) / Math.pow(10, dec), chg: pv ? Math.round((v - pv) / pv * 10000) / 100 : null, hist: hist };
      }
      take('us10y', '^TNX', 3); take('dxy', 'DX-Y.NYB', 3); take('jpy', 'JPY=X', 3); take('krw', 'KRW=X', 2); take('vix', '^VIX', 2);
      if (out.us10y && !out.us10y.v) delete out.us10y;
    }).catch(function () { return null; });

    var p3 = proxyGet(MJ_Y3 + '&_=' + Date.now(), 10000).then(function (d) {
      var a = d && d['DX-Y.NYB'], b = d && d['BTC-USD'];
      if (!a || !b) return;
      var at = a.timestamp || [], ac = a.close || [], bt = b.timestamp || [], bc = b.close || [];
      var mb = {}, i, c, k;
      for (i = 0; i < bt.length; i++) { c = bc[i]; if (c == null || !isFinite(c) || c <= 0) continue; mb[Math.floor(+bt[i] / 86400)] = +c; }
      var X = [], Y = [];
      for (i = 0; i < at.length; i++) {
        c = ac[i]; if (c == null || !isFinite(c) || c <= 0) continue;
        k = Math.floor(+at[i] / 86400); if (mb[k] == null) continue;
        X.push(+c); Y.push(mb[k]);
      }
      var n = X.length; if (n < 66) return;
      var rx = [], ry = [];
      for (i = 1; i < n; i++) { rx.push(Math.log(X[i] / X[i - 1]) * 100); ry.push(Math.log(Y[i] / Y[i - 1]) * 100); }
      function pear(p, q, off, m) {
        var sa = 0, sb = 0, j, x, y, va = 0, vb = 0, cv = 0;
        for (j = 0; j < m; j++) { sa += p[off + j]; sb += q[off + j]; }
        var ma = sa / m, mb2 = sb / m;
        for (j = 0; j < m; j++) { x = p[off + j] - ma; y = q[off + j] - mb2; va += x * x; vb += y * y; cv += x * y; }
        if (!(va > 0) || !(vb > 0)) return null;
        return cv / Math.sqrt(va * vb);
      }
      var rAll = [], prAll = [];
      for (i = 60; i <= n - 1; i++) { var rv = pear(rx, ry, i - 60, 60); if (rv != null) rAll.push(rv); }
      for (i = 0; i <= n - 60; i++) { var pv2 = pear(X, Y, i, 60); if (pv2 != null) prAll.push(pv2); }
      if (!rAll.length) return;
      var hi = -Infinity; for (i = 0; i < n; i++) if (Y[i] > hi) hi = Y[i];
      var hist = rAll.slice(-60).map(function (x) { return Math.round(x * 1000) / 1000; });
      out.dxybtc = { dxy: Math.round(X[n - 1] * 1000) / 1000, btc: Math.round(Y[n - 1] * 100) / 100,
        r60: Math.round(rAll[rAll.length - 1] * 10000) / 10000,
        pr60: prAll.length ? Math.round(prAll[prAll.length - 1] * 10000) / 10000 : null,
        dd: Math.round((Y[n - 1] / hi - 1) * 1000) / 10, hist: hist };
    }).catch(function () { return null; });
    return Promise.all([p1, p3]);
  }
  function mjFinFetch() {
    if (MJ.busy) return;
    MJ.busy = 1;
    var out = {};
    var pC = withTimeout(fetch(MJ_CNBC, { cache: 'no-store' }), 9000)
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (j) { mjCnbcApply(j, out); return true; })
      .catch(function () { return false; });

    pC.then(function (cnbcOk) {
      var has = false;
      ['us10y', 'dxy', 'jpy', 'krw', 'vix', 'frde', 'jpkr'].forEach(function (k) { if (out[k]) has = true; });
      if (has) return null;
      return mjYahooApply(out);      // CNBC 실패 시에만 공개 Yahoo 폴백 (조용히)
    }).then(function () {
      MJ.busy = 0;
      if (out.us10y && !out.us10y.hist) out.us10y.hist = (MJ_SNAP.us10y && MJ_SNAP.us10y.hist) || null;
      var got = false;
      ['us10y', 'dxy', 'jpy', 'krw', 'vix', 'frde', 'jpkr', 'dxybtc'].forEach(function (k) { if (out[k]) { got = true; } });
      if (!got) return;
      var prev = MJ.live || {};
      var next = {};
      ['us10y', 'dxy', 'jpy', 'krw', 'vix', 'frde', 'jpkr', 'dxybtc'].forEach(function (k) { next[k] = out[k] || prev[k] || null; });
      next.at = Date.now();
      MJ.live = next; MJ.at = Date.now();
      mjFinRender();
    }).catch(function () { MJ.busy = 0; });
  }
  function mjFinEnsure(force) {
    if (MJ.busy) return;
    if (!force && MJ.at && Date.now() - MJ.at < 3 * 60000) { mjFinRender(); return; }
    mjFinFetch();
  }

  function mjRates() {
    var a = (typeof data !== 'undefined' && data && data.aptAuction) || null;
    var br = $('#mjBaseRate'), lr = $('#mjLoanRate');
    if (!a) return;
    if (br && a.baseRate != null) br.textContent = (+a.baseRate).toFixed(2).replace(/0$/, '') + '%';
    if (lr && a.loanRate != null) lr.textContent = (+a.loanRate).toFixed(2).replace(/0$/, '') + '%';
  }

  /* ── 부동산 4개 노드를 이 화면으로 옮겨 끼우고(재사용) 돌려놓는다 ── */
  function majorMount() {
    var s;
    s = $('#seoulSupply'); if (s) { var h1 = $('#mjHostSupply'); if (h1 && s.parentNode !== h1) h1.appendChild(s); }
    s = $('#seoulJeonse'); if (s) { var h2 = $('#mjHostJeonse'); if (h2 && s.parentNode !== h2) h2.appendChild(s); }
    s = $('#aptChartCard'); if (s) { var h3 = $('#mjHostAuction'); if (h3 && s.parentNode !== h3) h3.appendChild(s); }
    s = $('#seoulListings'); if (s) { var h4 = $('#mjHostListings'); if (h4 && s.parentNode !== h4) h4.appendChild(s); }
  }
  function majorRestore() {
    var b = $('#slBundle');
    if (b) {
      var sl = $('#seoulListings'), sj = $('#seoulJeonse'), sp = $('#seoulSupply');
      if (sl && sl.parentNode !== b) b.appendChild(sl);
      if (sj && sj.parentNode !== b) b.appendChild(sj);
      if (sp && sp.parentNode !== b) b.appendChild(sp);
    }
    var h = $('#aptChartHome'), c = $('#aptChartCard');
    if (h && c && c.parentNode !== h) h.appendChild(c);
  }
  function mjTab(tab, noRender) {
    if (tab !== 'fin') tab = 're';
    MJ.tab = tab;
    $$('#mjTabs [data-mjtab]').forEach(function (b) {
      var on = b.getAttribute('data-mjtab') === tab;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var pr = $('#mjPaneRe'), pf = $('#mjPaneFin');
    if (pr) pr.hidden = tab !== 're';
    if (pf) pf.hidden = tab !== 'fin';
    /* 페이지 공통 하단 링크는 부동산 탭에서만 — 금융자산 탭은 #mjPaneFin 안의 버튼 한 세트만 보인다 */
    var fl = document.querySelector('.mj-foot-links');
    if (fl) fl.hidden = tab === 'fin';
    if (tab === 'fin') { if (!noRender) mjFinRender(); mjFinEnsure(false); }
    else if (!noRender) {
      requestAnimationFrame(function () { try { sjRender(); spRender(); apcRender(); } catch (e) {} });
    }
  }
  function majorEnter() {
    mjRates();
    mjTab(MJ.tab || 're', true);
    try { apcRender(); } catch (e) {}
    try { slEnsure(); } catch (e) {}
    try { sjEnsure(); } catch (e) {}
    try { spEnsure(); } catch (e) {}
    try { aptAuctionFetch(false); } catch (e) {}
    if ((MJ.tab || 're') === 're') requestAnimationFrame(function () { try { sjRender(); spRender(); apcRender(); } catch (e) {} });
    mjFinRender();
    mjFinEnsure(false);
  }
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var b = t.closest('#mjTabs [data-mjtab]');
    if (b) { e.preventDefault(); mjTab(b.getAttribute('data-mjtab')); return; }
  });
  /* 주요지수 화면에 머무는 동안 1분마다 금융자산 실시간 값을 다시 받아 온다 */
  setInterval(function () { if (currentView === 'major' && Date.now() - MJ.at > 60000) mjFinFetch(); }, 60000);
  mjFinRender();


})();
