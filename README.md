# 📊 주요지수 그래프

부동산 시장 지수 5종과 금융자산 **7대 매크로 구간 그래프**·위험·주의 감시 지수 8종을 그래프와 쉬운 설명으로 모은 공개 페이지입니다.
→ **https://jongringer.github.io/graph/**

첫 화면은 **💰 금융자산** 탭(기본 활성)이고, **🏠 부동산** 탭은 오른쪽 탭을 누르면 열립니다.

## 구성

| 탭 | 그래프 | 데이터 |
|---|---|---|
| 💰 금융자산 | 🛡️ 킬 스위치 4종 · 매수 전환 그린라이트 3종 | 내장 스냅샷(`MJ_SNAP`) + CNBC 공개 시세 실시간(실패 시 공개 Yahoo 폴백) |
| 💰 금융자산 | **① 미국 하이일드 스프레드 (HY OAS)** — 안심 <3.5% · 주의 3.5~5.0% · 위험 5.0~7.0% · 발작 ≥7.0%, 2020·2022·2008 피크 앵커 | `data/macro_7.json` (FRED `BAMLH0A0HYM2`) |
| 💰 금융자산 | **② 미국 10년 실질금리(DFII10) · 기대인플레(BEI, T10YIE)** — 완화 <1.0 · 중립 1.0~2.0 · 긴축 압박 2.0~2.5 · 고금리 경색 ≥2.5, BEI 2.0% 목표선 | `data/macro_7.json` (FRED `DFII10`, `T10YIE`) |
| 💰 금융자산 | **③ 미국 장단기 금리차 (T10Y2Y · T10Y3M)** — 깊은 역전 <−0.5 · 역전 −0.5~0 · 정상 0~+1.5 · 급가팔라짐·침체경계 ≥+1.5(역전 해소 후 +0.5↑) | `data/macro_7.json` (FRED `T10Y2Y`, `T10Y3M`) |
| 💰 금융자산 | **④ 구리/금 비율(×1000) · 브렌트유** — 침체·안전자산 선호 <1.6 · 균형 1.6~2.1 · 실물 확장·위험선호 ≥2.1, 브렌트 $90 인플레 경보선 | `data/macro_7.json` (Yahoo `HG=F`÷`GC=F`, FRED `DCOILBRENTEU` + Yahoo `BZ=F`) |
| 💰 금융자산 | **⑤ 연준 순유동성 (WALCL−WTREGEN−RRPONTSYD, $조) vs S&P 500 / 나스닥** — 13주 확장·횡보·수축 경보, 13주 추세 배경 음영 | `data/macro_7.json` (FRED `WALCL`, `WTREGEN`, `RRPONTSYD` + Yahoo `^GSPC`, `^IXIC`) |
| 💰 금융자산 | **⑥ 미국 부동산: 케이스-실러 20도시 YoY vs 30년 모기지** — 하락 <0% · 둔화 0~5% · 적정 5~10% · 과열 ≥10% / 모기지 완화 <5.5% · 압박 6~7% · 동결 ≥7% | `data/macro_7.json` (FRED `CSUSHPINSA`, `MORTGAGE30US`) |
| 💰 금융자산 | **⑦ 가상화폐 심리: 공포·탐욕(0~100) vs BTC 도미넌스(%)** — 극단 공포 0~24 · 공포 25~44 · 중립 45~55 · 탐욕 56~74 · 극단 탐욕 75~100, 도미넌스 55% 문턱 | `data/macro_7.json` (Alternative.me F&G, CoinMarketCap BTC 도미넌스) |
| 💰 금융자산 | 위험·주의 감시 지수 8종 (미국채 10Y, DXY, FR vs DE 10Y, USD/JPY, USD/KRW, JP vs KR 30Y, DXY vs BTC 60일 상관, VIX) | 내장 스냅샷(`MJ_SNAP`) + CNBC 공개 시세 실시간(실패 시 공개 Yahoo 폴백) |
| 🏠 부동산 ① | 서울 아파트 매매수급지수 (R-ONE × KB 매수우위, 좌우 이중축 · 핀치 줌) | `data/rone_supply_index.json`, `data/kb_buy_index.json` |
| 🏠 부동산 ② | 서울 주간 전세가격지수 변동률 × 전세 매물 건수 (좌우 이중축) | `data/seoul_jeonse_weekly.json`, `data/seoul_listings_history.json` |
| 🏠 부동산 ③ | 수도권 아파트 경매 진행건수 · 기준금리 · 예상대출금리 (경매건수 월평균) | `data/auction_data.json` |
| 🏠 부동산 ④ | 서울 일별 매매 · 전세 · 월세 매물 건수 | `data/seoul_listings_daily.json`, `data/seoul_listings_history.json` |
| 🏠 부동산 ⑤ | 주간 아파트 매매·전세가격 변동률 지도(서울·수도권·세종 · 매매/전세 전환 · 연도/주차/연간변동률) + 2006~현재 서울·수도권·대출금리 추이(매매) / 2024~현재 서울 전세가격지수(전세 기본 · 가격지수 ↔ 변동률 %) | `data/weekly-apt.json`, `data/weekly-jeonse.json` (공개 `jongringer/auction` 우선) |

## 7대 매크로 데이터 갱신

```bash
python3 scripts/fetch_macro.py          # FRED · Yahoo · Alternative.me · CoinMarketCap → data/macro_7.json
```

- 모든 값은 공개 실측 데이터입니다(추정·가상 값 없음). 각 카드에 **기준일**을 표시합니다.
- **HY OAS(`BAMLH0A0HYM2`)는 2026-04부터 FRED가 최근 3년만 제공**합니다. 그래서 스크립트는 기존 `data/macro_7.json` 에 저장된 이전 이력을 합쳐(병합) 장기 구간(2011~)을 유지합니다. 최초 시딩은 2011~2026-02 FRED 스냅샷 아카이브 + 현재 FRED(2024~) 실측값을 이어 붙였습니다.
- 단위: `WALCL`(백만$)÷1e6 − `WTREGEN`(백만$)÷1e6 − `RRPONTSYD`(십억$)÷1e3 = 순유동성($조, 매주 수요일).
- 브렌트유는 FRED 현물(`DCOILBRENTEU`) 우선 + Yahoo `BZ=F` 최신일 연장. BTC 도미넌스는 CoinMarketCap 글로벌 지표 이력(2018-02~)입니다.
- 부동산 시계열은 공개 저장소 `jongringer/auction` 의 `data/` 를 우선 읽고(같은 github.io · 하루 여러 번 갱신), 막히면 이 저장소의 `data/` 사본을 씁니다. `rone_supply_index.json` 은 이 페이지 전용 `weeks` 스키마 사본입니다.
- 금융자산 실시간 8종은 열자마자 스냅샷으로 표시되고, 뒤에서 CNBC 공개 시세 API 로 갱신됩니다. 실패하면 조용히 스냅샷(기준 시각 표시)을 유지합니다.
- 사설 API · 로그인 · 개인 정보 없음. 공개 집계(한국부동산원 R-ONE · KB부동산 데이터허브 · AUCT · 아실)와 공개 시세만 사용합니다.

## 관련 공개 페이지

- 어셋모니터: https://jongringer.github.io/asset-monitor/
- 아파트 경매 통계: https://jongringer.github.io/auction/
