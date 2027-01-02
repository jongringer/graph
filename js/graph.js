/* ══════════════════════════════════════════════════════════════════════════
   📊 주요지수 그래프 — 독립 공개 페이지 스크립트
   비서실 v453(b816ed4) 「주요지수 그래프」의 코드(부동산 4개 그래프 · 금융시장 8개 지수)를 그대로 추출
   · 🏠 부동산: #seoulSupply · #seoulJeonse · #aptChartCard · #seoulListings (원래 렌더 함수 재사용)
   · 💰 금융시장: MJ_SNAP 스냅샷 즉시 표시 → CNBC 공개 시세로 실시간 갱신(실패 시 Yahoo 폴백, 그다음 스냅샷 유지)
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

  /* ── 페이지 진입: 경매 데이터 → 부동산 4개 그래프 렌더 · 금융시장 스냅샷 즉시 표시 ── */
  function graphEnter() {
    mjRates();
    mjTab('fin', true);
    try { m7Ensure(); } catch (e) {}
    try { apcRender(); } catch (e) {}
    try { aptAuctionFetch(true); } catch (e) {}
    setTimeout(function () { try { mjRates(); } catch (e) {} }, 700);
    setTimeout(function () { try { mjRates(); } catch (e) {} }, 2200);
    try { slEnsure(); } catch (e) {}
    try { sjEnsure(); } catch (e) {}
    try { spEnsure(); } catch (e) {}
    try { weeklyEnsure(); } catch (e) {}
    requestAnimationFrame(function () {
      try { sjRender(); } catch (e) {}
      try { spRender(); } catch (e) {}
      try { apcRender(); } catch (e) {}
      try { wkChartDraw(); } catch (e) {}
    });
    mjFinRender();
    mjFinEnsure(false);
    try { m7Ensure(); } catch (e) {}
  }
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    if (t.closest('#apcZoom')) { e.preventDefault(); apcToggle(); return; }
  });
  window.addEventListener('resize', function () { clearTimeout(window.__grRt); window.__grRt = setTimeout(function () { try { apcRender(); } catch (e) {} try { wkChartDraw(); } catch (e) {} try { m7RedrawAll(); } catch (e) {} try { r8RedrawAll(); } catch (e) {} }, 200); });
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
    try { if (typeof wkChartDraw === 'function') wkChartDraw(); } catch (e) {}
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
     · 💰 금융시장: asset-monitor 의 킬 스위치 4종 + 위험·주의 감시 지수 8개.
       열자마자 MJ_SNAP(2026-12-31 07:06 KST 스냅샷)으로 채우고, 뒤에서 Yahoo spark(1y/3y) + CNBC 국채 API 로 갱신한다.
       기준값은 asset-monitor v62 (5단계: 미국채 10년물 4.85/5.00/5.20/5.40 · DXY 104.27/105.00/106.16/108.50 ·
       원/달러 1340/1360/1380/1420 · FR-DE 80/140/175bp · 달러/엔 158/162/164엔 · JP30Y 3.80/4.00/4.20% ·
       킬 스위치 ① US10Y>5.20 or DXY>108.5 ② FR-DE≥160 ③ USD/JPY≥164 ④ USD/KRW≥1380 & JP-KR 30Y≥+25bp ·
       그린라이트 US10Y<4.85 · DXY<104 · FR-DE<125 중 2개 이상).
     ══════════════════════════════════════════════════════════════════════ */
  var MJ = { tab: 'fin', at: 0, busy: 0, live: null };
  var MJ_SNAP = {"asOf":"12/31 07:06","us10y":{"v":5.056,"chg":-0.16,"hist":[4.13,4.179,4.187,4.231,4.239,4.241,4.21,4.172,4.079,4.033,4.056,4.136,4.285,4.281,4.328,4.319,4.291,4.256,4.25,4.31,4.378,4.392,4.481,4.667,4.493,4.455,4.552,4.487,4.451,4.392,4.485,4.539,4.545,4.628,4.641,4.686,4.66,4.641,4.653,4.639,4.796,4.806,4.961,4.998,5.162,5.237,5.277,5.217,5.136,4.988,4.929,4.837,4.998,5.103,4.918,5.054,5.004,4.883,4.971,5.028,5.056],"at":"12/30 미장 마감"},"dxy":{"v":106.979,"chg":0.16,"hist":[98.24,98.58,98.86,99.39,97.6,96.99,97.82,96.83,97.7,97.88,99.05,99.18,100.36,99.23,99.6,99.65,99.13,98.12,98.05,98.51,98.21,98.25,98.48,99.3,99.17,99.22,100.05,99.75,100.85,101.43,100.86,100.94,100.5,101.18,101.51,99.96,99.6,99.96,98.83,98.92,99.67,98.84,99.46,100.22,101.29,102.1,102.24,102.18,101.98,101.81,101.88,101.55,102.91,103.49,104.32,104.72,104.64,105.51,106.05,106.37,106.979],"at":"12/30 뉴욕 마감"},"jpy":{"v":162.356,"chg":-0.14,"hist":[156.013,156.626,158.149,157.535,158.501,153.096,156.917,154.482,153.609,154.635,156.633,157.534,159.206,159.795,158.718,158.579,159.683,159.68,159.161,159.747,160.184,156.508,157.671,158.861,158.954,159.353,159.99,160.527,160.6,161.599,162.628,162.088,161.878,162.512,163.832,163.3,157.6,159.265,159.34,159.139,160.122,155.66,154.482,156.014,157.464,157.404,157.963,158.203,157.806,156.494,157.833,158.469,158.705,159.523,158.931,159.561,160.935,161.094,162.144,161.609,162.356],"at":"12/30 뉴욕 마감"},"krw":{"v":1335.31,"chg":-0.14,"hist":[1434.71,1445.56,1455.24,1471.58,1463.26,1429.27,1460.11,1455.33,1440.23,1442.2,1438.5,1479.51,1470.58,1505.25,1497.31,1503.33,1507.85,1482.18,1465.15,1479.95,1487.38,1444.45,1492.99,1492.32,1514.79,1506.84,1533.07,1525.05,1525.42,1535.25,1548.61,1528.76,1498.48,1487.39,1474.04,1442.28,1421.16,1412.18,1414.73,1380.76,1377.11,1355.41,1348.17,1376.6,1350.36,1350.5,1343.75,1340.84,1333.43,1325.99,1340.34,1342.9,1341.91,1335.67,1344.31,1331.47,1316.39,1317.1,1353.2,1336.33,1335.31],"at":"12/30 서울 주간 종가"},"vix":{"v":16.82,"chg":8.17,"hist":[14.33,14.75,15.12,15.86,16.15,17.44,21.77,17.65,20.23,17.93,23.57,25.5,23.51,26.78,27.44,24.54,19.49,18.17,19.5,18.02,18.29,17.19,17.26,17.44,16.29,15.77,18.92,17.68,17.28,18.41,16.15,15.84,16.73,16.64,18.21,15.86,15.46,14.25,16.01,15.21,15.2,15.72,17.1,14.81,14.87,16.39,15.08,15.27,17.31,18.39,19.42,28.18,18.7,24.56,26.36,21.96,23.26,23.25,20.38,15.68,16.82],"at":"12/30 뉴욕 마감"},"frde":{"fr":4.7247,"de":3.2957,"bp":142.9,"at":"12/30 유럽 마감"},"jpkr":{"jp30":4.138,"kr30":3.825,"kr30date":"2026-12-22","bp":31.3,"at":"12/31 03:25 JP30Y"},"dxybtc":{"dxy":106.979,"btc":48979.47,"r60":-0.1813,"pr60":-0.9515,"dd":-60.7,"hist":[-0.284,-0.283,-0.288,-0.28,-0.288,-0.305,-0.326,-0.323,-0.309,-0.309,-0.312,-0.312,-0.303,-0.307,-0.338,-0.332,-0.331,-0.297,-0.288,-0.281,-0.274,-0.298,-0.284,-0.28,-0.265,-0.28,-0.271,-0.184,-0.201,-0.187,-0.192,-0.207,-0.21,-0.183,-0.112,-0.075,-0.078,-0.079,-0.004,0.002,-0.009,-0.026,0.04,0.012,0.003,-0.012,-0.11,-0.11,-0.112,-0.121,-0.11,-0.128,-0.122,-0.118,-0.128,-0.132,-0.156,-0.177,-0.179,-0.181],"at":"12/30"}};

  /* 독립 공개판: CNBC 공개 시세 한 번에 — 미 10Y · FR 10Y · DE 10Y · JP 30Y · DXY · VIX · USD/JPY · USD/KRW · BTC (CORS 허용) */
  var MJ_CNBC = 'https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=' + encodeURIComponent('US10Y-US|FR10Y-FR|DE10Y-DE|JP30Y-JP|.DXY|.VIX|JPY=|KRW=|BTC=') + '&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json';
  var MJ_Y1 = 'https://query1.finance.yahoo.com/v8/finance/spark?symbols=' + encodeURIComponent('^TNX,DX-Y.NYB,JPY=X,KRW=X,^VIX') + '&range=1y&interval=1d';
  var MJ_Y3 = 'https://query1.finance.yahoo.com/v8/finance/spark?symbols=' + encodeURIComponent('DX-Y.NYB,BTC-USD') + '&range=3y&interval=1d';

  /* 금융시장 8개 — cuts 는 asset-monitor 기준값 그대로. tiers=5 → 안정·경계·주의·위험·발작 / tiers=4 → 안정·주의·위험·발작 */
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
    if (typeof R8 === 'undefined' || !R8) return;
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
    R8.last = { V: V, lv: lv };
    MJ_IDX.forEach(function (c) { var st = R8.state[c.id]; if (st) st.hover = -1; });
    box.innerHTML = r8Sorted(V, lv).map(function (c) { return r8CardHtml(c, V, lv[c.id]); }).join('');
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
    if (!R8.data) { try { r8Ensure(); } catch (e) {} }
    requestAnimationFrame(function () { try { r8DrawAll(); } catch (e) {} });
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
    /* 페이지 공통 하단 링크는 부동산 탭에서만 — 금융시장 탭은 #mjPaneFin 안의 버튼 한 세트만 보인다 */
    var fl = document.querySelector('.mj-foot-links');
    if (fl) fl.hidden = tab === 'fin';
    if (tab === 'fin') { if (!noRender) mjFinRender(); mjFinEnsure(false); try { m7Ensure(); } catch (e) {} if (M7.data) requestAnimationFrame(function () { try { m7RedrawAll(); } catch (e) {} }); }
    else if (!noRender) {
      requestAnimationFrame(function () { try { sjRender(); spRender(); apcRender(); } catch (e) {} try { wkChartDraw(); } catch (e) {} });
    }
  }
  function majorEnter() {
    mjRates();
    mjTab(MJ.tab || 'fin', true);
    try { apcRender(); } catch (e) {}
    try { slEnsure(); } catch (e) {}
    try { sjEnsure(); } catch (e) {}
    try { spEnsure(); } catch (e) {}
    try { weeklyEnsure(); } catch (e) {}
    try { aptAuctionFetch(false); } catch (e) {}
    if ((MJ.tab || 're') === 're') requestAnimationFrame(function () { try { sjRender(); spRender(); apcRender(); } catch (e) {} });
    mjFinRender();
    mjFinEnsure(false);
    try { m7Ensure(); } catch (e) {}
  }
  /* ══════════════════════════════════════════════════════════════════════════
     🗺️ 주간 아파트 매매가격 변동률 지도 (한국부동산원 주간 아파트가격 동향)
     비서실 v453 「관심 아파트 → 주간 변동률」 위젯을 그대로 추출·포팅 (2026-12-31).
     · 헤더(WEEKLY · 한국부동산원 · 기준일 배지) · 연도 선택 · 주간변동률/연간변동률 토글 · 주차 칩
     · 서울 전체 / 수도권 전체 요약 카드 · 서울·수도권·세종 SVG 지도(색상 음영 · 지역명·변동률 라벨 · <title> 상세)
     · 핀치 줌/이동 · 2006~현재 서울·수도권·대출금리 추이 그래프
     · 데이터: https://jongringer.github.io/auction/data/weekly-apt.json 우선 → data/weekly-apt.json(로컬 사본) 폴백
       → 실패 시 내장 WEEKLY_FALLBACK → 기기에 캐시(graph_weekly_apt.v1). 사설 API·개인 정보 없음.
     ══════════════════════════════════════════════════════════════════════════ */
  var WEEKLY_GEO = {"w": 980, "h": 1033, "regions": [{"name": "강동구", "key": "강동구", "d": "M751.1,372.5L755.5,373.0L758.8,368.9L762.4,366.5L776.6,360.0L793.1,355.0L800.2,351.8L814.7,342.9L819.1,343.3L826.1,342.8L830.6,340.9L829.4,343.8L828.0,344.7L827.8,346.4L828.7,351.0L830.8,354.4L832.6,359.4L833.2,365.3L835.9,371.6L835.2,384.1L837.4,385.9L836.8,391.4L837.0,393.8L837.9,394.9L837.6,395.6L835.4,395.9L833.7,394.0L832.3,393.7L828.1,395.9L824.0,395.3L820.6,396.5L817.7,395.8L816.5,397.3L812.8,396.2L809.4,401.4L805.2,406.2L800.9,413.2L800.6,420.4L796.0,425.7L793.7,431.6L791.4,431.7L790.1,435.7L790.4,439.3L789.9,439.4L758.5,422.3L760.1,418.8L763.6,406.2L757.8,402.5L746.8,398.5L749.9,392.3L752.1,383.3L752.1,375.2Z", "x": 792.8, "y": 386.6}, {"name": "송파구", "key": "송파구", "d": "M694.3,426.9L701.6,429.0L707.4,429.2L715.6,427.9L725.4,424.3L733.5,423.0L746.8,398.5L757.8,402.5L763.6,406.2L760.1,418.8L758.5,422.3L790.9,440.2L789.9,441.6L783.9,441.7L784.5,442.6L788.4,444.4L788.6,446.0L786.8,445.9L785.6,446.6L784.5,450.4L784.2,452.4L785.8,454.9L785.2,456.5L785.6,457.2L789.6,458.8L791.1,460.3L793.7,460.6L796.7,458.7L798.9,460.8L804.5,462.7L805.9,460.9L807.3,463.0L809.6,463.9L810.6,465.2L809.6,469.5L808.7,470.5L808.8,474.5L807.1,477.5L806.7,480.3L804.1,483.2L798.8,484.7L796.1,494.3L795.8,498.9L792.2,501.7L786.8,501.9L786.3,504.9L785.2,504.6L784.2,506.2L783.0,506.6L777.1,504.3L775.8,503.0L772.8,503.6L772.7,509.7L774.8,510.4L778.6,513.0L775.2,515.1L770.4,515.1L765.7,512.6L766.0,516.5L762.4,519.3L762.4,516.0L760.3,511.3L748.6,491.9L750.1,491.0L747.2,485.2L742.0,478.9L737.7,475.6L731.0,472.0L703.4,463.4L698.1,458.2L696.1,449.7L694.5,434.8L693.7,433.3Z", "x": 753.8, "y": 457.8}, {"name": "강남구", "key": "강남구", "d": "M681.5,420.7L694.3,426.9L693.7,433.3L694.5,434.8L696.1,449.7L697.8,457.8L699.5,460.2L703.4,463.4L731.0,472.0L739.5,476.8L746.1,483.3L750.1,491.0L748.6,491.9L759.1,509.3L762.4,516.2L762.6,518.7L761.4,520.6L756.1,524.5L755.6,529.5L754.2,529.5L751.8,527.7L750.8,526.6L751.5,525.7L742.8,523.4L740.3,524.0L740.9,525.6L739.3,527.9L735.5,528.8L734.8,528.3L732.7,529.3L731.1,527.9L730.1,523.5L728.8,521.7L726.8,520.6L724.2,516.4L723.1,516.6L721.8,514.9L720.6,514.5L720.1,512.3L718.0,511.3L716.8,509.5L715.9,507.5L716.7,503.8L715.6,503.4L710.8,504.4L706.9,504.2L705.4,506.1L702.9,507.5L701.3,504.5L699.6,504.7L697.8,503.8L697.1,505.9L688.8,507.5L688.4,512.5L687.7,513.5L684.4,513.2L681.1,514.4L680.3,513.8L678.1,513.9L675.4,511.7L673.5,511.8L672.9,511.2L674.7,509.6L667.3,500.7L662.7,487.9L653.8,489.4L638.2,448.6L636.9,449.1L638.1,448.4L633.5,431.5L626.4,422.7L636.5,412.3L642.4,407.5L648.6,405.6L668.4,415.5L669.6,412.8L672.2,415.4Z", "x": 689.0, "y": 469.8}, {"name": "서초구", "key": "서초구", "d": "M626.4,422.7L633.5,431.5L638.1,448.4L636.9,449.1L638.2,448.6L653.8,489.4L662.7,487.9L667.3,500.7L674.7,509.6L672.9,511.2L673.5,511.8L675.4,511.7L679.0,514.2L680.3,513.8L681.7,514.3L682.3,513.6L684.4,513.2L687.7,513.5L688.4,512.5L688.8,507.5L697.1,505.9L697.8,503.8L699.6,504.7L701.3,504.5L702.9,507.5L705.4,506.1L706.9,504.2L710.8,504.4L715.6,503.4L716.7,503.8L715.9,507.5L718.0,511.3L720.1,512.3L720.6,514.5L721.8,514.9L722.3,516.0L724.2,516.4L725.3,518.8L728.8,521.7L730.1,523.5L730.4,525.1L728.4,529.2L729.3,530.6L729.0,532.6L727.2,533.3L725.9,537.0L723.9,538.2L723.3,540.2L721.2,542.6L720.5,544.6L720.9,546.1L720.2,550.4L717.0,550.6L715.2,552.3L713.5,555.9L712.3,556.6L703.9,554.5L701.0,554.6L700.1,555.4L700.5,558.2L703.7,560.0L703.6,561.0L702.9,562.7L699.6,564.8L699.8,566.9L698.8,569.7L699.6,572.6L698.8,573.7L698.0,572.4L696.6,573.1L695.9,572.6L694.0,573.4L692.7,575.2L687.0,573.5L685.4,574.0L683.1,573.4L676.2,575.9L673.2,573.1L670.3,572.4L668.9,568.1L666.9,567.0L662.3,561.0L657.8,560.5L656.0,559.5L655.4,556.4L657.2,554.9L659.1,549.8L657.8,547.9L658.4,543.7L656.4,540.3L657.5,534.6L657.0,532.5L654.8,530.6L654.8,527.0L653.7,526.8L653.4,525.6L654.6,521.4L650.3,518.4L648.6,518.9L648.6,522.0L644.0,529.6L637.1,533.2L633.8,534.1L625.5,534.5L624.3,532.4L622.9,531.4L619.5,524.0L618.3,523.3L616.0,516.1L608.2,516.2L607.2,517.0L607.5,519.9L608.4,521.3L607.9,524.0L603.5,525.2L602.4,527.2L601.7,527.8L601.1,527.2L597.8,530.2L596.6,528.3L597.3,518.8L595.7,515.2L592.8,512.3L591.2,509.5L589.5,504.7L589.1,501.6L590.8,471.2L593.1,465.9L595.3,468.1L596.7,468.3L596.8,467.8L594.8,467.1L588.1,461.4L587.4,446.9L589.8,447.0L590.3,444.8L596.3,444.5L597.8,443.9L598.8,446.0L609.4,439.8L616.4,435.2L619.3,432.3L621.9,427.2Z", "x": 650.3, "y": 506.2}, {"name": "관악구", "key": "관악구", "d": "M561.3,475.2L562.9,475.0L564.0,475.8L564.3,478.8L563.7,480.6L564.9,483.3L564.7,484.9L565.5,485.7L564.2,491.1L567.7,494.8L568.4,496.7L570.2,497.8L573.4,501.6L575.1,501.7L575.5,503.6L583.4,501.8L589.3,501.6L590.5,507.9L592.8,512.3L596.5,516.6L597.3,518.8L596.4,526.7L597.8,530.2L590.0,532.7L590.0,535.5L588.3,537.1L588.2,538.1L585.8,539.6L584.3,541.5L582.6,542.0L579.8,546.5L576.2,546.6L574.1,547.8L572.3,547.9L571.5,548.8L568.2,549.4L567.3,551.7L567.6,554.8L566.0,556.8L561.8,557.0L560.7,558.9L557.4,559.6L554.2,558.9L549.3,560.1L548.1,559.6L544.4,561.9L540.9,561.9L539.6,563.6L537.2,564.4L535.8,562.2L535.3,558.9L536.1,557.7L534.7,555.5L532.5,553.2L526.9,549.4L526.4,544.8L524.1,542.5L523.9,541.2L520.6,538.5L519.5,538.4L517.2,535.9L516.3,531.6L515.5,532.3L512.8,532.0L509.3,530.8L507.1,531.0L506.1,530.3L506.3,525.0L504.5,521.2L505.6,519.2L504.0,518.6L503.0,517.2L498.8,507.9L502.0,506.2L502.5,504.7L503.6,504.6L503.0,503.1L503.4,501.1L503.0,499.2L500.4,499.2L499.7,497.9L499.7,496.3L500.9,496.0L500.7,495.0L489.5,497.5L488.0,495.9L492.7,488.8L496.0,488.8L502.4,486.5L509.7,482.0L518.6,481.1L518.8,479.6L519.6,479.7L520.2,478.7L520.0,476.5L521.4,475.7L522.4,473.4L528.6,476.6L531.3,476.3L533.6,477.8L536.9,478.1L537.3,479.7L540.0,477.6L542.1,477.8L542.0,477.1L546.7,474.8L548.9,475.4L550.4,476.9L552.6,477.4L555.2,479.5L559.3,478.3L561.0,477.1Z", "x": 545.3, "y": 516.2}, {"name": "동작구", "key": "동작구", "d": "M587.4,446.9L588.1,461.4L594.8,467.1L596.8,467.8L596.7,468.3L595.3,468.1L593.1,465.9L590.8,471.2L589.1,501.6L583.4,501.8L575.5,503.6L575.1,501.7L573.4,501.6L570.2,497.8L568.6,496.9L567.7,494.8L564.2,491.1L565.1,488.9L565.5,485.3L564.7,484.9L564.9,483.3L563.7,480.6L564.3,478.8L564.0,475.8L562.9,475.0L561.3,475.2L561.0,477.1L559.3,478.3L555.0,479.5L552.6,477.4L550.4,476.9L548.9,475.4L546.7,474.8L542.0,477.1L542.1,477.8L540.0,477.6L537.3,479.7L536.9,478.1L533.6,477.8L531.3,476.3L528.6,476.6L522.4,473.4L521.4,475.7L520.0,476.5L520.2,478.7L519.6,479.7L518.8,479.6L518.6,481.1L509.7,482.0L502.4,486.5L496.0,488.8L492.7,488.8L503.2,471.9L504.1,471.2L512.9,469.2L513.5,468.4L514.3,463.5L520.0,446.1L522.1,445.6L521.9,443.3L519.7,442.6L520.7,440.8L528.6,441.5L540.4,438.7L550.7,434.7L554.5,438.6L559.4,442.0L566.2,445.3L568.2,445.9Z", "x": 553.0, "y": 466.1}, {"name": "영등포구", "key": "영등포구", "d": "M476.1,388.2L489.6,397.5L496.3,400.8L524.7,408.6L531.4,409.7L546.2,423.9L547.4,426.5L547.7,429.2L550.7,434.7L540.4,438.7L528.6,441.5L520.7,440.8L519.7,442.6L521.9,443.3L522.1,445.6L520.0,446.1L514.3,463.5L513.5,468.4L512.9,469.2L504.1,471.2L503.2,471.9L492.7,488.8L489.3,487.8L485.7,484.8L484.4,482.5L482.1,474.7L480.8,469.8L480.5,461.7L481.1,454.1L482.7,453.0L480.0,451.0L478.9,451.0L475.9,447.0L463.4,439.7L464.7,426.7L466.2,425.0L471.8,422.3L474.5,418.2L476.4,418.7L478.2,414.5L478.0,410.3L473.0,398.6L471.6,398.3L471.1,397.2L470.5,394.2Z", "x": 501.0, "y": 434.4}, {"name": "금천구", "key": "금천구", "d": "M488.0,495.9L489.5,497.5L500.7,495.0L500.9,496.0L499.7,496.3L499.7,497.9L500.4,499.2L503.0,499.2L503.4,501.1L503.0,503.1L503.6,504.6L502.5,504.7L502.0,506.2L498.8,507.9L503.0,517.2L504.0,518.6L505.6,519.2L504.5,521.2L506.3,525.0L506.1,530.3L507.1,531.0L509.3,530.8L512.8,532.0L515.5,532.3L516.3,531.6L517.2,535.9L519.5,538.4L520.6,538.5L524.2,541.4L523.6,543.2L517.6,548.0L514.7,551.8L512.6,557.0L510.9,558.4L509.1,557.5L506.3,558.1L502.7,562.0L500.2,567.2L498.8,567.9L492.1,567.3L492.0,564.5L487.3,560.0L487.6,558.8L489.4,558.3L487.6,556.6L487.4,553.4L486.5,551.0L484.9,549.5L483.2,549.4L482.3,548.1L482.3,545.7L482.8,545.1L483.8,545.4L481.4,538.7L480.3,538.6L479.6,539.8L478.8,539.2L475.9,539.1L475.4,535.1L472.9,534.2L471.7,532.9L471.3,530.5L471.9,528.9L470.5,527.2L472.3,525.8L474.7,526.0L475.2,525.0L462.1,504.6L458.7,497.3L456.0,489.3L462.4,486.3L466.7,488.6L475.8,497.3L484.4,498.8L487.4,498.1Z", "x": 490.3, "y": 526.6}, {"name": "구로구", "key": "구로구", "d": "M396.1,452.8L401.4,452.9L401.6,451.7L403.9,452.2L403.3,455.1L405.1,457.6L410.1,460.9L410.4,464.6L411.8,465.7L412.8,465.4L412.8,463.3L412.0,462.9L413.2,462.6L412.3,461.2L413.5,461.1L415.5,459.5L414.8,457.1L415.7,455.8L417.7,457.0L417.9,458.3L419.7,457.8L420.7,456.9L420.5,455.2L421.6,454.1L421.2,453.2L422.9,452.2L425.5,452.0L427.2,450.0L429.7,449.5L433.1,450.1L434.1,451.7L437.1,450.3L439.5,455.3L442.7,454.2L444.1,453.0L442.4,455.3L443.8,457.9L446.6,457.0L450.9,458.1L451.9,456.6L454.5,457.3L456.0,452.5L462.1,443.6L463.4,439.7L475.9,447.0L478.9,451.0L480.0,451.0L482.7,453.0L481.1,454.1L480.5,461.7L480.8,469.8L482.1,474.7L484.4,482.5L485.7,484.8L489.3,487.8L492.7,488.8L488.3,495.4L487.4,498.1L482.8,498.8L475.8,497.3L473.7,495.9L471.4,492.5L464.9,487.3L462.4,486.3L457.6,488.2L458.0,486.3L460.5,484.8L460.6,484.2L459.1,482.5L458.1,483.4L457.0,482.8L455.3,483.6L455.0,481.4L456.1,480.7L456.7,481.5L457.2,479.4L455.0,480.1L451.8,478.1L451.2,474.9L450.1,473.0L448.8,473.8L448.4,476.3L445.3,479.0L441.7,480.4L436.6,487.4L433.4,488.4L431.7,492.0L430.3,493.5L427.9,494.0L425.0,492.8L422.8,493.8L422.1,495.0L421.3,506.0L420.2,505.7L420.1,504.8L419.2,505.1L418.4,504.3L414.9,504.6L414.1,503.1L410.9,504.1L409.2,503.7L404.6,499.9L403.1,500.3L400.9,502.5L395.7,501.9L392.2,503.7L392.3,502.4L389.8,499.6L389.6,495.6L390.1,493.4L389.3,489.9L389.5,487.9L393.0,486.1L394.5,484.5L393.5,481.1L388.4,478.5L387.5,478.6L384.2,476.0L383.2,476.2L381.1,470.8L381.7,468.6L384.8,469.4L389.3,466.7L389.5,464.6L392.1,462.4L393.3,459.4L392.8,458.4L393.8,456.6L393.4,453.6Z", "x": 435.5, "y": 474.0}, {"name": "강서구", "key": "강서구", "d": "M357.1,341.6L357.9,337.6L359.1,337.1L358.9,335.2L360.1,335.2L360.5,337.3L361.9,335.7L361.8,334.1L363.5,330.2L364.1,329.5L366.5,329.8L366.5,328.3L364.4,324.2L364.9,322.4L362.1,316.6L361.9,313.6L362.4,311.3L363.5,309.7L365.4,309.3L365.4,307.0L366.7,304.6L368.3,304.1L370.4,304.5L373.7,307.0L390.7,325.5L398.6,329.3L428.3,348.9L436.6,350.4L436.2,356.0L437.4,358.2L447.2,363.9L476.1,388.2L470.5,394.2L471.6,398.3L470.4,398.4L464.9,391.8L460.2,393.0L454.7,392.9L452.6,392.1L444.7,386.3L442.1,397.5L444.1,402.7L443.6,409.1L444.4,419.6L415.4,424.7L408.0,409.3L408.8,409.0L408.7,407.4L406.3,401.1L402.6,401.2L402.3,397.3L402.8,395.2L401.7,393.8L400.1,395.5L398.5,401.0L396.8,402.3L383.6,402.9L383.6,401.1L382.3,399.5L380.9,402.5L378.3,401.4L376.8,398.9L369.0,399.1L367.5,400.1L368.0,401.5L365.2,403.2L363.9,407.5L361.7,408.2L358.7,410.4L357.8,404.8L359.2,401.6L355.4,401.1L355.4,398.0L352.1,397.4L349.2,394.1L341.3,394.4L335.3,390.1L330.0,390.5L326.1,384.3L325.8,382.0L324.7,382.4L324.6,381.1L321.5,380.2L326.9,379.6L327.1,378.0L327.8,377.4L331.9,377.3L332.3,376.7L330.7,375.0L331.8,374.7L333.3,373.1L333.9,373.4L334.9,371.7L334.4,371.3L335.4,371.2L335.5,370.3L338.4,373.1L338.0,370.0L336.8,370.0L336.9,366.5L335.3,364.7L334.4,362.1L334.7,360.9L335.3,360.3L335.4,361.7L336.6,362.3L336.8,363.8L337.9,362.4L339.7,361.7L339.6,360.3L341.2,361.7L341.5,360.2L343.2,359.2L341.7,357.6L344.2,357.0L344.3,356.1L343.2,354.7L344.4,351.9L349.3,349.0L350.8,347.2L351.8,347.6L352.0,346.1L357.3,346.5Z", "x": 395.8, "y": 371.3}, {"name": "양천구", "key": "양천구", "d": "M392.8,402.8L396.8,402.3L398.5,401.0L400.3,395.2L401.1,394.0L402.1,394.0L402.8,395.6L402.3,397.3L402.6,401.2L406.3,401.1L408.7,407.4L408.8,409.0L408.0,409.3L415.4,424.7L444.4,419.6L443.6,409.1L444.1,402.7L442.1,397.5L444.7,386.3L452.6,392.1L454.7,392.9L460.2,393.0L464.9,391.8L470.4,398.4L473.0,398.6L478.0,410.3L478.2,414.5L476.4,418.7L474.5,418.2L471.8,422.3L466.2,425.0L464.7,426.7L463.4,440.6L462.1,443.6L456.0,452.5L454.5,457.3L451.9,456.6L450.6,458.1L446.6,457.0L443.8,457.9L442.4,455.3L444.1,453.0L442.7,454.2L439.5,455.3L437.1,450.3L434.1,451.7L433.1,450.1L429.7,449.5L427.2,450.0L425.5,452.0L422.9,452.2L421.2,453.2L421.6,454.1L420.5,455.2L420.7,456.9L419.7,457.8L417.9,458.3L417.7,457.0L415.7,455.8L414.8,457.1L415.5,459.5L413.5,461.1L412.3,461.2L413.2,462.6L412.0,462.9L412.8,463.3L412.8,465.4L411.8,465.7L410.4,464.6L410.1,460.9L405.1,457.6L403.3,455.1L403.9,452.2L401.6,451.7L401.4,452.9L399.3,452.5L396.1,452.9L395.5,451.9L395.1,448.8L395.8,445.2L394.0,440.9L396.6,437.1L397.1,431.3L396.6,430.1L397.4,428.0L401.0,424.7L400.0,422.4L400.1,420.8L396.5,419.0L394.4,415.3L394.4,413.5L393.4,413.6L392.4,411.9L392.9,406.9L392.0,404.2Z", "x": 434.8, "y": 427.4}, {"name": "마포구", "key": "마포구", "d": "M492.5,347.0L490.7,349.2L494.8,352.5L511.4,362.0L518.7,364.0L520.9,365.3L523.5,367.9L521.6,371.5L521.5,374.8L533.6,380.4L539.2,378.5L543.7,377.9L559.0,376.9L560.8,377.3L561.0,378.2L564.4,374.8L564.6,375.4L566.3,375.8L566.4,378.6L564.7,380.2L565.2,382.1L564.6,383.3L564.7,384.8L567.4,388.9L567.1,390.3L564.9,390.6L565.0,391.9L563.3,392.5L562.8,394.2L560.0,395.4L559.4,399.1L560.5,399.7L557.2,404.7L554.8,406.6L553.9,406.3L553.9,407.9L553.0,408.8L548.9,410.6L547.3,410.3L547.0,411.3L545.8,410.5L544.2,411.7L542.3,420.2L531.4,409.7L524.7,408.6L496.3,400.8L489.6,397.5L476.1,388.2L447.2,363.9L437.4,358.2L436.2,356.0L436.8,348.9L441.5,348.6L443.7,347.3L446.3,349.1L449.3,346.2L452.6,345.6L459.0,342.8L460.5,338.3L460.1,337.1L461.0,336.7L459.9,335.8L461.1,332.6L462.8,332.0L464.4,327.3L466.8,325.3L476.3,335.3L480.3,338.8L484.0,340.9L486.1,343.5L486.4,344.8L490.7,348.5L492.2,346.6Z", "x": 500.9, "y": 377.7}, {"name": "서대문구", "key": "서대문구", "d": "M550.7,299.2L551.1,298.5L551.9,298.5L554.4,303.0L553.6,310.7L554.6,312.7L555.3,313.6L559.0,313.8L558.0,318.8L560.7,325.9L558.5,334.9L562.2,338.3L563.4,340.9L561.5,339.8L558.9,339.7L557.4,341.1L557.0,343.8L554.6,343.9L570.8,363.9L574.4,369.9L571.1,371.0L567.2,374.0L564.6,374.5L561.0,378.2L560.8,377.3L559.0,376.9L543.7,377.9L539.2,378.5L533.9,380.6L521.5,374.8L521.6,371.5L523.5,367.9L520.6,365.1L510.5,361.6L495.4,352.9L490.7,349.2L504.9,331.3L508.0,333.0L507.7,333.7L508.6,333.6L507.8,335.7L508.2,337.3L512.0,336.9L514.3,337.7L515.5,336.8L517.0,334.5L516.8,333.5L517.7,332.7L518.1,331.1L520.8,331.1L523.3,329.2L523.0,326.0L523.5,324.2L526.4,319.8L528.4,318.8L530.1,316.9L535.2,314.8L536.7,314.8L538.8,313.4L539.4,309.9L537.6,308.4L537.8,306.8L539.8,306.5L540.9,303.9L544.0,303.9L546.7,299.2Z", "x": 534.7, "y": 344.0}, {"name": "은평구", "key": "은평구", "d": "M553.4,226.9L555.6,226.0L558.6,230.1L559.5,235.3L563.1,237.1L565.2,244.2L568.4,245.0L572.7,250.4L573.4,251.6L573.6,255.6L576.0,260.4L577.6,261.0L574.0,264.7L572.0,265.3L570.2,264.2L569.0,265.9L562.0,267.4L558.6,272.2L552.9,273.0L551.6,277.5L552.5,278.4L551.1,280.6L551.2,282.2L549.5,284.0L551.1,287.5L551.5,292.7L550.0,297.4L550.7,299.2L546.7,299.2L544.0,303.9L540.9,303.9L539.8,306.5L537.8,306.8L537.6,308.4L539.4,309.9L538.8,313.4L536.7,314.8L535.2,314.8L530.1,316.9L528.4,318.8L526.4,319.8L523.5,324.2L523.0,326.0L523.3,329.2L520.8,331.1L518.1,331.1L516.2,336.0L514.3,337.7L512.0,336.9L508.2,337.3L507.8,335.7L508.6,333.6L507.7,333.7L508.0,333.0L504.9,331.3L492.5,347.0L492.2,346.6L490.7,348.5L486.4,344.8L486.1,343.5L484.0,340.9L480.3,338.8L476.3,335.3L466.8,325.3L468.9,323.4L470.3,320.9L471.3,320.6L473.0,320.8L470.7,325.1L471.2,327.3L473.0,328.9L475.9,328.2L478.1,329.1L481.1,328.0L484.9,328.9L486.4,327.5L488.5,327.0L488.3,324.4L487.4,322.6L491.0,318.7L490.1,315.4L490.5,312.3L489.0,308.2L489.0,306.4L491.2,305.4L490.7,302.2L491.4,300.4L491.1,296.8L489.8,291.6L490.9,289.7L491.1,286.7L492.6,284.6L492.9,282.3L495.0,281.9L495.3,279.6L497.6,277.5L496.6,274.2L499.4,270.9L499.9,267.5L499.2,265.7L497.5,264.1L496.7,261.1L500.0,257.7L501.9,256.6L501.3,251.7L501.9,248.2L503.1,248.0L504.0,247.0L504.0,243.0L498.1,239.8L495.2,235.8L506.2,242.4L516.3,240.4L525.3,233.5L531.5,233.2L534.3,231.2L538.4,223.9L541.1,222.1L545.7,220.5L546.9,220.4L547.6,223.0L549.3,223.8L551.8,226.5Z", "x": 524.2, "y": 280.6}, {"name": "노원구", "key": "노원구", "d": "M712.5,162.6L715.6,166.3L716.4,171.1L718.0,172.0L720.2,171.8L721.4,172.8L726.2,172.9L727.3,174.1L728.8,173.7L729.8,174.2L729.4,175.2L730.5,178.7L729.6,181.2L728.4,181.7L726.1,185.1L726.0,187.6L724.9,189.1L725.5,191.8L727.1,193.1L728.2,197.9L729.7,199.8L729.9,203.0L728.9,205.4L729.1,207.1L727.7,209.1L728.1,212.0L729.1,213.0L727.5,214.8L730.5,215.9L730.9,217.3L729.8,219.5L717.8,225.0L718.5,225.8L723.4,226.6L725.0,224.9L726.2,226.6L727.7,229.8L725.5,234.3L727.1,237.8L727.0,239.0L728.5,241.0L732.9,241.7L735.6,240.8L738.9,241.8L741.3,241.3L742.2,242.0L743.4,241.8L744.9,242.4L746.9,245.7L748.6,245.7L749.6,249.9L748.5,250.1L747.9,251.2L748.3,252.3L749.6,252.9L749.9,254.1L750.2,257.0L749.4,259.6L749.8,261.0L748.3,264.3L746.0,265.9L744.7,267.8L741.6,269.4L741.4,272.4L739.3,276.0L740.0,277.9L742.0,279.2L736.8,280.8L734.7,283.4L733.3,283.2L731.4,285.0L726.4,283.5L721.1,280.1L720.3,280.7L717.9,280.0L716.4,281.0L712.4,281.6L711.1,282.8L700.4,287.4L699.5,286.1L695.6,287.3L693.1,289.5L688.7,289.3L686.8,288.3L686.6,287.0L683.4,285.0L677.5,279.1L670.2,269.0L662.9,263.1L666.1,259.4L667.3,254.4L669.2,250.4L669.0,247.7L670.5,247.6L672.1,246.0L672.9,244.0L674.1,243.5L673.7,241.7L674.9,241.6L677.0,246.9L678.5,248.6L679.5,248.4L679.6,244.4L680.7,240.4L678.8,233.5L678.5,225.3L676.2,221.2L675.0,212.6L672.0,204.7L672.3,198.5L675.9,182.0L674.4,177.0L675.6,176.9L679.3,173.5L681.8,173.1L686.2,174.5L692.0,172.7L697.3,165.7L698.6,166.2L701.3,165.7L703.1,164.0L707.1,162.6Z", "x": 704.5, "y": 231.0}, {"name": "도봉구", "key": "도봉구", "d": "M673.5,175.3L675.9,182.0L672.3,198.5L672.0,204.7L675.0,212.6L676.2,221.2L678.5,225.3L678.8,233.5L680.7,240.4L679.6,244.4L679.5,248.4L678.5,248.6L677.0,246.9L674.9,241.6L673.7,241.7L674.1,243.5L672.9,244.0L672.1,246.0L670.5,247.6L669.0,247.7L669.2,250.4L667.3,254.4L666.1,259.4L662.9,263.1L659.2,259.0L657.9,255.1L654.5,253.3L652.1,247.1L643.4,240.6L642.1,238.2L639.4,237.3L637.9,235.7L634.3,236.3L632.0,235.9L630.3,235.0L629.6,233.6L628.1,233.5L627.3,229.9L629.8,218.1L629.6,215.8L631.3,216.5L632.1,216.1L630.9,213.4L630.9,209.2L634.2,205.2L634.6,203.4L632.3,199.2L628.9,195.0L626.6,189.0L622.5,188.3L621.8,187.4L622.7,184.8L621.6,182.8L622.9,177.1L621.8,174.0L621.8,169.5L622.7,165.3L624.8,161.8L626.5,159.7L630.2,159.3L631.3,155.4L635.6,154.9L639.0,157.6L640.6,157.3L642.5,157.9L645.3,155.9L646.4,156.2L647.8,158.6L648.9,164.4L650.2,167.9L651.5,168.5L651.8,169.8L656.0,169.0L659.1,167.4L663.0,164.2L664.9,164.5L664.6,166.5L667.3,168.0L667.4,168.7L669.4,168.2L671.2,166.4L672.1,166.4L673.5,171.9Z", "x": 651.7, "y": 204.6}, {"name": "강북구", "key": "강북구", "d": "M601.7,188.7L604.2,187.5L609.4,182.0L613.3,181.0L614.3,182.1L617.0,179.9L622.0,180.7L621.6,182.8L622.7,185.0L621.9,187.5L622.5,188.3L626.6,189.0L628.9,195.0L632.3,199.2L634.6,203.4L634.2,205.2L630.9,209.2L630.9,213.4L632.1,216.1L631.3,216.5L629.6,215.8L629.8,218.1L627.3,229.9L628.1,233.5L629.6,233.6L630.3,235.0L632.0,235.9L634.3,236.3L637.9,235.7L639.4,237.3L642.1,238.2L643.4,240.6L652.1,247.1L654.5,253.3L657.9,255.1L659.2,259.0L661.1,261.6L670.2,269.0L673.4,273.6L668.8,277.3L666.0,282.5L661.3,286.7L660.0,286.2L660.9,287.2L657.7,291.5L649.3,297.2L649.0,292.3L644.4,291.8L643.9,292.5L639.2,293.9L639.0,292.4L637.1,292.0L633.6,288.8L631.8,288.2L630.3,288.5L630.0,287.3L625.0,285.9L621.7,281.4L620.8,278.2L621.6,274.3L617.3,273.6L614.7,271.8L611.8,271.5L607.6,266.4L605.6,265.1L604.6,265.2L603.1,261.3L601.1,261.9L595.6,257.1L594.1,256.6L592.8,254.7L595.0,248.6L594.5,248.7L593.7,247.1L592.3,246.7L591.2,244.0L593.3,240.6L592.9,238.1L591.9,236.6L591.7,234.3L588.8,231.2L586.5,225.2L588.8,222.7L590.5,222.4L593.4,219.8L597.3,212.9L599.3,212.7L602.5,211.3L604.6,209.1L604.1,206.5L604.6,199.9L603.7,197.3L604.2,195.7L603.2,194.6L602.9,190.3Z", "x": 625.5, "y": 244.2}, {"name": "성북구", "key": "성북구", "d": "M581.1,262.9L583.9,259.6L589.1,257.7L590.0,256.2L592.9,254.9L594.1,256.6L595.6,257.1L601.1,261.9L603.1,261.3L604.6,265.2L605.6,265.1L607.6,266.4L611.8,271.5L614.7,271.8L617.3,273.6L621.6,274.3L620.8,278.2L621.7,281.4L625.0,285.9L630.0,287.3L630.3,288.5L631.8,288.2L633.6,288.8L637.1,292.0L639.0,292.4L639.2,293.9L643.9,292.5L644.4,291.8L649.0,292.3L649.3,297.2L657.7,291.5L660.9,287.2L660.0,286.2L661.3,286.7L666.0,282.5L668.8,277.3L673.4,273.6L678.6,280.2L683.4,285.0L686.6,287.0L686.8,288.3L688.2,289.1L693.1,289.5L695.6,287.3L699.5,286.1L700.2,300.8L698.7,300.7L698.6,296.9L696.3,296.9L696.5,300.7L693.4,302.7L691.8,302.3L690.3,303.2L688.6,303.2L685.9,306.6L685.7,307.8L686.4,308.4L684.7,309.7L682.4,309.5L682.5,308.9L680.1,309.7L679.7,309.2L678.7,310.3L675.9,311.4L674.6,308.9L673.7,309.6L670.5,317.0L669.7,317.3L668.6,316.5L666.1,317.0L665.1,315.6L663.8,316.8L663.5,316.1L662.4,319.1L662.0,317.8L659.9,324.8L656.6,324.8L656.6,326.9L647.7,338.5L640.0,345.6L638.7,343.9L635.5,345.2L634.9,346.0L634.1,345.8L634.3,343.6L632.0,339.3L629.9,338.7L627.6,340.1L625.8,340.1L624.5,341.8L622.7,341.5L620.4,338.6L620.9,337.0L619.9,332.7L619.1,331.5L617.1,331.2L617.0,329.9L614.7,328.1L613.7,326.4L614.2,324.8L613.0,323.1L606.5,323.3L604.9,324.8L602.4,323.8L601.3,324.6L598.5,324.9L598.9,324.0L595.2,322.9L592.5,321.2L589.7,317.7L589.1,312.6L593.2,312.2L596.7,309.4L594.5,300.3L594.9,296.0L595.8,295.0L595.9,290.4L595.4,288.7L590.7,285.6L590.8,283.8L589.7,282.4L588.9,277.8L586.2,273.4L586.8,268.2L587.8,266.5L586.6,266.3L585.0,267.4L582.1,266.8L582.8,265.6L582.6,263.5Z", "x": 633.9, "y": 302.3}, {"name": "중랑구", "key": "중랑구", "d": "M699.8,287.2L711.1,282.8L712.4,281.6L716.4,281.0L717.9,280.0L720.3,280.7L721.1,280.1L726.4,283.5L731.4,285.0L733.3,283.2L734.7,283.4L737.6,280.4L742.0,279.2L745.8,279.8L748.3,279.3L752.2,281.3L753.9,281.2L754.2,282.5L756.0,283.9L755.5,288.7L756.6,293.3L755.4,297.7L757.5,299.6L757.2,304.3L752.0,311.4L753.4,314.6L757.6,319.0L756.9,320.6L750.9,322.0L750.9,323.2L748.0,328.0L746.5,335.0L743.9,334.0L743.1,335.0L737.9,335.7L736.5,336.3L736.4,337.0L733.5,337.1L731.6,338.1L734.9,338.0L738.4,339.5L738.3,344.8L736.3,348.8L736.1,352.1L734.4,353.7L733.1,353.8L727.8,356.9L725.9,357.0L724.9,358.2L720.7,357.5L720.4,356.3L708.6,354.7L707.7,342.6L699.5,328.7L697.4,318.3L697.7,315.1L700.5,310.8L701.4,307.8L700.1,301.6Z", "x": 729.3, "y": 314.4}, {"name": "동대문구", "key": "동대문구", "d": "M640.4,345.2L648.2,338.0L656.6,326.9L656.6,324.8L659.9,324.8L662.0,317.8L662.4,319.1L663.5,316.1L663.8,316.8L665.1,315.6L666.1,317.0L668.6,316.5L669.7,317.3L670.5,317.0L673.7,309.6L674.6,308.9L675.9,311.4L678.7,310.3L679.7,309.2L680.1,309.7L682.5,308.9L682.4,309.5L684.7,309.7L686.4,308.4L685.7,307.8L685.9,306.6L688.6,303.2L690.3,303.2L691.8,302.3L693.4,302.7L694.8,301.3L695.7,301.3L696.5,300.7L696.3,296.9L698.6,296.9L698.7,300.7L700.2,300.8L701.4,307.6L700.5,310.8L697.7,315.1L697.6,319.2L699.5,328.7L707.7,342.6L708.7,353.5L707.4,358.0L700.6,373.0L699.0,372.2L684.1,369.2L670.9,357.0L663.8,352.9L656.8,353.7L650.2,357.9L640.6,354.9Z", "x": 676.9, "y": 339.0}, {"name": "광진구", "key": "광진구", "d": "M708.6,354.7L720.4,356.3L720.7,357.5L724.1,358.3L725.5,357.8L725.9,357.0L727.8,356.9L733.1,353.8L734.4,353.7L736.1,352.1L737.2,353.8L738.6,354.0L739.9,354.9L740.1,356.0L739.1,358.1L736.4,373.0L748.0,373.3L751.1,372.5L752.1,375.2L752.1,383.3L749.2,393.9L733.5,423.0L725.4,424.3L715.6,427.9L707.4,429.2L701.6,429.0L693.3,426.6L681.5,420.7L702.6,373.9L700.6,373.0Z", "x": 718.5, "y": 393.7}, {"name": "성동구", "key": "성동구", "d": "M640.6,354.9L650.2,357.9L656.8,353.7L663.8,352.9L670.9,357.0L684.1,369.2L699.0,372.2L702.6,373.9L681.5,420.7L672.2,415.4L669.6,412.8L668.4,415.5L648.6,405.6L642.4,407.5L637.6,411.4L630.0,405.6L627.5,404.8L626.0,405.5L623.3,404.4L623.3,402.2L622.1,401.0L622.4,397.9L623.3,396.6L625.0,396.8L622.8,394.9L623.7,391.5L626.2,390.8L630.5,386.0L632.5,383.3L633.9,378.3L635.7,376.9L640.0,376.3L639.4,374.6L640.6,373.0L640.6,371.9L644.6,367.5L644.7,365.3L640.9,365.1Z", "x": 662.7, "y": 386.5}, {"name": "용산구", "key": "용산구", "d": "M622.4,397.8L622.1,401.0L623.3,402.2L623.3,404.4L626.0,405.5L627.5,404.8L630.0,405.6L637.6,411.4L627.4,421.9L623.6,424.9L619.3,432.3L616.4,435.2L598.8,446.0L597.8,443.9L596.3,444.5L590.3,444.8L589.8,447.0L568.2,445.9L564.1,444.3L559.4,442.0L554.5,438.6L550.7,434.7L547.7,429.2L547.4,426.5L546.2,423.9L542.3,420.2L544.2,411.7L545.8,410.5L547.0,411.3L547.3,410.3L548.6,410.6L551.6,409.7L553.9,407.9L553.9,406.3L554.8,406.6L557.2,404.7L560.5,399.7L559.4,399.1L560.0,395.4L562.8,394.2L563.3,392.5L565.0,391.9L564.9,390.6L567.2,390.2L567.4,388.9L565.5,386.1L569.6,382.1L573.0,380.2L573.7,380.5L573.7,382.5L577.6,382.5L577.6,381.6L582.1,383.3L583.1,384.3L583.4,380.7L585.7,382.2L585.8,383.0L590.5,382.6L591.8,383.8L593.9,382.7L596.5,386.0L599.9,386.3L601.0,387.1L606.1,392.7L607.4,392.5L607.9,390.8L610.0,388.6L612.1,389.2L615.1,389.1L617.0,387.9L617.6,391.0L619.1,391.2L618.0,392.6L617.8,394.4L620.8,398.0Z", "x": 587.4, "y": 415.5}, {"name": "중구", "key": "중구", "d": "M640.6,354.9L640.9,365.1L644.7,365.3L644.6,367.5L640.6,371.9L640.6,373.0L639.4,374.6L640.0,376.3L635.7,376.9L633.9,378.3L632.5,383.3L630.5,386.0L626.2,390.8L623.7,391.5L622.8,394.9L625.0,396.8L623.4,396.5L622.4,397.8L620.8,398.0L617.8,394.4L618.0,392.6L619.1,391.2L617.6,391.0L617.0,387.9L615.1,389.1L612.1,389.2L610.0,388.6L607.9,390.8L607.4,392.5L606.1,392.7L601.0,387.1L599.9,386.3L596.5,386.0L593.9,382.7L591.8,383.8L590.5,382.6L585.8,383.0L585.7,382.2L583.4,380.7L583.1,384.3L582.1,383.3L577.6,381.6L577.6,382.5L573.7,382.5L573.7,380.5L573.0,380.2L569.6,382.1L565.5,386.1L564.7,384.8L564.7,382.6L565.2,382.1L564.7,380.2L566.4,378.6L566.5,377.4L566.3,375.8L564.6,375.4L564.4,374.8L567.2,374.0L571.1,371.0L574.4,369.9L570.7,363.9L574.2,360.0L576.3,359.4L577.1,360.2L578.1,360.0L578.2,358.8L582.0,358.5L598.2,360.5L607.8,359.6L614.2,358.2L631.5,357.9L637.0,354.9Z", "x": 606.8, "y": 372.9}, {"name": "종로구", "key": "종로구", "d": "M577.1,261.5L580.4,262.1L582.6,263.5L582.8,265.6L582.1,266.8L585.0,267.4L586.6,266.3L587.8,266.5L586.8,268.2L586.2,273.4L588.9,277.8L589.7,282.4L590.8,283.8L590.7,285.6L595.4,288.7L595.9,290.4L595.8,295.0L594.9,296.0L594.5,300.3L596.7,309.4L593.2,312.2L589.1,312.6L589.7,317.7L592.5,321.2L595.2,322.9L598.9,324.0L598.5,324.9L601.3,324.6L602.4,323.8L604.9,324.8L606.5,323.3L613.0,323.1L614.2,324.8L613.7,326.4L614.7,328.1L617.0,329.9L617.1,331.2L619.1,331.5L619.9,332.7L620.9,337.0L620.4,338.6L622.7,341.5L624.5,341.8L625.8,340.1L627.6,340.1L629.9,338.7L632.5,339.8L634.3,343.6L634.1,345.8L634.9,346.0L638.1,344.0L639.8,344.7L640.0,345.6L640.4,345.2L640.6,354.9L637.0,354.9L631.5,357.9L614.2,358.2L607.8,359.6L598.2,360.5L582.0,358.5L578.2,358.8L578.1,360.0L576.9,360.2L576.3,359.4L574.2,360.0L570.7,363.9L554.6,343.9L557.0,343.8L557.4,341.1L558.9,339.7L561.5,339.8L563.4,340.9L562.2,338.3L558.5,334.9L560.7,325.9L558.0,318.8L559.0,313.8L555.3,313.6L553.6,310.7L554.5,303.3L551.9,298.5L551.1,298.5L550.7,299.2L550.0,297.7L551.5,292.7L551.1,287.5L549.5,284.0L551.2,282.2L551.1,280.6L552.5,278.4L551.6,277.5L552.9,273.0L558.6,272.2L562.0,267.4L569.0,265.9L570.2,264.2L572.0,265.3L574.0,264.7Z", "x": 585.4, "y": 320.0}, {"name": "동탄구", "key": "화성시", "d": "M721.5,903.3L726.8,901.6L726.8,899.9L728.6,900.8L729.5,899.9L733.1,899.9L734.0,899.1L737.6,899.1L738.5,898.2L746.5,898.2L746.5,899.1L748.3,898.2L749.2,898.2L749.2,899.1L750.1,899.1L750.1,898.2L751.9,899.1L751.9,898.2L752.8,899.1L754.6,899.1L754.6,898.2L757.3,897.4L757.3,898.2L759.0,899.1L761.7,899.1L761.7,899.9L763.5,899.1L763.5,899.9L767.1,900.8L767.1,901.6L768.9,901.6L769.8,900.8L770.7,901.6L774.2,901.6L776.9,904.2L780.5,904.2L784.1,901.6L785.9,901.6L788.6,899.9L793.0,899.9L793.0,899.1L796.6,899.1L799.3,900.8L798.4,900.8L798.4,906.7L800.2,907.6L802.0,912.7L804.7,915.2L805.6,915.2L806.5,916.9L806.5,917.8L805.6,917.8L805.6,918.6L803.8,919.5L803.8,923.7L802.9,923.7L802.9,925.4L802.0,925.4L801.1,927.1L800.2,927.1L800.2,929.7L799.3,929.7L799.3,932.2L800.2,932.2L800.2,933.9L802.0,933.9L802.0,934.8L803.8,934.8L804.7,935.6L805.6,937.3L806.5,937.3L807.3,939.9L809.1,939.9L809.1,941.6L810.0,941.6L810.9,943.3L810.0,943.3L810.0,945.0L809.1,945.0L809.1,950.9L808.2,950.9L808.2,952.6L807.3,952.6L808.2,955.2L809.1,955.2L809.1,957.7L810.0,959.4L808.2,960.3L808.2,962.8L806.5,962.8L806.5,964.5L803.8,964.5L802.0,966.2L802.0,967.1L801.1,967.1L801.1,968.7L799.3,969.6L799.3,971.3L798.4,971.3L797.5,973.0L796.6,973.0L796.6,973.8L794.8,973.8L794.8,975.5L793.0,975.5L793.0,974.7L792.1,974.7L792.1,975.5L790.4,975.5L790.4,974.7L787.7,974.7L785.9,975.5L785.9,976.4L784.1,976.4L784.1,975.5L781.4,975.5L780.5,976.4L775.1,976.4L775.1,978.9L776.0,978.9L776.0,980.6L776.9,980.6L776.9,982.3L775.1,983.2L775.1,984.0L773.4,984.0L773.4,986.6L771.6,986.6L769.8,988.3L769.8,990.0L768.9,990.0L768.9,990.8L770.7,991.7L771.6,993.4L770.7,997.6L768.9,999.3L770.7,999.3L770.7,1001.0L772.5,1001.9L772.5,1004.4L771.6,1004.4L771.6,1007.8L769.8,1008.7L769.8,1009.5L768.9,1009.5L768.9,1010.4L769.8,1010.4L769.8,1012.1L768.9,1012.9L767.1,1012.1L767.1,1012.9L764.4,1012.9L764.4,1013.8L762.6,1013.8L761.7,1014.6L759.0,1013.8L758.1,1015.5L756.4,1013.8L754.6,1014.6L752.8,1013.8L748.3,1015.5L747.4,1017.2L743.8,1016.3L742.9,1018.0L739.4,1018.0L739.4,1013.8L738.5,1013.8L738.5,1012.1L735.8,1012.1L735.8,1008.7L734.0,1007.0L734.0,1003.6L732.2,1002.7L732.2,1001.0L733.1,999.3L732.2,998.5L733.1,997.6L732.2,996.8L729.5,996.8L729.5,993.4L727.7,994.2L727.7,990.8L724.2,990.8L721.5,989.1L718.8,989.1L717.0,988.3L710.7,988.3L709.0,986.6L708.1,987.4L706.3,987.4L704.5,986.6L705.4,984.9L702.7,984.0L701.8,982.3L702.7,982.3L702.7,979.8L701.8,979.8L700.9,978.1L700.0,978.1L700.0,975.5L699.1,974.7L699.1,968.7L700.9,968.7L700.9,967.9L701.8,967.9L700.9,966.2L700.9,962.8L700.0,962.0L700.9,961.1L700.9,956.0L700.0,955.2L700.0,953.5L696.4,953.5L695.5,952.6L693.7,953.5L692.9,952.6L692.9,950.9L692.0,949.2L693.7,946.7L694.6,946.7L696.4,942.4L693.7,942.4L693.7,941.6L692.9,941.6L692.9,937.3L693.7,935.6L692.9,934.8L692.9,933.1L692.0,933.1L692.0,931.4L691.1,929.7L687.5,929.7L687.5,928.8L686.6,928.8L684.8,929.7L683.9,931.4L682.1,931.4L682.1,933.1L680.3,933.1L680.3,932.2L675.0,933.1L674.1,933.9L673.2,933.1L674.1,933.1L673.2,931.4L675.0,930.5L675.0,928.8L675.9,927.1L676.7,927.1L676.7,926.3L677.6,926.3L677.6,925.4L676.7,925.4L676.7,923.7L675.9,922.0L675.0,922.0L675.0,921.2L674.1,921.2L671.4,917.8L672.3,916.9L671.4,915.2L674.1,910.1L675.0,911.0L675.0,915.2L676.7,915.2L677.6,916.1L678.5,916.1L678.5,911.0L679.4,911.8L681.2,911.8L682.1,913.5L683.9,912.7L683.9,911.0L683.0,911.0L681.2,909.3L679.4,909.3L679.4,907.6L678.5,907.6L677.6,905.9L676.7,905.9L678.5,905.0L679.4,903.3L680.3,903.3L680.3,900.8L681.2,899.1L682.1,899.1L683.0,897.4L683.9,897.4L684.8,895.7L688.4,897.4L691.1,910.1L699.1,907.6L697.3,902.5L697.3,898.2L695.5,897.4L694.6,894.0L695.5,894.0L695.5,893.1L697.3,891.4L698.2,891.4L698.2,890.6L700.9,888.0L703.6,888.0L705.4,888.9L706.3,890.6L707.2,890.6L708.1,893.1L709.8,893.1L709.8,894.8L710.7,894.8L710.7,895.7L712.5,896.5L713.4,898.2L717.0,899.9L719.7,902.5Z", "x": 745.2, "y": 946.0}, {"name": "수지구", "key": "용인시수지구", "d": "M646.2,662.9L646.9,662.5L648.0,663.2L649.3,662.9L660.4,667.2L668.6,668.7L669.9,671.3L677.0,676.1L677.0,679.9L678.5,681.4L680.1,681.7L683.2,680.4L687.2,680.5L690.5,681.3L698.3,684.7L702.3,688.7L704.5,694.9L707.4,698.5L710.4,697.2L714.7,693.9L718.0,694.7L719.0,695.6L719.4,697.7L721.3,699.5L725.9,701.6L728.2,701.9L731.3,707.5L737.3,707.7L738.0,709.5L737.9,711.7L739.9,714.6L743.5,716.9L744.8,718.5L746.3,718.7L746.7,720.2L747.8,720.8L749.8,719.3L751.5,719.2L753.0,719.8L756.0,722.7L756.7,721.9L760.4,721.2L763.2,716.9L764.7,717.4L766.7,716.4L771.4,716.4L774.9,714.5L777.2,714.5L779.1,713.2L782.4,713.5L783.9,714.5L785.7,717.8L786.5,718.2L785.8,720.4L786.6,721.8L785.9,724.3L786.5,726.3L785.9,729.7L787.3,734.4L785.4,735.5L784.5,736.9L782.6,735.7L781.2,736.7L780.1,736.1L778.9,736.4L771.4,742.8L770.0,745.5L768.3,745.8L767.6,744.2L765.6,743.7L765.2,741.4L761.7,741.2L760.7,741.7L760.0,741.1L756.7,741.9L751.1,742.0L751.1,740.2L748.8,736.8L745.0,737.8L741.1,737.5L737.7,739.7L733.4,740.5L731.6,743.0L732.8,743.5L736.3,742.4L737.9,742.9L735.4,745.0L735.1,748.5L735.6,749.8L734.4,751.9L734.8,753.9L728.5,753.7L728.2,754.5L729.1,755.3L727.2,756.3L725.6,756.2L726.0,757.5L724.5,760.1L726.9,762.3L726.7,767.5L724.9,770.3L726.3,770.3L726.4,771.1L725.8,772.5L724.4,771.9L723.3,775.6L721.8,777.9L719.6,777.6L717.5,776.4L716.0,778.5L713.7,778.0L711.1,781.4L708.3,782.0L707.7,784.1L686.4,779.5L686.5,776.1L685.8,775.1L686.8,772.1L686.9,768.4L686.4,767.6L683.5,766.7L686.7,761.4L686.9,760.4L685.8,759.1L686.6,757.4L683.4,753.6L682.9,750.3L679.9,750.2L678.3,749.4L672.7,749.8L671.6,748.6L670.1,748.5L667.4,746.2L664.0,744.8L661.8,743.2L660.5,740.6L660.7,738.2L658.6,735.9L657.7,733.5L657.6,732.1L659.0,730.2L657.2,728.8L656.1,726.4L656.2,724.2L654.8,721.3L652.4,719.7L650.7,717.1L651.3,708.8L653.0,705.2L650.4,703.7L647.3,700.8L644.2,699.2L642.5,699.3L635.0,694.7L632.6,691.3L633.0,689.9L631.6,686.4L632.9,683.1L634.3,681.1L636.1,680.4L637.5,678.3L640.0,677.1L641.0,675.9L643.3,669.7L645.4,667.5Z", "x": 700.0, "y": 722.6}, {"name": "하남시", "key": "하남시", "d": "M814.7,342.9L821.3,337.7L829.2,333.7L831.5,331.4L834.5,326.8L837.9,324.5L842.0,323.7L851.5,323.8L857.8,325.3L860.5,327.5L861.1,329.6L865.0,335.5L874.2,345.8L881.0,349.2L886.0,354.9L886.3,357.7L899.6,375.1L900.4,376.9L901.0,389.8L902.0,392.9L903.3,394.5L907.9,397.8L917.9,401.7L936.3,414.3L955.4,424.9L958.7,427.5L962.6,432.5L965.1,439.9L966.0,444.8L960.3,444.8L956.7,445.9L954.5,448.2L954.1,450.8L953.4,451.7L952.0,452.9L948.7,453.5L947.9,454.6L946.1,453.8L942.3,456.0L933.5,454.4L925.1,456.4L923.7,460.6L925.6,465.1L926.5,471.6L929.5,473.9L931.0,477.9L931.0,479.9L929.1,482.9L926.4,484.3L924.3,486.5L924.4,489.4L923.3,490.6L918.2,492.8L915.9,495.1L915.1,499.8L909.5,501.3L907.9,503.3L904.3,504.3L898.6,500.6L893.2,500.5L890.3,496.9L885.1,497.0L882.9,494.1L881.9,493.6L880.2,494.2L877.5,492.9L874.3,493.5L871.7,494.9L867.5,495.3L866.6,496.0L863.2,495.5L861.3,493.8L859.8,495.8L855.7,497.1L850.4,494.5L848.8,495.4L843.9,496.1L842.6,495.0L841.7,495.4L840.2,494.9L838.2,490.4L837.4,491.0L834.7,490.1L830.4,487.9L828.3,488.3L829.0,491.0L828.5,492.7L829.0,495.9L827.8,499.7L828.0,501.5L829.6,502.3L830.8,504.4L834.6,506.1L834.8,506.8L833.5,506.1L832.5,506.8L830.7,506.7L828.4,508.7L823.9,510.5L819.8,513.6L817.6,513.0L814.6,513.3L809.1,509.0L801.2,508.5L794.3,506.2L787.4,506.9L784.2,506.2L785.1,504.7L786.3,504.9L786.8,501.9L792.2,501.7L795.8,498.9L796.1,494.3L798.8,484.7L804.1,483.2L806.7,480.3L807.1,477.5L808.8,474.5L808.7,470.5L809.6,469.5L810.6,465.2L809.6,463.9L807.3,463.0L805.9,460.9L804.5,462.7L798.9,460.8L796.7,458.7L793.7,460.6L791.1,460.3L789.6,458.8L785.6,457.2L785.2,456.5L785.8,454.9L784.2,452.4L784.5,450.4L785.6,446.6L786.8,445.9L788.6,446.0L788.4,444.4L784.5,442.6L783.9,441.7L789.9,441.6L790.9,440.8L789.9,439.4L790.4,439.3L790.1,435.7L791.4,431.7L793.7,431.6L796.0,425.7L800.4,420.7L800.9,413.2L805.2,406.2L809.4,401.4L812.8,396.2L816.5,397.3L817.7,395.8L820.6,396.5L824.0,395.3L828.1,395.9L832.3,393.7L833.7,394.0L835.4,395.9L837.6,395.6L837.9,394.9L837.0,393.8L836.8,391.4L837.4,385.9L835.2,384.1L835.9,371.6L833.2,365.3L832.6,359.4L830.8,354.4L828.7,351.0L827.8,346.4L828.0,344.7L829.4,343.8L830.6,340.9L826.1,342.8L819.1,343.3Z", "x": 865.8, "y": 430.3}, {"name": "과천시", "key": "과천시", "d": "M597.8,530.2L601.1,527.2L601.7,527.8L602.4,527.2L603.5,525.2L607.9,524.0L608.4,521.3L607.5,519.9L607.2,517.0L609.3,516.0L614.2,516.6L616.0,516.1L618.3,523.3L619.5,524.0L622.9,531.4L624.3,532.4L625.5,534.5L633.8,534.1L637.1,533.2L644.0,529.6L648.6,522.0L648.6,518.9L650.3,518.4L654.4,521.1L653.2,525.1L653.7,526.8L654.8,527.0L654.8,530.6L657.0,532.5L657.5,534.6L656.4,540.3L658.4,543.7L657.8,547.9L659.1,549.6L657.2,554.9L655.4,556.4L655.9,559.3L657.8,560.5L662.4,561.1L666.9,567.0L668.9,568.1L670.3,572.3L668.4,575.0L667.0,575.2L663.2,578.1L663.2,584.2L664.3,585.5L664.5,589.5L663.5,591.6L663.2,595.8L658.5,598.5L654.8,598.2L646.6,601.3L637.9,600.8L633.3,599.0L628.3,598.6L628.1,599.9L626.4,601.3L622.2,601.1L621.4,603.3L620.0,604.1L619.8,606.5L614.4,609.0L611.6,612.8L605.5,611.9L602.0,608.1L599.4,607.5L598.3,608.1L597.4,607.7L594.3,609.7L593.6,610.9L593.1,615.1L591.5,616.6L590.4,618.9L588.2,615.6L585.1,614.7L584.6,614.0L585.5,611.8L583.1,610.5L582.1,610.9L581.8,609.7L582.4,608.4L581.5,603.5L582.0,602.3L578.8,595.4L575.8,594.6L575.6,593.2L572.9,593.0L567.5,590.4L565.8,587.6L565.5,583.5L564.2,580.2L565.4,572.0L564.8,571.4L565.4,567.5L564.6,566.4L565.2,564.3L568.8,560.2L568.0,557.5L566.4,556.6L567.6,554.8L567.3,551.7L568.0,549.6L569.4,548.8L571.5,548.8L572.3,547.9L574.1,547.8L576.2,546.6L579.8,546.5L582.6,542.0L584.3,541.5L585.8,539.6L588.2,538.1L588.3,537.1L590.0,535.5L590.0,532.7Z", "x": 615.7, "y": 568.0}, {"name": "광명시", "key": "광명시", "d": "M406.7,501.3L409.2,503.7L410.9,504.1L414.1,503.1L414.9,504.6L418.4,504.3L419.2,505.1L420.1,504.8L420.2,505.7L421.3,506.0L422.1,495.0L422.8,493.8L425.0,492.8L427.9,494.0L430.3,493.5L431.7,492.0L433.4,488.4L436.6,487.4L441.7,480.4L445.3,479.0L448.4,476.3L448.8,473.8L450.1,473.0L451.2,474.9L451.8,478.1L455.0,480.1L457.2,479.4L456.7,481.5L456.1,480.7L455.0,481.4L455.3,483.6L457.0,482.8L458.1,483.4L459.1,482.5L460.6,484.2L460.5,484.8L458.0,486.3L457.5,488.3L456.0,489.3L458.7,497.3L462.1,504.6L475.2,525.0L474.7,526.0L472.3,525.8L470.5,527.2L471.9,528.9L471.3,530.5L471.7,532.9L472.9,534.2L475.4,535.1L475.9,539.1L478.8,539.2L479.6,539.8L480.3,538.6L481.4,538.7L483.8,545.4L482.8,545.1L482.3,545.7L482.3,548.1L483.2,549.4L484.9,549.5L486.5,551.0L487.4,553.4L487.6,556.6L489.4,558.3L487.1,559.3L489.3,562.3L488.2,562.1L488.0,565.8L488.5,566.5L487.6,566.9L486.0,572.0L484.4,571.8L481.4,575.1L482.0,576.0L484.1,576.5L484.8,578.0L483.9,579.2L484.4,580.7L482.4,582.7L481.5,585.0L481.1,588.4L478.7,588.2L476.2,589.2L475.1,590.8L475.6,592.4L477.2,592.8L474.2,599.5L475.4,601.0L475.1,602.3L473.4,603.1L470.3,601.7L467.7,603.3L465.1,603.2L462.9,606.0L460.1,604.8L458.2,602.0L455.2,602.0L453.3,600.6L452.3,603.0L453.0,604.8L452.1,607.4L452.5,609.3L458.8,609.8L460.9,612.6L460.4,616.7L457.9,617.5L452.5,616.6L447.1,617.6L444.0,617.1L437.9,617.8L430.9,615.9L432.7,614.8L431.4,612.7L431.7,610.0L429.7,604.6L427.2,606.0L425.7,603.4L423.6,602.3L422.6,600.7L421.4,593.9L422.2,592.2L420.4,587.6L421.6,584.6L417.2,579.2L417.3,574.3L414.8,571.0L415.5,568.8L417.1,567.8L416.9,566.8L414.5,563.4L412.1,562.9L412.0,562.1L412.8,558.5L412.3,557.9L412.0,554.4L412.9,553.7L412.0,553.6L412.9,547.4L413.2,546.7L414.5,547.5L414.3,546.1L412.3,544.1L412.4,543.3L413.9,543.2L414.2,541.8L413.1,541.5L412.3,542.1L411.8,540.5L413.4,539.8L413.3,539.0L412.4,539.2L413.3,534.0L411.5,530.8L408.9,529.1L408.0,527.5L406.1,527.0L405.2,528.8L401.3,530.9L400.7,528.0L397.5,528.3L399.6,522.4L403.7,519.8L403.8,518.2L406.1,518.5L406.8,513.9L406.2,513.5L405.8,510.0L404.6,507.2L405.5,504.8L405.3,502.3Z", "x": 445.4, "y": 549.9}, {"name": "평촌", "key": "안양시동안구", "d": "M547.7,559.8L549.3,560.1L554.2,558.9L558.0,559.5L560.7,558.9L561.8,557.0L565.0,557.3L566.4,556.6L568.0,557.5L568.8,560.2L565.2,564.3L564.6,566.4L565.4,567.5L564.8,571.4L565.4,572.0L564.2,580.2L565.5,583.5L565.8,587.6L567.5,590.4L572.9,593.0L575.6,593.2L575.8,594.6L578.8,595.4L582.0,602.3L581.5,603.5L582.4,608.4L581.8,609.7L582.1,610.9L583.1,610.5L585.5,611.8L584.6,614.0L584.9,614.6L588.2,615.6L590.5,619.4L589.7,622.4L587.9,623.5L586.6,626.3L588.6,627.4L589.3,629.2L588.4,630.4L585.7,631.8L583.7,634.2L581.5,635.2L581.3,636.9L580.1,637.2L579.8,639.8L578.3,640.3L577.6,648.8L569.2,663.2L569.3,669.7L567.9,673.7L570.1,676.5L570.3,677.9L567.9,678.9L566.0,678.6L565.2,679.2L558.9,672.3L552.6,671.6L546.6,666.2L546.6,664.6L544.8,661.5L546.2,657.5L544.2,655.2L538.7,652.0L536.8,649.7L539.5,641.7L539.2,638.9L540.1,635.5L539.6,632.5L537.6,629.9L527.2,623.7L523.0,618.6L522.7,617.3L523.5,612.3L522.6,608.6L523.5,604.0L520.3,602.0L521.8,596.1L535.4,597.5L536.1,595.5L540.0,590.4L547.8,585.5L548.0,583.5L546.9,580.3L547.7,579.1L547.4,576.5L548.4,575.4L547.9,572.5L548.4,569.4L547.4,565.1Z", "x": 556.7, "y": 619.0}, {"name": "분당구", "key": "성남시분당구", "d": "M826.4,611.5L825.0,616.5L823.2,618.4L822.2,623.1L820.6,624.7L819.2,627.8L819.8,629.8L819.1,631.2L821.6,633.1L823.6,633.2L824.9,637.0L829.6,639.6L830.0,640.7L829.4,642.9L825.4,646.7L822.3,647.2L820.8,649.0L818.6,650.2L811.0,651.2L810.1,653.9L810.5,656.5L809.5,661.9L806.5,666.1L802.4,669.7L800.2,676.1L797.5,678.2L796.8,679.5L789.7,682.6L786.6,682.5L784.3,681.5L776.8,684.0L774.1,695.2L775.4,696.2L775.0,698.5L777.1,700.8L777.0,702.1L778.4,702.7L781.8,706.2L781.2,712.7L776.9,714.6L774.6,714.6L772.5,716.2L766.7,716.4L764.7,717.4L763.2,716.9L761.2,720.6L759.2,721.6L756.7,721.9L756.2,722.6L753.0,719.8L751.5,719.2L749.8,719.3L747.9,720.8L746.7,720.2L746.3,718.7L744.8,718.5L743.5,716.9L739.9,714.6L738.3,712.6L737.3,707.7L731.3,707.5L728.2,701.9L725.9,701.6L721.3,699.5L719.4,697.7L719.0,695.6L718.0,694.7L714.7,693.9L710.4,697.2L707.4,698.5L704.5,694.9L702.3,688.7L698.3,684.7L690.5,681.3L687.2,680.5L683.2,680.4L680.1,681.7L678.5,681.4L677.0,679.9L677.0,676.1L669.9,671.3L668.6,668.7L660.4,667.2L649.3,662.9L648.0,663.2L646.9,662.5L646.2,662.9L646.0,662.1L646.0,660.0L645.2,657.6L645.6,655.7L647.5,651.9L650.2,651.7L650.4,647.6L652.4,644.1L652.6,642.1L654.5,641.0L653.4,637.4L657.4,636.3L659.5,633.7L658.9,630.1L658.9,622.2L657.9,618.3L659.2,616.9L662.0,616.4L665.4,614.4L665.6,613.4L667.2,614.1L673.1,614.3L679.3,616.5L680.6,616.2L684.8,618.3L689.5,622.0L695.1,623.1L702.0,622.7L703.6,623.2L706.1,621.7L708.5,621.3L715.3,624.6L718.5,619.7L721.3,618.8L721.3,615.4L725.8,612.9L726.3,612.1L736.4,608.4L748.8,608.1L751.8,607.4L754.4,606.0L757.6,602.6L756.9,596.9L759.6,594.8L762.2,593.8L773.4,593.8L774.7,593.3L777.3,593.4L783.5,596.1L786.5,595.9L788.7,596.7L788.8,597.7L792.7,600.6L792.3,603.0L802.9,603.8L803.1,602.6L805.0,603.2L808.4,606.5L811.1,607.1L814.6,609.6L816.6,609.7L818.4,610.7L821.4,611.0L822.0,610.5Z", "x": 742.3, "y": 651.8}, {"name": "중원구", "key": "성남시중원구", "d": "M828.5,508.5L830.7,506.7L832.5,506.8L833.5,506.1L834.8,506.8L834.7,509.1L836.0,511.4L835.5,526.6L837.0,528.5L840.9,530.0L842.7,530.1L844.1,529.2L847.7,531.4L846.8,534.5L848.9,534.4L849.4,537.2L851.5,540.8L851.1,542.3L851.6,544.3L852.4,544.7L852.2,548.1L853.2,552.2L850.3,559.5L851.0,564.4L850.5,568.2L851.4,569.5L851.4,571.9L852.6,572.4L851.2,573.8L850.0,579.6L851.5,580.7L850.5,582.8L847.5,585.9L846.8,585.7L843.1,588.7L842.6,589.7L841.2,590.3L840.2,591.9L839.5,596.2L837.1,596.9L833.8,595.4L832.3,595.5L829.8,597.3L830.9,600.4L830.0,606.0L828.9,606.7L827.4,610.9L826.4,611.5L822.0,610.5L821.4,611.0L818.4,610.7L816.6,609.7L814.6,609.6L811.1,607.1L808.4,606.5L805.0,603.2L803.1,602.6L802.9,603.8L792.3,603.0L792.7,600.6L788.8,597.7L788.7,596.7L786.5,595.9L783.5,596.1L777.3,593.4L762.2,593.8L757.1,596.4L759.6,590.2L758.5,586.9L757.0,587.2L756.6,580.3L757.0,576.1L758.1,573.4L757.6,570.0L765.9,569.2L780.3,565.8L790.8,558.2L797.8,555.1L804.1,551.3L806.1,548.3L809.9,536.3L816.6,526.3L826.1,517.9L829.7,509.8Z", "x": 813.6, "y": 568.5}, {"name": "수정구", "key": "성남시수정구", "d": "M828.5,508.5L829.7,509.8L826.1,517.9L816.6,526.3L809.9,536.3L806.1,548.3L804.1,551.3L797.8,555.1L790.8,558.2L780.3,565.8L765.9,569.2L757.6,570.0L758.1,573.4L757.0,576.1L756.6,580.3L757.0,587.2L758.5,586.9L759.6,590.2L756.9,596.9L757.6,602.6L754.4,606.0L748.8,608.1L734.4,608.8L728.0,611.2L721.3,615.4L721.3,618.8L718.5,619.7L715.3,624.6L708.5,621.3L706.1,621.7L703.6,623.2L702.0,622.7L695.1,623.1L689.5,622.0L684.8,618.3L680.6,616.2L679.3,616.5L673.1,614.3L667.2,614.1L664.8,612.3L664.0,608.9L664.4,607.4L669.4,603.3L669.8,599.8L669.4,598.9L663.2,595.8L663.5,591.6L664.5,589.5L664.3,585.5L663.2,584.2L663.5,577.4L665.5,576.8L667.0,575.2L668.3,575.1L670.3,572.3L673.2,573.1L676.3,576.0L683.1,573.4L685.4,574.0L687.0,573.5L692.7,575.2L694.0,573.4L695.9,572.6L696.6,573.1L698.0,572.4L698.8,573.7L699.6,572.6L698.8,569.7L699.8,566.9L699.6,564.8L702.9,562.7L703.6,561.0L703.7,560.0L700.5,558.2L700.1,555.4L701.0,554.6L703.9,554.5L712.3,556.6L713.5,555.9L715.2,552.3L717.0,550.6L720.2,550.4L720.9,546.1L720.7,544.0L723.3,540.2L723.9,538.2L725.9,537.0L727.2,533.3L729.0,532.6L729.3,530.6L728.4,529.2L730.4,525.1L731.1,527.9L732.7,529.3L734.8,528.3L735.5,528.8L739.3,527.9L740.9,525.6L740.3,524.0L742.8,523.4L751.5,525.7L750.8,526.6L751.8,527.7L754.2,529.5L755.6,529.5L756.5,524.0L760.5,521.5L762.0,519.4L766.0,516.5L765.7,512.6L770.4,515.1L775.2,515.1L778.6,513.0L772.7,509.6L773.1,509.3L772.8,503.6L775.8,503.0L777.1,504.3L783.0,506.6L784.2,506.2L787.4,506.9L794.3,506.2L801.2,508.5L809.1,509.0L812.9,512.4L814.6,513.3L815.6,513.1L815.4,513.6L817.6,513.0L819.8,513.6L823.9,510.5Z", "x": 740.2, "y": 565.4}, {"name": "영통구", "key": "수원시영통구", "d": "M722.5,776.7L724.3,780.6L724.6,784.3L723.3,784.9L720.6,784.7L720.1,789.2L721.2,794.3L718.4,795.7L715.4,795.3L712.4,797.9L712.1,799.4L706.9,800.5L704.7,801.6L703.4,803.5L700.1,804.7L696.7,807.2L697.0,810.2L695.6,811.8L695.5,813.6L694.2,814.4L691.5,818.8L691.9,820.1L695.6,821.0L695.6,822.4L696.7,822.4L696.6,823.3L698.2,825.7L704.0,826.5L704.5,832.3L705.3,833.6L706.5,833.8L707.4,830.5L705.9,827.6L704.7,826.8L707.1,826.7L707.0,824.9L711.3,824.0L717.2,819.7L718.0,828.6L715.5,832.1L713.9,832.6L711.6,836.0L711.6,838.3L715.0,838.3L716.1,841.2L714.5,844.0L713.1,844.7L712.4,847.5L713.5,848.8L712.8,849.9L713.0,852.3L710.4,855.2L704.8,855.3L697.6,857.2L695.9,859.2L693.4,860.8L693.7,862.4L693.2,865.0L693.9,866.6L692.2,866.6L691.2,868.0L689.7,868.5L685.8,871.7L685.6,873.3L683.6,875.8L676.6,880.6L678.1,878.6L677.9,876.9L675.3,875.5L672.8,875.9L669.3,877.8L667.3,877.9L666.6,875.7L663.1,874.1L660.8,870.9L660.0,871.0L664.4,856.2L662.4,855.4L661.6,856.0L662.3,860.0L662.1,861.0L661.1,861.8L660.4,861.1L661.5,859.0L660.5,856.0L662.8,854.4L662.6,851.7L664.2,849.5L663.0,848.6L662.4,849.0L661.1,846.7L661.2,845.7L659.5,844.1L656.2,843.5L661.6,827.8L653.5,825.4L654.0,824.0L659.0,821.3L657.3,818.1L659.4,816.9L656.9,814.7L657.4,812.7L661.3,812.1L661.5,811.5L666.1,813.2L665.7,805.6L664.0,804.3L664.2,802.1L663.2,798.8L666.1,796.7L664.7,796.0L661.0,796.7L660.4,797.9L659.6,797.7L659.0,800.6L656.9,799.1L664.7,790.6L665.1,789.1L658.9,785.0L657.5,784.9L656.2,783.9L655.4,784.6L653.6,784.7L654.4,784.0L654.3,781.3L653.5,778.4L652.7,778.2L651.9,776.1L652.9,763.4L651.6,759.3L654.0,753.0L658.7,749.3L659.7,742.1L661.0,741.3L661.8,743.2L663.9,744.8L667.3,746.1L670.1,748.5L671.6,748.6L672.2,749.7L678.3,749.4L679.9,750.2L682.9,750.2L683.4,753.6L686.6,757.4L685.8,759.1L686.9,760.4L686.7,761.4L683.5,766.7L686.4,767.6L686.9,768.4L686.8,772.1L685.8,775.1L686.5,776.1L686.4,779.5L707.7,784.1L708.3,782.0L711.1,781.4L713.7,778.0L716.0,778.5L717.5,776.4L719.6,777.6L721.8,777.9Z", "x": 681.8, "y": 812.6}]};
  /* ── WEST_EXTRA: 인천 송도·청라·검단 + 김포 (2026-12-18 추가) ─────────────
     나중에 빼려면 WEST_EXTRA_ON 을 false 로 바꾸거나 이 블록과 아래 병합 줄을 지우면 된다.
     값 키: 송도=인천연수구, 청라=인천서해구(구 서구 남부), 검단=인천검단구(구 서구 북부), 김포=김포시.
     data/weekly-apt.json 의 values 에 같은 키로 들어 있어 매일 8시 갱신 대상이다. */
  var WEST_EXTRA_ON = true;
  var WEST_EXTRA = [{"west": 1, "name": "김포시", "key": "김포시", "d": "M55.8,322.1L57.5,321.7L57.7,323.7L54.9,323.2L54.9,321.5ZM58.1,312.2L58.7,311.4L59.9,312.4L58.7,313.1L58.5,317.1L57.2,317.7L56.3,314.2L56.8,313.2L54.9,310.9L54.2,307.6L55.2,304.0L56.7,304.1L57.4,311.1ZM213.0,72.2L210.4,79.9L214.5,103.0L223.6,117.4L224.4,121.8L222.2,136.4L217.4,149.1L213.5,156.9L201.8,173.8L200.9,175.9L201.5,181.5L205.4,191.1L209.7,195.7L244.3,219.8L264.9,235.3L277.3,242.6L285.5,246.6L295.0,252.7L317.4,267.8L321.4,271.5L326.4,274.8L334.6,277.8L344.0,285.7L351.7,290.1L363.7,295.1L371.6,305.1L369.1,304.2L366.7,304.6L365.4,307.0L365.4,309.3L363.5,309.7L362.4,311.3L361.9,313.6L362.1,316.6L364.9,322.4L364.4,324.2L366.5,328.3L366.5,329.8L364.1,329.5L363.5,330.2L361.8,334.1L361.9,335.7L360.5,337.3L360.1,335.2L358.9,335.2L359.1,337.1L357.9,337.6L357.7,339.7L349.6,333.6L347.8,335.9L346.0,334.6L343.3,336.1L341.8,336.1L341.0,335.4L332.7,334.3L329.7,332.8L326.2,329.7L325.3,329.8L320.1,334.6L318.2,334.0L313.4,334.8L310.8,337.9L311.4,340.9L310.9,341.8L309.1,341.6L306.2,342.8L305.4,341.4L303.4,340.5L304.0,336.5L299.4,331.2L299.5,328.8L298.2,328.6L296.1,321.6L290.7,322.7L291.1,321.7L290.4,321.0L288.0,321.8L287.5,325.5L286.3,326.4L284.0,324.5L280.8,323.9L278.1,322.2L274.5,323.3L274.6,323.9L273.3,323.7L269.0,317.1L265.9,314.5L264.7,314.7L262.6,312.4L261.7,306.5L258.6,307.0L258.6,305.9L257.1,303.9L254.6,303.5L252.7,303.7L250.5,306.0L247.4,307.1L247.1,305.0L247.9,301.7L249.9,299.3L249.4,297.7L250.1,295.7L248.9,293.5L247.7,292.9L245.9,290.2L243.3,289.1L240.7,284.4L238.8,283.7L236.8,281.4L235.9,281.5L235.5,280.2L231.9,278.4L230.1,278.8L221.6,272.1L219.8,270.4L217.8,265.6L211.8,265.1L210.9,264.5L210.4,261.6L206.6,258.3L200.0,255.4L196.1,254.3L194.4,254.7L191.4,251.2L189.5,252.7L187.3,253.0L185.0,252.4L183.7,250.1L182.4,253.0L182.9,257.0L176.9,268.4L174.5,267.2L171.3,268.5L169.2,267.8L168.1,268.5L163.9,268.4L165.0,270.2L164.5,274.8L165.7,276.8L165.8,278.5L165.2,279.6L160.2,281.5L158.9,283.8L159.6,285.2L158.7,288.3L157.9,290.5L155.4,293.5L155.4,296.0L153.4,300.7L150.8,301.3L150.7,302.0L148.8,301.6L150.5,307.4L148.3,308.9L148.5,308.3L147.6,308.0L148.2,307.1L147.8,306.7L144.9,305.6L143.7,306.0L143.0,305.0L141.7,305.9L140.2,305.8L138.6,302.8L137.4,302.3L135.4,302.7L130.4,304.9L128.0,309.4L124.3,313.1L110.3,322.2L77.0,332.8L74.4,331.4L74.7,329.3L73.7,327.6L75.8,322.3L77.4,320.3L72.9,315.8L69.2,310.5L62.8,297.0L62.6,288.9L61.5,283.5L57.1,269.5L55.0,269.2L54.0,268.2L53.8,266.5L42.8,254.5L38.4,246.8L31.7,229.6L32.6,225.1L34.8,222.3L38.5,220.1L39.8,216.1L40.1,211.0L39.5,209.0L32.7,203.5L27.1,199.9L25.0,196.5L24.4,193.2L24.7,189.8L27.4,176.4L27.5,168.3L29.7,152.2L23.3,144.8L18.9,137.4L18.8,123.7L20.3,116.6L28.1,98.2L29.8,89.3L30.4,82.3L24.0,73.8L14.0,57.3L14.0,53.7L23.8,50.6L32.8,48.8L39.6,46.0L40.8,46.1L42.3,47.1L46.0,48.1L64.0,50.6L68.5,52.8L72.0,56.6L71.6,62.0L74.9,65.5L78.3,70.6L80.9,72.0L88.8,74.0L95.1,74.0L97.8,73.5L102.7,70.8L105.8,70.0L108.2,67.9L109.4,67.9L119.0,69.7L121.5,73.2L124.1,74.9L130.9,75.4L145.3,62.5L145.8,61.3L147.1,60.9L152.7,51.2L153.6,46.6L154.7,45.4L167.2,36.0L179.7,31.6L201.7,26.6L209.0,50.0L209.9,57.8ZM37.1,33.1L41.4,34.7L45.3,38.1L45.8,40.2L44.8,41.7L42.6,43.0L34.9,43.2L30.7,44.1L28.4,43.7L17.8,46.5L16.4,45.8L14.6,40.6L15.4,39.0L14.3,32.2L15.0,29.8L16.4,28.5L17.9,28.3L17.8,27.1L20.2,23.6L19.0,17.5L19.3,14.3L20.4,14.0L25.4,18.4L27.8,24.8L29.5,27.6Z", "x": 151.0, "y": 191.7}, {"west": 1, "name": "검단", "key": "인천검단구", "d": "M70.2,348.1L74.2,350.6L75.3,349.4L78.1,352.8L80.2,353.3L81.5,352.4L83.6,353.7L83.6,354.5L82.4,354.9L82.3,356.9L81.3,357.2L80.6,355.8L76.7,355.8L77.1,355.0L75.1,356.0L71.7,354.9L68.3,352.7L68.3,352.2L69.4,351.7L68.7,349.0L67.3,348.8L66.0,349.7L64.3,348.9L64.3,347.5L65.3,345.8L64.8,343.9L66.0,344.1L67.5,345.5L68.7,347.8ZM185.0,252.4L189.5,252.7L191.4,251.2L194.4,254.7L196.1,254.3L200.0,255.4L206.6,258.3L210.4,261.6L210.9,264.5L211.8,265.1L217.8,265.6L219.8,270.4L221.6,272.1L230.1,278.8L231.9,278.4L235.5,280.1L235.9,281.5L236.8,281.4L238.8,283.7L240.7,284.4L243.3,289.1L245.9,290.2L250.1,295.7L249.4,297.7L249.9,299.3L247.9,301.7L247.1,305.0L247.4,307.1L250.5,306.0L252.7,303.7L254.6,303.5L257.1,303.9L258.6,305.9L258.6,307.0L261.7,306.5L262.6,312.4L264.7,314.7L265.9,314.5L269.0,317.1L273.4,323.5L268.1,328.5L266.7,331.6L264.3,333.9L264.7,335.5L264.1,336.7L264.8,337.7L263.4,341.6L262.4,343.1L258.8,345.7L251.8,342.4L247.1,342.8L240.4,340.2L233.0,339.9L229.5,338.0L228.3,338.0L225.3,336.0L224.4,337.0L219.9,337.0L221.5,339.9L221.0,342.9L220.0,343.6L220.6,346.4L222.3,346.5L225.5,348.2L229.1,346.7L231.0,349.4L234.7,350.8L219.6,351.4L199.1,349.6L164.2,352.4L137.8,361.5L111.1,376.3L111.0,374.0L96.4,355.4L89.1,336.9L85.4,330.2L110.3,322.2L124.3,313.1L128.0,309.4L130.4,304.9L134.6,302.9L137.4,302.3L138.6,302.8L140.2,305.8L141.7,305.9L143.0,305.0L143.7,306.0L144.9,305.6L147.8,306.7L148.2,307.1L147.6,308.0L148.5,308.3L148.3,308.9L150.5,307.4L148.8,301.6L150.7,302.0L150.8,301.3L153.4,300.7L155.4,296.0L155.4,293.5L157.9,290.5L158.7,288.3L159.6,285.2L158.9,283.8L160.2,281.5L165.2,279.6L165.8,278.5L165.7,276.8L164.5,274.8L165.0,270.2L163.9,268.4L168.1,268.5L169.2,267.8L171.3,268.5L174.5,267.2L176.9,268.4L182.9,257.0L182.4,253.0L183.7,250.1Z", "x": 181.8, "y": 317.7}, {"west": 1, "name": "청라", "key": "인천서해구", "d": "M234.7,350.8L241.2,352.4L241.3,353.8L242.9,355.0L240.9,359.0L240.8,361.0L242.1,361.3L242.6,364.6L246.5,365.8L245.3,371.9L241.8,374.7L242.0,375.2L244.7,379.0L247.8,378.6L248.7,380.6L251.8,378.8L253.8,381.4L256.0,382.1L255.8,384.5L253.8,387.4L252.4,393.6L249.3,396.6L250.9,399.4L241.5,403.2L239.4,401.0L232.6,402.2L233.6,407.8L232.1,410.5L227.6,410.2L222.2,411.3L222.3,412.5L220.9,414.7L221.3,417.6L226.3,418.2L227.4,425.6L230.8,429.3L225.6,429.6L226.4,429.8L226.7,430.7L225.1,432.2L225.3,434.0L221.9,438.6L221.8,443.0L223.2,443.3L225.8,446.6L225.9,450.3L228.2,452.1L228.1,457.6L231.4,459.7L232.8,462.8L232.0,465.2L230.0,466.5L229.4,468.3L230.8,469.2L231.2,470.8L233.6,472.4L233.6,473.1L231.6,475.4L231.9,476.8L232.8,477.3L235.6,476.1L236.6,479.1L239.8,481.3L240.1,480.2L241.8,482.5L241.9,483.3L241.2,484.1L242.3,486.2L244.3,486.3L244.0,488.6L242.0,489.1L239.8,487.8L237.7,488.6L235.5,487.7L233.3,488.2L233.3,489.9L231.5,490.4L229.8,491.9L231.5,498.2L230.8,497.9L222.7,506.7L221.5,506.6L210.8,503.4L206.0,501.3L206.7,499.9L198.2,491.9L184.9,482.1L169.6,472.3L169.8,456.8L162.4,456.9L161.2,460.5L155.8,461.9L155.8,466.3L152.2,469.9L124.6,470.5L124.3,450.1L132.7,445.7L135.8,445.9L135.3,442.2L134.0,441.9L134.1,441.4L135.3,441.7L132.7,423.0L122.5,422.7L122.5,414.5L118.1,414.1L117.6,405.3L125.1,404.5L126.7,382.2L124.8,379.8L111.5,381.9L111.1,376.3L137.8,361.5L164.2,352.4L199.1,349.6L219.6,351.4Z", "x": 185.3, "y": 416.1}, {"west": 1, "name": "송도", "key": "인천연수구", "d": "M243.2,559.9L248.1,560.0L248.1,562.8L250.1,567.8L248.7,574.4L249.0,577.7L247.9,580.7L240.7,589.8L227.2,602.6L225.8,604.7L224.4,610.6L223.2,612.8L215.3,617.7L202.7,631.8L209.1,636.2L223.7,639.4L222.3,641.8L223.4,642.0L224.1,640.6L225.5,641.1L226.1,639.8L255.0,645.9L254.5,648.3L256.4,649.2L264.2,649.1L262.2,650.1L262.0,652.2L194.4,707.5L140.5,708.1L140.5,701.2L128.3,701.2L128.3,689.0L133.9,688.9L133.7,660.5L116.7,643.4L116.8,576.2L130.7,576.3L132.6,573.7L159.1,573.4L160.5,571.7L161.9,572.1L163.3,570.8L163.4,571.8L165.1,572.8L169.2,572.9L171.0,571.3L174.2,570.8L175.7,569.4L177.0,566.6L178.5,565.7L180.7,566.1L189.7,565.1L191.2,565.5L192.8,564.6L194.4,565.7L196.3,566.0L199.2,568.5L203.3,569.1L206.0,571.6L207.4,571.5L211.3,573.1L212.5,573.1L214.8,571.2L224.6,573.3L224.9,571.4L226.6,568.7L238.3,568.4L237.6,562.8L236.1,560.1L241.8,559.8L241.6,561.1Z", "x": 178.9, "y": 634.0}];
  if (WEST_EXTRA_ON) WEEKLY_GEO.regions = WEST_EXTRA.concat(WEEKLY_GEO.regions);
var ILSAN_EXTRA = [{"big": 1, "name": "일산", "key": "일산", "d": "M213.5,156.9L222.0,164.5L226.8,170.0L232.0,173.5L232.1,172.1L235.2,169.9L238.2,164.9L241.5,161.6L244.6,162.7L248.0,162.9L252.8,160.3L254.8,157.8L256.3,157.0L256.8,157.6L264.0,156.9L265.9,154.7L270.8,152.9L273.2,150.2L286.8,151.7L289.6,151.1L290.7,149.3L291.8,149.2L294.1,150.0L295.8,149.9L296.8,151.1L297.9,150.8L301.5,152.2L308.1,150.9L308.5,149.7L310.8,149.6L311.4,150.4L314.0,149.9L317.2,151.0L319.7,150.1L322.2,150.0L325.4,147.1L326.9,148.7L333.2,150.3L334.2,149.3L332.6,142.8L334.5,141.2L334.1,139.3L334.9,137.9L337.6,136.3L340.4,129.9L341.1,129.6L343.3,130.3L344.1,129.8L343.6,126.3L344.0,125.7L346.6,125.1L351.9,121.3L355.6,119.7L356.8,118.3L360.4,112.0L360.6,110.8L360.1,105.2L357.5,102.9L363.3,99.7L366.5,102.6L366.7,109.6L367.6,111.0L369.0,110.1L374.0,115.4L376.8,115.8L378.5,118.2L383.1,120.8L388.3,116.6L390.4,117.6L393.5,117.8L392.7,114.5L393.9,112.6L394.9,112.5L396.8,115.1L397.6,115.4L400.4,114.6L404.0,112.0L407.6,115.5L409.4,113.7L414.7,121.2L415.7,124.1L416.7,131.2L422.9,146.0L426.8,160.0L431.8,164.3L433.2,167.0L433.2,169.2L430.1,174.6L428.4,172.8L425.8,172.1L425.0,179.0L423.2,180.6L421.4,179.4L419.0,179.0L416.6,179.6L414.7,181.2L409.1,183.2L406.5,183.3L406.4,185.5L405.1,187.7L405.4,191.2L403.2,192.6L398.6,193.7L398.3,197.0L393.5,199.1L391.4,201.0L391.6,206.3L390.9,207.3L390.8,212.3L388.7,212.2L386.8,213.5L384.7,213.9L383.9,214.7L383.2,218.2L379.8,219.2L378.9,220.2L379.2,221.3L382.2,224.4L385.3,225.7L386.0,232.2L387.9,235.4L383.8,243.2L380.7,244.0L380.4,242.1L381.8,241.3L382.7,237.8L380.9,237.0L375.1,240.7L372.8,243.7L370.3,244.5L369.2,244.2L368.1,241.8L363.0,243.6L361.6,247.6L359.4,249.5L358.0,262.7L358.7,266.8L357.0,268.5L351.3,268.5L348.8,266.4L347.3,263.7L345.9,262.7L333.8,262.1L333.7,263.8L331.9,265.4L333.5,277.1L326.4,274.8L321.4,271.5L317.4,267.8L295.0,252.7L285.5,246.6L277.3,242.6L264.9,235.3L244.3,219.8L209.7,195.7L207.0,193.3L203.5,187.6L201.5,181.5L200.9,175.9L201.8,173.8Z", "x": 326.3, "y": 189.0}];
WEEKLY_GEO.regions = ILSAN_EXTRA.concat(WEEKLY_GEO.regions);
var SANGDONG_EXTRA = [{"west": 1, "name": "부천 상동", "key": "부천시원미구", "d": "M316.6,437.9L323.2,437.9L323.0,438.4L324.3,438.9L324.4,439.7L326.9,439.7L326.9,441.8L328.7,441.8L330.3,444.2L345.1,437.7L357.1,431.0L359.8,431.2L360.6,434.5L359.5,434.5L359.7,438.5L357.9,438.9L357.5,440.2L358.0,440.5L352.3,442.4L353.6,446.3L353.2,448.9L354.7,449.7L354.5,455.1L357.1,453.9L362.3,456.7L364.9,455.1L366.4,456.2L373.4,455.1L384.0,456.7L393.8,456.6L393.0,457.6L393.3,459.4L392.1,462.4L390.1,463.6L389.6,466.1L388.6,467.5L387.5,467.6L384.8,469.4L381.7,468.6L381.1,470.8L383.2,476.2L384.2,476.0L386.6,478.1L390.8,480.0L383.1,487.2L368.7,492.8L363.4,492.0L354.2,491.9L321.0,485.6L294.6,483.4L293.6,473.2L296.7,462.9L295.0,457.7L294.3,457.9L294.6,453.3L293.7,451.9L296.3,449.8L298.4,443.0L304.7,442.5L306.3,441.9L306.5,440.2L307.3,440.7L308.2,439.7L316.3,440.5Z", "x": 339.5, "y": 465.9}];
WEEKLY_GEO.regions = SANGDONG_EXTRA.concat(WEEKLY_GEO.regions);
  /* ── SEJONG_EXTRA: 세종시 (2026-12-27 추가 — 사용자 요청 "위치는 송도 한참 아래에" · 2026-12-27 v441 실제 경계) ───────
     수도권 지도(viewBox 980x1033, 축척 13.95px/km)의 범위 밖이라 실제 좌표(남쪽 ~2,036px) 대신
     송도(bbox y 560~708) 아래 빈 여백에 별도 도형으로 표시한다. 값 키: 세종시 (weekly-apt.json).
     경계: KOSTAT 2013 시군구 GeoJSON 세종시(29010) 원본 4,476점 → 0.45km simplify 60점 · 등방(정동서) 투영 →
     bbox x 129~241(112) × y 822~942(120) — 위 연기·전의, 동쪽 연동·부강, 아래 금남·장군, 서쪽 조치원 윤곽.
     다른 42개 지역과 같은 extrude·drop-shadow·bevel 로 그려진다(겹침 0px).
     넣은 데이터: 2012.12.03~2026.12.21 실측(한국부동산원 R-ONE), 그 이전 105주는 null → "데이터 없음". */
  var SEJONG_EXTRA = [{"sejong": 1, "name": "세종", "key": "세종시", "d": "M186.5,836.1L199.9,841.1L197.5,849.0L191.7,851.2L187.7,856.9L193.9,857.9L193.4,861.7L199.7,870.5L197.3,877.6L205.7,877.5L211.8,884.8L227.2,882.7L225.5,885.9L229.7,892.4L238.2,894.1L239.7,899.0L235.3,900.2L241.0,909.6L234.5,910.9L229.5,907.6L225.0,911.3L221.0,911.1L220.0,923.9L207.8,936.2L198.4,935.3L191.7,938.9L182.4,938.3L177.5,942.0L175.0,937.7L168.1,936.7L164.4,932.1L157.1,929.8L159.3,922.7L154.3,917.1L155.4,911.6L146.9,908.7L149.0,906.8L145.7,903.5L150.5,899.9L147.3,892.3L154.3,890.9L152.0,888.6L160.6,878.9L154.6,878.1L153.7,873.2L151.3,874.3L139.8,868.6L137.8,864.1L141.8,862.0L139.0,854.5L141.9,850.4L139.4,847.4L143.5,842.3L142.3,837.8L140.6,836.0L134.5,838.1L129.0,831.2L144.0,822.0L158.6,824.8L175.5,835.9Z", "x": 185.0, "y": 880.0}];
WEEKLY_GEO.regions = SEJONG_EXTRA.concat(WEEKLY_GEO.regions);
  var WEEKLY_FALLBACK = {"baseDate": "2026-12-21", "source": "한국부동산원 주간 아파트가격 동향", "seoul": -0.11, "seoulNote": "94주 상승 마감 후 4주 연속 하락중", "capital": 0.01, "capitalNote": "상승폭 축소 멈추고 0.01% 유지(전주 +0.01% → +0.01%)", "values": {"종로구": 0.02, "중구": -0.01, "용산구": -0.09, "성동구": -0.1, "광진구": -0.07, "동대문구": 0.06, "중랑구": 0.05, "성북구": 0.07, "강북구": 0.06, "도봉구": 0.12, "노원구": 0.06, "은평구": 0.02, "서대문구": 0.04, "마포구": -0.05, "양천구": -0.01, "강서구": 0.01, "구로구": 0.05, "금천구": 0.05, "영등포구": -0.04, "동작구": -0.14, "관악구": 0.0, "서초구": -0.31, "강남구": -0.46, "송파구": -0.73, "강동구": -0.15, "하남시": 0.07, "과천시": -0.1, "광명시": 0.02, "안양시동안구": 0.2, "성남시수정구": -0.03, "성남시중원구": 0.11, "성남시분당구": 0.0, "용인시수지구": 0.17, "수원시영통구": 0.1, "화성시": 0.27, "인천연수구": 0.02, "인천서해구": -0.01, "인천검단구": 0.09, "김포시": -0.02, "고양시일산동구": -0.12, "고양시일산서구": 0.0, "부천시원미구": 0.15, "세종시": 0.03}};
  var WEEKLY_JEONSE_FALLBACK = {"baseDate":"2026-12-28","source":"한국부동산원 주간 아파트 전세가격 동향","seoul":0.0,"seoulNote":"98주 상승 마감 후 보합 전환","capital":null,"capitalNote":"전세가격지수 104.23 · 4주 전 대비 +0.2% · 1년 전 대비 +9.9%","seoulIndex":104.23,"jeonseRatio":{"seoul":51.8,"baseMonth":"2026-11"},"values":{"용인시수지구":0.11,"하남시":0.07,"의왕시":0.16,"과천시":0.24,"광명시":0.05,"안양시동안구":0.12,"성남시분당구":0.02,"성남시중원구":0.04,"성남시수정구":-0.07,"수원시영통구":0.1,"수원시팔달구":0.14,"수원시장안구":0.19,"강동구":-0.25,"송파구":-0.29,"강남구":0.22,"서초구":-0.04,"관악구":0.11,"동작구":-0.07,"영등포구":-0.09,"금천구":0.09,"구로구":0.07,"강서구":0.03,"양천구":0.01,"마포구":0.0,"서대문구":0.03,"은평구":0.0,"노원구":0.09,"도봉구":0.13,"강북구":0.13,"성북구":0.07,"중랑구":0.08,"동대문구":0.01,"광진구":0.11,"성동구":-0.07,"용산구":-0.09,"중구":0.03,"종로구":0.03},"weeks":[{"baseDate":"2026-12-28","seoul":0.0,"capital":null,"seoulIndex":104.23,"values":{"용인시수지구":0.11,"하남시":0.07,"의왕시":0.16,"과천시":0.24,"광명시":0.05,"안양시동안구":0.12,"성남시분당구":0.02,"성남시중원구":0.04,"성남시수정구":-0.07,"수원시영통구":0.1,"수원시팔달구":0.14,"수원시장안구":0.19,"강동구":-0.25,"송파구":-0.29,"강남구":0.22,"서초구":-0.04,"관악구":0.11,"동작구":-0.07,"영등포구":-0.09,"금천구":0.09,"구로구":0.07,"강서구":0.03,"양천구":0.01,"마포구":0.0,"서대문구":0.03,"은평구":0.0,"노원구":0.09,"도봉구":0.13,"강북구":0.13,"성북구":0.07,"중랑구":0.08,"동대문구":0.01,"광진구":0.11,"성동구":-0.07,"용산구":-0.09,"중구":0.03,"종로구":0.03},"seoulNote":"98주 상승 마감 후 보합 전환","capitalNote":"전세가격지수 104.23 · 4주 전 대비 +0.2% · 1년 전 대비 +9.9%","annual":{"seoul":9.88,"capital":null,"values":{"용인시수지구":9.03,"하남시":13.32,"의왕시":11.12,"과천시":-0.87,"광명시":17.68,"안양시동안구":9.56,"성남시분당구":8.17,"성남시중원구":10.68,"성남시수정구":8.97,"수원시영통구":13.48,"수원시팔달구":8.86,"수원시장안구":7.05,"강동구":9.2,"송파구":10.1,"강남구":4.0,"서초구":3.26,"관악구":10.13,"동작구":6.85,"영등포구":9.15,"금천구":12.79,"구로구":10.26,"강서구":8.75,"양천구":7.47,"마포구":9.39,"서대문구":10.2,"은평구":8.06,"노원구":16.96,"도봉구":13.87,"강북구":12.9,"성북구":17.7,"중랑구":10.23,"동대문구":11.26,"광진구":10.5,"성동구":11.54,"용산구":5.74,"중구":8.55,"종로구":9.51},"note":"1년 전 대비"}}]};
  var weeklyLoaded = false;
  /* 주차 이력 (2026-12-18): data/weekly-apt.json 의 weeks 배열에 주차별 항목을 쌓는다.
     매일 8시 갱신은 새 baseDate 항목을 weeks에 추가(같은 날짜면 교체)하고,
     최상위 baseDate/seoul/capital/values 는 최신 주차로 맞춰 둔다(구버전 호환).
     연간 변동률은 항목의 annual{seoul,capital,values}가 있으면 그 값을,
     없으면 같은 해 보유 주차들의 복리 누적으로 계산해 '보유 N주 누적'으로 표기한다. */
  function weeklyColor(v, scale){
    if (v == null) return '#F3EFE7';
    var t = Math.min(Math.abs(v) / (scale || 0.3), 1);
    function mix(a,b){ return Math.round(a + (b-a)*Math.pow(t,0.65)); }
    var c = v >= 0 ? [mix(253,198),mix(238,40),mix(238,40)] : [mix(238,21),mix(244,72),mix(253,160)];
    return 'rgb(' + c.join(',') + ')';
  }
  var WK = { data: null, jdata: null, type: 'sale', year: null, mode: 'weekly', date: null, latest: null, jlatest: null, fetching: false, jfetching: false, at: 0, jat: 0, jloaded: false };
  function wkData(){ return WK.type === 'jeonse' ? WK.jdata : WK.data; }
  function wkNormalize(d, jtype){
    if (!d) return null;
    var weeks = Array.isArray(d.weeks) ? d.weeks.slice() : [];
    if (!weeks.length && d.baseDate && d.values) {
      weeks = [{ baseDate: d.baseDate, seoul: d.seoul, seoulNote: d.seoulNote,
                 capital: d.capital, capitalNote: d.capitalNote, values: d.values }];
    }
    weeks = weeks.filter(function(w){ return w && w.baseDate && w.values; })
                 .sort(function(a,b){ return a.baseDate < b.baseDate ? -1 : 1; });
    if (!weeks.length) return null;   /* 최상위 values에만 있는 지역(일산·상동 등)도 최신 주차에 합친다. */   if (d.values && d.baseDate) {     var topWeek = null;     weeks.forEach(function(w){ if (w.baseDate === d.baseDate) topWeek = w; });     if (!topWeek) topWeek = weeks[weeks.length - 1];     var merged = {};     Object.keys(topWeek.values).forEach(function(k){ merged[k] = topWeek.values[k]; });     Object.keys(d.values).forEach(function(k){ merged[k] = d.values[k]; });     weeks[weeks.indexOf(topWeek)] = Object.assign({}, topWeek, { values: merged });   }
    if (jtype) return { source: d.source || '한국부동산원 주간 아파트 전세가격 동향', weeks: weeks, ratio: d.jeonseRatio || null, note: d.note || '' };
    /* 최신 주차 세 키 폴백(회색 방지) + 일산 합산: 각 주차 동구·서구 세대수 가중평균(세대수 없으면 단순평균), 두 값 없으면 데이터 없음 */   var latestWeek = weeks[weeks.length - 1];   if (latestWeek) {     var wkFallback = { '고양시일산동구': -0.07, '고양시일산서구': -0.07, '부천시원미구': 0.16 };     Object.keys(wkFallback).forEach(function(k){       if (latestWeek.values[k] == null) latestWeek.values[k] = wkFallback[k];       if (d.values && d.values[k] == null) d.values[k] = wkFallback[k];     });   }   weeks.forEach(function(w){     var a = w.values['고양시일산동구'], b = w.values['고양시일산서구'];     if (typeof a !== 'number' || typeof b !== 'number') { delete w.values['일산']; return; }     var h = w.households || w.세대수 || w.weights || d.households || d.세대수 || d.weights || null;     var ha = h ? h['고양시일산동구'] : null, hb = h ? h['고양시일산서구'] : null;     w.values['일산'] = (typeof ha === 'number' && typeof hb === 'number' && ha > 0 && hb > 0) ? (a * ha + b * hb) / (ha + hb) : (a + b) / 2;   });   if (latestWeek && d.values && typeof latestWeek.values['일산'] === 'number') d.values['일산'] = latestWeek.values['일산'];   return { source: d.source || '한국부동산원 주간 아파트가격 동향', weeks: weeks };
  }
  function wkYears(){
    var ys = {};
    wkData().weeks.forEach(function(w){ ys[w.baseDate.slice(0,4)] = 1; });
    var list = Object.keys(ys).sort().reverse();
    var prev = String(parseInt(list[0],10) - 1);
    if (list.indexOf(prev) < 0) list.push(prev);
    return list;
  }
  function wkEntry(date){
    var found = null;
    wkData().weeks.forEach(function(w){ if (w.baseDate === date) found = w; });
    return found;
  }
  function wkAnnualIlsanValue(entry){ var year = entry.baseDate.slice(0, 4), list = wkData().weeks.filter(function(w){ return w.baseDate.slice(0, 4) === year && w.baseDate <= entry.baseDate; }); if (!list.length) return null; var f = 1; for (var i = 0; i < list.length; i++) { var v = list[i].values['일산']; if (typeof v !== 'number') return null; f *= (1 + v / 100); } return (f - 1) * 100; } /* 연간 일산: 합산된 주간값 복리, 어느 주차든 두 구 값 없으면 데이터 없음 */
    function wkAnnual(entry){ if (entry.annual && entry.annual.values) {
      return { seoul: entry.annual.seoul, capital: entry.annual.capital,
               values: (function(){ var out = {}; Object.keys(entry.annual.values).forEach(function(k){ out[k] = entry.annual.values[k]; }); var iv = wkAnnualIlsanValue(entry); if (iv == null) delete out['일산']; else out['일산'] = iv; return out; })(), note: entry.annual.note || '', weeks: 0 };
    }
    var year = entry.baseDate.slice(0,4), list = wkData().weeks.filter(function(w){
      return w.baseDate.slice(0,4) === year && w.baseDate <= entry.baseDate;
    });
    function comp(get){
      var f = 1, ok = false;
      list.forEach(function(w){ var v = get(w); if (v != null) { f *= (1 + v/100); ok = true; } });
      return ok ? (f - 1) * 100 : null;
    }
    var values = {}, keys = {};
    list.forEach(function(w){ Object.keys(w.values).forEach(function(k){ keys[k] = 1; }); });
    Object.keys(keys).forEach(function(k){
      values[k] = comp(function(w){ return w.values[k]; });
    });
    var ilsanAnnual = wkAnnualIlsanValue(entry); if (ilsanAnnual == null) delete values['일산']; else values['일산'] = ilsanAnnual;
             return { seoul: comp(function(w){ return w.seoul; }), capital: comp(function(w){ return w.capital; }),
             values: values, weeks: list.length,
             note: entry.kind === 'monthly'
               ? (list.length >= 12 ? '연간 누적 (12개월)' : '연초 대비 ' + list.length + '개월 누적')
               : ('연초 대비 ' + list.length + '주 누적') };
  }
  function wkChipDates(year){
    var inYear = wkData().weeks.filter(function(w){ return w.baseDate.slice(0,4) === year; });
    if (!inYear.length) return [];
    return inYear.map(function(w){ return w.baseDate; });
  }
  function weeklyRender(){
    var el = $('#weeklyMap'); if (!el) return;
    var D = wkData(); if (!D) return;
    var isJ = WK.type === 'jeonse';
    function fmt(v){ return v == null ? '–' : (v>0?'+':'') + v.toFixed(2) + '%'; }
    function cls(v){ return v != null && v < 0 ? 'wk-dn' : 'wk-up'; }
    var years = wkYears();
    if (!WK.year || years.indexOf(WK.year) < 0) WK.year = years[0];
    var inYear = D.weeks.filter(function(w){ return w.baseDate.slice(0,4) === WK.year; });
    if (!WK.date || !wkEntry(WK.date) || WK.date.slice(0,4) !== WK.year) {
      WK.date = inYear.length ? inYear[inYear.length-1].baseDate : null;
    }
    var entry = WK.date ? wkEntry(WK.date) : null;
    var annual = entry && WK.mode === 'annual' ? wkAnnual(entry) : null;
    var view = annual || entry;
    var maxAbs = 0.6;
    if (view) Object.keys(view.values).forEach(function(k){
      var v = view.values[k]; if (v != null) maxAbs = Math.max(maxAbs, Math.abs(v));
    });
    var scale = WK.mode === 'annual' ? Math.ceil(maxAbs*2)/2 : 0.3;
    var paths = '', shadowPaths = '', bevelPaths = '', labels = '';
    WEEKLY_GEO.regions.forEach(function(r){
      var v = view ? view.values[r.key] : null;
      shadowPaths += '<path d="' + r.d + '"/>';
      paths += '<path d="' + r.d + '" fill="' + weeklyColor(v, scale) + '"><title>' + r.name + ' ' + (v==null?'데이터 없음':fmt(v)) + '</title></path>';
      bevelPaths += '<path d="' + r.d + '" fill="url(#wkBevelGrad)"/>';
      if (r.name.indexOf(' ') >= 0) {
        var parts = r.name.split(' ');
        labels += '<text x="' + r.x + '" y="' + (r.y-12) + '" class="wk-name">' + parts[0] + '</text>'
                + '<text x="' + r.x + '" y="' + (r.y+4) + '" class="wk-name">' + parts[1] + '</text>'
                + '<text x="' + r.x + '" y="' + (r.y+20) + '" class="wk-val">' + (v==null?'':fmt(v)) + '</text>';
      } else {
        labels += '<text x="' + r.x + '" y="' + (r.y-3) + '" class="wk-name">' + r.name + '</text>'
                + '<text x="' + r.x + '" y="' + (r.y+13) + '" class="wk-val">' + (v==null?'':fmt(v)) + '</text>';
      }
    });
    var yearOpts = years.map(function(y){
      return '<option value="' + y + '"' + (y === WK.year ? ' selected' : '') + '>' + y + '년</option>';
    }).join('');
    var chips = wkChipDates(WK.year).map(function(ds){
      var ent = wkEntry(ds), has = !!ent;
      var label = ent && ent.kind === 'monthly' ? ((+ds.slice(5,7)) + '월') : ((+ds.slice(5,7)) + '/' + (+ds.slice(8,10)));
      return '<button type="button" class="wk-chip' + (ds === WK.date ? ' on' : '') + '" data-wkdate="' + ds + '"'
        + (has ? '' : ' disabled title="데이터 없음"') + '>' + label + '</button>';
    }).join('');
    var seoulNote = annual ? annual.note : (entry ? (entry.seoulNote || (entry.kind === 'monthly' ? '월간 변동률' : '')) : '');
    var capitalNote = annual ? annual.note : (entry ? (entry.capitalNote || (entry.kind === 'monthly' ? '월간 변동률' : '')) : '');
    var periodTitle = WK.mode === 'annual' ? '연간' : (entry && entry.kind === 'monthly' ? '월간' : '주간');
    /* 전세(2026-12-31 v454): 오른쪽 카드 = 서울 전세가격지수 + 4주/1년 요약 (지수 값에서 직접 계산, 추정 없음) */
    var rightCard;
    if (isJ) {
      var jIdx = entry && typeof entry.seoulIndex === 'number' ? entry.seoulIndex : null;
      var jBits = [];
      if (entry && jIdx != null) {
        var pos = -1, jw = D.weeks;
        for (var wi = 0; wi < jw.length; wi++) if (jw[wi].baseDate === entry.baseDate) { pos = wi; break; }
        if (pos >= 4 && typeof jw[pos-4].seoulIndex === 'number') { var c4 = (jIdx / jw[pos-4].seoulIndex - 1) * 100; jBits.push('4주 ' + (c4>0?'+':'') + c4.toFixed(1) + '%'); }
        if (pos >= 52 && typeof jw[pos-52].seoulIndex === 'number') { var c52 = (jIdx / jw[pos-52].seoulIndex - 1) * 100; jBits.push('1년 ' + (c52>0?'+':'') + c52.toFixed(1) + '%'); }
      }
      rightCard = '<div class="wk-card"><span>서울 전세가격지수</span><b>' + (jIdx == null ? '–' : jIdx.toFixed(2)) + '</b>'
        + (jBits.length ? '<small>' + jBits.join(' · ') + '</small>' : '') + '</div>';
    } else {
      rightCard = '<div class="wk-card"><span>수도권 전체</span><b class="' + cls(view.capital) + '">' + fmt(view.capital) + '</b>'
        + (capitalNote ? '<small class="' + cls(view.capital) + '">' + capitalNote + '</small>' : '') + '</div>';
    }
    /* 2027-01-02 v461: 전세 기본 보기 = 전세가격지수(원천 지수 수준). 제목·부제·버튼도 모드에 따라 바뀐다 */
    var jFirst = isJ && D.weeks.length ? D.weeks[0] : null;
    var jIdxBaseTxt = (jFirst && typeof jFirst.seoulIndex === 'number')
      ? ' · ' + jFirst.baseDate.replace(/-/g, '.') + '=' + jFirst.seoulIndex.toFixed(2) : '';
    var chartHead = isJ
      ? '<div class="wk-chart-head"><h4>' + (WKC.mode === 'cum' ? '2024~현재 서울 전세가격지수' : '2024~현재 서울 전세 변동률') + '</h4><div class="wk-chart-leg"><span class="s"><i></i>서울</span></div></div>'
      : '<div class="wk-chart-head"><h4>2006~현재 서울 · 수도권 · 대출금리</h4><div class="wk-chart-leg"><span class="s"><i></i>서울</span><span class="c"><i></i>수도권</span><span class="l"><i></i>대출금리</span></div></div>';
    var chartRanges = isJ
      ? '<button type="button" data-wkrng="all" class="' + (WKC.rng==='all'?'on':'') + '">전체</button>'
        + '<button type="button" data-wkrng="1y" class="' + (WKC.rng==='1y'?'on':'') + '">1년</button>'
      : '<button type="button" data-wkrng="all" class="' + (WKC.rng==='all'?'on':'') + '">전체</button>'
        + '<button type="button" data-wkrng="10y" class="' + (WKC.rng==='10y'?'on':'') + '">10년</button>'
        + '<button type="button" data-wkrng="5y" class="' + (WKC.rng==='5y'?'on':'') + '">5년</button>'
        + '<button type="button" data-wkrng="1y" class="' + (WKC.rng==='1y'?'on':'') + '">1년</button>';
    var chartSub = isJ
      ? (WKC.mode === 'cum'
          ? '※ 2024.01~ 주간 전세가격지수(한국부동산원' + jIdxBaseTxt + ') · ‘변동률 %’로 전주 대비 변동률 전환 · 두 손가락·더블탭으로 확대, 터치로 수치 확인'
          : '※ 2024.01~ 주간 전세가격지수 변동률(전주 대비) · ‘가격지수’로 지수 수준 전환 · 두 손가락·더블탭으로 확대, 터치로 수치 확인')
      : '※ 2006.01~2012.04는 월간 변동률, 2012.05~현재는 주간 변동률 · 두 손가락·더블탭으로 확대, 터치로 수치 확인';
    var noteTail = isJ
      ? ' · 매주 발표 시 갱신 확인' + (D.ratio && typeof D.ratio.seoul === 'number' ? ' · 전세가율 ' + D.ratio.seoul.toFixed(1) + '%' + (D.ratio.baseMonth ? '(' + D.ratio.baseMonth.replace('-', '.') + ')' : '') : '') + ' · 지도 도형 없는 의왕·수원 팔달·장안은 미표시'
      : ' · 매일 오전 8시 갱신 확인' + (WEST_EXTRA_ON ? ' · 송도 연수구 · 청라 서해구 · 검단 검단구 · 일산 동·서구 평균 · 부천상동 원미구(2024.01 이전 부천시) · 세종시(2012.12~ · 송도 아래 별도 표시)' : '');
    el.innerHTML =
      '<div class="wk-head"><div class="wk-head-top"><div class="wk-eyebrow">WEEKLY · 한국부동산원</div>'
      + (entry ? '<span class="wk-date">' + (entry.kind === 'monthly' ? entry.baseDate.slice(0,7).replace('-','.') : entry.baseDate.replace(/-/g,'.')) + ' 기준</span>' : '')
      + '</div><h3>' + periodTitle + ' 아파트 ' + (isJ ? '전세' : '매매') + '가격 변동률</h3></div>'
      + '<div class="wk-typerow"><div class="wk-seg wk-type" role="tablist" aria-label="매매 전세 선택">'
      + '<button type="button" role="tab" aria-selected="' + (WK.type==='sale') + '" data-wktype="sale" class="' + (WK.type==='sale'?'on':'') + '">매매</button>'
      + '<button type="button" role="tab" aria-selected="' + (WK.type==='jeonse') + '" data-wktype="jeonse" class="' + (WK.type==='jeonse'?'on':'') + '">전세</button>'
      + '</div></div>'
      + '<div class="wk-controls"><select class="wk-year" id="wkYear" aria-label="연도 선택">' + yearOpts + '</select>'
      + '<div class="wk-seg" role="tablist">'
      + '<button type="button" data-wkmode="weekly" class="' + (WK.mode==='weekly'?'on':'') + '">주간변동률</button>'
      + '<button type="button" data-wkmode="annual" class="' + (WK.mode==='annual'?'on':'') + '">연간변동률</button>'
      + '</div>'
      + '</div>'
      + (chips ? '<div class="wk-chips" id="wkChips">' + chips + '</div>' : '')
      + (entry
        ? '<div class="wk-cards">'
          + '<div class="wk-card"><span>서울 전체</span><b class="' + cls(view.seoul) + '">' + fmt(view.seoul) + '</b>'
          + (seoulNote ? '<small class="' + cls(view.seoul) + '">' + seoulNote + '</small>' : '') + '</div>'
          + rightCard
          + '</div>'
          + '<div class="wk-mapcard"><div class="wk-zoom" id="wkZoom"><div class="wk-zoom-inner" id="wkZoomInner">'
          + '<svg viewBox="0 0 ' + WEEKLY_GEO.w + ' ' + WEEKLY_GEO.h + '" shape-rendering="geometricPrecision" text-rendering="geometricPrecision" role="img" aria-label="서울 수도권 ' + (isJ ? '전세' : '매매') + ' 변동률 지도">'
          + '<defs>'
          + '<linearGradient id="wkBevelGrad" x1="0" y1="0" x2="0" y2="1">'
          + '<stop offset="0%" stop-color="#ffffff" stop-opacity="0.22"/>'
          + '<stop offset="45%" stop-color="#ffffff" stop-opacity="0"/>'
          + '<stop offset="100%" stop-color="#1A150E" stop-opacity="0.10"/>'
          + '</linearGradient>'
          + '<filter id="wkDrop" x="-4%" y="-4%" width="108%" height="110%">'
          + '<feDropShadow dx="0" dy="8" stdDeviation="6" flood-color="#5B4D36" flood-opacity="0.18"/>'
          + '</filter>'
          + '</defs>'
          + '<g class="wk-extrude" transform="translate(0,7)">' + shadowPaths + '</g>'
          + '<g class="wk-extrude-mid" transform="translate(0,3.5)">' + shadowPaths + '</g>'
          + '<g filter="url(#wkDrop)">' + paths + '</g>'
          + '<g class="wk-bevel">' + bevelPaths + '</g>'
          + labels + '</svg></div>'
          + '<button type="button" class="wk-zoom-reset" id="wkZoomReset">원래대로</button></div>'
          + '<div class="wk-legend"><span>+' + scale.toFixed(1) + '</span><i></i><span>0</span><i class="dn"></i><span>-' + scale.toFixed(1) + '%</span></div></div>'
          + '<div class="wk-chartcard" id="wkChartCard">'
          + chartHead
          + '<div class="wk-chart-ctrl">'
          + '<div class="wk-chart-rng">'
          + chartRanges
          + '</div>'
          + '<div class="wk-chart-mod">'
          + (isJ
              ? '<button type="button" data-wkcmode="cum" class="' + (WKC.mode!=='rate'?'on':'') + '">가격지수</button>'
                + '<button type="button" data-wkcmode="rate" class="' + (WKC.mode==='rate'?'on':'') + '">변동률 %</button>'
              : '<button type="button" data-wkcmode="rate" class="' + (WKC.mode==='rate'?'on':'') + '">변동률 %</button>'
                + '<button type="button" data-wkcmode="cum" class="' + (WKC.mode==='cum'?'on':'') + '">누적(06=100)</button>')
          + '</div></div>'
          + '<div class="wk-chart-read" id="wkChartRead"></div>'
          + '<div class="wk-chart-box" id="wkChartBox"><canvas id="wkChartCanvas"></canvas><div class="wk-chart-tip" id="wkChartTip" hidden></div><button type="button" class="wk-chart-reset" id="wkChartReset">원래대로</button></div>'
          + '<p class="wk-chart-sub">' + chartSub + '</p>'
          + '</div>'
          + '<p class="wk-note">' + entry.baseDate.replace(/-/g,'.') + ' (' + (isJ ? '전세' : '매매') + ') · ' + D.source
          + noteTail + '</p>'
        : '<p class="wk-empty">' + WK.year + '년 데이터가 아직 없습니다.</p>');
    var ysel = $('#wkYear');
    if (ysel) ysel.addEventListener('change', function(){ WK.year = ysel.value; WK.date = null; weeklyRender(); });
    el.querySelectorAll('[data-wktype]').forEach(function(b){
      b.addEventListener('click', function(){
        var t = b.getAttribute('data-wktype');
        if (t === WK.type) return;
        WK.type = t; WK.year = null; WK.date = null; WK.mode = 'weekly';
        WKC.rng = (t === 'jeonse' ? 'all' : '1y');   /* 전세는 2024~ 전체 지수 추이를 바로 본다 */
        WKC.mode = (t === 'jeonse' ? 'cum' : 'rate');   /* 전세 기본 보기 = 가격지수(원천 지수) */
        WKC.z0 = 0; WKC.z1 = 1; WKC.hoverIdx = -1;
        if (typeof WKZ !== 'undefined') { WKZ.s = 1; WKZ.x = 0; WKZ.y = 0; }
        if (t === 'jeonse' && !WK.jloaded) { weeklyJeonseEnsure(); } else weeklyRender();
      });
    });
    el.querySelectorAll('[data-wkmode]').forEach(function(b){
      b.addEventListener('click', function(){ WK.mode = b.getAttribute('data-wkmode'); weeklyRender(); });
    });
    el.querySelectorAll('[data-wkdate]').forEach(function(b){
      b.addEventListener('click', function(){
        WK.date = b.getAttribute('data-wkdate');
        if (typeof WKZ !== 'undefined') { WKZ.s = 1; WKZ.x = 0; WKZ.y = 0; }
        weeklyRender();
      });
    });
    var chipBox = $('#wkChips'), onChip = chipBox && chipBox.querySelector('.wk-chip.on');
    if (chipBox && onChip) chipBox.scrollLeft = Math.max(0, onChip.offsetLeft - chipBox.clientWidth + onChip.clientWidth + 24);
    wkZoomBind();
    wkChartBind(el);
  }
  var WKC = { rng: '1y', mode: 'rate', hoverIdx: -1, z0: 0, z1: 1 };
  function wkLoanMap(){
    var map = {};
    var h = data && data.aptAuction && data.aptAuction.history;
    if (!h || !h.from || !Array.isArray(h.loanRates)) return map;
    var sy = +h.from.slice(0, 4), sm = +h.from.slice(5, 7);
    for (var i = 0; i < h.loanRates.length; i++) {
      var m0 = (sm - 1) + i;
      var y = sy + Math.floor(m0 / 12), m = (m0 % 12) + 1;
      var ym = y + '-' + (m < 10 ? '0' + m : '' + m);
      if (h.loanRates[i] != null) map[ym] = +h.loanRates[i];
    }
    return map;
  }
  function wkChartSeries(){
    var D = wkData();
    if (!D || !D.weeks || !D.weeks.length) return [];
    var isJ = WK.type === 'jeonse';
    var arr = D.weeks.slice().sort(function(a,b){ return a.baseDate < b.baseDate ? -1 : 1; });
    var loans = isJ ? {} : wkLoanMap();
    var sIdx = 100, cIdx = 100;
    var full = arr.map(function(w){
      var sv = typeof w.seoul === 'number' ? w.seoul : null;
      var cv = (!isJ && typeof w.capital === 'number') ? w.capital : null;
      if (sv != null) sIdx = sIdx * (1 + sv / 100);
      if (cv != null) cIdx = cIdx * (1 + cv / 100);
      var lv = isJ ? null : loans[w.baseDate.slice(0, 7)];
      /* 전세(2027-01-02 v461): 가격지수 모드에서는 변동률 복리 누적(시작=100) 대신 한국부동산원 원천 전세가격지수(seoulIndex)를 그대로 쓴다 */
      var siV = (isJ && typeof w.seoulIndex === 'number') ? w.seoulIndex : sIdx;
      return { d: w.baseDate, s: sv, c: cv, si: siV, ci: isJ ? null : cIdx, l: lv != null ? lv : null };
    });
    if (WKC.rng === 'all') return full;
    var lastY = +full[full.length - 1].d.slice(0, 4);
    var yrs = WKC.rng === '10y' ? 10 : (WKC.rng === '5y' ? 5 : 1);
    var cut = (lastY - yrs) + full[full.length - 1].d.slice(4);
    return full.filter(function(p){ return p.d >= cut; });
  }
  function wkChartDraw(){
    var cv = $('#wkChartCanvas'), read = $('#wkChartRead'), box = $('#wkChartBox');
    if (!cv) return;
    var allPts = wkChartSeries();
    if (!allPts.length) return;
    var i0 = Math.max(0, Math.min(allPts.length - 2, Math.floor(WKC.z0 * (allPts.length - 1))));
    var i1 = Math.max(i0 + 1, Math.min(allPts.length - 1, Math.ceil(WKC.z1 * (allPts.length - 1))));
    var isZoomed = WKC.z0 > 0.005 || WKC.z1 < 0.995;
    if (box) box.classList.toggle('zoomed', isZoomed);
    var pts = allPts.slice(i0, i1 + 1);
    var rect = cv.parentElement.getBoundingClientRect();
    var w = Math.max(260, Math.round(rect.width || 320)), h = Math.max(180, Math.round(rect.height || 230));
    var dpr = Math.max(window.devicePixelRatio || 1, 2);
    if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
    var g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    var pad = { l: 42, r: 36, t: 12, b: 24 };
    var pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
    var isJ = WK.type === 'jeonse';
    var isCum = WKC.mode === 'cum';
    var isJIdx = isJ && isCum;   /* 전세 가격지수 모드: 원천 전세가격지수(seoulIndex)를 그대로 그린다 */
    var vals = [], lvals = [];
    pts.forEach(function(p){
      var a = isCum ? p.si : p.s, b = isCum ? p.ci : p.c;
      if (a != null) vals.push(a);
      if (b != null) vals.push(b);
      if (p.l != null) lvals.push(p.l);
    });
    var minV = Math.min.apply(null, vals), maxV = Math.max.apply(null, vals);
    if (!isCum) { minV = Math.min(minV, -0.2); maxV = Math.max(maxV, 0.2); }
    var span = Math.max(0.1, maxV - minV);
    if (isJIdx) span = Math.max(span, 2);
    minV -= span * 0.08; maxV += span * 0.08;
    var idxStep = 1;
    if (isJIdx) {
      var idxSpan = maxV - minV;
      idxStep = idxSpan <= 2.5 ? 0.5 : (idxSpan <= 6 ? 1 : (idxSpan <= 14 ? 2 : (idxSpan <= 28 ? 5 : 10)));
    }
    var rawMinL = lvals.length ? Math.min.apply(null, lvals) : 2;
    var rawMaxL = lvals.length ? Math.max.apply(null, lvals) : 8;
    var rawSpanL = Math.max(0.2, rawMaxL - rawMinL);
    var rawStepL = rawSpanL / 4;
    var stepL = rawStepL <= 0.1 ? 0.1 : (rawStepL <= 0.2 ? 0.2 : (rawStepL <= 0.5 ? 0.5 : (rawStepL <= 1 ? 1 : Math.ceil(rawStepL))));
    var minL = Math.max(0, Math.floor((rawMinL - rawSpanL * 0.05) / stepL) * stepL);
    var maxL = Math.ceil((rawMaxL + rawSpanL * 0.05) / stepL) * stepL;
    if (maxL <= minL) maxL = minL + stepL * 4;
    function xOf(i){ return pad.l + (pts.length === 1 ? pw / 2 : (i / (pts.length - 1)) * pw); }
    function yOf(v){ return pad.t + ((maxV - v) / (maxV - minV)) * ph; }
    function yOfL(v){ return pad.t + ((maxL - v) / (maxL - minL)) * ph; }

    var baseVal = isCum ? 100 : 0;
    var hasBase = !isJIdx && minV < baseVal && maxV > baseVal;
    var yBase = hasBase ? yOf(baseVal) : null;
    g.lineWidth = 1;
    g.font = '700 10.5px sans-serif';
    g.textBaseline = 'middle';
    var tickVals = [];
    if (isJIdx) {
      for (var tv = Math.ceil(minV / idxStep) * idxStep; tv <= maxV + 1e-9; tv += idxStep) tickVals.push(Math.round(tv * 1000) / 1000);
    } else {
      for (var k = 0; k <= 4; k++) tickVals.push(minV + ((maxV - minV) * k / 4));
    }
    tickVals.forEach(function(gv){
      var gy = yOf(gv);
      g.strokeStyle = 'rgba(138,126,106,0.16)';
      g.beginPath(); g.moveTo(pad.l, gy); g.lineTo(w - pad.r, gy); g.stroke();
      if (!hasBase || Math.abs(gy - yBase) >= 12) {
        g.textAlign = 'right';
        if (isJIdx) {
          g.fillStyle = '#20304D';
          g.fillText(idxStep < 1 ? gv.toFixed(1) : gv.toFixed(0), pad.l - 5, gy);
        } else {
          g.fillStyle = gv > baseVal + 0.005 ? '#C62828' : (gv < baseVal - 0.005 ? '#1548A0' : '#20304D');
          g.fillText(isCum ? gv.toFixed(0) : (gv > 0 ? '+' : '') + gv.toFixed(1) + '%', pad.l - 5, gy);
        }
      }
    });
    if (lvals.length) {
      g.textAlign = 'left';
      g.fillStyle = '#166E3C';
      var lastLY = 9999;
      for (var lvTick = minL; lvTick <= maxL + stepL * 0.01; lvTick += stepL) {
        var lgy = yOfL(lvTick);
        if (Math.abs(lastLY - lgy) >= 18) {
          g.fillText(lvTick.toFixed(1) + '%', w - pad.r + 4, lgy);
          lastLY = lgy;
        }
      }
    }
    if (hasBase) {
      g.save();
      g.strokeStyle = 'rgba(32,48,77,0.68)';
      g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(pad.l, yBase); g.lineTo(w - pad.r, yBase); g.stroke();
      g.font = '900 11.5px sans-serif';
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      g.fillStyle = '#20304D';
      g.fillText(isCum ? '100' : '0%', pad.l - 5, yBase);
      g.restore();
    }

    // 연도/월 X축 눈금
    g.textAlign = 'center';
    g.textBaseline = 'top';
    g.fillStyle = '#7A6F5D';
    var lastLabelX = -999, prevKey = '';
    var showMonth = pts.length <= 160;
    pts.forEach(function(p, i){
      var key = showMonth ? p.d.slice(0, 7) : p.d.slice(0, 4);
      if (key !== prevKey) {
        prevKey = key;
        var xx = xOf(i);
        if (xx - lastLabelX >= 42 && xx <= w - pad.r - 14) {
          g.fillText(showMonth ? (p.d.slice(2, 4) + '.' + p.d.slice(5, 7)) : (p.d.slice(2, 4) + '년'), xx, h - pad.b + 6);
          lastLabelX = xx;
        }
      }
    });

    function drawLine(key, color, yFn, lw){
      g.save();
      g.strokeStyle = color;
      g.lineWidth = lw || 1.75;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.beginPath();
      var started = false;
      pts.forEach(function(p, i){
        var v = p[key];
        if (v == null) { started = false; return; }
        var xx = xOf(i), yy = yFn(v);
        if (!started) { g.moveTo(xx, yy); started = true; } else g.lineTo(xx, yy);
      });
      g.stroke();
      g.restore();
    }
    if (lvals.length) drawLine('l', 'rgba(29,131,72,0.88)', yOfL, 1.65);
    drawLine(isCum ? 'ci' : 'c', '#1E4B8F', yOf, 1.75);
    drawLine(isCum ? 'si' : 's', '#D93B2B', yOf, 1.75);

    var idx = WKC.hoverIdx >= 0 && WKC.hoverIdx < pts.length ? WKC.hoverIdx : pts.length - 1;
    var selIdx = -1;
    if (WK.date) {
      for (var j = 0; j < pts.length; j++) if (pts[j].d === WK.date) { selIdx = j; break; }
    }
    var mark = WKC.hoverIdx >= 0 ? idx : (selIdx >= 0 ? selIdx : pts.length - 1);
    var mp = pts[mark];
    var mx = xOf(mark);
    g.save();
    g.strokeStyle = 'rgba(205,155,58,0.75)';
    g.lineWidth = 1.2;
    g.setLineDash([3, 3]);
    g.beginPath(); g.moveTo(mx, pad.t); g.lineTo(mx, h - pad.b); g.stroke();
    g.restore();
    [
      { v: mp.l, col: '#1D8348', fn: yOfL },
      { v: isCum ? mp.ci : mp.c, col: '#1E4B8F', fn: yOf },
      { v: isCum ? mp.si : mp.s, col: '#D93B2B', fn: yOf }
    ].forEach(function(it){
      if (it.v == null) return;
      g.beginPath(); g.arc(mx, it.fn(it.v), 4, 0, Math.PI * 2);
      g.fillStyle = it.col; g.fill();
      g.lineWidth = 1.5; g.strokeStyle = '#FFFDF8'; g.stroke();
    });
    function wkReadTxt(p){
      if (p.s == null) return '–';
      if (isJIdx) return typeof p.si === 'number' ? p.si.toFixed(2) : '–';
      return isCum ? p.si.toFixed(1) : (p.s > 0 ? '+' : '') + p.s.toFixed(2) + '%';
    }
    function wkChgTxt(v){
      if (v == null) return '';
      return '전주 대비 ' + (v > 0 ? '+' : '') + v.toFixed(2) + '%' + (Math.abs(v) < 0.005 ? ' 보합' : '');
    }
    if (read) {
      var svTxt = wkReadTxt(mp);
      var cvTxt = mp.c == null ? '–' : (isCum ? mp.ci.toFixed(1) : (mp.c > 0 ? '+' : '') + mp.c.toFixed(2) + '%');
      var lvTxt = mp.l == null ? '–' : mp.l.toFixed(2) + '%';
      read.innerHTML = '<span class="dt">' + mp.d.replace(/-/g, '.') + '</span>'
        + '<span class="s">서울 ' + svTxt + '</span>'
        + (isJIdx && mp.s != null ? '<span class="wkv">' + wkChgTxt(mp.s) + '</span>' : '')
        + (WK.type === 'jeonse' ? '' : '<span class="c">수도권 ' + cvTxt + '</span>')
        + (WK.type === 'jeonse' ? '' : '<span class="l">대출 ' + lvTxt + '</span>');
    }
    var tip = $('#wkChartTip');
    if (tip) {
      if (WKC.hoverIdx >= 0) {
        var svT = wkReadTxt(mp);
        var cvT = mp.c == null ? '–' : (isCum ? mp.ci.toFixed(1) : (mp.c > 0 ? '+' : '') + mp.c.toFixed(2) + '%');
        var lvT = mp.l == null ? '–' : mp.l.toFixed(2) + '%';
        tip.innerHTML = '<b>' + mp.d.replace(/-/g, '.') + '</b>'
          + '<span class="s">' + (isJIdx ? '서울 전세가격지수 ' : '서울 ') + svT + '</span>'
          + (isJIdx && mp.s != null ? '<span>' + wkChgTxt(mp.s) + '</span>' : '')
          + (WK.type === 'jeonse' ? '' : '<span class="c">수도권 ' + cvT + '</span>')
          + (WK.type === 'jeonse' ? '' : '<span class="l">대출금리 ' + lvT + '</span>');
        tip.hidden = false;
        var tw = tip.offsetWidth || 128;
        var tx = mx > w / 2 ? mx - tw - 10 : mx + 10;
        tip.style.left = Math.max(pad.l, Math.min(w - pad.r - tw, tx)) + 'px';
      } else {
        tip.hidden = true;
      }
    }
  }
  function wkChartZoomBy(centerFrac, factor){
    var span = Math.max(0.03, Math.min(1, (WKC.z1 - WKC.z0) / factor));
    var c = WKC.z0 + centerFrac * (WKC.z1 - WKC.z0);
    var n0 = c - centerFrac * span, n1 = n0 + span;
    if (n0 < 0) { n1 -= n0; n0 = 0; }
    if (n1 > 1) { n0 -= (n1 - 1); n1 = 1; }
    WKC.z0 = Math.max(0, n0); WKC.z1 = Math.min(1, n1);
    if (WKC.z1 - WKC.z0 >= 0.99) { WKC.z0 = 0; WKC.z1 = 1; }
    WKC.hoverIdx = -1;
    wkChartDraw();
  }
  function wkChartBind(el){
    el.querySelectorAll('[data-wkrng]').forEach(function(b){
      b.addEventListener('click', function(){
        WKC.rng = b.getAttribute('data-wkrng');
        WKC.hoverIdx = -1; WKC.z0 = 0; WKC.z1 = 1;
        el.querySelectorAll('[data-wkrng]').forEach(function(x){ x.classList.toggle('on', x === b); });
        wkChartDraw();
      });
    });
    el.querySelectorAll('[data-wkcmode]').forEach(function(b){
      b.addEventListener('click', function(){
        WKC.mode = b.getAttribute('data-wkcmode');
        WKC.hoverIdx = -1;
        weeklyRender();   /* 제목·부제·버튼이 모드에 따라 바뀌므로 다시 렌더한다(2027-01-02 v461) */
      });
    });
    var rst = $('#wkChartReset');
    if (rst) rst.addEventListener('click', function(e){
      e.stopPropagation(); WKC.z0 = 0; WKC.z1 = 1; WKC.hoverIdx = -1; wkChartDraw();
    });
    var cv = $('#wkChartCanvas');
    if (cv) {
      var pinch = null, pan = null, lastTap = 0;
      function fracOf(clientX){
        var r = cv.getBoundingClientRect();
        var padL = 42, padR = 36, pw = Math.max(1, r.width - padL - padR);
        return Math.min(1, Math.max(0, (clientX - r.left - padL) / pw));
      }
      function pickAt(clientX){
        var allPts = wkChartSeries(); if (!allPts.length) return;
        var i0 = Math.max(0, Math.min(allPts.length - 2, Math.floor(WKC.z0 * (allPts.length - 1))));
        var i1 = Math.max(i0 + 1, Math.min(allPts.length - 1, Math.ceil(WKC.z1 * (allPts.length - 1))));
        var count = i1 - i0 + 1;
        WKC.hoverIdx = Math.round(fracOf(clientX) * (count - 1));
        wkChartDraw();
      }
      cv.addEventListener('touchstart', function(e){
        if (e.touches.length === 2) {
          e.preventDefault();
          var a = e.touches[0], b = e.touches[1];
          pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
                    z0: WKC.z0, z1: WKC.z1, cf: fracOf((a.clientX + b.clientX) / 2) };
          pan = null;
        } else if (e.touches.length === 1) {
          var now = Date.now(), tx = e.touches[0].clientX;
          if (now - lastTap < 280) {
            e.preventDefault();
            if (WKC.z0 > 0.005 || WKC.z1 < 0.995) { WKC.z0 = 0; WKC.z1 = 1; WKC.hoverIdx = -1; wkChartDraw(); }
            else wkChartZoomBy(fracOf(tx), 2.8);
            lastTap = 0;
            return;
          }
          lastTap = now;
          if (WKC.z0 > 0.005 || WKC.z1 < 0.995) {
            pan = { x: tx, z0: WKC.z0, z1: WKC.z1, moved: false };
          } else {
            pickAt(tx);
          }
        }
      }, { passive: false });
      cv.addEventListener('touchmove', function(e){
        if (e.touches.length === 2 && pinch) {
          e.preventDefault();
          var a = e.touches[0], b = e.touches[1];
          var d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;
          var baseSpan = pinch.z1 - pinch.z0;
          var span = Math.max(0.03, Math.min(1, baseSpan * (pinch.d / d)));
          var c = pinch.z0 + pinch.cf * baseSpan;
          var n0 = c - pinch.cf * span, n1 = n0 + span;
          if (n0 < 0) { n1 -= n0; n0 = 0; }
          if (n1 > 1) { n0 -= (n1 - 1); n1 = 1; }
          WKC.z0 = Math.max(0, n0); WKC.z1 = Math.min(1, n1);
          if (WKC.z1 - WKC.z0 >= 0.99) { WKC.z0 = 0; WKC.z1 = 1; }
          WKC.hoverIdx = -1;
          wkChartDraw();
        } else if (e.touches.length === 1 && pan) {
          var tx = e.touches[0].clientX;
          if (Math.abs(tx - pan.x) > 5) pan.moved = true;
          if (pan.moved) {
            e.preventDefault();
            var r = cv.getBoundingClientRect();
            var pw = Math.max(1, r.width - 78);
            var span = pan.z1 - pan.z0;
            var shift = -((tx - pan.x) / pw) * span;
            var n0 = Math.max(0, Math.min(1 - span, pan.z0 + shift));
            WKC.z0 = n0; WKC.z1 = n0 + span;
            WKC.hoverIdx = -1;
            wkChartDraw();
          }
        } else if (e.touches.length === 1 && !pan) {
          pickAt(e.touches[0].clientX);
        }
      }, { passive: false });
      cv.addEventListener('touchend', function(e){
        if (e.touches.length < 2) pinch = null;
        if (e.touches.length === 0) {
          if (pan && !pan.moved) pickAt(pan.x);
          pan = null;
        }
      });
      cv.addEventListener('wheel', function(e){
        e.preventDefault();
        wkChartZoomBy(fracOf(e.clientX), e.deltaY < 0 ? 1.35 : 1 / 1.35);
      }, { passive: false });
      cv.addEventListener('pointerdown', function(e){ if (e.pointerType === 'mouse') pickAt(e.clientX); });
      cv.addEventListener('pointermove', function(e){ if (e.pointerType === 'mouse') pickAt(e.clientX); });
      cv.addEventListener('pointerleave', function(){ WKC.hoverIdx = -1; wkChartDraw(); });
    }
    requestAnimationFrame(wkChartDraw);
  }
  /* 주간변동률 데이터 적용 — 새 주차가 나오면 '직전 최신 주'를 보고 있던 경우 새 최신 주로 자동 이동 (2026-12-24) */
  function weeklyApplyData(n){
    if (!n || !n.weeks || !n.weeks.length) return;
    var prevLatest = WK.latest, prevDate = WK.date;
    var newLatest = n.weeks[n.weeks.length - 1].baseDate;
    WK.data = n;
    if (newLatest && (!prevDate || !prevLatest || (newLatest > prevLatest && prevDate === prevLatest) || !wkEntry(prevDate))) {
      if (newLatest > (prevLatest || '')) WK.date = null;
    }
    WK.latest = newLatest;
    weeklyRender();
  }
  /* ── 데이터: 공개 경매 사이트(jongringer/auction) 우선 → 이 저장소 로컬 사본 폴백 ── */
  var WK_URLS = ['https://jongringer.github.io/auction/data/weekly-apt.json', 'data/weekly-apt.json'];
  var WK_KEY = 'graph_weekly_apt.v1';
  function weeklyCacheRead(){
    try {
      var raw = JSON.parse(localStorage.getItem(WK_KEY) || 'null');
      if (raw && raw.data) { var n = wkNormalize(raw.data); if (n && n.weeks && n.weeks.length) return n; }
    } catch (e) {}
    return null;
  }
  function weeklyCacheSave(n){
    try { localStorage.setItem(WK_KEY, JSON.stringify({ at: Date.now(), data: n })); } catch (e) {}
  }
  function weeklyFetch(force){
    if (WK.fetching) return;
    if (!force && WK.at && Date.now() - WK.at < 5 * 60000) return;   /* 5분 안에 받은 데이터면 다시 받지 않는다 */
    WK.fetching = true;
    var i = 0;
    function next(){
      if (i >= WK_URLS.length) { WK.fetching = false; return; }
      var u = WK_URLS[i++];
      fetch(u + (u.indexOf('?') < 0 ? '?v=' : '&v=') + Date.now(), { cache: 'no-store' })
        .then(function(r){ if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
        .then(function(d){
          var n = wkNormalize(d);
          if (!n || !n.weeks || !n.weeks.length) throw new Error('invalid');
          WK.fetching = false;
          WK.at = Date.now();
          weeklyApplyData(n);
          weeklyCacheSave(n);
        })
        .catch(function(){ next(); });
    }
    next();
  }
  function weeklyEnsure(){
    if (weeklyLoaded) { weeklyFetch(false); return; }
    weeklyLoaded = true;
    var base = weeklyCacheRead() || wkNormalize(WEEKLY_FALLBACK);
    WK.data = base; WK.latest = (base && base.weeks.length) ? base.weeks[base.weeks.length - 1].baseDate : null; WK.date = null;
    weeklyRender();
    weeklyFetch(true);
  }
  /* ── 전세 지도 데이터 (2026-12-31 v454): 공개 auction 우선 → 로컬 사본 → 내장 폴백 → 기기 캐시 ── */
  var WKJ_URLS = ['https://jongringer.github.io/auction/data/weekly-jeonse.json', 'data/weekly-jeonse.json'];
  var WKJ_KEY = 'graph_weekly_jeonse.v1';
  function weeklyJeonseCacheRead(){
    try {
      var raw = JSON.parse(localStorage.getItem(WKJ_KEY) || 'null');
      if (raw && raw.data) { var n = wkNormalize(raw.data, true); if (n && n.weeks && n.weeks.length) return n; }
    } catch (e) {}
    return null;
  }
  function weeklyJeonseCacheSave(n){
    try { localStorage.setItem(WKJ_KEY, JSON.stringify({ at: Date.now(), data: n })); } catch (e) {}
  }
  function weeklyJeonseFetch(force){
    if (WK.jfetching) return;
    if (!force && WK.jat && Date.now() - WK.jat < 5 * 60000) return;
    WK.jfetching = true;
    var i = 0;
    function next(){
      if (i >= WKJ_URLS.length) { WK.jfetching = false; return; }
      var u = WKJ_URLS[i++];
      fetch(u + (u.indexOf('?') < 0 ? '?v=' : '&v=') + Date.now(), { cache: 'no-store' })
        .then(function(r){ if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
        .then(function(d){
          var n = wkNormalize(d, true);
          if (!n || !n.weeks || !n.weeks.length) throw new Error('invalid');
          WK.jfetching = false;
          WK.jat = Date.now();
          weeklyApplyJeonse(n);
          weeklyJeonseCacheSave(n);
        })
        .catch(function(){ next(); });
    }
    next();
  }
  function weeklyApplyJeonse(n){
    if (!n || !n.weeks || !n.weeks.length) return;
    var prevLatest = WK.jlatest, prevDate = WK.date;
    var newLatest = n.weeks[n.weeks.length - 1].baseDate;
    WK.jdata = n;
    if (newLatest && (!prevDate || !prevLatest || (newLatest > prevLatest && prevDate === prevLatest) || !wkEntry(prevDate))) {
      if (newLatest > (prevLatest || '')) WK.date = null;
    }
    WK.jlatest = newLatest;
    if (WK.type === 'jeonse') weeklyRender();
  }
  function weeklyJeonseEnsure(){
    if (WK.jloaded) { weeklyJeonseFetch(false); return; }
    WK.jloaded = true;
    var base = weeklyJeonseCacheRead() || wkNormalize(WEEKLY_JEONSE_FALLBACK, true);
    WK.jdata = base; WK.jlatest = (base && base.weeks.length) ? base.weeks[base.weeks.length - 1].baseDate : null;
    weeklyRender();
    weeklyJeonseFetch(true);
  }

/* 주간 변동률 지도 핀치 줌 & 이동 (2026-12-18)
     두 손가락=손가락 사이 중심 기준 확대/축소+이동, 확대 상태에서 한 손가락=드래그 이동,
     원래 크기에서 한 손가락=페이지 스크롤, 더블탭=확대/원래대로, 휠=확대. */
  var WKZ = { s: 1, x: 0, y: 0 };
  function wkZoomApply(smooth){
    var z = $('#wkZoom'), inner = $('#wkZoomInner'); if (!z || !inner) return;
    var w = z.clientWidth, h = z.clientHeight;
    WKZ.s = Math.min(4, Math.max(1, WKZ.s));
    WKZ.x = Math.min(0, Math.max(w - w * WKZ.s, WKZ.x));
    WKZ.y = Math.min(0, Math.max(h - h * WKZ.s, WKZ.y));
    if (WKZ.s <= 1.01) { WKZ.s = 1; WKZ.x = 0; WKZ.y = 0; }
    inner.style.transition = smooth ? 'transform .18s ease-out' : 'none';
    inner.style.transform = 'translate3d(' + WKZ.x + 'px,' + WKZ.y + 'px,0) scale(' + WKZ.s + ')';
    var zoomed = WKZ.s > 1.01;
    z.classList.toggle('zoomed', zoomed);
    var ta = zoomed ? 'none' : 'pan-y pinch-zoom';
    z.style.touchAction = ta;
    var svg = inner.querySelector('svg');
    if (svg) svg.style.touchAction = ta;
  }
  function wkZoomAt(px, py, ns, smooth){
    ns = Math.min(4, Math.max(1, ns));
    var k = ns / WKZ.s;
    WKZ.x = px - (px - WKZ.x) * k;
    WKZ.y = py - (py - WKZ.y) * k;
    WKZ.s = ns;
    wkZoomApply(smooth);
  }
  function wkZoomBind(){
    var z = $('#wkZoom'); if (!z || z._wkBound) return; z._wkBound = true;
    var pts = {}, pinch = null, drag = null, lastTap = 0, lastPinchEnd = 0, downAt = {};
    function rel(e){ var r = z.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    function stopScrollWhenActive(e){
      if (e.target && e.target.closest && e.target.closest('#wkZoomReset')) return;
      if ((e.touches && e.touches.length >= 2) || WKZ.s > 1.01) e.preventDefault();
    }
    z.addEventListener('touchstart', stopScrollWhenActive, { passive: false });
    z.addEventListener('touchmove', stopScrollWhenActive, { passive: false });
    z.addEventListener('pointerdown', function(e){
      if (e.target.closest && e.target.closest('#wkZoomReset')) return;
      var p = rel(e);
      pts[e.pointerId] = p;
      downAt[e.pointerId] = { x: p.x, y: p.y, t: Date.now() };
      var ids = Object.keys(pts);
      if (ids.length === 1) {
        if (WKZ.s > 1.01) {
          try { z.setPointerCapture(e.pointerId); } catch (err) {}
          drag = { x0: p.x, y0: p.y, sx: WKZ.x, sy: WKZ.y };
        } else {
          drag = null;
        }
      } else if (ids.length >= 2) {
        try { z.setPointerCapture(e.pointerId); } catch (err) {}
        var a = pts[ids[0]], b = pts[ids[1]];
        pinch = { d: Math.hypot(a.x-b.x, a.y-b.y) || 1, s: WKZ.s,
                  mx: (a.x+b.x)/2, my: (a.y+b.y)/2, x: WKZ.x, y: WKZ.y };
        drag = null;
      }
    });
    z.addEventListener('pointermove', function(e){
      if (!pts[e.pointerId]) return;
      var cur = rel(e);
      pts[e.pointerId] = cur;
      var ids = Object.keys(pts);
      if (ids.length >= 2 && pinch) {
        var a = pts[ids[0]], b = pts[ids[1]];
        var d = Math.hypot(a.x-b.x, a.y-b.y) || 1;
        var mx = (a.x+b.x)/2, my = (a.y+b.y)/2;
        var ns = Math.min(4, Math.max(1, pinch.s * (d / pinch.d)));
        WKZ.s = ns;
        WKZ.x = mx - ((pinch.mx - pinch.x) / pinch.s) * ns;
        WKZ.y = my - ((pinch.my - pinch.y) / pinch.s) * ns;
        wkZoomApply(false);
      } else if (ids.length === 1 && drag && WKZ.s > 1.01) {
        WKZ.x = drag.sx + (cur.x - drag.x0);
        WKZ.y = drag.sy + (cur.y - drag.y0);
        wkZoomApply(false);
      }
    });
    function up(e){
      var idsBefore = Object.keys(pts);
      var wasSingle = idsBefore.length === 1 && !!pts[e.pointerId];
      var d0 = downAt[e.pointerId]; delete downAt[e.pointerId];
      delete pts[e.pointerId];
      var idsAfter = Object.keys(pts);
      if (pinch && idsAfter.length < 2) lastPinchEnd = Date.now();
      if (idsAfter.length < 2) pinch = null;
      if (idsAfter.length === 1 && WKZ.s > 1.01) {
        var lp = pts[idsAfter[0]];
        drag = { x0: lp.x, y0: lp.y, sx: WKZ.x, sy: WKZ.y };
      } else {
        drag = null;
      }
      var isTap = d0 && (Date.now() - d0.t < 300) &&
        Math.hypot(rel(e).x - d0.x, rel(e).y - d0.y) < 10 &&
        (Date.now() - lastPinchEnd > 400);
      if (wasSingle && isTap && e.type === 'pointerup') {
        var now = Date.now(), p = rel(e);
        if (now - lastTap < 320) {
          if (WKZ.s > 1.01) { WKZ.s = 1; WKZ.x = 0; WKZ.y = 0; wkZoomApply(true); }
          else wkZoomAt(p.x, p.y, 2.2, true);
          lastTap = 0;
        } else lastTap = now;
      }
    }
    z.addEventListener('pointerup', up);
    z.addEventListener('pointercancel', up);
    z.addEventListener('wheel', function(e){
      e.preventDefault();
      var p = rel(e);
      wkZoomAt(p.x, p.y, WKZ.s * (e.deltaY < 0 ? 1.15 : 1/1.15), false);
    }, { passive: false });
    var rb = $('#wkZoomReset');
    if (rb) rb.addEventListener('click', function(){
      pts = {}; pinch = null; drag = null; downAt = {};
      WKZ.s = 1; WKZ.x = 0; WKZ.y = 0;
      wkZoomApply(true);
    });
    wkZoomApply(false);
  }

  /* ══════════════════════════════════════════════════════════════════════
     💰 금융시장 「7대 매크로 구간 그래프」 (2027-01-02 추가)
     · 1 hy      미국 하이일드 스프레드 (HY OAS)            FRED BAMLH0A0HYM2
     · 2 real    미국 10년 실질금리(TIPS) · 기대인플레(BEI)   FRED DFII10 · T10YIE
     · 3 curve   미국 장단기 금리차 (10Y−2Y · 10Y−3M)        FRED T10Y2Y · T10Y3M
     · 4 cg      구리/금 비율(×1000) + 브렌트유              Yahoo HG/GC/BZ + FRED DCOILBRENTEU
     · 5 liq     연준 순유동성(WALCL−WTREGEN−RRPONTSYD, $조) vs S&P 500/나스닥
     · 6 housing 미국 케이스-실러 20도시 YoY(%) vs 30년 모기지  FRED CSUSHPINSA · MORTGAGE30US
     · 7 crypto  크립토 공포·탐욕(0~100) vs BTC 도미넌스(%)   Alternative.me · CoinMarketCap
     · 데이터: data/macro_7.json (scripts/fetch_macro.py 로 갱신 · 정적 JSON)
     · 카드마다: 제목+상태 배지 · 현재값/기준일/전일 변동 · 지금 위치 게이지 · 주요 파라미터 ·
       구간 배경 밴드 SVG 차트(기준선·마지막 점·터치 툴팁·전체/5년/1년) · 💡 읽는 법 & 지금 의미
     ══════════════════════════════════════════════════════════════════════ */
  var M7 = { data: null, S: {}, meta: {}, state: {}, geo: {}, busy: 0, ro: null };
  var M7_URL = 'data/macro_7.json';
  var M7_BG = { calm: '#EAF5EE', warn: '#FCF3D9', caut: '#FDEEE3', risk: '#FBE9E7', panic: '#F1E8FB', neut: '#F2EFE7', info: '#EDF3F8', fngEF: '#FBE9E7', fngF: '#FDEEE3', fngN: '#F1EFEA', fngG: '#FCF3D9', fngEG: '#EAF5EE' };
  var M7_SOLID = { calm: '#7FB8A4', warn: '#E3C682', caut: '#E2A277', risk: '#DE8E8B', panic: '#B597DC', neut: '#CFC8B8', info: '#8FB0CF', fngEF: '#DE8E8B', fngF: '#E2A277', fngN: '#CFC8B8', fngG: '#E3C682', fngEG: '#7FB8A4' };
  var M7_TX = { calm: '#0F7A46', warn: '#8A5A0B', caut: '#A43F0B', risk: '#B3261E', panic: '#6E1FC0', neut: '#6B655B', info: '#2F5D8A' };
  var M7_NAVY = '#1B365D';

  function m7Num(v, dec) {
    if (v == null || !isFinite(v)) return '—';
    var neg = v < 0, s = Math.abs(v).toFixed(dec == null ? 2 : dec), p = s.split('.');
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '−' : '') + p.join('.');
  }
  function m7Sign(v, dec) {
    if (v == null || !isFinite(v)) return '—';
    return (v > 0 ? '+' : (v < 0 ? '−' : '')) + Math.abs(v).toFixed(dec == null ? 2 : dec);
  }
  function m7EP(day) { var d = new Date(day * 86400000); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function m7DD(day) { var d = new Date(day * 86400000); return pad(d.getUTCMonth() + 1) + '/' + pad(d.getUTCDate()); }
  function m7D(day) { var m = String(m7EP(day)).match(/^(\d{4})-(\d{2})-(\d{2})/); return m[1] + '-' + m[2] + '-' + m[3]; }
  function m7MD(day) { var m = String(m7EP(day)).match(/^(\d{4})-(\d{2})-(\d{2})/); return m[2] + '-' + m[3]; }
  function m7Dot(day) { var m = String(m7EP(day)).match(/^(\d{4})-(\d{2})-(\d{2})/); return m[1] + '.' + m[2] + '.' + m[3]; }
  function m7DayOf(s) { return Math.round(Date.parse(s + 'T00:00:00Z') / 86400000); }
  function m7Ago(ser, days) {
    var t = ser.t, v = ser.v, n = t.length; if (!n) return null;
    var end = t[n - 1] - days, i = n - 1;
    while (i > 0 && t[i] > end) i--;
    return { i: i, t: t[i], v: v[i] };
  }
  function m7At(ser, day) {
    var t = ser.t, v = ser.v, lo = 0, hi = t.length - 1, ans = -1;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (t[mid] <= day) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
    return ans >= 0 ? { i: ans, t: t[ans], v: v[ans] } : null;
  }
  function m7PerYear(ser) {
    var t = ser.t; if (!t || t.length < 3) return 365;
    var span = t[t.length - 1] - t[0];
    return span / Math.max(1, t.length - 1) * 365;
  }

  /* ── 데이터 준비 ── */
  function m7Setup(j) {
    M7.data = j; M7.meta = j.meta || {};
    var S = {};
    Object.keys(j.series || {}).forEach(function (k) {
      var arr = j.series[k] || [], t = [], v = [];
      for (var i = 0; i < arr.length; i++) { t.push(arr[i][0]); v.push(arr[i][1]); }
      S[k] = { t: t, v: v };
    });
    /* 케이스-실러: 지수 → 전년 대비 YoY % (12개월 전 같은 달 대비) */
    var cs = S.cs20, ty = [], vy = [];
    if (cs) for (var i = 12; i < cs.t.length; i++) {
      if (cs.v[i - 12] > 0) { ty.push(cs.t[i]); vy.push(Math.round((cs.v[i] / cs.v[i - 12] - 1) * 10000) / 100); }
    }
    S.cs_yoy = { t: ty, v: vy };
    M7.S = S;
  }

  function m7Val(def, v) {
    if (v == null || !isFinite(v)) return '—';
    var s = m7Num(v, def.dec == null ? 2 : def.dec);
    if (def.signed && v > 0) s = '+' + s;
    return (def.pre || '') + s + (def.suf || '');
  }
  function m7BandOn(cfg, v) {
    if (v == null || !isFinite(v)) return null;
    var b = cfg.bands || [];
    for (var i = 0; i < b.length; i++) {
      var lo = b[i].lo, hi = b[i].hi;
      if ((lo == null || v >= lo) && (hi == null || v < hi)) return { b: b[i], idx: i };
    }
    return { b: b[b.length - 1], idx: b.length - 1 };
  }

  /* ── 카드 정의 ── */
  var M7_CARDS = [
    /* 1. 미국 하이일드 스프레드 */
    {
      id: 'hy', ic: '🏦', name: '미국 하이일드 스프레드', tag: 'HY OAS · ICE BofA (FRED BAMLH0A0HYM2)',
      h: 188, padL: 34,
      yl: { min: 2.2, max: 11.2, ticks: [3, 5, 7, 9, 11], fmt: '%' },
      bands: [{ lo: null, hi: 3.5, name: '안심', cls: 'calm' }, { lo: 3.5, hi: 5.0, name: '주의', cls: 'warn' },
        { lo: 5.0, hi: 7.0, name: '위험', cls: 'risk' }, { lo: 7.0, hi: null, name: '발작', cls: 'panic' }],
      refs: [],
      series: [{ key: 'hy', name: 'HY OAS', color: '#C94A45', axis: 'l', dec: 2, suf: '%' }],
      gauge: { lo: 2.2, hi: 11.2 },
      calc: function () {
        var s = M7.S.hy, n = s.v.length, last = s.v[n - 1], prev = s.v[n - 2], day = s.t[n - 1];
        var meta = M7.meta.hy || {}, bo = m7BandOn(M7_CARDS[0], last), cls = bo.b.cls, label = bo.b.name;
        var chg = last - prev, y1 = m7Ago(s, 365);
        var y1txt = y1 ? '1년 전 대비 ' + m7Sign(last - y1.v, 2) + '%p · ' : '';
        var pct = meta.pct;
        var read = '<span class="m7-rh">💡 읽는 법 &amp; 지금 의미</span>'
          + '미국 하이일드(BB 이하) 회사채가 국채보다 얼마나 더 높은 이자를 주는지 보여 주는 <em>신용경색 온도계</em>예요. '
          + '<b>안심 &lt;3.5% · 주의 3.5~5.0% · 위험 5.0~7.0% · 발작 ≥7.0%</b>. '
          + '지금은 <em>' + m7Num(last, 2) + '%</em>로 <b>' + label + '</b> 구간' + (cls === 'warn' ? ' 초입' : '') + ' — '
          + (pct != null ? '2011년 이후 하위 ' + m7Num(pct, 0) + '% 수준' : '') + (meta.p50 != null ? '(중간값 ' + m7Num(meta.p50, 2) + '%)' : '') + ', 전일 대비 ' + m7Sign(chg, 2) + '%p예요. '
          + '5%를 넘으면 경색 경보, 7% 이상은 역사적으로 대바닥 매수 구간이었어요.'
          + (meta.peaks && meta.peaks.covid ? '<br><span class="m7-anc">역사적 앵커 — 코로나 피크 ' + meta.peaks.covid[0] + ' ' + m7Num(meta.peaks.covid[1], 2) + '% · 2022 긴축 피크 ' + meta.peaks.tighten[0] + ' ' + m7Num(meta.peaks.tighten[1], 2) + '%' + (meta.peaks.gfc ? ' · 금융위기 피크 ' + meta.peaks.gfc[0] + ' ' + m7Num(meta.peaks.gfc[1], 2) + '%' : '') + '</span>' : '');
        return {
          badge: { cls: cls, text: label },
          val: m7Num(last, 2) + '<em>%</em>', date: m7D(day) + ' 기준',
          chg: '<span class="m7-chg ' + (chg > 0 ? 'up' : (chg < 0 ? 'dn' : '')) + '">전일 ' + m7Sign(chg, 2) + '%p</span>',
          sub: y1txt + (pct != null ? '2011년 이후 백분위 ' + m7Num(pct, 0) + '%' : '') + (meta.p50 != null ? ' · 중간값 ' + m7Num(meta.p50, 2) + '%' : ''),
          pin: [{ v: last, color: M7_NAVY }],
          params: [
            { cls: 'calm', text: '안심 <3.5%', on: cls === 'calm' }, { cls: 'warn', text: '주의 3.5~5.0%', on: cls === 'warn' },
            { cls: 'risk', text: '위험 5.0~7.0%', on: cls === 'risk' }, { cls: 'panic', text: '발작 ≥7.0%', on: cls === 'panic' }],
          read: read
        };
      }
    },
    /* 2. 미국 10년 실질금리 · 기대인플레 */
    {
      id: 'real', ic: '📐', name: '미국 10년 실질금리 · 기대인플레', tag: 'TIPS 실질금리 DFII10 · 기대인플레 BEI T10YIE (FRED)',
      h: 190, padL: 34,
      yl: { min: -1.3, max: 3.3, ticks: [-1, 0, 1, 2, 3], fmt: '%' },
      bands: [{ lo: null, hi: 1.0, name: '완화·저금리', sname: '완화', cls: 'calm' }, { lo: 1.0, hi: 2.0, name: '중립', cls: 'neut' },
        { lo: 2.0, hi: 2.5, name: '긴축 압박', sname: '긴축압박', cls: 'caut' }, { lo: 2.5, hi: null, name: '고금리 경색', sname: '고금리 경색', cls: 'risk' }],
      refs: [{ axis: 'l', v: 2.0, label: 'BEI 목표 2.0%', color: '#B7791F' }],
      series: [{ key: 'dfii10', name: '실질금리 10Y', color: '#1B365D', axis: 'l', dec: 2, suf: '%' },
        { key: 't10yie', name: '기대인플레 10Y', color: '#D9A441', axis: 'l', dec: 2, suf: '%' }],
      gauge: { lo: -1.3, hi: 3.3 },
      calc: function () {
        var s = M7.S.dfii10, b = M7.S.t10yie, n = s.v.length, last = s.v[n - 1], prev = s.v[n - 2], day = s.t[n - 1];
        var bn = b.v.length, blast = b.v[bn - 1], bprev = b.v[bn - 2], bday = b.t[bn - 1];
        var beiAt = m7At(b, day);
        var nom = last + (beiAt ? beiAt.v : 0);
        var meta = M7.meta.real || {}, bo = m7BandOn(M7_CARDS[1], last), cls = bo.b.cls, label = bo.b.name;
        var chg = last - prev, bchg = blast - bprev;
        var read = '<span class="m7-rh">💡 읽는 법 &amp; 지금 의미</span>'
          + '실질금리(물가연동국채 TIPS)는 인플레를 뺀 <em>진짜 금리</em>, 기대인플레(BEI)는 시장이 예상하는 앞으로 10년 물가 상승률이에요. '
          + '실질금리 기준 <b>완화 &lt;1.0% · 중립 1.0~2.0% · 긴축 압박 2.0~2.5% · 고금리 경색 ≥2.5%</b>. '
          + '지금 <em>' + m7Num(last, 2) + '%</em>로 <b>' + label + '</b> 구간'
          + (meta.pct != null ? ' — 2011년 이후 상위 ' + m7Num(100 - meta.pct, 1) + '%(최고 ' + m7Num(meta.max[1], 2) + '%, ' + meta.max[0] + ')' : '') + '이에요. '
          + '명목 10Y ≈ <b>' + m7Num(nom, 2) + '%</b> = 실질 ' + m7Num(last, 2) + '% + 기대인플레 ' + m7Num(beiAt ? beiAt.v : null, 2) + '%. '
          + 'BEI ' + m7Num(blast, 2) + '%는 연준 목표 2.0%를 ' + (blast >= 2 ? '웃돌아' : '밑돌아') + ' 인플레 기대가 살아 있음을 보여 줘요. '
          + '실질금리가 2.5% 아래로 꺾이는 순간이 금·BTC·성장주 공격 전환의 방아쇠였어요.';
        return {
          badge: { cls: cls, text: label },
          val: m7Num(last, 2) + '<em>%</em>', date: '실질 ' + m7D(day) + ' 기준',
          chg: '<span class="m7-chg ' + (chg > 0 ? 'up' : (chg < 0 ? 'dn' : '')) + '">전일 ' + m7Sign(chg, 2) + '%p</span>',
          sub: '기대인플레(BEI) <b>' + m7Num(blast, 2) + '%</b> (' + m7MD(bday) + ', 전일 ' + m7Sign(bchg, 2) + '%p) · 명목 10Y ≈ <b>' + m7Num(nom, 2) + '%</b>',
          pin: [{ v: last, color: M7_NAVY }],
          params: [
            { cls: 'calm', text: '완화 <1.0%', on: cls === 'calm' }, { cls: 'neut', text: '중립 1.0~2.0%', on: cls === 'neut' },
            { cls: 'caut', text: '긴축 압박 2.0~2.5%', on: cls === 'caut' }, { cls: 'risk', text: '고금리 경색 ≥2.5%', on: cls === 'risk' }],
          read: read
        };
      }
    },
    /* 3. 미국 장단기 금리차 */
    {
      id: 'curve', ic: '📉', name: '미국 장단기 금리차', tag: '10Y−2Y (T10Y2Y) · 10Y−3M (T10Y3M) (FRED)',
      h: 190, padL: 36,
      yl: { min: -2.0, max: 3.7, ticks: [-2, -1, 0, 1, 2, 3], fmt: '%p' },
      bands: [{ lo: null, hi: -0.5, name: '깊은 역전', cls: 'risk' }, { lo: -0.5, hi: 0, name: '역전', cls: 'caut' },
        { lo: 0, hi: 1.5, name: '정상·가팔라짐', sname: '정상', cls: 'calm' }, { lo: 1.5, hi: null, name: '급가팔라짐·침체경계', sname: '침체경계', cls: 'warn' }],
      refs: [], zero: true,
      series: [{ key: 't10y2y', name: '10Y−2Y', color: '#1B365D', axis: 'l', dec: 2, suf: '%p' },
        { key: 't10y3m', name: '10Y−3M', color: '#C94A45', axis: 'l', dec: 2, suf: '%p' }],
      gauge: { lo: -2.0, hi: 3.7 },
      calc: function () {
        var s2 = M7.S.t10y2y, s3 = M7.S.t10y3m, n2 = s2.v.length, n3 = s3.v.length;
        var l2 = s2.v[n2 - 1], c2 = s2.v[n2 - 2], d2 = s2.t[n2 - 1], l3 = s3.v[n3 - 1], c3 = s3.v[n3 - 2], d3 = s3.t[n3 - 1];
        var lastDay = Math.max(d2, d3);
        var mc = M7.meta.curve || {}, i2 = mc.inv2y || null, i3 = mc.inv3m || null;
        var m2 = i2 ? Math.round((lastDay - m7DayOf(i2.lastNeg)) / 30.44 * 10) / 10 : null;
        var m3 = i3 ? Math.round((lastDay - m7DayOf(i3.lastNeg)) / 30.44 * 10) / 10 : null;
        var steep2 = (m2 != null && m2 <= 24 && l2 >= 0.5), steep3 = (m3 != null && m3 <= 24 && l3 >= 0.5);
        var cls, label, act;
        if (steep2 || steep3) { cls = 'warn'; label = '침체경계'; act = 3; }
        else if (l2 < -0.5) { cls = 'risk'; label = '깊은 역전'; act = 0; }
        else if (l2 < 0) { cls = 'caut'; label = '역전'; act = 1; }
        else if (l2 >= 1.5) { cls = 'warn'; label = '급가팔라짐'; act = 3; }
        else { cls = 'calm'; label = '정상·가팔라짐'; act = 2; }
        var read = '<span class="m7-rh">💡 읽는 법 &amp; 지금 의미</span>'
          + '침체는 역전 자체가 아니라 <em>역전이 풀린 뒤(언인버전) 급하게 가팔라질 때</em> 터졌어요. '
          + '밴드: <b>깊은 역전 &lt;−0.5%p · 역전 −0.5~0 · 정상·가팔라짐 0~+1.5 · 급가팔라짐·침체경계 ≥+1.5</b> — 역전 해소 후 24개월 안에 +0.5%p 위로 올라서면 침체경계로 봐요. '
          + (i3 ? '10Y−3M은 ' + i3.invStart + '~' + i3.invEnd + ' 역전(저점 ' + i3.trough[0] + ' ' + m7Num(i3.trough[1], 2) + '%p) 뒤 ' + i3.lastNeg + ' 마지막 역전을 끝내고 지금 <em>' + m7Sign(l3, 2) + '%p</em> — 해소 ' + m3 + '개월 만에 ' + (steep3 ? '+0.5%p 위로 올라선 <b>침체경계</b> 구간' : '아직 완만한 구간') + '이에요. ' : '')
          + (i2 ? '10Y−2Y는 ' + i2.invStart + '~' + i2.invEnd + ' 역전(저점 ' + i2.trough[0] + ' ' + m7Num(i2.trough[1], 2) + '%p) 후 <em>' + m7Sign(l2, 2) + '%p</em>(해소 ' + m2 + '개월)' : '')
          + (steep2 || steep3 ? ' — 10Y−3M이 가파르게 벌어진 지금이 현금 대피 타이밍을 재는 자리예요.' : '으로 아직 완만해요.');
        return {
          badge: { cls: cls, text: label },
          val: m7Sign(l2, 2) + '<em>%p</em>', date: '10Y−2Y ' + m7D(d2) + ' · 10Y−3M ' + m7D(d3),
          chg: '<span class="m7-chg ' + (l2 > c2 ? 'up' : (l2 < c2 ? 'dn' : '')) + '">10Y−2Y ' + m7Sign(l2 - c2, 2) + ' · 10Y−3M ' + m7Sign(l3 - c3, 2) + '</span>',
          sub: '10Y−3M <b>' + m7Sign(l3, 2) + '%p</b> (' + m7MD(d3) + ', 전일 ' + m7Sign(l3 - c3, 2) + '%p) · 10Y−2Y 역전 해소 ' + (m2 != null ? m2 + '개월' : '—') + ' · 10Y−3M 역전 해소 ' + (m3 != null ? m3 + '개월' : '—'),
          pin: [{ v: l2, color: M7_NAVY }, { v: l3, color: '#C94A45' }],
          pinLegend: '<span><i style="background:#1B365D"></i>10Y−2Y</span><span><i style="background:#C94A45"></i>10Y−3M</span>',
          params: [
            { cls: 'risk', text: '깊은 역전 <−0.5', on: act === 0 }, { cls: 'caut', text: '역전 −0.5~0', on: act === 1 },
            { cls: 'calm', text: '정상·가팔라짐 0~+1.5', on: act === 2 }, { cls: 'warn', text: '급가팔라짐·침체경계 ≥+1.5 / 역전해소 후 +0.5↑', on: act === 3 }],
          read: read
        };
      }
    },
    /* 4. 구리/금 비율 + 브렌트유 */
    {
      id: 'cg', ic: '⚙️', name: '구리/금 비율 · 브렌트유', tag: '구리/금 ×1000 (HG=F÷GC=F) · 브렌트유 $/bbl',
      h: 196, dual: true, padL: 36, padR: 44,
      yl: { min: 1.0, max: 2.95, ticks: [1.0, 1.5, 2.0, 2.5], fmt: 'd1' },
      yr: { min: 10, max: 145, ticks: [40, 80, 120], fmt: '$', tx: '#1B365D' },
      bands: [{ lo: null, hi: 1.6, name: '침체·안전자산 선호', sname: '안전선호', cls: 'info' }, { lo: 1.6, hi: 2.1, name: '균형', cls: 'neut' },
        { lo: 2.1, hi: null, name: '실물 확장·위험선호', sname: '실물확장', cls: 'calm' }],
      refs: [{ axis: 'r', v: 90, label: '$90 인플레 경보', color: '#C62828' }],
      series: [{ key: 'cg', name: '구리/금 비율', color: '#B5651D', axis: 'l', dec: 3 },
        { key: 'brent', name: '브렌트유', color: '#1B365D', axis: 'r', dec: 2, pre: '$' }],
      gauge: { lo: 1.0, hi: 2.95 },
      calc: function () {
        var s = M7.S.cg, b = M7.S.brent, n = s.v.length, last = s.v[n - 1], prev = s.v[n - 2], day = s.t[n - 1];
        var bn = b.v.length, bl = b.v[bn - 1], bp = b.v[bn - 2], bday = b.t[bn - 1];
        var a3 = m7Ago(s, 91), b3 = m7Ago(b, 91);
        var cg3 = a3 ? (last / a3.v - 1) * 100 : null, br3 = b3 ? (bl / b3.v - 1) * 100 : null;
        var meta = M7.meta.cg || {}, bo = m7BandOn(M7_CARDS[3], last);
        var cls, label;
        if (bl >= 90 && (last < 1.6 || (cg3 != null && cg3 < 0))) { cls = 'risk'; label = '스태그플레이션 경보'; }
        else if (bl >= 90) { cls = 'warn'; label = '유가 인플레 압박'; }
        else if (last >= 2.1) { cls = 'calm'; label = '실물 확장·위험선호'; }
        else if (last < 1.6) { cls = 'info'; label = '안전자산 선호'; }
        else { cls = 'neut'; label = '균형'; }
        var read = '<span class="m7-rh">💡 읽는 법 &amp; 지금 의미</span>'
          + '구리/금 비율(×1000)은 <em>실물 경기·위험선호</em>의 온도계예요. <b>1.6 미만 = 침체·안전자산 선호, 1.6~2.1 = 균형, 2.1 이상 = 실물 확장·위험선호</b>. '
          + '지금 <em>' + m7Num(last, 3) + '</em>은 2012년 이후 하위 ' + m7Num(meta.pct, 0) + '%(중간값 ' + m7Num(meta.p50, 3) + ')로 실물 수요가 약한 편인데, 브렌트유는 <em>$' + m7Num(bl, 2) + '</em>로 $90 인플레 경보선 위예요. '
          + '‘유가만 높고 실물은 약한’ 스태그플레이션 경계 조합이지만, 3개월 전과 비교하면 구리/금 ' + m7Sign(cg3, 1) + '% · 유가 ' + m7Sign(br3, 1) + '%로 방향은 ' + (cg3 > 0 && br3 < 0 ? '개선 중' : '엇갈려요') + '. '
          + '유가가 다시 오르는데 구리/금이 꺾이면 현금 대피를 검토하세요.';
        return {
          badge: { cls: cls, text: label },
          val: m7Num(last, 3), date: m7D(day) + ' 기준',
          chg: '<span class="m7-chg ' + (last > prev ? 'up' : (last < prev ? 'dn' : '')) + '">전일 ' + m7Sign(last - prev, 3) + ' (' + m7Sign(prev ? (last / prev - 1) * 100 : 0, 1) + '%)</span>',
          sub: '브렌트유 <b>$' + m7Num(bl, 2) + '</b> (' + m7MD(bday) + ', 전일 ' + m7Sign(bl - bp, 2) + ') · 3개월: 구리/금 ' + m7Sign(cg3, 1) + '% · 유가 ' + m7Sign(br3, 1) + '% · 2012년 이후 백분위 ' + m7Num(meta.pct, 0) + '%',
          pin: [{ v: last, color: '#B5651D' }],
          params: [
            { cls: 'info', text: '침체·안전자산 선호 <1.6', on: bo.idx === 0 }, { cls: 'neut', text: '균형 1.6~2.1', on: bo.idx === 1 },
            { cls: 'calm', text: '실물 확장·위험선호 ≥2.1', on: bo.idx === 2 }, { cls: 'risk', text: '브렌트 $90↑ 인플레 경보', on: bl >= 90 }],
          read: read
        };
      }
    },
    /* 5. 연준 순유동성 vs S&P 500 / 나스닥 */
    {
      id: 'liq', ic: '💧', name: '연준 순유동성 vs S&P 500', tag: '순유동성 = WALCL − WTREGEN − RRPONTSYD ($조 · 주간) · S&P 500',
      h: 196, dual: true, padL: 36, padR: 44,
      yl: { min: 2.0, max: 7.5, ticks: [2, 3, 4, 5, 6, 7], fmt: 'T' },
      yr: { min: 1000, max: 8000, ticks: [2000, 4000, 6000], fmt: 'K', tx: '#A66A12' },
      bands: [], refs: [],
      trendShade: 'netliq',
      series: [{ key: 'netliq', name: '순유동성', color: '#1B365D', axis: 'l', dec: 2, pre: '$', suf: '조' },
        { key: 'spx', name: 'S&P 500', color: '#D9A441', axis: 'r', dec: 0, altSlot: true }],
      alts: [
        { key: 'spx', name: 'S&P 500', color: '#D9A441', yr: { min: 1000, max: 8000, ticks: [2000, 4000, 6000], fmt: 'K', tx: '#A66A12' } },
        { key: 'ndx', name: '나스닥', color: '#2E8B84', yr: { min: 2000, max: 26000, ticks: [10000, 15000, 20000, 25000], fmt: 'K', tx: '#1F6F6A' } }],
      gauge: { lo: -6, hi: 6 },
      gaugeBands: [{ lo: -6, hi: -1, cls: 'risk' }, { lo: -1, hi: 1, cls: 'warn' }, { lo: 1, hi: 6, cls: 'calm' }],
      calc: function (st) {
        var s = M7.S.netliq, n = s.v.length, last = s.v[n - 1], day = s.t[n - 1];
        var v13 = s.v[n - 14], v52 = s.v[n - 53];
        var c13 = last - v13, p13 = v13 ? c13 / v13 * 100 : null;
        var c52 = last - v52, p52 = v52 ? c52 / v52 * 100 : null;
        var meta = M7.meta.liq || {}, peak = meta.peak || null;
        var vsPeak = peak ? (last / peak[1] - 1) * 100 : null;
        var cls = p13 >= 1 ? 'calm' : (p13 <= -1 ? 'risk' : 'warn');
        var label = p13 >= 1 ? '확장' : (p13 <= -1 ? '수축 경보' : '횡보·흡수');
        var ai = (st && st.alt) || 0, alt = M7_CARDS[4].alts[ai], as = M7.S[alt.key], an = as.v.length;
        var alast = as.v[an - 1], av13 = as.v[an - 14], ac13 = av13 ? (alast / av13 - 1) * 100 : null;
        var av52 = as.v[an - 53], ac52 = av52 ? (alast / av52 - 1) * 100 : null;
        var read = '<span class="m7-rh">💡 읽는 법 &amp; 지금 의미</span>'
          + '연준 순유동성 = 연준 총자산(WALCL) − 재무부 계좌(TGA) − 역레포(RRP). 시장에 <em>실제로 풀린 달러 총량</em>이에요. '
          + '배경 초록 = 13주 확장, 빨강 = 13주 수축. 지금 <em>$' + m7Num(last, 2) + '조</em>, 13주 ' + m7Sign(c13, 2) + '조(' + m7Sign(p13, 1) + '%) · 1년 전보다 ' + m7Sign(c52, 2) + '조(' + m7Sign(p52, 1) + '%)로 <b>' + label + '</b> 구간이에요. '
          + (peak ? '2021-09 고점 $' + m7Num(peak[1], 2) + '조 대비 ' + m7Sign(vsPeak, 1) + '%로 아직 축소 상태지만 방향은 ' + (p13 >= 0 ? '위쪽' : '아래쪽') + '이에요. ' : '')
          + '같은 기간 ' + alt.name + '은 최근 13주 ' + m7Sign(ac13, 1) + '%, 1년 ' + m7Sign(ac52, 1) + '%. 13주 변화율이 −1% 아래로 꺾이면 <b>수축 경보</b>로 바뀌어요.';
        return {
          badge: { cls: cls, text: label },
          val: '$' + m7Num(last, 2) + '<em>조</em>', date: m7D(day) + ' 기준 (주간)',
          chg: '<span class="m7-chg ' + (c13 > 0 ? 'good' : (c13 < 0 ? 'bad' : '')) + '">13주 ' + m7Sign(c13, 2) + '조 (' + m7Sign(p13, 1) + '%)</span>',
          sub: alt.name + ' <b>' + m7Num(alast, 0) + '</b> (13주 ' + m7Sign(ac13, 1) + '% · 52주 ' + m7Sign(ac52, 1) + '%)' + (peak ? ' · 고점 대비 ' + m7Sign(vsPeak, 1) + '%' : '') + ' · 1년 ' + m7Sign(c52, 2) + '조(' + m7Sign(p52, 1) + '%)',
          pin: [{ v: p13, color: M7_NAVY }],
          params: [
            { cls: 'risk', text: '수축 경보 13주 <−1%', on: cls === 'risk' }, { cls: 'warn', text: '횡보·흡수 −1~+1%', on: cls === 'warn' },
            { cls: 'calm', text: '확장 >+1%', on: cls === 'calm' }],
          read: read
        };
      }
    },
    /* 6. 미국 부동산: 케이스-실러 vs 30년 모기지 */
    {
      id: 'housing', ic: '🏠', name: '미국 부동산: 케이스-실러 vs 30년 모기지', tag: '케이스-실러 20도시 YoY % (CSUSHPINSA) · 30년 모기지 % (MORTGAGE30US)',
      h: 196, dual: true, padL: 36, padR: 36,
      yl: { min: -20, max: 22, ticks: [-20, -10, 0, 10, 20], fmt: '%' },
      yr: { min: 2.5, max: 8.5, ticks: [3, 5, 7], fmt: '%', tx: '#B3261E' },
      bands: [{ lo: null, hi: 0, name: '하락', cls: 'risk' }, { lo: 0, hi: 5, name: '둔화', cls: 'warn' },
        { lo: 5, hi: 10, name: '적정', cls: 'calm' }, { lo: 10, hi: null, name: '과열', cls: 'caut' }],
      refs: [{ axis: 'r', v: 7.0, label: '7.0% 동결', color: '#C62828' }, { axis: 'r', v: 5.5, label: '5.5% 완화', color: '#0F7A46' }],
      series: [{ key: 'cs_yoy', name: '케이스-실러 YoY', color: '#1B365D', axis: 'l', dec: 2, suf: '%', signed: true },
        { key: 'mort30', name: '30년 모기지', color: '#C94A45', axis: 'r', dec: 2, suf: '%' }],
      gauge: { lo: -5, hi: 15 },
      calc: function () {
        var s = M7.S.cs_yoy, m = M7.S.mort30, idx = M7.S.cs20;
        var n = s.v.length, last = s.v[n - 1], prev = s.v[n - 2], day = s.t[n - 1];
        var mn = m.v.length, ml = m.v[mn - 1], mp = m.v[mn - 2], mday = m.t[mn - 1];
        var ix = m7At(idx, day);
        var bo = m7BandOn(M7_CARDS[5], last), ycls = bo.b.cls, ylab = bo.b.name;
        var mzone = ml < 5.5 ? '완화' : (ml >= 7.0 ? '동결' : '압박'), mcls = ml < 5.5 ? 'calm' : (ml >= 7.0 ? 'risk' : 'caut');
        var cls, label;
        if (last < 0 && ml >= 7) { cls = 'risk'; label = '하락·동결'; }
        else if (last < 5 && ml >= 7) { cls = 'warn'; label = '둔화·동결'; }
        else if (last < 0) { cls = 'risk'; label = '하락'; }
        else if (last >= 10) { cls = 'caut'; label = '과열'; }
        else if (last >= 5) { cls = ml >= 7 ? 'warn' : 'calm'; label = ml >= 7 ? '적정·동결' : '적정'; }
        else { cls = 'warn'; label = '둔화'; }
        var read = '<span class="m7-rh">💡 읽는 법 &amp; 지금 의미</span>'
          + '왼쪽은 케이스-실러 20대 도시 집값의 <em>전년 대비 상승률(전년 동월 지수 기준)</em>, 오른쪽은 30년 고정 모기지 금리예요. '
          + '집값 YoY <b>하락 &lt;0% · 둔화 0~5% · 적정 5~10% · 과열 ≥10%</b> / 모기지 <b>완화 &lt;5.5% · 압박 6~7% · 동결 ≥7%</b>. '
          + '지금 집값은 <em>' + m7Sign(last, 2) + '%</em>(' + (ix ? '지수 ' + m7Num(ix.v, 2) + ', ' : '') + m7EP(day).slice(0, 7) + ')로 <b>' + ylab + '</b> 구간이고, 모기지는 <em>' + m7Num(ml, 2) + '%</em>로 7% 위 <b>' + mzone + '</b> 구간이에요. '
          + '금리가 7% 위에서 버티는데도 집값 상승률이 2% 아래로 꺾인 건 미국 부동산 체력이 약해지고 있다는 뜻이에요. '
          + '모기지가 5.5% 아래로 내려오기 전에는 거래·가격 회복이 제한적이에요.';
        return {
          badge: { cls: cls, text: label },
          val: m7Sign(last, 2) + '<em>%</em>', date: m7EP(day).slice(0, 7) + ' 지수 ' + m7Num(ix ? ix.v : null, 2) + ' 기준',
          chg: '<span class="m7-chg ' + (last > prev ? 'up' : (last < prev ? 'dn' : '')) + '">전월 ' + m7Sign(prev, 2) + '% → ' + m7Sign(last - prev, 2) + '%p</span>',
          sub: '30년 모기지 <b>' + m7Num(ml, 2) + '%</b> (' + m7D(mday) + ', 전주 ' + m7Sign(ml - mp, 2) + '%p) — 7% 위 <b>' + mzone + '</b> 구간',
          pin: [{ v: last, color: M7_NAVY }],
          params: [
            { cls: 'risk', text: '하락 <0%', on: bo.idx === 0 }, { cls: 'warn', text: '둔화 0~5%', on: bo.idx === 1 },
            { cls: 'calm', text: '적정 5~10%', on: bo.idx === 2 }, { cls: 'caut', text: '과열 ≥10%', on: bo.idx === 3 },
            { cls: mcls, text: '모기지 ' + m7Num(ml, 2) + '% · ' + mzone + (ml >= 7 ? ' ≥7%' : (ml < 5.5 ? ' <5.5%' : '')), on: true }],
          read: read
        };
      }
    },
    /* 7. 가상화폐 심리: 공포·탐욕 vs BTC 도미넌스 */
    {
      id: 'crypto', ic: '🪙', name: '가상화폐 심리: 공포·탐욕 vs BTC 도미넌스', tag: '크립토 공포·탐욕 0~100 (Alternative.me) · BTC 도미넌스 % (CoinMarketCap)',
      h: 196, dual: true, padL: 32, padR: 40,
      yl: { min: 0, max: 100, ticks: [0, 25, 50, 75, 100], fmt: '' },
      yr: { min: 30, max: 75, ticks: [40, 50, 60, 70], fmt: '%', tx: '#A66A12' },
      bands: [{ lo: 0, hi: 24.5, name: '극단 공포', sname: '극단공포', cls: 'fngEF' }, { lo: 24.5, hi: 44.5, name: '공포', cls: 'fngF' },
        { lo: 44.5, hi: 55.5, name: '중립', cls: 'fngN' }, { lo: 55.5, hi: 74.5, name: '탐욕', cls: 'fngG' }, { lo: 74.5, hi: 100, name: '극단 탐욕', cls: 'fngEG' }],
      refs: [{ axis: 'r', v: 55, label: '도미넌스 55% 문턱', color: '#B7791F' }],
      series: [{ key: 'fng', name: '공포·탐욕', color: '#8B5CD6', axis: 'l', dec: 0 },
        { key: 'dom', name: 'BTC 도미넌스', color: '#D9A441', axis: 'r', dec: 2, suf: '%' }],
      gauge: { lo: 0, hi: 100 },
      calc: function () {
        var f = M7.S.fng, d = M7.S.dom;
        var fn = f.v.length, fl = f.v[fn - 1], fp = f.v[fn - 2], fday = f.t[fn - 1];
        var dn = d.v.length, dl = d.v[dn - 1], dp = d.v[dn - 2], dday = d.t[dn - 1];
        var d30 = d.v[Math.max(0, dn - 31)];
        var bo = m7BandOn(M7_CARDS[6], fl), fcls = bo.b.cls, flabel = bo.b.name;
        var d30chg = dl - d30;
        var cls, label;
        if (fl >= 75 && d30chg < 0) { cls = 'caut'; label = '극단 탐욕·알트 과열경계'; }
        else if (fl >= 75) { cls = 'caut'; label = '극단 탐욕'; }
        else if (fl <= 24 && dl >= 55) { cls = 'risk'; label = '극단 공포·BTC 도피'; }
        else if (fl <= 24) { cls = 'risk'; label = '극단 공포'; }
        else if (fl <= 44) { cls = 'caut'; label = '공포'; }
        else if (fl <= 55) { cls = 'warn'; label = '중립'; }
        else { cls = 'warn'; label = '탐욕'; }
        var read = '<span class="m7-rh">💡 읽는 법 &amp; 지금 의미</span>'
          + '공포·탐욕 지수(<b>0 극단 공포 ~ 100 극단 탐욕</b>)와 BTC 도미넌스(전체 가상화폐 시총 중 비트코인 비중)를 겹쳐 봐요. '
          + '구간: 극단 공포 0~24 · 공포 25~44 · 중립 45~55 · 탐욕 56~74 · 극단 탐욕 75~100. '
          + '지금 공포·탐욕 <em>' + m7Num(fl, 0) + ' = ' + flabel + '</em>로 투자심리가 ' + (fl <= 24 ? '얼어붙었고' : '기울어져 있고') + ', BTC 도미넌스는 <em>' + m7Num(dl, 2) + '%</em>로 55% 문턱 ' + (dl >= 55 ? '위' : '아래') + '예요(30일 전 ' + m7Num(d30, 2) + '% → ' + m7Sign(d30chg, 2) + '%p). '
          + '<b>극단 공포 + 도미넌스 55%↑</b>는 자금이 BTC로 도피하며 <em>분할 매수를 검토</em>하는 자리, <b>극단 탐욕 + 도미넌스 하락</b>은 <em>알트 과열 경계</em> 신호예요.';
        return {
          badge: { cls: cls, text: label },
          val: m7Num(fl, 0), date: m7D(fday) + ' 기준',
          chg: '<span class="m7-chg ' + (fl > fp ? 'up' : (fl < fp ? 'dn' : '')) + '">전일 ' + m7Sign(fl - fp, 0) + '</span>',
          sub: '공포·탐욕 <b>' + m7Num(fl, 0) + ' · ' + flabel + '</b> · BTC 도미넌스 <b>' + m7Num(dl, 2) + '%</b> (' + m7MD(dday) + ', 전일 ' + m7Sign(dl - dp, 2) + '%p · 30일 ' + m7Sign(d30chg, 2) + '%p)',
          pin: [{ v: fl, color: '#8B5CD6' }],
          params: [
            { cls: 'fngEF', text: '극단 공포 0~24', on: bo.idx === 0 }, { cls: 'fngF', text: '공포 25~44', on: bo.idx === 1 },
            { cls: 'fngN', text: '중립 45~55', on: bo.idx === 2 }, { cls: 'fngG', text: '탐욕 56~74', on: bo.idx === 3 },
            { cls: 'fngEG', text: '극단 탐욕 75~100', on: bo.idx === 4 },
            { cls: 'warn', text: '도미넌스 55%↑ BTC 도피', on: dl >= 55 }],
          read: read
        };
      }
    }
  ];
  M7_CARDS.forEach(function (c) { c.ic = c.ic || ''; });

  /* ── 게이지 · 파라미터 HTML ── */
  function m7GaugeHtml(cfg, pins, cls) {
    var g = cfg.gauge || { lo: cfg.yl.min, hi: cfg.yl.max };
    var segs = '';
    var bands = (cfg.gaugeBands && cfg.gaugeBands.length ? cfg.gaugeBands : (cfg.bands && cfg.bands.length ? cfg.bands : [{ lo: g.lo, hi: g.hi, cls: cls || 'neut' }]));
    bands.forEach(function (b) {
      var lo = Math.max(g.lo, b.lo == null ? g.lo : b.lo), hi = Math.min(g.hi, b.hi == null ? g.hi : b.hi);
      if (hi <= lo) return;
      var w = (hi - lo) / (g.hi - g.lo) * 100;
      segs += '<span class="m7-gseg" style="width:' + w.toFixed(3) + '%;background:' + (M7_SOLID[b.cls] || '#CFC8B8') + '"></span>';
    });
    var ph = '';
    (pins || []).forEach(function (p) {
      if (p.v == null || !isFinite(p.v)) return;
      var x = Math.max(1.5, Math.min(98.5, (p.v - g.lo) / (g.hi - g.lo) * 100));
      ph += '<b class="m7-gpin" style="left:' + x.toFixed(2) + '%;border-color:' + (p.color || M7_NAVY) + '"></b>';
    });
    return '<div class="m7-gwrap"><div class="m7-gtrack">' + segs + '</div>' + ph + '</div>';
  }
  function m7ParamsHtml(list) {
    return '<div class="m7-params">' + (list || []).map(function (p) {
      return '<span class="m7-pm ' + p.cls + (p.on ? ' on' : '') + '">' + p.text + '</span>';
    }).join('') + '</div>';
  }

  /* ── SVG 차트 ── */
  function m7ActiveSeries(cfg, st) {
    return cfg.series.map(function (s) {
      var o = { key: s.key, name: s.name, color: s.color, axis: s.axis, dec: s.dec, pre: s.pre, suf: s.suf, signed: s.signed };
      if (s.altSlot && cfg.alts) {
        var a = cfg.alts[(st && st.alt) || 0];
        o.key = a.key; o.name = a.name; o.color = a.color || o.color;
      }
      return o;
    });
  }
  function m7RangeCut(st, lastDay) {
    if (st.range === '1y') return lastDay - 366;
    if (st.range === '5y') return lastDay - 365 * 5 - 2;
    return -Infinity;
  }
  function m7TickTxt(v, fmt) {
    if (fmt === '%') return v + '%';
    if (fmt === '%p') return v + '%p';
    if (fmt === 'T') return v + '조';
    if (fmt === '$') return '$' + v;
    if (fmt === 'K') return (+v).toLocaleString('en-US');
    if (fmt === 'd1') return (+v).toFixed(1);
    return String(v);
  }
  function m7XLabel(day, span) {
    var d = new Date(day * 86400000), y = d.getUTCFullYear(), m = pad(d.getUTCMonth() + 1), dd = pad(d.getUTCDate());
    if (span > 900) return String(y);
    if (span > 300) return String(y).slice(2) + '/' + m;
    return m + '/' + dd;
  }

  function m7Pill(x, y, txt, anchor, fs, color) {
    var w = 0;
    for (var i = 0; i < txt.length; i++) { var ch = txt.charAt(i); w += (ch.charCodeAt(0) > 255 ? fs : fs * 0.58); }
    var bx = anchor === 'end' ? x - w - 3 : x - 3;
    return '<rect x="' + bx.toFixed(1) + '" y="' + (y - fs - 1.5).toFixed(1) + '" width="' + (w + 6).toFixed(1) + '" height="' + (fs + 4).toFixed(1) + '" rx="4" fill="#FFFFFF" opacity=".82"/>'
      + '<text x="' + x + '" y="' + y.toFixed(1) + '" text-anchor="' + anchor + '" font-size="' + fs + '" font-weight="800" fill="' + color + '">' + esc(txt) + '</text>';
  }
  function m7Svg(cfg, st) {
    var box = document.getElementById('m7chart-' + cfg.id);
    var W = box ? Math.round(box.clientWidth || 0) : 0;
    if (!W) W = 330;
    var H = cfg.h || 190, dual = !!cfg.dual;
    var padL = cfg.padL || 36, padR = dual ? (cfg.padR || 42) : 10;
    var T = 10, B = 22, pL = padL, pR = W - padR, pT = T, pB = H - B, pW = Math.max(60, pR - pL), pH = pB - pT;
    var act = m7ActiveSeries(cfg, st);
    var lastDay = 0, i, k;
    act.forEach(function (def) { var s = M7.S[def.key]; if (s && s.t.length) lastDay = Math.max(lastDay, s.t[s.t.length - 1]); });
    if (!lastDay) return '<svg class="m7-svg" viewBox="0 0 ' + W + ' ' + H + '"></svg>';
    var cut = m7RangeCut(st, lastDay);
    var vis = act.map(function (def) {
      var s = M7.S[def.key] || { t: [], v: [] }, t = [], v = [];
      for (var j = 0; j < s.t.length; j++) if (s.t[j] >= cut) { t.push(s.t[j]); v.push(s.v[j]); }
      return { def: def, t: t, v: v };
    });
    var minDay = Infinity, maxDay = -Infinity;
    vis.forEach(function (o) { if (o.t.length) { minDay = Math.min(minDay, o.t[0]); maxDay = Math.max(maxDay, o.t[o.t.length - 1]); } });
    if (!isFinite(minDay)) return '<svg class="m7-svg" viewBox="0 0 ' + W + ' ' + H + '"></svg>';
    var span = Math.max(1, maxDay - minDay);
    var yl = cfg.yl, yr = cfg.yr;
    if (cfg.alts && st.alt) yr = cfg.alts[st.alt].yr;
    function yL(v) { return pT + (yl.max - v) / (yl.max - yl.min) * pH; }
    function yR(v) { return pT + (yr.max - v) / (yr.max - yr.min) * pH; }
    function yOf(def, v) { return def.axis === 'r' ? yR(v) : yL(v); }
    function xOf(day) { return pL + (day - minDay) / span * pW; }
    var clipId = 'm7clip-' + cfg.id;
    var s = '<svg class="m7-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(cfg.name) + ' 구간 추이 그래프">';
    s += '<defs><clipPath id="' + clipId + '"><rect x="' + pL + '" y="' + pT + '" width="' + pW + '" height="' + pH + '"/></clipPath></defs>';

    /* 5) 13주 추세 배경(순유동성) */
    if (cfg.trendShade) {
      var ts = vis[0];
      for (k = 0; k < ts.t.length; k++) {
        if (k < 13) continue;
        var prevK = ts.v[k - 13];
        var pc = prevK ? (ts.v[k] / prevK - 1) * 100 : 0;
        if (Math.abs(pc) < 0.3) continue;
        var x0 = xOf(k === 13 ? ts.t[k - 1] : (ts.t[k - 1] + ts.t[k]) / 2);
        var x1 = xOf(k === ts.t.length - 1 ? ts.t[k] : (ts.t[k] + ts.t[k + 1]) / 2);
        if (x1 - x0 < 0.4) continue;
        s += '<rect x="' + x0.toFixed(1) + '" y="' + pT + '" width="' + (x1 - x0).toFixed(1) + '" height="' + pH + '" fill="' + (pc > 0 ? '#E4F1E9' : '#FBEAE8') + '" opacity=".75"/>';
      }
    }

    /* 1) 구간 배경 밴드 */
    var bands = cfg.bands || [], bl = [], lbl = [];
    bands.forEach(function (b) {
      var lo = b.lo == null ? yl.min : Math.max(b.lo, yl.min);
      var hi = b.hi == null ? yl.max : Math.min(b.hi, yl.max);
      if (hi <= lo) return;
      var y1 = yL(hi), y2 = yL(lo);
      if (y2 - y1 < 0.4) return;
      s += '<rect x="' + pL + '" y="' + y1.toFixed(1) + '" width="' + pW + '" height="' + (y2 - y1).toFixed(1) + '" fill="' + (M7_BG[b.cls] || '#F5F2EA') + '"/>';
      bl.push({ y: (y1 + y2) / 2, h: y2 - y1, b: b });
    });
    bands.forEach(function (b) {
      if (b.lo == null || b.hi == null) return;
      if (b.lo <= yl.min || b.lo >= yl.max) return;
      var yy = yL(b.lo);
      s += '<line x1="' + pL + '" y1="' + yy.toFixed(1) + '" x2="' + pR + '" y2="' + yy.toFixed(1) + '" stroke="#B5AC9A" stroke-width="1" stroke-dasharray="3 3" opacity=".7"/>';
    });
    bl.forEach(function (o) {
      if (o.h < 15) return;
      var tx = o.b.sname || o.b.name;
      var fs = tx.length >= 5 ? 9.5 : 10.5;
      lbl.push(m7Pill(pR - 6, Math.max(pT + 12, Math.min(pB - 5, o.y + 3.5)), tx, 'end', fs, M7_TX[o.b.cls] || '#6B655B'));
    });

    /* 6) 기준선 */
    (cfg.refs || []).forEach(function (r) {
      var dom = r.axis === 'r' ? yr : yl;
      if (r.v < dom.min || r.v > dom.max) return;
      var yy = r.axis === 'r' ? yR(r.v) : yL(r.v);
      s += '<line x1="' + pL + '" y1="' + yy.toFixed(1) + '" x2="' + pR + '" y2="' + yy.toFixed(1) + '" stroke="' + r.color + '" stroke-width="1.3" stroke-dasharray="5 3" opacity=".8"/>';
      var ly = yy - 4.5 < pT + 12 ? yy + 11.5 : yy - 4.5;
      lbl.push(m7Pill(pL + 6, ly, r.label, 'start', 9.5, r.color));
    });
    if (cfg.zero && yl.min < 0 && yl.max > 0) {
      var y0 = yL(0);
      s += '<line x1="' + pL + '" y1="' + y0.toFixed(1) + '" x2="' + pR + '" y2="' + y0.toFixed(1) + '" stroke="#1B365D" stroke-width="1.4" opacity=".55"/>';
    }

    /* 7) 눈금 */
    (yl.ticks || []).forEach(function (tv) {
      if (tv < yl.min || tv > yl.max) return;
      var yy = yL(tv);
      s += '<line x1="' + pL + '" y1="' + yy.toFixed(1) + '" x2="' + pR + '" y2="' + yy.toFixed(1) + '" stroke="#EFEAE0" stroke-width="1"' + (bands.length ? ' opacity=".7"' : '') + '/>';
      s += '<text x="' + (pL - 5) + '" y="' + (yy + 3.4).toFixed(1) + '" text-anchor="end" font-size="10" font-weight="700" fill="#8C8371">' + esc(m7TickTxt(tv, yl.fmt)) + '</text>';
    });
    if (dual && yr.ticks) {
      yr.ticks.forEach(function (tv) {
        if (tv < yr.min || tv > yr.max) return;
        var yy = yR(tv);
        s += '<text x="' + (pR + 5) + '" y="' + (yy + 3.4).toFixed(1) + '" text-anchor="start" font-size="10" font-weight="800" fill="' + (yr.tx || '#8C8371') + '">' + esc(m7TickTxt(tv, yr.fmt)) + '</text>';
      });
    }
    /* x 눈금 */
    var nt = W < 300 ? 3 : 4;
    for (k = 0; k < nt; k++) {
      var frac = (k + 0.5) / nt, tkDay = Math.round(minDay + span * frac), tx = xOf(tkDay);
      if (tx < pL + 12 || tx > pR - 12) continue;
      s += '<text x="' + tx.toFixed(1) + '" y="' + (pB + 15) + '" text-anchor="middle" font-size="10" font-weight="700" fill="#8C8371">' + esc(m7XLabel(tkDay, span)) + '</text>';
    }

    /* 2) 선 · 면 · 마지막 점 */
    s += '<g clip-path="url(#' + clipId + ')">';
    vis.forEach(function (o, oi) {
      if (o.t.length < 2) return;
      var d = '', pts = [];
      for (var j = 0; j < o.t.length; j++) {
        var px = xOf(o.t[j]), py = yOf(o.def, o.v[j]);
        pts.push([px, py]);
        d += (j ? 'L' : 'M') + px.toFixed(1) + ' ' + py.toFixed(1);
      }
      if (oi === 0 && vis.length === 1) {
        s += '<path d="' + d + 'L' + pts[pts.length - 1][0].toFixed(1) + ' ' + pB + 'L' + pts[0][0].toFixed(1) + ' ' + pB + 'Z" fill="' + o.def.color + '" opacity=".07"/>';
      }
      s += '<path d="' + d + '" fill="none" stroke="' + o.def.color + '" stroke-width="' + (oi === 0 ? 2.2 : 1.9) + '" stroke-linejoin="round" stroke-linecap="round"/>';
    });
    /* 9) 호버 십자선 · 점 */
    if (st.hover >= 0 && st.hover < vis[0].t.length) {
      var hd = vis[0].t[st.hover], hx = xOf(hd);
      s += '<line x1="' + hx.toFixed(1) + '" y1="' + pT + '" x2="' + hx.toFixed(1) + '" y2="' + pB + '" stroke="#1B365D" stroke-width="1" stroke-dasharray="3 3" opacity=".45"/>';
      vis.forEach(function (o) {
        var jj = -1, best = 1e9;
        for (var j = 0; j < o.t.length; j++) { var df = Math.abs(o.t[j] - hd); if (df < best) { best = df; jj = j; } }
        var tol = Math.max(10, Math.min(70, m7PerYear({ t: o.t }) * 1.6));
        if (jj >= 0 && best <= tol) {
          var px2 = xOf(o.t[jj]), py2 = yOf(o.def, o.v[jj]);
          s += '<circle cx="' + px2.toFixed(1) + '" cy="' + py2.toFixed(1) + '" r="4" fill="' + o.def.color + '" stroke="#FFFFFF" stroke-width="1.6"/>';
        }
      });
    }
    s += '</g>';
    for (k = 0; k < lbl.length; k++) s += lbl[k];
    /* 마지막 점(현재값)은 라벨 위에 강조 */
    vis.forEach(function (o) {
      if (!o.t.length) return;
      var j = o.t.length - 1, px = xOf(o.t[j]), py = yOf(o.def, o.v[j]);
      s += '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="4.4" fill="' + o.def.color + '" stroke="#FFFFFF" stroke-width="2"/>';
    });

    /* 호버 인덱스는 첫 시리즈(가장 조밀한) 기준으로 저장 */
    var prim = 0, bestN = -1;
    vis.forEach(function (o, oi) { if (o.t.length > bestN) { bestN = o.t.length; prim = oi; } });
    /* st.hover 를 첫 시리즈가 아니라 '가장 조밀한 시리즈' 기준으로 쓸 수 있게 geo 에 기록 */
    M7.geo[cfg.id] = { W: W, pL: pL, pR: pR, pT: pT, pB: pB, minDay: minDay, maxDay: maxDay, span: span, vis: vis, prim: prim, lastDay: lastDay, dual: dual, yr: yr, yl: yl };
    s += '</svg>';
    return s;
  }

  /* 툴팁 */
  function m7TipHtml(cfg, st) {
    var g = M7.geo[cfg.id]; if (!g || !g.vis || !g.vis.length) return '';
    var po = g.vis[0]; if (!po.t.length) return '';
    var hi = Math.max(0, Math.min(po.t.length - 1, st.hover < 0 ? po.t.length - 1 : st.hover));
    var hd = po.t[hi];
    var h = '<b>' + m7EP(hd) + '</b>';
    g.vis.forEach(function (o) {
      var jj = -1, best = 1e9;
      for (var j = 0; j < o.t.length; j++) { var df = Math.abs(o.t[j] - hd); if (df < best) { best = df; jj = j; } }
      if (jj < 0) return;
      var val = m7Val(o.def, o.v[jj]);
      h += '<span class="m7-tip-r"><i style="background:' + o.def.color + '"></i>' + esc(o.def.name) + ' <em>' + val + '</em>' + (o.t[jj] !== hd ? ' <small>(' + m7EP(o.t[jj]).slice(5) + ')</small>' : '') + '</span>';
    });
    if (cfg.bands && cfg.bands.length) {
      var bandVal = null;
      if (cfg.id === 'housing') { var cs = M7.S.cs_yoy, cj = m7At(cs, hd); bandVal = cj ? cj.v : null; }
      else if (cfg.id === 'real') { var ds = M7.S.dfii10, dj = m7At(ds, hd); bandVal = dj ? dj.v : null; }
      else if (cfg.id === 'curve') { var ts = M7.S.t10y2y, tj = m7At(ts, hd); bandVal = tj ? tj.v : null; }
      else { var pv = g.vis[0].v[hi]; bandVal = pv; }
      var bo = m7BandOn(cfg, bandVal);
      if (bo) h += '<span class="m7-tip-b ' + bo.b.cls + '">' + (cfg.id === 'curve' ? '10Y−2Y ' : '') + esc(bo.b.name) + '</span>';
      if (cfg.id === 'crypto' && g.vis[1] && g.vis[1].t.length) {
        var dm = m7At(M7.S.dom, hd); if (dm) h += '<span class="m7-tip-b ' + (dm.v >= 55 ? 'warn' : 'neut') + '">도미넌스 ' + m7Num(dm.v, 2) + '% ' + (dm.v >= 55 ? '≥55%' : '<55%') + '</span>';
      }
    }
    return h;
  }

  /* ── 카드 렌더 ── */
  function m7RangeBtns(cfg, st) {
    var h = '';
    if (cfg.ranges === false) return '';
    [['all', '전체'], ['5y', '5년'], ['1y', '1년']].forEach(function (r) {
      h += '<button type="button" data-m7range="' + r[0] + '" class="' + (st.range === r[0] ? 'on' : '') + '" aria-pressed="' + (st.range === r[0] ? 'true' : 'false') + '">' + r[1] + '</button>';
    });
    return '<div class="m7-seg" role="group" aria-label="보기 기간">' + h + '</div>';
  }
  function m7AltBtns(cfg, st) {
    if (!cfg.alts) return '';
    var h = '';
    cfg.alts.forEach(function (a, i) {
      h += '<button type="button" data-m7alt="' + i + '" class="' + ((st.alt || 0) === i ? 'on' : '') + '" aria-pressed="' + ((st.alt || 0) === i ? 'true' : 'false') + '">' + a.name + '</button>';
    });
    return '<div class="m7-seg alt" role="group" aria-label="비교 지수">' + h + '</div>';
  }
  function m7LegendHtml(cfg, st) {
    var act = m7ActiveSeries(cfg, st), h = '<div class="m7-legend">';
    act.forEach(function (s) {
      var nm = s.name + (cfg.dual ? (s.axis === 'r' ? ' (우축)' : ' (좌축)') : '');
      h += '<span><i style="background:' + s.color + '"></i>' + esc(nm) + '</span>';
    });
    if (cfg.trendShade) h += '<span><i style="background:#CFE3D6;height:9px;border-radius:3px"></i>13주 확장</span><span><i style="background:#F3CFCB;height:9px;border-radius:3px"></i>13주 수축</span>';
    if (cfg.zero) h += '<span><i style="background:#1B365D;height:2px"></i>0 = 역전 경계</span>';
    h += '</div>';
    return h;
  }
  function m7DefRange(id) { return id === 'crypto' ? '1y' : (id === 'housing' ? '5y' : 'all'); }
  function m7CardHtml(cfg) {
    var st = M7.state[cfg.id] || (M7.state[cfg.id] = { range: m7DefRange(cfg.id), alt: 0, hover: -1 });
    var calc = cfg.calc(st);
    var h = '<article class="m7-card sc-' + calc.badge.cls + '" id="m7-' + cfg.id + '">';
    h += '<div class="m7-head"><div class="m7-title"><b><span aria-hidden="true">' + cfg.ic + '</span> ' + cfg.name + '</b><small>' + cfg.tag + '</small></div>';
    h += '<span class="m7-badge ' + calc.badge.cls + '">' + calc.badge.text + '</span></div>';
    h += '<div class="m7-valrow"><b class="m7-val">' + calc.val + '</b><span class="m7-date">' + calc.date + '</span>' + calc.chg + '</div>';
    if (calc.sub) h += '<p class="m7-subrow">' + calc.sub + '</p>';
    h += '<div class="m7-gauge">' + m7GaugeHtml(cfg, calc.pin, calc.badge.cls) + (calc.pinLegend ? '<div class="m7-pinleg">' + calc.pinLegend + '</div>' : '') + '</div>';
    h += m7ParamsHtml(calc.params);
    h += '<div class="m7-ctrl">' + m7RangeBtns(cfg, st) + m7AltBtns(cfg, st) + '</div>';
    h += m7LegendHtml(cfg, st);
    h += '<div class="m7-chart" id="m7chart-' + cfg.id + '" data-m7card="' + cfg.id + '"><div class="m7-svgbox" id="m7svgbox-' + cfg.id + '"></div><div class="m7-tip" id="m7tip-' + cfg.id + '" hidden></div></div>';
    h += '<div class="m7-read">' + calc.read + '</div>';
    h += '</article>';
    return h;
  }
  function m7DrawCard(id) {
    var cfg = null; for (var i = 0; i < M7_CARDS.length; i++) if (M7_CARDS[i].id === id) cfg = M7_CARDS[i];
    if (!cfg || !M7.S) return;
    var st = M7.state[id] || (M7.state[id] = { range: m7DefRange(id), alt: 0, hover: -1 });
    var box = document.getElementById('m7svgbox-' + id);
    if (!box) return;
    box.innerHTML = m7Svg(cfg, st);
    var tip = document.getElementById('m7tip-' + id);
    if (tip) {
      if (st.hover >= 0) { tip.innerHTML = m7TipHtml(cfg, st); tip.hidden = false; }
      else tip.hidden = true;
    }
  }
  /* 카드 자동 정렬 (2027-01-02): 상태 배지 심각도(발작 → 위험/경색/침체경계 → 주의/압박 → 균형/중립 → 안심/안정/확장)
     우선 + 같은 등급 안에서는 중요도(거시 파급력) 순. */
  var M7_IMP = { hy: 0, real: 1, curve: 2, liq: 3, cg: 4, housing: 5, crypto: 6 };
  function m7Sev(calc) {
    var cls = (calc && calc.badge && calc.badge.cls) || '', lb = (calc && calc.badge && calc.badge.text) || '';
    if (cls === 'panic') return 0;
    if (cls === 'risk') return 1;
    if (/침체경계|둔화|하락|수축|스태그/.test(lb)) return 1;
    if (cls === 'caut' || cls === 'warn' || cls === 'info') return 2;
    if (cls === 'neut') return 3;
    if (cls === 'calm') return 4;
    return 3;
  }
  function m7Sorted() {
    var arr = M7_CARDS.map(function (c) {
      var st = M7.state[c.id] || (M7.state[c.id] = { range: m7DefRange(c.id), alt: 0, hover: -1 });
      var calc = null; try { calc = c.calc(st); } catch (e) {}
      return { c: c, calc: calc };
    });
    arr.sort(function (a, b) {
      var sa = m7Sev(a.calc), sb = m7Sev(b.calc);
      if (sa !== sb) return sa - sb;
      return (M7_IMP[a.c.id] == null ? 99 : M7_IMP[a.c.id]) - (M7_IMP[b.c.id] == null ? 99 : M7_IMP[b.c.id]);
    });
    return arr;
  }
  function m7RenderAll() {
    var host = $('#mjMacro7'); if (!host || !M7.data) return;
    host.innerHTML = m7Sorted().map(function (x) { return m7CardHtml(x.c); }).join('');
    requestAnimationFrame(function () { M7_CARDS.forEach(function (c) { try { m7DrawCard(c.id); } catch (e) {} }); });
  }
  function m7RedrawAll() {
    if (!M7.data) return;
    M7_CARDS.forEach(function (c) { try { m7DrawCard(c.id); } catch (e) {} });
  }
  function m7Ensure() {
    if (M7.data) return;
    if (M7.busy) return;
    M7.busy = 1;
    withTimeout(fetch(M7_URL + '?t=' + Date.now(), { cache: 'no-store' }), 12000)
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (j) {
        if (!j || !j.series) throw new Error('bad macro data');
        M7.busy = 0; m7Setup(j); m7RenderAll();
      })
      .catch(function () {
        M7.busy = 0;
        var host = $('#mjMacro7'); if (host) host.innerHTML = '<div class="m7-err">매크로 데이터를 불러오지 못했어요. 잠시 후 새로고침해 주세요.</div>';
      });
  }
  /* 기간·비교 버튼 */
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var card = t.closest('.m7-card'); if (!card) return;
    var id = card.id.replace(/^m7-/, ''), st = M7.state[id]; if (!st) return;
    var rb = t.closest('[data-m7range]');
    if (rb) { st.range = rb.getAttribute('data-m7range'); st.hover = -1; m7CardRefresh(id); return; }
    var ab = t.closest('[data-m7alt]');
    if (ab) { st.alt = +ab.getAttribute('data-m7alt'); st.hover = -1; m7CardRefresh(id); return; }
  });
  function m7CardRefresh(id) {
    var cfg = null; for (var i = 0; i < M7_CARDS.length; i++) if (M7_CARDS[i].id === id) cfg = M7_CARDS[i];
    if (!cfg) return;
    var el = document.getElementById('m7-' + id); if (!el) return;
    var wrap = document.createElement('div'); wrap.innerHTML = m7CardHtml(cfg);
    el.parentNode.replaceChild(wrap.firstChild, el);
    requestAnimationFrame(function () { try { m7DrawCard(id); } catch (e) {} });
  }
  /* 차트 툴팁 (터치·마우스) */
  (function m7Events() {
    var host = $('#mjMacro7'); if (!host) return;
    var down = null, raf = 0;
    function idxAt(cardId, clientX) {
      var g = M7.geo[cardId]; if (!g || !g.vis || !g.vis.length || !g.vis[0].t.length) return -1;
      var boxEl = document.getElementById('m7chart-' + cardId); if (!boxEl) return -1;
      var rect = boxEl.getBoundingClientRect(); if (!rect.width) return -1;
      var x = (clientX - rect.left) / rect.width * g.W;
      var po = g.vis[0], t = po.t, lo = 0, hi = t.length - 1;
      if (x <= g.pL) return 0; if (x >= g.pR) return t.length - 1;
      while (lo < hi) { var mid = (lo + hi) >> 1; var xm = g.pL + (t[mid] - g.minDay) / g.span * (g.pR - g.pL); if (xm < x) lo = mid + 1; else hi = mid; }
      if (lo > 0) { var x0 = g.pL + (t[lo - 1] - g.minDay) / g.span * (g.pR - g.pL), x1 = g.pL + (t[lo] - g.minDay) / g.span * (g.pR - g.pL); if (Math.abs(x0 - x) < Math.abs(x1 - x)) return lo - 1; }
      return lo;
    }
    function setHover(cardId, i) {
      var st = M7.state[cardId]; if (!st || st.hover === i) return;
      st.hover = i;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(function () { try { m7DrawCard(cardId); } catch (e) {} });
    }
    host.addEventListener('pointerdown', function (e) {
      var c = e.target.closest && e.target.closest('.m7-chart'); if (!c) return;
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType, card: c.getAttribute('data-m7card') };
      if (e.pointerType === 'mouse') { var i = idxAt(down.card, e.clientX); if (i >= 0) setHover(down.card, i); }
    });
    host.addEventListener('pointermove', function (e) {
      var c = e.target.closest && e.target.closest('.m7-chart'); if (!c) return;
      if (e.pointerType !== 'mouse' || e.buttons) return;
      var cid = c.getAttribute('data-m7card'), i = idxAt(cid, e.clientX);
      if (i >= 0) setHover(cid, i);
    });
    host.addEventListener('pointerup', function (e) {
      if (!down || down.id !== e.pointerId) return;
      var moved = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y);
      var tap = down.type !== 'mouse' && moved < 12, cid = down.card; down = null;
      if (tap) { var i = idxAt(cid, e.clientX); var st = M7.state[cid]; if (i >= 0) setHover(cid, (st && st.hover === i) ? -1 : i); }
    });
    host.addEventListener('pointercancel', function () { down = null; });
    host.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') { M7_CARDS.forEach(function (c) { var st = M7.state[c.id]; if (st && st.hover >= 0) setHover(c.id, -1); }); } });
    if (typeof ResizeObserver !== 'undefined') {
      var lastW = 0;
      M7.ro = new ResizeObserver(function () {
        var w = Math.round(host.clientWidth || 0);
        if (!w || w === lastW) return; lastW = w;
        m7RedrawAll();
      });
      M7.ro.observe(host);
    }
  })();

  /* ══════════════════════════════════════════════════════════════════════
     🛡️ 「위험·주의 감시 지수 8종」 장기 구간 밴드 차트 (2027-01-02 업그레이드)
     · 데이터: data/risk_8_hist.json (scripts/fetch_risk8.py 로 갱신 · 정적 JSON)
     · 카드마다 기간 토글 전체(기본)/5년/1년/3개월 · 구간 배경 밴드 · 기준선(킬 스위치) ·
       X/Y 눈금 · 마지막 점 강조 · 터치/마우스 툴팁(날짜·수치·구간 상태) · 💡 읽는 법 &amp; 지금 의미
     · 실시간 CNBC/Yahoo 갱신(mjFinRender) 때도 장기 이력은 그대로 두고 최신값 배지·마지막 점만 새 값으로 바뀐다.
     ══════════════════════════════════════════════════════════════════════ */
  var R8 = { data: null, S: {}, meta: {}, state: {}, geo: {}, busy: 0, ro: null, last: null, fail: 0 };
  var R8_URL = 'data/risk_8_hist.json';
  var R8_SER = {
    us10y: [{ key: 'us10y', name: '미국채 10년물', color: '#C94A45', axis: 'l', dec: 2, suf: '%' }],
    dxy: [{ key: 'dxy', name: '달러 지수', color: '#1B365D', axis: 'l', dec: 2, suf: '' }],
    frde: [{ key: 'frde', name: 'FR−DE 10Y', color: '#C94A45', axis: 'l', dec: 1, suf: 'bp' }],
    jpy: [{ key: 'jpy', name: '달러/엔', color: '#C94A45', axis: 'l', dec: 2, suf: '엔' }],
    krw: [{ key: 'krw', name: '원/달러', color: '#1B365D', axis: 'l', dec: 2, suf: '원' }],
    jpkr: [{ key: 'jp30', name: '일본 30년물', color: '#1B365D', axis: 'l', dec: 3, suf: '%' },
      { key: 'jpkr', name: 'JP−KR 금리차', color: '#D9A441', axis: 'r', dec: 1, suf: 'bp', signed: true }],
    dxybtc: [{ key: 'corr', name: '60일 롤링 r', color: '#8B5CD6', axis: 'l', dec: 3, suf: '' }],
    vix: [{ key: 'vix', name: 'VIX', color: '#D97A3A', axis: 'l', dec: 2, suf: '' }]
  };
  /* 구간 배경 밴드 — MJ_IDX 의 상태 기준값(cuts)과 같은 경계. cls 는 M7_BG/M7_TX 색 키. */
  var R8_CFG = {
    us10y: { h: 202, padL: 36, padR: 12, dual: false,
      bands: [{ lo: null, hi: 4.85, name: '안정', cls: 'calm' }, { lo: 4.85, hi: 5.00, name: '경계', cls: 'warn' },
        { lo: 5.00, hi: 5.20, name: '주의', cls: 'caut' }, { lo: 5.20, hi: 5.40, name: '위험', cls: 'risk' }, { lo: 5.40, hi: null, name: '발작', cls: 'panic' }],
      refs: [{ v: 5.20, label: '킬① 5.20', color: '#C62828' }],
      tf: function (v) { return (+v.toFixed(2)) + '%'; } },
    dxy: { h: 202, padL: 36, padR: 12, dual: false,
      bands: [{ lo: null, hi: 104.27, name: '안정', cls: 'calm' }, { lo: 104.27, hi: 105.00, name: '경계', cls: 'warn' },
        { lo: 105.00, hi: 106.16, name: '주의', cls: 'caut' }, { lo: 106.16, hi: 108.50, name: '위험', cls: 'risk' }, { lo: 108.50, hi: null, name: '발작', cls: 'panic' }],
      refs: [{ v: 108.50, label: '킬① 108.5', color: '#C62828' }],
      tf: function (v) { return String(Math.round(v)); } },
    frde: { h: 202, padL: 46, padR: 12, dual: false,
      bands: [{ lo: null, hi: 80, name: '안정', cls: 'calm' }, { lo: 80, hi: 140, name: '경계', cls: 'warn' },
        { lo: 140, hi: 175, name: '위험', cls: 'risk' }, { lo: 175, hi: null, name: '발작', cls: 'panic' }],
      refs: [{ v: 160, label: '킬② 160bp', color: '#C62828' }],
      tf: function (v) { return String(Math.round(v)) + 'bp'; } },
    jpy: { h: 202, padL: 34, padR: 12, dual: false,
      bands: [{ lo: null, hi: 158, name: '안정', cls: 'calm' }, { lo: 158, hi: 162, name: '주의', cls: 'warn' },
        { lo: 162, hi: 164, name: '위험', cls: 'risk' }, { lo: 164, hi: null, name: '발작', cls: 'panic' }],
      refs: [{ v: 164, label: '킬③ 164', color: '#C62828' }],
      tf: function (v) { return String(Math.round(v)); } },
    krw: { h: 202, padL: 46, padR: 12, dual: false,
      bands: [{ lo: null, hi: 1340, name: '안정', cls: 'calm' }, { lo: 1340, hi: 1360, name: '경계', cls: 'warn' },
        { lo: 1360, hi: 1380, name: '주의', cls: 'caut' }, { lo: 1380, hi: 1420, name: '위험', cls: 'risk' }, { lo: 1420, hi: null, name: '발작', cls: 'panic' }],
      refs: [{ v: 1380, label: '킬④ 1,380', color: '#C62828' }],
      tf: function (v) { return Math.round(v).toLocaleString('en-US'); } },
    jpkr: { h: 202, padL: 38, padR: 36, dual: true,
      bands: [{ lo: null, hi: 3.80, name: '안정', cls: 'calm' }, { lo: 3.80, hi: 4.00, name: '주의', cls: 'warn' },
        { lo: 4.00, hi: 4.20, name: '위험', cls: 'risk' }, { lo: 4.20, hi: null, name: '발작', cls: 'panic' }],
      refs: [{ v: 25, axis: 'r', label: '킬④ +25bp', color: '#C62828' }],
      tf: function (v) { return (+v.toFixed(2)) + '%'; },
      tfr: function (v) { var s = String(Math.round(v)).replace('-', '−'); return (v > 0 ? '+' : '') + s; } },
    dxybtc: { h: 202, padL: 34, padR: 12, dual: false, zero: true,
      bands: [{ lo: null, hi: -0.106, name: '역상관', sname: '역상관·안정', cls: 'calm' }, { lo: -0.106, hi: 0.053, name: '경계', cls: 'warn' },
        { lo: 0.053, hi: 0.132, name: '주의', cls: 'caut' }, { lo: 0.132, hi: null, name: '위험', cls: 'risk' }],
      refs: [],
      tf: function (v) { return String(Math.round(v * 100) / 100).replace('-', '−'); } },
    vix: { h: 202, padL: 30, padR: 12, dual: false,
      bands: [{ lo: null, hi: 20, name: '안정', cls: 'calm' }, { lo: 20, hi: 30, name: '주의', cls: 'warn' },
        { lo: 30, hi: 40, name: '위험', cls: 'risk' }, { lo: 40, hi: null, name: '발작', cls: 'panic' }],
      refs: [],
      tf: function (v) { return String(Math.round(v)); } }
  };
  var R8_CHIPS = {
    us10y: function (V, lv) { return [
      { cls: 'calm', text: '안정 <4.85', on: lv === 'calm' }, { cls: 'warn', text: '경계 4.85~5.00', on: lv === 'warn' },
      { cls: 'caut', text: '주의 5.00~5.20', on: lv === 'caut' }, { cls: 'risk', text: '위험 5.20~5.40 · 킬①', on: lv === 'risk' },
      { cls: 'panic', text: '발작 ≥5.40', on: lv === 'panic' }]; },
    dxy: function (V, lv) { return [
      { cls: 'calm', text: '안정 <104.27', on: lv === 'calm' }, { cls: 'warn', text: '경계 104.27~105', on: lv === 'warn' },
      { cls: 'caut', text: '주의 105~106.16', on: lv === 'caut' }, { cls: 'risk', text: '위험 106.16~108.5', on: lv === 'risk' },
      { cls: 'panic', text: '발작 ≥108.5 · 킬①', on: lv === 'panic' }]; },
    frde: function (V, lv) { return [
      { cls: 'calm', text: '안정 <80bp', on: lv === 'calm' }, { cls: 'warn', text: '경계 80~140bp', on: lv === 'warn' },
      { cls: 'risk', text: '위험 140~175bp', on: lv === 'risk' }, { cls: 'panic', text: '발작 ≥175bp', on: lv === 'panic' },
      { cls: 'risk', text: '킬② ≥160bp', on: V.frde != null && V.frde >= 160 }]; },
    jpy: function (V, lv) { return [
      { cls: 'calm', text: '안정 <158', on: lv === 'calm' }, { cls: 'warn', text: '주의 158~162', on: lv === 'warn' },
      { cls: 'risk', text: '위험 162~164', on: lv === 'risk' }, { cls: 'panic', text: '발작 ≥164 · 킬③', on: lv === 'panic' }]; },
    krw: function (V, lv) { return [
      { cls: 'calm', text: '안정 <1,340', on: lv === 'calm' }, { cls: 'warn', text: '경계 1,340~1,360', on: lv === 'warn' },
      { cls: 'caut', text: '주의 1,360~1,380', on: lv === 'caut' }, { cls: 'risk', text: '위험 1,380~1,420 · 킬④', on: lv === 'risk' },
      { cls: 'panic', text: '발작 ≥1,420', on: lv === 'panic' }]; },
    jpkr: function (V, lv) { return [
      { cls: 'calm', text: 'JP 30Y 안정 <3.80', on: lv === 'calm' }, { cls: 'warn', text: '주의 3.80~4.00', on: lv === 'warn' },
      { cls: 'risk', text: '위험 4.00~4.20', on: lv === 'risk' }, { cls: 'panic', text: '발작 ≥4.20', on: lv === 'panic' },
      { cls: 'risk', text: '킬④ 금리차 ≥+25bp', on: V.jpkrBp != null && V.jpkrBp >= 25 }]; },
    dxybtc: function (V, lv) { return [
      { cls: 'calm', text: '역상관 <−0.106', on: lv === 'calm' }, { cls: 'warn', text: '경계 −0.106~+0.053', on: lv === 'warn' },
      { cls: 'caut', text: '주의 +0.053~+0.132', on: lv === 'caut' }, { cls: 'risk', text: '위험 ≥+0.132', on: lv === 'risk' },
      { cls: 'panic', text: '발작 DXY≥108.5·BTC≤−60%', on: lv === 'panic' }]; },
    vix: function (V, lv) { return [
      { cls: 'calm', text: '안정 <20', on: lv === 'calm' }, { cls: 'warn', text: '주의 20~30', on: lv === 'warn' },
      { cls: 'risk', text: '위험 30~40', on: lv === 'risk' }, { cls: 'panic', text: '발작 ≥40', on: lv === 'panic' }]; }
  };
  var R8_SRC_SHORT = {
    us10y: '미 재무부 일별 국채수익률(10Y)', dxy: 'Yahoo Finance', frde: 'ECB 월간 + Investing.com 일별',
    jpy: 'Yahoo Finance', krw: 'Yahoo Finance', jpkr: 'Investing.com JP·KR 30Y', dxybtc: 'Yahoo DXY·BTC', vix: 'Yahoo Finance'
  };

  /* 카드 자동 정렬: 상태 배지 심각도(발작/킬 발동 → 위험 → 주의/경계 → 안정) 우선 + 같은 등급 안 중요도 순 */
  var R8_IMP = { us10y: 0, dxy: 1, frde: 2, jpy: 3, jpkr: 4, krw: 5, dxybtc: 6, vix: 7 };
  function r8KillHit(cid, V) {
    if (!V) return false;
    if (cid === 'us10y') return V.us10y != null && V.us10y > 5.20;
    if (cid === 'dxy') return V.dxy != null && V.dxy > 108.5;
    if (cid === 'frde') return V.frde != null && V.frde >= 160;
    if (cid === 'jpy') return V.jpy != null && V.jpy >= 164;
    if (cid === 'krw') return V.krw != null && V.krw >= 1380 && V.jpkrBp != null && V.jpkrBp >= 25;
    if (cid === 'jpkr') return V.krw != null && V.krw >= 1380 && V.jpkrBp != null && V.jpkrBp >= 25;
    if (cid === 'dxybtc') return V.dxy != null && V.dxy >= 108.5;
    return false;
  }
  function r8Sev(cid, lv, V) {
    if (lv === 'panic' || r8KillHit(cid, V)) return 0;
    if (lv === 'risk') return 1;
    if (lv === 'caut' || lv === 'warn') return 2;
    if (lv === 'calm') return 3;
    return 4;
  }
  function r8Sorted(V, lv) {
    return MJ_IDX.slice().sort(function (a, b) {
      var sa = r8Sev(a.id, lv[a.id], V), sb = r8Sev(b.id, lv[b.id], V);
      if (sa !== sb) return sa - sb;
      return (R8_IMP[a.id] == null ? 99 : R8_IMP[a.id]) - (R8_IMP[b.id] == null ? 99 : R8_IMP[b.id]);
    });
  }
  function r8BandOn(cid, v) {
    if (v == null || !isFinite(v)) return null;
    var b = (R8_CFG[cid] && R8_CFG[cid].bands) || [];
    for (var i = 0; i < b.length; i++) {
      var lo = b[i].lo, hi = b[i].hi;
      if ((lo == null || v >= lo) && (hi == null || v < hi)) return { b: b[i], idx: i };
    }
    return b.length ? { b: b[b.length - 1], idx: b.length - 1 } : null;
  }
  function r8ValTxt(def, v) {
    if (v == null || !isFinite(v)) return '—';
    var s = mjFmt(v, def.dec == null ? 2 : def.dec);
    if (def.signed && v > 0) s = '+' + s;
    return s + (def.suf || '');
  }
  function r8StatLine(id, m) {
    if (!m) return '';
    var d = m.dec > 2 ? 2 : m.dec;
    var unit = (m.unit === 'r' || m.unit === '') ? '' : m.unit;
    var mx = mjFmt(m.max[1], d), mn = mjFmt(m.min[1], d);
    var pct = m.pct;
    var pos = pct == null ? '' : (pct >= 50 ? '상위 ' + mjFmt(100 - pct, 0) + '%' : '하위 ' + mjFmt(pct, 0) + '%');
    return '장기 통계 ' + m.start.slice(0, 4) + '~' + m.end.slice(0, 4) + ' · ' + (+m.n_full).toLocaleString('en-US') + '개 — 최고 ' + mx + unit + ' (' + m.max[0] + ') · 최저 ' + mn + unit + ' (' + m.min[0] + ')' + (pos ? ' · 현재 ' + pos + ' 수준' : '') + ' · 출처 ' + (R8_SRC_SHORT[id] || '');
  }

  function r8RangeBtns(cid, st) {
    var h = '';
    [['all', '전체'], ['5y', '5년'], ['1y', '1년'], ['3m', '3개월']].forEach(function (r) {
      h += '<button type="button" data-r8range="' + r[0] + '" class="' + (st.range === r[0] ? 'on' : '') + '" aria-pressed="' + (st.range === r[0] ? 'true' : 'false') + '">' + r[1] + '</button>';
    });
    return '<div class="m7-seg r8-seg" role="group" aria-label="보기 기간">' + h + '</div>';
  }
  function r8LegendHtml(cid) {
    var dual = !!R8_CFG[cid].dual;
    var h = '<div class="m7-legend">';
    R8_SER[cid].forEach(function (d) {
      var nm = d.name + (dual ? (d.axis === 'r' ? ' (우축·bp)' : ' (좌축·%)') : '');
      h += '<span><i style="background:' + d.color + '"></i>' + esc(nm) + '</span>';
    });
    if (cid === 'dxybtc') h += '<span><i style="background:#1B365D;height:2px"></i>0 = 무상관</span>';
    if (dual) h += '<span><i style="background:#C62828;height:2px"></i>킬④ +25bp</span>';
    h += '</div>';
    return h;
  }

  function r8CardHtml(cfg, V, lv) {
    var id = cfg.id;
    var st = R8.state[id] || (R8.state[id] = { range: 'all', hover: -1 });
    var badge = lv ? '<span class="m7-badge ' + lv + '">' + esc(mjLvName(cfg, lv)) + '</span>' : '<span class="m7-badge na">—</span>';
    var val = '', unit = '', chg = '', sub = '', gaugeV = null, marks = cfg.g.marks;
    function chgSpan(txt, d) {
      if (!txt) return '';
      return '<span class="m7-chg ' + (d > 0 ? 'up' : (d < 0 ? 'dn' : '')) + '">' + txt + '</span>';
    }
    if (id === 'us10y') {
      val = mjFmt(V.us10y, 2); unit = '%'; gaugeV = V.us10y;
      chg = chgSpan(V.chgUs10y == null ? '' : ('전일 ' + mjSigned(V.chgUs10y, 2) + '%'), V.chgUs10y);
      sub = cfg.sub;
    } else if (id === 'dxy') {
      val = mjFmt(V.dxy, 2); gaugeV = V.dxy;
      chg = chgSpan(V.chgDxy == null ? '' : ('전일 ' + mjSigned(V.chgDxy, 2) + '%'), V.chgDxy);
      sub = cfg.sub;
    } else if (id === 'frde') {
      val = mjFmt(V.frde, 1); unit = 'bp'; gaugeV = V.frde;
      sub = '프랑스 10Y <b>' + mjFmt(V.fr, 4) + '%</b> − 독일 10Y <b>' + mjFmt(V.de, 4) + '%</b> · ' + cfg.sub;
    } else if (id === 'jpy') {
      val = mjFmt(V.jpy, 2); unit = '엔'; gaugeV = V.jpy;
      chg = chgSpan(V.chgJpy == null ? '' : ('전일 ' + mjSigned(V.chgJpy, 2) + '%'), V.chgJpy);
      sub = cfg.sub;
    } else if (id === 'krw') {
      val = mjFmt(V.krw, 2); unit = '원'; gaugeV = V.krw;
      chg = chgSpan(V.chgKrw == null ? '' : ('전일 ' + mjSigned(V.chgKrw, 2) + '%'), V.chgKrw);
      sub = cfg.sub;
    } else if (id === 'jpkr') {
      val = mjSigned(V.jpkrPx, 3); unit = '%p'; gaugeV = V.jp30;
      var bpt = V.jpkrBp == null ? '—' : (mjSigned(V.jpkrBp, 1) + 'bp');
      chg = '<span class="m7-chg ' + (V.jpkrBp >= 25 ? 'up' : '') + '">' + bpt + '</span>';
      sub = 'JP 30Y <b>' + mjFmt(V.jp30, 3) + '%</b> − KR 30Y <b>' + mjFmt(V.kr30, 3) + '%</b> (' + esc(String(V.kr30date).slice(5).replace('-', '/')) + ' 기준) · 게이지 = 일본 30년물 금리';
    } else if (id === 'dxybtc') {
      val = mjSigned(V.r60, 2); unit = 'r'; gaugeV = V.r60;
      sub = 'DXY <b>' + mjFmt(V.dxy, 2) + '</b> · BTC <b>$' + mjFmt(V.btc, 0) + '</b> (3년 고점 대비 <b>' + mjSigned(V.dd, 1) + '%</b>) · 가격 r ' + mjSigned(V.pr60, 2) + ' · ' + cfg.sub;
    } else if (id === 'vix') {
      val = mjFmt(V.vix, 2); gaugeV = V.vix;
      chg = chgSpan(V.chgVix == null ? '' : ('전일 ' + mjSigned(V.chgVix, 2) + '%'), V.chgVix);
      sub = cfg.sub;
    }
    var meta = R8.meta[id === 'dxybtc' ? 'corr' : id] || null;
    var stat = r8StatLine(id, meta);
    var read = '<span class="m7-rh">💡 읽는 법 &amp; 지금 의미</span>' + cfg.desc + (stat ? '<br><span class="m7-anc">' + stat + '</span>' : '');
    var dateTxt = meta ? ('기준 ' + meta.end + (V.live ? ' · 실시간' : '')) : '';
    var h = '<article class="m7-card r8-card sc-' + (lv || 'na') + '" id="r8-' + id + '">';
    h += '<div class="m7-head"><div class="m7-title"><b><span aria-hidden="true">' + cfg.ic + '</span> ' + cfg.name + '</b><small>' + cfg.tag + '</small></div>' + badge + '</div>';
    h += '<div class="m7-valrow"><b class="m7-val">' + val + (unit ? '<em>' + unit + '</em>' : '') + '</b>' + (dateTxt ? '<span class="m7-date">' + esc(dateTxt) + '</span>' : '') + chg + '</div>';
    h += '<p class="m7-subrow">' + sub + '</p>';
    h += '<div class="m7-gauge">' + mjGaugeHtml(id, gaugeV, cfg.g.lo, cfg.g.hi, marks, lv) + '</div>';
    h += m7ParamsHtml(R8_CHIPS[id](V, lv));
    h += '<div class="m7-ctrl">' + r8RangeBtns(id, st) + '</div>';
    h += r8LegendHtml(id);
    h += '<div class="m7-chart" id="r8chart-' + id + '" data-r8card="' + id + '"><div class="m7-svgbox" id="r8svgbox-' + id + '"></div><div class="m7-tip" id="r8tip-' + id + '" hidden></div></div>';
    h += '<div class="m7-read">' + read + '</div>';
    h += '</article>';
    return h;
  }

  /* ── 데이터 준비 ── */
  function r8Setup(j) {
    R8.data = j; R8.meta = j.meta || {}; R8.fail = 0;
    var S = {};
    Object.keys(j.series || {}).forEach(function (k) {
      var arr = j.series[k] || [], t = [], v = [];
      for (var i = 0; i < arr.length; i++) { t.push(arr[i][0]); v.push(arr[i][1]); }
      S[k] = { t: t, v: v };
    });
    R8.S = S;
  }
  function r8RangeCut(st, lastDay) {
    if (st.range === '3m') return lastDay - 92;
    if (st.range === '1y') return lastDay - 366;
    if (st.range === '5y') return lastDay - 365 * 5 - 2;
    return -Infinity;
  }
  function r8NiceAxis(lo, hi) {
    if (!isFinite(lo) || !isFinite(hi)) { lo = 0; hi = 1; }
    if (hi - lo < 1e-9) { var e = Math.abs(hi) * 0.02 || 1; lo -= e; hi += e; }
    var pd = (hi - lo) * 0.06;
    lo -= pd; hi += pd;
    var raw = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), norm = raw / mag;
    var step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
    var mn = Math.floor(lo / step) * step, mx = Math.ceil(hi / step) * step;
    var ticks = [], v = mn;
    while (v <= mx + step * 1e-6) { ticks.push(Math.round(v * 1e7) / 1e7); v += step; }
    return { min: mn, max: mx, step: step, ticks: ticks };
  }
  function r8LiveVal(cid, key, V) {
    if (!V || !V.live) return null;
    if (cid === 'us10y' && key === 'us10y') return V.us10y;
    if (cid === 'dxy' && key === 'dxy') return V.dxy;
    if (cid === 'frde' && key === 'frde') return V.frde;
    if (cid === 'jpy' && key === 'jpy') return V.jpy;
    if (cid === 'krw' && key === 'krw') return V.krw;
    if (cid === 'vix' && key === 'vix') return V.vix;
    if (cid === 'jpkr' && key === 'jp30') return V.jp30;
    if (cid === 'jpkr' && key === 'jpkr') return V.jpkrBp;
    return null;
  }
  function r8Series(cid, def, V) {
    var src = (R8.S && R8.S[def.key]) || { t: [], v: [] };
    var t = src.t.slice(), v = src.v.slice();
    var lv = r8LiveVal(cid, def.key, V);
    if (lv != null && isFinite(lv)) {
      var ld = Math.floor(Date.now() / 86400000);
      if (t.length && ld <= t[t.length - 1]) v[v.length - 1] = lv;
      else { t.push(ld); v.push(lv); }
    }
    return { t: t, v: v };
  }

  /* ── SVG 차트 ── */
  function r8Svg(cid, st, V) {
    var cfg = R8_CFG[cid], defs = R8_SER[cid];
    var box = document.getElementById('r8chart-' + cid);
    var W = box ? Math.round(box.clientWidth || 0) : 0; if (!W) W = 330;
    var H = cfg.h || 202, dual = !!cfg.dual;
    var padL = cfg.padL || 36, padR = dual ? (cfg.padR || 40) : (cfg.padR || 12);
    var T = 10, B = 22, pL = padL, pR = W - padR, pT = T, pB = H - B, pW = Math.max(60, pR - pL), pH = pB - pT;
    var data = defs.map(function (def) { return { def: def, s: r8Series(cid, def, V) }; });
    var lastDay = 0;
    data.forEach(function (o) { var s = o.s; if (s.t.length) lastDay = Math.max(lastDay, s.t[s.t.length - 1]); });
    if (!lastDay) return '';
    var cut = r8RangeCut(st, lastDay);
    var vis = data.map(function (o) {
      var t = [], v = [];
      for (var j = 0; j < o.s.t.length; j++) if (o.s.t[j] >= cut) { t.push(o.s.t[j]); v.push(o.s.v[j]); }
      return { def: o.def, t: t, v: v };
    });
    var minDay = Infinity, maxDay = -Infinity;
    vis.forEach(function (o) { if (o.t.length) { minDay = Math.min(minDay, o.t[0]); maxDay = Math.max(maxDay, o.t[o.t.length - 1]); } });
    if (!isFinite(minDay)) return '';
    var span = Math.max(1, maxDay - minDay);
    var lmin = Infinity, lmax = -Infinity, rmin = Infinity, rmax = -Infinity;
    vis.forEach(function (o) {
      var a = Infinity, b = -Infinity;
      for (var j = 0; j < o.v.length; j++) { if (o.v[j] < a) a = o.v[j]; if (o.v[j] > b) b = o.v[j]; }
      if (!isFinite(a)) return;
      if (o.def.axis === 'r') { if (a < rmin) rmin = a; if (b > rmax) rmax = b; }
      else { if (a < lmin) lmin = a; if (b > lmax) lmax = b; }
    });
    var yl = r8NiceAxis(lmin, lmax);
    var yr = dual ? r8NiceAxis(rmin, rmax) : null;
    function yL(v) { return pT + (yl.max - v) / (yl.max - yl.min) * pH; }
    function yR(v) { return pT + (yr.max - v) / (yr.max - yr.min) * pH; }
    function yOf(def, v) { return def.axis === 'r' ? yR(v) : yL(v); }
    function xOf(day) { return pL + (day - minDay) / span * pW; }
    var clipId = 'r8clip-' + cid;
    var s = '<svg class="m7-svg r8-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(cid) + ' 장기 구간 추이 그래프">';
    s += '<defs><clipPath id="' + clipId + '"><rect x="' + pL + '" y="' + pT + '" width="' + pW + '" height="' + pH + '"/></clipPath></defs>';

    /* 1) 구간 배경 밴드 (왼쪽 축 기준) */
    var bands = cfg.bands || [], bl = [], lbl = [], k;
    bands.forEach(function (b) {
      var lo = b.lo == null ? yl.min : Math.max(b.lo, yl.min);
      var hi = b.hi == null ? yl.max : Math.min(b.hi, yl.max);
      if (hi <= lo) return;
      var y1 = yL(hi), y2 = yL(lo);
      if (y2 - y1 < 0.4) return;
      s += '<rect x="' + pL + '" y="' + y1.toFixed(1) + '" width="' + pW + '" height="' + (y2 - y1).toFixed(1) + '" fill="' + (M7_BG[b.cls] || '#F5F2EA') + '"/>';
      bl.push({ y: (y1 + y2) / 2, h: y2 - y1, b: b });
    });
    bands.forEach(function (b) {
      if (b.lo == null || b.hi == null) return;
      if (b.lo <= yl.min || b.lo >= yl.max) return;
      var yy = yL(b.lo);
      s += '<line x1="' + pL + '" y1="' + yy.toFixed(1) + '" x2="' + pR + '" y2="' + yy.toFixed(1) + '" stroke="#B5AC9A" stroke-width="1" stroke-dasharray="3 3" opacity=".7"/>';
    });
    bl.forEach(function (o) {
      if (o.h < 9) return;
      var tx = o.b.sname || o.b.name;
      var fs = o.h >= 15 ? (tx.length >= 5 ? 9.5 : 10.5) : 8.5;
      lbl.push(m7Pill(pR - 6, Math.max(pT + 10, Math.min(pB - 4, o.y + 3.5)), tx, 'end', fs, M7_TX[o.b.cls] || '#6B655B'));
    });

    /* 2) 0 기준선 (상관 r = 0 무상관) */
    if (cfg.zero && yl.min < 0 && yl.max > 0) {
      var y0 = yL(0);
      s += '<line x1="' + pL + '" y1="' + y0.toFixed(1) + '" x2="' + pR + '" y2="' + y0.toFixed(1) + '" stroke="#1B365D" stroke-width="1.4" opacity=".55"/>';
    }

    /* 3) 기준선 (킬 스위치) */
    (cfg.refs || []).forEach(function (r) {
      var dom = r.axis === 'r' ? yr : yl; if (!dom) return;
      if (r.v < dom.min || r.v > dom.max) return;
      var yy = r.axis === 'r' ? yR(r.v) : yL(r.v);
      s += '<line x1="' + pL + '" y1="' + yy.toFixed(1) + '" x2="' + pR + '" y2="' + yy.toFixed(1) + '" stroke="' + r.color + '" stroke-width="1.3" stroke-dasharray="5 3" opacity=".8"/>';
      var ly = yy - 4.5 < pT + 12 ? yy + 11.5 : yy - 4.5;
      if (r.axis === 'r') lbl.push(m7Pill(pR - 6, ly, r.label, 'end', 9.5, r.color));
      else lbl.push(m7Pill(pL + 6, ly, r.label, 'start', 9.5, r.color));
    });

    /* 4) Y 눈금 */
    yl.ticks.forEach(function (tv) {
      var yy = yL(tv);
      s += '<line x1="' + pL + '" y1="' + yy.toFixed(1) + '" x2="' + pR + '" y2="' + yy.toFixed(1) + '" stroke="#EFEAE0" stroke-width="1" opacity=".7"/>';
      s += '<text x="' + (pL - 5) + '" y="' + (yy + 3.4).toFixed(1) + '" text-anchor="end" font-size="10" font-weight="700" fill="#8C8371">' + esc(cfg.tf(tv)) + '</text>';
    });
    if (dual && yr) {
      yr.ticks.forEach(function (tv) {
        var yy = yR(tv);
        s += '<text x="' + (pR + 5) + '" y="' + (yy + 3.4).toFixed(1) + '" text-anchor="start" font-size="10" font-weight="800" fill="#A66A12">' + esc(cfg.tfr(tv)) + '</text>';
      });
    }

    /* 5) X 눈금 */
    var nt = W < 300 ? 3 : 4;
    for (k = 0; k < nt; k++) {
      var frac = (k + 0.5) / nt, tkDay = Math.round(minDay + span * frac), tx = xOf(tkDay);
      if (tx < pL + 12 || tx > pR - 12) continue;
      s += '<text x="' + tx.toFixed(1) + '" y="' + (pB + 15) + '" text-anchor="middle" font-size="10" font-weight="700" fill="#8C8371">' + esc(m7XLabel(tkDay, span)) + '</text>';
    }

    /* 6) 선 · 면 · 마지막 점 */
    s += '<g clip-path="url(#' + clipId + ')">';
    vis.forEach(function (o, oi) {
      if (o.t.length < 2) return;
      var d = '', pts = [];
      for (var j = 0; j < o.t.length; j++) {
        var px = xOf(o.t[j]), py = yOf(o.def, o.v[j]);
        pts.push([px, py]);
        d += (j ? 'L' : 'M') + px.toFixed(1) + ' ' + py.toFixed(1);
      }
      if (vis.length === 1) {
        s += '<path d="' + d + 'L' + pts[pts.length - 1][0].toFixed(1) + ' ' + pB + 'L' + pts[0][0].toFixed(1) + ' ' + pB + 'Z" fill="' + o.def.color + '" opacity=".08"/>';
      }
      s += '<path d="' + d + '" fill="none" stroke="' + o.def.color + '" stroke-width="' + (oi === 0 ? 2.2 : 1.9) + '" stroke-linejoin="round" stroke-linecap="round"/>';
    });
    var prim = 0, bestN = -1;
    vis.forEach(function (o, oi) { if (o.t.length > bestN) { bestN = o.t.length; prim = oi; } });
    /* 7) 호버 십자선 · 점 */
    if (st.hover >= 0 && vis[prim] && st.hover < vis[prim].t.length) {
      var hd = vis[prim].t[st.hover], hx = xOf(hd);
      s += '<line x1="' + hx.toFixed(1) + '" y1="' + pT + '" x2="' + hx.toFixed(1) + '" y2="' + pB + '" stroke="#1B365D" stroke-width="1" stroke-dasharray="3 3" opacity=".45"/>';
      vis.forEach(function (o) {
        var jj = -1, best = 1e9;
        for (var j = 0; j < o.t.length; j++) { var df = Math.abs(o.t[j] - hd); if (df < best) { best = df; jj = j; } }
        var tol = Math.max(10, Math.min(70, (o.t.length > 1 ? span / Math.max(1, o.t.length - 1) : 1) * 1.8));
        if (jj >= 0 && best <= tol) {
          var px2 = xOf(o.t[jj]), py2 = yOf(o.def, o.v[jj]);
          s += '<circle cx="' + px2.toFixed(1) + '" cy="' + py2.toFixed(1) + '" r="4" fill="' + o.def.color + '" stroke="#FFFFFF" stroke-width="1.6"/>';
        }
      });
    }
    s += '</g>';
    for (k = 0; k < lbl.length; k++) s += lbl[k];
    /* 8) 마지막 점(현재값) 강조 */
    vis.forEach(function (o) {
      if (!o.t.length) return;
      var j = o.t.length - 1, px = xOf(o.t[j]), py = yOf(o.def, o.v[j]);
      s += '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="5.6" fill="' + o.def.color + '" opacity=".2"/>';
      s += '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="3.8" fill="' + o.def.color + '" stroke="#FFFFFF" stroke-width="1.8"/>';
    });
    R8.geo[cid] = { W: W, pL: pL, pR: pR, pT: pT, pB: pB, minDay: minDay, maxDay: maxDay, span: span, vis: vis, prim: prim, dual: dual, yl: yl, yr: yr };
    s += '</svg>';
    return s;
  }

  /* 툴팁(날짜 · 수치 · 구간 상태) */
  function r8TipHtml(cid, st, V) {
    var g = R8.geo[cid]; if (!g || !g.vis || !g.vis.length) return '';
    var po = g.vis[g.prim]; if (!po || !po.t.length) return '';
    var hi = Math.max(0, Math.min(po.t.length - 1, st.hover < 0 ? po.t.length - 1 : st.hover));
    var hd = po.t[hi];
    var h = '<b>' + m7EP(hd) + '</b>';
    var leftVal = null, rightVal = null;
    g.vis.forEach(function (o) {
      var jj = -1, best = 1e9;
      for (var j = 0; j < o.t.length; j++) { var df = Math.abs(o.t[j] - hd); if (df < best) { best = df; jj = j; } }
      if (jj < 0) return;
      var val = r8ValTxt(o.def, o.v[jj]);
      h += '<span class="m7-tip-r"><i style="background:' + o.def.color + '"></i>' + esc(o.def.name) + ' <em>' + val + '</em>' + (o.t[jj] !== hd ? ' <small>(' + m7EP(o.t[jj]).slice(5) + ')</small>' : '') + '</span>';
      if (o.def.axis !== 'r') leftVal = o.v[jj]; else rightVal = o.v[jj];
    });
    if (leftVal != null) {
      var bo = r8BandOn(cid, leftVal);
      if (bo) h += '<span class="m7-tip-b ' + bo.b.cls + '">' + (cid === 'jpkr' ? 'JP 30Y ' : '') + esc(bo.b.name) + '</span>';
    }
    if (cid === 'jpkr' && rightVal != null) {
      h += '<span class="m7-tip-b ' + (rightVal >= 25 ? 'risk' : 'neut') + '">금리차 ' + mjSigned(rightVal, 1) + 'bp · 킬④ +25bp ' + (rightVal >= 25 ? '충족' : '미달') + '</span>';
    }
    return h;
  }

  /* ── 카드 그리기 ── */
  function r8DrawCard(cid) {
    var box = document.getElementById('r8svgbox-' + cid); if (!box) return;
    var st = R8.state[cid] || (R8.state[cid] = { range: 'all', hover: -1 });
    if (!R8.data || !R8.last) { box.innerHTML = '<div class="r8-none">' + (R8.fail ? '장기 이력 데이터를 불러오지 못했어요. 잠시 후 새로고침해 주세요.' : '장기 이력 불러오는 중…') + '</div>'; return; }
    var svg = '';
    try { svg = r8Svg(cid, st, R8.last.V); } catch (e) { svg = ''; }
    box.innerHTML = svg || '<div class="r8-none">표시할 이력이 없어요</div>';
    var tip = document.getElementById('r8tip-' + cid);
    if (tip) {
      if (st.hover >= 0) { tip.innerHTML = r8TipHtml(cid, st, R8.last.V); tip.hidden = false; }
      else tip.hidden = true;
    }
  }
  function r8DrawAll() { MJ_IDX.forEach(function (c) { try { r8DrawCard(c.id); } catch (e) {} }); }
  function r8RedrawAll() {
    if (!R8 || !R8.data) return;
    MJ_IDX.forEach(function (c) { try { r8DrawCard(c.id); } catch (e) {} });
  }
  function r8CardRefresh(id) {
    var cfg = null; for (var i = 0; i < MJ_IDX.length; i++) if (MJ_IDX[i].id === id) cfg = MJ_IDX[i];
    if (!cfg || !R8.last) return;
    var el = document.getElementById('r8-' + id); if (!el) return;
    var wrap = document.createElement('div');
    wrap.innerHTML = r8CardHtml(cfg, R8.last.V, R8.last.lv[id]);
    el.parentNode.replaceChild(wrap.firstChild, el);
    requestAnimationFrame(function () { try { r8DrawCard(id); } catch (e) {} });
  }
  function r8Ensure() {
    if (R8.data || R8.busy) return;
    R8.busy = 1;
    withTimeout(fetch(R8_URL + '?t=' + Date.now(), { cache: 'no-store' }), 12000)
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (j) {
        if (!j || !j.series) throw new Error('bad risk8 data');
        R8.busy = 0; r8Setup(j);
        try { mjFinRender(); } catch (e) {}
      })
      .catch(function () { R8.busy = 0; R8.fail = 1; try { r8DrawAll(); } catch (e) {} });
  }

  /* 기간 버튼 */
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var rb = t.closest('[data-r8range]'); if (!rb) return;
    var card = rb.closest('#mjCards .r8-card'); if (!card) return;
    var cid = card.id.replace(/^r8-/, ''); var st = R8.state[cid]; if (!st) return;
    e.preventDefault();
    st.range = rb.getAttribute('data-r8range'); st.hover = -1;
    r8CardRefresh(cid);
  });

  /* 차트 툴팁 (터치·마우스) + 리사이즈 */
  (function r8Events() {
    var host = $('#mjCards'); if (!host) return;
    var down = null, raf = 0;
    function idxAt(cid, clientX) {
      var g = R8.geo[cid]; if (!g || !g.vis || !g.vis.length) return -1;
      var po = g.vis[g.prim]; if (!po || !po.t.length) return -1;
      var boxEl = document.getElementById('r8chart-' + cid); if (!boxEl) return -1;
      var rect = boxEl.getBoundingClientRect(); if (!rect.width) return -1;
      var x = (clientX - rect.left) / rect.width * g.W;
      var t = po.t, lo = 0, hi = t.length - 1;
      if (x <= g.pL) return 0; if (x >= g.pR) return t.length - 1;
      while (lo < hi) { var mid = (lo + hi) >> 1; var xm = g.pL + (t[mid] - g.minDay) / g.span * (g.pR - g.pL); if (xm < x) lo = mid + 1; else hi = mid; }
      if (lo > 0) { var x0 = g.pL + (t[lo - 1] - g.minDay) / g.span * (g.pR - g.pL), x1 = g.pL + (t[lo] - g.minDay) / g.span * (g.pR - g.pL); if (Math.abs(x0 - x) < Math.abs(x1 - x)) return lo - 1; }
      return lo;
    }
    function setHover(cid, i) {
      var st = R8.state[cid]; if (!st || st.hover === i) return;
      st.hover = i;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(function () { try { r8DrawCard(cid); } catch (e) {} });
    }
    host.addEventListener('pointerdown', function (e) {
      var c = e.target.closest && e.target.closest('.m7-chart'); if (!c) return;
      var cid = c.getAttribute('data-r8card'); if (!cid) return;
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType, card: cid };
      if (e.pointerType === 'mouse') { var i = idxAt(cid, e.clientX); if (i >= 0) setHover(cid, i); }
    });
    host.addEventListener('pointermove', function (e) {
      var c = e.target.closest && e.target.closest('.m7-chart'); if (!c) return;
      var cid = c.getAttribute('data-r8card'); if (!cid) return;
      if (e.pointerType !== 'mouse' || e.buttons) return;
      var i = idxAt(cid, e.clientX);
      if (i >= 0) setHover(cid, i);
    });
    host.addEventListener('pointerup', function (e) {
      if (!down || down.id !== e.pointerId) return;
      var moved = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y);
      var tap = down.type !== 'mouse' && moved < 12, cid = down.card; down = null;
      if (tap) { var i = idxAt(cid, e.clientX); var st = R8.state[cid]; if (i >= 0) setHover(cid, (st && st.hover === i) ? -1 : i); }
    });
    host.addEventListener('pointercancel', function () { down = null; });
    host.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') { MJ_IDX.forEach(function (c) { var st = R8.state[c.id]; if (st && st.hover >= 0) setHover(c.id, -1); }); } });
    if (typeof ResizeObserver !== 'undefined') {
      var lastW = 0;
      R8.ro = new ResizeObserver(function () {
        var w = Math.round(host.clientWidth || 0);
        if (!w || w === lastW) return; lastW = w;
        r8RedrawAll();
      });
      R8.ro.observe(host);
    }
  })();

  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var b = t.closest('#mjTabs [data-mjtab]');
    if (b) { e.preventDefault(); mjTab(b.getAttribute('data-mjtab')); return; }
  });
  /* 주요지수 화면에 머무는 동안 1분마다 금융시장 실시간 값을 다시 받아 온다 */
  setInterval(function () { if (currentView === 'major' && Date.now() - MJ.at > 60000) mjFinFetch(); }, 60000);
  mjFinRender();


})();
