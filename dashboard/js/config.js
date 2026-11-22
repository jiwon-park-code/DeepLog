/* 대시보드 설정 — 필요하면 여기만 고치면 됩니다. */
(function () {
  const q = new URLSearchParams(location.search);
  window.CONFIG = {
    // 기존 FastAPI 예측 서버 (flood-sys/api.py). ?api=http://... 로 바꿀 수 있음
    API_BASE: q.get('api') || 'http://127.0.0.1:3000',
    // ?mode=demo 면 서버 연결 없이 저장된 AI 예측 결과(snapshot.js)로 시작
    FORCE_DEMO: q.get('mode') === 'demo',

    // 수지구 전체 범위 — 판정은 화면 위치와 상관없이 구 전체 기준으로 한다
    BBOX: { min_lat: 37.27, max_lat: 37.38, min_lng: 127.00, max_lng: 127.16 },
    MAP_CENTER: [37.3195, 127.0905],
    MAP_ZOOM: 14,
    MAX_CELLS: 40000,

    LIVE_CELL_M: 10,      // 실제 엔진 격자 크기(m)
    IMPACT_RADIUS_M: 150, // 시설 반경 몇 m 안의 위험 격자를 볼지
    IMPACT_PROBA: 0.5,    // 이 확률 이상이면 '영향'
    HIGH_PROBA: 0.8,      // 이 확률 이상이면 '고위험'

    // 비상 3단계 '대규모 피해 예상' 판단 기준 (조례에 수치가 없어 시연용으로 정한 값)
    E3: { high: 8, area: 1.5 },  // 고위험 취약시설 수, 예상 침수 위험면적(km²)

    // 강우 시나리오 보정 (실시간 엔진용)
    // 현재 모델은 학습 데이터의 강우량이 4개 값(83.5~97.1mm)뿐이라 강우량 입력에 거의 반응하지 않는다.
    // 그래서 모델 출력을 '지형 침수 취약도'로 쓰고, 강우량은 아래 규칙으로 결합한다.
    //   취약도 s = 모델 확률을 0~1로 정규화
    //   위험도   = 1 / (1 + exp(-(s - c) * K)),  c = C0 - CR * ((강우량-80)/70)^POW
    RAIN: { C0: 0.95, CR: 0.45, POW: 1.6, K: 8 },
  };
})();
