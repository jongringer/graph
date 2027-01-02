# 📊 주요지수 그래프

부동산 시장 지수 5종과 금융자산 위험·주의 감시 지수 8종을 그래프와 쉬운 설명으로 모은 공개 페이지입니다.
→ **https://jongringer.github.io/graph/**

## 구성

| 탭 | 그래프 | 데이터 |
|---|---|---|
| 🏠 부동산 ① | 서울 아파트 매매수급지수 (R-ONE × KB 매수우위, 좌우 이중축 · 핀치 줌) | `data/rone_supply_index.json`, `data/kb_buy_index.json` |
| 🏠 부동산 ② | 서울 주간 전세가격지수 변동률 × 전세 매물 건수 (좌우 이중축) | `data/seoul_jeonse_weekly.json`, `data/seoul_listings_history.json` |
| 🏠 부동산 ③ | 수도권 아파트 경매 진행건수 · 기준금리 · 예상대출금리 (경매건수 월평균) | `data/auction_data.json` |
| 🏠 부동산 ④ | 서울 일별 매매 · 전세 · 월세 매물 건수 | `data/seoul_listings_daily.json`, `data/seoul_listings_history.json` |
| 🏠 부동산 ⑤ | 주간 아파트 매매·전세가격 변동률 지도(서울·수도권·세종 · 매매/전세 전환 · 연도/주차/연간변동률) + 2006~현재 서울·수도권·대출금리 추이(매매) / 2024~현재 서울 전세가격지수(전세 기본 · 가격지수 ↔ 변동률 %) | `data/weekly-apt.json`, `data/weekly-jeonse.json` (공개 `jongringer/auction` 우선) |
| 💰 금융자산 | 킬 스위치 4종 · 매수 전환 그린라이트 3종 · 위험·주의 감시 지수 8종 (미국채 10Y, DXY, FR vs DE 10Y, USD/JPY, USD/KRW, JP vs KR 30Y, DXY vs BTC 60일 상관, VIX) | 내장 스냅샷(`MJ_SNAP`) + CNBC 공개 시세 실시간(실패 시 공개 Yahoo 폴백) |

- 부동산 시계열은 공개 저장소 `jongringer/auction` 의 `data/` 를 우선 읽고(같은 github.io · 하루 여러 번 갱신), 막히면 이 저장소의 `data/` 사본을 씁니다. `rone_supply_index.json` 은 이 페이지 전용 `weeks` 스키마 사본입니다.
- 금융자산 값은 열자마자 스냅샷으로 표시되고, 뒤에서 CNBC 공개 시세 API 로 갱신됩니다. 실패하면 조용히 스냅샷(기준 시각 표시)을 유지합니다.
- 사설 API · 로그인 · 개인 정보 없음. 공개 집계(한국부동산원 R-ONE · KB부동산 데이터허브 · AUCT · 아실)와 공개 시세만 사용합니다.

## 관련 공개 페이지

- 어셋모니터: https://jongringer.github.io/asset-monitor/
- 아파트 경매 통계: https://jongringer.github.io/auction/
