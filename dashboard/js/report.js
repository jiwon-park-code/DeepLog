/* ------------------------------------------------------------------
 * 상황판단회의 자료 자동 생성
 * 목차는 조례 제8조제1항(상황판단회의에서 판단할 사항)에 1:1로 대응한다.
 *   8조①1 비상단계 운영 여부      → 4. 단계 판정 결과 및 근거
 *   8조①2 실무반 편성·파견 범위    → 5. 실무반 편성(안)
 *   8조①3 재난상황 분석·대처방안   → 2·3·6
 *   8조①4 유관기관 협력           → 5
 * 7번(건의 및 결정 필요 사항)만 사람이 쓴다.
 * ------------------------------------------------------------------ */
window.Report = (function () {
  const O = window.ORDINANCE, T = window.FACILITY_TYPES, C = window.CONFIG;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = d => d.toLocaleString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const STATUS = { idle: '대기', ordered: '지시', done: '이행 완료' };

  function build(s) {
    const ev = s.ev, now = new Date();
    const confirmed = O.stages[s.confirmed];
    const proposed = O.stages[ev.level];
    const prev = s.lastReport;
    const changes = [];
    if (prev) {
      if (prev.confirmed !== s.confirmed) changes.push(`운영단계 ${O.stages[prev.confirmed].name} → ${confirmed.name}`);
      if (prev.impacted !== ev.impacted.length) changes.push(`영향 취약시설 ${prev.impacted}곳 → ${ev.impacted.length}곳`);
      if (prev.rain !== s.rain) changes.push(`예보 강우량 ${prev.rain}mm → ${s.rain}mm`);
    }
    const summary = prev
      ? (changes.length ? changes.join(', ') : '직전 보고 대비 변경사항 없음')
      : '최초 보고';

    const byType = {};
    ev.impacted.forEach(f => { (byType[f.type] = byType[f.type] || []).push(f); });
    const deptsNow = window.Engine.depts(s.confirmed);
    const internal = deptsNow.filter(d => d.level < 4).map(d => d.name);
    const external = deptsNow.filter(d => d.level === 4).map(d => d.name);
    const acts = window.Engine.actions(s.confirmed, ev.facilities);

    const facRows = ev.impacted.length ? ev.impacted
      .sort((a, b) => b.maxP - a.maxP)
      .map((f, i) => `<tr><td class="num">${i + 1}</td><td>${esc(f.name)}</td><td>${T[f.type].label}</td><td>${esc(f.dong)}</td>
        <td class="num">${Math.round(f.maxP * 100)}%</td><td>${f.level === 'high' ? '고위험' : '영향'}</td></tr>`).join('')
      : '<tr><td colspan="6" class="empty">영향권 내 취약시설 없음</td></tr>';

    const actRows = acts.length ? acts.map(a => {
      const st = s.actionStatus[a.id] || { status: 'idle' };
      const tgt = a.targets.length ? ` (${a.targets.map(t => esc(t.name)).join(', ')})` : '';
      return `<tr><td>${esc(a.dept)}</td><td>${esc(a.task)}${tgt}</td><td>${STATUS[st.status]}</td>
        <td class="num">${st.doneAt || st.orderedAt || '-'}</td></tr>`;
    }).join('') : '<tr><td colspan="4" class="empty">발령된 조치 없음</td></tr>';

    const logRows = s.log.slice().reverse().map(l => `<li><time>${l.time}</time> ${esc(l.text)}</li>`).join('');

    return `
      <header class="doc-head">
        <p class="doc-org">수지구 침수 대응 상황판 자동 작성 · 훈련용</p>
        <h1>집중호우 상황판단회의 자료</h1>
        <table class="doc-meta"><tr><th>보고 기준시각</th><td>${fmt(now)}</td><th>현재 운영단계</th><td>${confirmed.name}</td></tr>
        <tr><th>발효 중인 특보</th><td>${ev.alert.name}</td><th>변경 요약</th><td>${esc(summary)}</td></tr></table>
      </header>

      <section><h2>1. 상황 개요</h2>
        <p>${ev.alert.name} 상황에서 예보 강우량 ${s.rain}mm 기준으로 AI 침수 예측을 수행한 결과,
        수지구 내 침수 위험 격자 ${ev.pred.total_count.toLocaleString()}개(약 ${ev.areaKm2.toFixed(2)}km²)와
        취약시설 ${ev.impacted.length}곳(고위험 ${ev.high.length}곳)이 영향권에 드는 것으로 예측되었습니다.</p></section>

      <section><h2>2. 기상·수문 현황</h2>
        <table><tr><th>기상특보</th><td>${ev.alert.name}</td><th>예보 강우량</th><td>${s.rain}mm</td></tr>
        <tr><th>영향 판단 기준</th><td>침수확률 ${Math.round(C.IMPACT_PROBA * 100)}% 이상</td><th>하천 수위</th><td>${(byType.river || []).length ? (byType.river.map(f => esc(f.name)).join(', ') + ' 주변 침수 위험') : '관측 지점 주변 이상 없음'}</td></tr></table>
      </section>

      <section><h2>3. 침수 영향범위 분석</h2>
        <div class="doc-map"><canvas id="docMap" width="560" height="300"></canvas>
          <p class="cap">침수 위험 격자 분포 (진할수록 확률 높음 · 번호는 아래 표의 시설)</p></div>
        <table class="list"><thead><tr><th>번호</th><th>시설</th><th>유형</th><th>행정동</th><th>최대 침수확률</th><th>구분</th></tr></thead><tbody>${facRows}</tbody></table>
      </section>

      <section><h2>4. 운영 단계 판단 및 근거</h2>
        <p><b>권고 단계: ${proposed.name}</b>${s.confirmed === ev.level ? ' — 담당관 확정 완료' : ` — 현재 운영 단계는 ${confirmed.name}`}</p>
        <ul class="basis">${ev.reasons.map(r => `<li>${esc(r.text)} <span>(${esc(O.name)} ${esc(r.basis)})</span></li>`).join('')}</ul>
        ${ev.advisories.length ? `<p class="note">참고: ${ev.advisories.map(esc).join(' ')}</p>` : ''}
      </section>

      <section><h2>5. 실무반 편성(안)</h2>
        <table><tr><th>근무 편성</th><td>${esc(confirmed.team)}</td></tr>
        <tr><th>소집 부서</th><td>${internal.length ? internal.join(', ') : '상황실 근무자'}</td></tr>
        <tr><th>유관기관 파견 요청</th><td>${external.length ? external.join(', ') : '해당 없음 (비상 3단계 시 요청)'}</td></tr></table>
      </section>

      <section><h2>6. 부서별 조치사항 및 진행현황</h2>
        <table class="list"><thead><tr><th>부서</th><th>조치사항</th><th>상태</th><th>시각</th></tr></thead><tbody>${actRows}</tbody></table>
      </section>

      <section class="human"><h2>7. 건의 및 결정 필요 사항 <small>담당자 작성</small></h2>
        <label>주민 대피 권고 발령 여부<textarea rows="2" placeholder="예: 풍덕천1동 반지하 밀집구역 대피 권고 발령 (결정자 / 시각)">${esc(s.humanNotes.evac || '')}</textarea></label>
        <label>통제 개시 시점 및 범위<textarea rows="2" placeholder="예: 풍덕천 지하차도 21:00부터 전면 통제">${esc(s.humanNotes.control || '')}</textarea></label>
        <label>기타 건의사항<textarea rows="2">${esc(s.humanNotes.etc || '')}</textarea></label>
      </section>

      <section><h2>8. 붙임</h2>
        <p class="sub">룰 판정 및 조치 기록</p><ol class="doc-log">${logRows || '<li>기록 없음</li>'}</ol>
        <p class="sub">자료 출처</p>
        <ul class="src">
          <li>침수 예측: AI 침수 예측 엔진(LightGBM, 수지구 10m 격자)의 지형 침수 취약도 + 예보 강우량 시나리오 규칙 — ${window.Predictor.mode === 'live' ? '서버 연결' : '저장된 예측 결과'}</li>
          <li>단계·부서 판정 기준: ${esc(O.name)} 제7조·제8조, 별표 2·3·4</li>
          <li>취약시설 위치: 시연용 예시 데이터</li>
        </ul>
      </section>`;
  }

  function drawMap(canvas, s) {
    const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    // 시설이 몰려 있는 구역 위주로 확대
    const fl = s.ev.facilities, padLat = 0.006, padLng = 0.012;
    const B = {
      min_lat: Math.min(...fl.map(f => f.lat)) - padLat, max_lat: Math.max(...fl.map(f => f.lat)) + padLat,
      min_lng: Math.min(...fl.map(f => f.lng)) - padLng, max_lng: Math.max(...fl.map(f => f.lng)) + padLng,
    };
    ctx.fillStyle = '#f4f6f8'; ctx.fillRect(0, 0, W, H);
    const x = lng => (lng - B.min_lng) / (B.max_lng - B.min_lng) * W;
    const y = lat => H - (lat - B.min_lat) / (B.max_lat - B.min_lat) * H;
    for (const c of s.ev.pred.results) {
      ctx.fillStyle = c.proba >= 0.8 ? 'rgba(74,52,190,.85)' : c.proba >= 0.5 ? 'rgba(40,110,220,.6)' : 'rgba(110,180,230,.4)';
      ctx.fillRect(x(c.lng) - 1, y(c.lat) - 1, 2.4, 2.4);
    }
    const order = s.ev.impacted.slice().sort((a, b) => b.maxP - a.maxP).map(f => f.id);
    ctx.font = 'bold 10px Pretendard, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const f of s.ev.facilities) {
      const n = order.indexOf(f.id);
      ctx.beginPath(); ctx.arc(x(f.lng), y(f.lat), n >= 0 ? 8 : 4, 0, Math.PI * 2);
      ctx.fillStyle = f.level === 'high' ? '#c8372b' : f.level === 'mid' ? '#e08a1e' : '#fff';
      ctx.fill(); ctx.strokeStyle = '#333'; ctx.lineWidth = 1; ctx.stroke();
      if (n >= 0) { ctx.fillStyle = '#fff'; ctx.fillText(String(n + 1), x(f.lng), y(f.lat) + 0.5); }
    }
  }

  return { build, drawMap };
})();
