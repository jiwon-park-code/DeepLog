/* ------------------------------------------------------------------
 * 룰엔진 — 기상특보 + AI 예측 결과 → 조례 기준 운영단계 '판정(안)'
 * 판정은 제안일 뿐이고, 확정은 담당관이 버튼으로 한다. (결정은 사람, 근거는 시스템)
 * ------------------------------------------------------------------ */
window.Engine = (function () {
  const C = window.CONFIG, O = window.ORDINANCE;

  const ALERTS = {
    none:     { name: '특보 없음',      level: 0 },
    pre:      { name: '호우 예비특보',  level: 1 },
    advisory: { name: '호우주의보',     level: 2 },
    warning:  { name: '호우경보',       level: 3 },
  };

  function distM(aLat, aLng, bLat, bLng) {
    const kx = Math.cos(aLat * Math.PI / 180) * 111320;
    const dx = (aLng - bLng) * kx, dy = (aLat - bLat) * 110540;
    return Math.sqrt(dx * dx + dy * dy);
  }

  // 시설 반경 내 위험 격자들의 상위 10% 값(90번째 백분위) — 격자 한 칸의 튀는 값에 덜 흔들리게
  function facilityImpact(cells) {
    return window.FACILITIES.map(f => {
      const ps = [];
      for (const c of cells) {
        if (Math.abs(c.lat - f.lat) > 0.002 || Math.abs(c.lng - f.lng) > 0.0025) continue;
        if (distM(f.lat, f.lng, c.lat, c.lng) <= C.IMPACT_RADIUS_M) ps.push(c.proba);
      }
      ps.sort((a, b) => a - b);
      const maxP = ps.length ? ps[Math.min(ps.length - 1, Math.floor(ps.length * 0.9))] : 0;
      const level = maxP >= C.HIGH_PROBA ? 'high' : maxP >= C.IMPACT_PROBA ? 'mid' : 'none';
      return { ...f, maxP, level };
    });
  }

  function evaluate(alertId, pred) {
    const alert = ALERTS[alertId];
    const facilities = facilityImpact(pred.results);
    const impacted = facilities.filter(f => f.level !== 'none');
    const high = facilities.filter(f => f.level === 'high');
    const areaKm2 = pred.total_count * pred.cellM * pred.cellM / 1e6;

    let level = alert.level;
    const reasons = [];
    const advisories = [];
    const stage = O.stages[level];

    reasons.push({
      text: level === 0 ? '기상특보 없음 — 평상시 상황관리' : `${alert.name} 발표 → '${stage.trigger}' 요건 충족`,
      basis: stage.basis,
    });

    const E3 = C.E3;
    const large = high.length >= E3.high || areaKm2 >= E3.area;
    const largeText = `AI 예측: 침수 위험면적 ${areaKm2.toFixed(2)}km², 고위험 취약시설 ${high.length}곳`;

    if (alertId === 'warning' && large) {
      level = 4;
      reasons.push({ text: `${largeText} → '대규모 피해 예상' 요건 충족`, basis: O.stages[4].basis });
    } else if (alertId === 'advisory' && large) {
      advisories.push(`${largeText}. 경보 수준의 피해가 예측됩니다. 호우경보 발표 시 즉시 비상 2단계로 전환할 수 있게 준비하세요.`);
    } else if ((alertId === 'none' || alertId === 'pre') && impacted.length > 0) {
      advisories.push(`특보 전이지만 취약시설 ${impacted.length}곳이 침수 영향권으로 예측됩니다. 현장 사전점검을 검토하세요.`);
    }
    if (alertId === 'warning' && !large) {
      advisories.push(`대규모 피해 기준(고위험 시설 ${E3.high}곳 또는 ${E3.area}km²)에는 아직 못 미칩니다.`);
    }

    return { level, alert, reasons, advisories, facilities, impacted, high, areaKm2 };
  }

  // 확정 단계까지 누적 소집 부서
  function depts(level) {
    const out = [], seen = new Set();
    for (let i = 0; i <= level; i++) for (const d of O.stages[i].depts) {
      if (seen.has(d)) continue;
      seen.add(d); out.push({ name: d, level: i });
    }
    return out;
  }

  function actions(level, facilities) {
    return O.actions.filter(a => a.stage <= level).map(a => ({
      ...a,
      targets: a.facility ? facilities.filter(f => a.facility.includes(f.type) && f.level !== 'none') : [],
    }));
  }

  return { ALERTS, evaluate, depts, actions };
})();
