/* ------------------------------------------------------------------
 * 침수 위험 데이터 소스
 *  - live    : 기존 FastAPI 엔진(api.py)의 POST /predict 를 그대로 호출 (백엔드 수정 없음)
 *  - snapshot: 서버가 꺼져 있을 때, 같은 엔진에서 미리 저장해 둔 결과(js/data/snapshot.js)
 *
 * 현재 모델은 학습 데이터의 강우량이 4개 값(83.5~97.1mm)뿐이라 강우량 입력에 거의 반응하지 않는다.
 * 그래서 모델 출력을 '지형 침수 취약도'로 쓰고, 훈련 시나리오의 강우량은 CONFIG.RAIN 규칙으로 결합한다.
 * ------------------------------------------------------------------ */
window.Predictor = (function () {
  const C = window.CONFIG;
  let mode = 'snapshot';
  let base = null;

  async function fetchLive(timeoutMs) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(C.API_BASE + '/predict', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
        body: JSON.stringify({ rainfall: 100, threshold: 0.3, ...C.BBOX, max_cells: C.MAX_CELLS }),
      });
      const j = await r.json();
      if (j.status !== 'success') throw new Error('예측 실패');
      return j.results.map(c => [c.lat, c.lng, c.proba]);
    } finally { clearTimeout(t); }
  }

  function setBase(cells) {
    const ps = cells.map(c => c[2]).sort((a, b) => a - b);
    const q = t => ps[Math.min(ps.length - 1, Math.floor(ps.length * t))];
    base = { cells, lo: q(0.01), hi: q(0.999) };
  }

  async function checkLive() {
    if (C.FORCE_DEMO) return false;
    try { setBase(await fetchLive(15000)); return true; } catch (e) { return false; }
  }

  async function init() {
    const ok = await checkLive();
    if (!ok) setBase(window.AI_SNAPSHOT.cells);
    mode = ok ? 'live' : 'snapshot';
    return mode;
  }

  // 반환: results(위험도 30% 이상 격자 — 지도·시설 분석용), total_count(위험도 50% 이상 격자 수 → 면적)
  async function predict(rainfall) {
    if (!base) await init();
    const K = C.RAIN, r = Math.max(0, Math.min(1, (rainfall - 80) / 70));
    const c = K.C0 - K.CR * Math.pow(r, K.POW);
    const results = [];
    let total = 0;
    for (const [lat, lng, proba] of base.cells) {
      const s = Math.max(0, Math.min(1, (proba - base.lo) / (base.hi - base.lo)));
      const p = 1 / (1 + Math.exp(-(s - c) * K.K));
      if (p >= C.IMPACT_PROBA) total++;
      if (p >= 0.3) results.push({ lat, lng, proba: p });
    }
    return { results, total_count: total, cellM: C.LIVE_CELL_M };
  }

  return {
    init, predict, checkLive,
    get mode() { return mode; },
    setMode(m) { mode = m; if (m === 'snapshot') setBase(window.AI_SNAPSHOT.cells); },
  };
})();
