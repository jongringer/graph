# 📊 주요지수 그래프

부동산 시장 지수 5종과 금융시장 **7대 매크로 구간 그래프**·위험·주의 감시 지수 8종을 그래프와 쉬운 설명으로 모은 공개 페이지입니다.
→ **https://jongringer.github.io/graph/**

첫 화면은 **💰 금융시장** 탭(기본 활성)이고, **🏠 부동산** 탭은 오른쪽 탭을 누르면 열립니다.

## 구성

| 탭 | 그래프 | 데이터 |
|---|---|---|
| 💰 금융시장 | 🛡️ 킬 스위치 4종 · 매수 전환 그린라이트 3종 | 내장 스냅샷(`MJ_SNAP`) + CNBC 공개 시세 실시간(실패 시 공개 Yahoo 폴백) |
| 💰 금융시장 | **① 미국 하이일드 스프레드 (HY OAS)** — 안심 <3.5% · 주의 3.5~5.0% · 위험 5.0~7.0% · 발작 ≥7.0%, 2020·2022·2008 피크 앵커 | `data/macro_7.json` (FRED `BAMLH0A0HYM2`) |
| 💰 금융시장 | **② 미국 10년 실질금리(DFII10) · 기대인플레(BEI, T10YIE)** — 완화 <1.0 · 중립 1.0~2.0 · 긴축 압박 2.0~2.5 · 고금리 경색 ≥2.5, BEI 2.0% 목표선 | `data/macro_7.json` (FRED `DFII10`, `T10YIE`) |
| 💰 금융시장 | **③ 미국 장단기 금리차 (T10Y2Y · T10Y3M)** — 깊은 역전 <−0.5 · 역전 −0.5~0 · 정상 0~+1.5 · 급가팔라짐·침체경계 ≥+1.5(역전 해소 후 +0.5↑) | `data/macro_7.json` (FRED `T10Y2Y`, `T10Y3M`) |
| 💰 금융시장 | **④ 구리/금 비율(×1000) · 브렌트유** — 침체·안전자산 선호 <1.6 · 균형 1.6~2.1 · 실물 확장·위험선호 ≥2.1, 브렌트 $90 인플레 경보선 | `data/macro_7.json` (Yahoo `HG=F`÷`GC=F`, FRED `DCOILBRENTEU` + Yahoo `BZ=F`) |
| 💰 금융시장 | **⑤ 연준 순유동성 (WALCL−WTREGEN−RRPONTSYD, $조) vs S&P 500 / 나스닥** — 13주 확장·횡보·수축 경보, 13주 추세 배경 음영 | `data/macro_7.json` (FRED `WALCL`, `WTREGEN`, `RRPONTSYD` + Yahoo `^GSPC`, `^IXIC`) |
| 💰 금융시장 | **⑥ 미국 부동산: 케이스-실러 20도시 YoY vs 30년 모기지** — 하락 <0% · 둔화 0~5% · 적정 5~10% · 과열 ≥10% / 모기지 완화 <5.5% · 압박 6~7% · 동결 ≥7% | `data/macro_7.json` (FRED `CSUSHPINSA`, `MORTGAGE30US`) |
| 💰 금융시장 | **⑦ 가상화폐 심리: 공포·탐욕(0~100) vs BTC 도미넌스(%)** — 극단 공포 0~24 · 공포 25~44 · 중립 45~55 · 탐욕 56~74 · 극단 탐욕 75~100, 도미넌스 55% 문턱 | `data/macro_7.json` (Alternative.me F&G, CoinMarketCap BTC 도미넌스) |
| 💰 금융시장 | 위험·주의 감시 지수 8종 (미국채 10Y, DXY, FR vs DE 10Y, USD/JPY, USD/KRW, JP vs KR 30Y, DXY vs BTC 60일 상관, VIX) — **장기 구간 밴드 차트**(기간 전체(기본)/5년/1년/3개월 · 경계·위험·킬 스위치·발작 배경 밴드 · 기준선 · 눈금 · 툴팁) | `data/risk_8_hist.json` (장기 이력) + 내장 스냅샷(`MJ_SNAP`) + CNBC 공개 시세 실시간(실패 시 공개 Yahoo 폴백) |
| 🏠 부동산 ① | 서울 아파트 매매수급지수 (R-ONE × KB 매수우위, 좌우 이중축 · 핀치 줌) | `data/rone_supply_index.json`, `data/kb_buy_index.json` |
| 🏠 부동산 ② | 서울 주간 전세가격지수 변동률 × 전세 매물 건수 (좌우 이중축) | `data/seoul_jeonse_weekly.json`, `data/seoul_listings_history.json` |
| 🏠 부동산 ③ | 수도권 아파트 경매 진행건수 · 기준금리 · 예상대출금리 (경매건수 월평균) | `data/auction_data.json` |
| 🏠 부동산 ④ | 서울 일별 매매 · 전세 · 월세 매물 건수 | `data/seoul_listings_daily.json`, `data/seoul_listings_history.json` |
| 🏠 부동산 ⑤ | 주간 아파트 매매·전세가격 변동률 지도(서울·수도권·세종 · 매매/전세 전환 · 연도/주차/연간변동률) + 2006~현재 서울·수도권·대출금리 추이(매매) / 2024~현재 서울 전세가격지수(전세 기본 · 가격지수 ↔ 변동률 %) | `data/weekly-apt.json`, `data/weekly-jeonse.json` (공개 `jongringer/auction` 우선) |

## 7대 매크로 데이터 갱신

```bash
python3 scripts/fetch_macro.py          # FRED · Yahoo · Alternative.me · CoinMarketCap → data/macro_7.json
```

- 7대 매크로 카드의 기본 기간은 **가상화폐 심리 = 1년**, **미국 부동산 = 5년**, 나머지 5개 = **전체**입니다. 카드마다 `[전체] [5년] [1년]` 로 전환합니다.
- 카드 순서는 상태 배지 심각도(**발작 → 위험/경색/침체경계 → 주의/압박 → 균형/중립 → 안심/안정/확장**) 우선, 같은 등급 안에서는 중요도(`HY OAS` > `10Y 실질금리` > `장단기 금리차` > `연준 순유동성` > `구리/금·브렌트` > `미국 부동산` > `가상화폐 심리`) 순으로 자동 정렬됩니다.
- 모든 값은 공개 실측 데이터입니다(추정·가상 값 없음). 각 카드에 **기준일**을 표시합니다.
- **HY OAS(`BAMLH0A0HYM2`)는 2026-04부터 FRED가 최근 3년만 제공**합니다. 그래서 스크립트는 기존 `data/macro_7.json` 에 저장된 이전 이력을 합쳐(병합) 장기 구간(2011~)을 유지합니다. 최초 시딩은 2011~2026-02 FRED 스냅샷 아카이브 + 현재 FRED(2024~) 실측값을 이어 붙였습니다.
- 단위: `WALCL`(백만$)÷1e6 − `WTREGEN`(백만$)÷1e6 − `RRPONTSYD`(십억$)÷1e3 = 순유동성($조, 매주 수요일).
- 브렌트유는 FRED 현물(`DCOILBRENTEU`) 우선 + Yahoo `BZ=F` 최신일 연장. BTC 도미넌스는 CoinMarketCap 글로벌 지표 이력(2018-02~)입니다.
- 부동산 시계열은 공개 저장소 `jongringer/auction` 의 `data/` 를 우선 읽고(같은 github.io · 하루 여러 번 갱신), 막히면 이 저장소의 `data/` 사본을 씁니다. `rone_supply_index.json` 은 이 페이지 전용 `weeks` 스키마 사본입니다.
- 금융시장 실시간 8종은 열자마자 스냅샷으로 표시되고, 뒤에서 CNBC 공개 시세 API 로 갱신됩니다. 실패하면 조용히 스냅샷(기준 시각 표시)을 유지합니다.
- 사설 API · 로그인 · 개인 정보 없음. 공개 집계(한국부동산원 R-ONE · KB부동산 데이터허브 · AUCT · 아실)와 공개 시세만 사용합니다.

## 위험·주의 감시 지수 8종 장기 이력 갱신

```bash
python3 scripts/fetch_risk8.py          # 미 재무부 · ECB · Investing.com · Yahoo Finance → data/risk_8_hist.json
```

| # | 카드 | 장기 이력 원천 (실측) | 구간 |
|---|---|---|---|
| ① | 미국채 10년물 (`us10y`) | FRED `DGS10` 우선 → 막히면 **U.S. Treasury** 일별 국채수익률(10 Yr, `DGS10`의 원천) · + CNBC 최신 | 1990-01~ (일별 9,255개) |
| ② | 달러 지수 (`dxy`) | Yahoo `DX-Y.NYB` 일별 종가 | 2002-01~ (25y) |
| ③ | FR vs DE 10Y (`frde`, bp) | **ECB Data Portal IRS** 월간 장기금리(FR−DE) + **Investing.com** `FR10YT`·`DE10YT` 일별 + CNBC 최신 | 1990-01~ (월간 1990~2008-01 + 일별 2008-02~) |
| ④ | 달러/엔 (`jpy`) | Yahoo `JPY=X` 일별 종가 | 2002-01~ (25y) |
| ⑤ | 원/달러 (`krw`) | Yahoo `KRW=X` 일별 종가 | 2003-12~ (25y) |
| ⑥ | JP vs KR 30Y (`jpkr`/`jp30`/`kr30`, bp·%) | **Investing.com** `JP30YT`(pair 23904) · `KR30YT`(pair 1052525) 공통 거래일 일별 종가 | 2012-09~ (한국 30년물 발행 이후 · 14년) |
| ⑦ | DXY vs BTC 60일 롤링 상관 (`corr`, r) | Yahoo `DX-Y.NYB` · `BTC-USD` 일간 로그수익률의 60일 피어슨 상관계수 | 2014-12~ (12년) |
| ⑧ | S&P 500 VIX (`vix`) | Yahoo `^VIX` 일별 종가 | 2002-01~ (25y) |

- 모든 값은 공개 실측 데이터입니다(추정·가상 값 없음). 시리즈는 `[[1970-01-01 이후 일수, 값], ...]` 형식이며 최근 2년은 일별 전부, 그 이전 일별 구간은 5일 간격 + 극값 보존(월간 구간은 전부 보존)입니다.
- FRED(`fred.stlouisfed.org`)가 막힌 실행 환경에서는 ①의 `DGS10` 대신 미 재무부 공식 일별 국채수익률 CSV(같은 원천 데이터)로 받습니다. 실제 사용한 원천은 `data/risk_8_hist.json` 의 `source` 에 기록됩니다.
- 수집이 실패한 시리즈는 기존 `data/risk_8_hist.json` 저장분을 유지하고(병합·폴백), 앞구간은 기존 이력으로 연장합니다.
- 실시간 값(CNBC/Yahoo)은 열자마자 카드 배지·마지막 점에 반영되고, 장기 히스토리는 그대로 유지됩니다.
- 8종 카드 순서는 상태 배지 심각도(**발작/킬 발동 → 위험 → 주의/경계 → 안정**) 우선, 같은 등급 안에서는 중요도(`US10Y` > `DXY` > `FR−DE 10Y` > `USD/JPY` > `JP−KR 30Y` > `USD/KRW` > `DXY vs BTC` > `VIX`) 순으로 자동 정렬되며, 실시간 시세가 갱신될 때마다 최신 상태로 다시 정렬됩니다.

## 관련 공개 페이지

- 어셋모니터: https://jongringer.github.io/asset-monitor/
- 아파트 경매 통계: https://jongringer.github.io/auction/
