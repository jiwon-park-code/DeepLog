/* ------------------------------------------------------------------
 * 화면 상태와 흐름
 *  입력(특보·강우량) → AI 예측 → 룰엔진 판정(안) → 담당관 확정 → 부서 조치 → 회의자료
 * ------------------------------------------------------------------ */
(function () {
  const O = window.ORDINANCE, E = window.Engine, P = window.Predictor, T = window.FACILITY_TYPES;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const hhmmss = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };

  const state = {
    alert: 'none', rain: 100,
    pred: null, ev: null,
    confirmed: 0,
    actionStatus: {},
    log: [],
    humanNotes: {},
    lastReport: null,
    playing: false,
  };

  let reportPending = false;

  /* ---------------- 기록 ---------------- */
  function log(text, kind = 'info') {
    state.log.push({ time: hhmmss(), text, kind });
    const ol = $('log');
    const li = document.createElement('li');
    li.className = 'k-' + kind;
    li.innerHTML = `<time>${state.log[state.log.length - 1].time}</time><span>${esc(text)}</span>`;
    ol.prepend(li);
    $('logCount').textContent = state.log.length;
    const latest = $('logLatest');
    latest.innerHTML = li.innerHTML;
    latest.className = 'tl-latest k-' + kind;
    latest.classList.remove('flash'); void latest.offsetWidth; latest.classList.add('flash');
  }

  $('tlToggle').onclick = () => {
    const open = $('timeline').classList.toggle('open');
    $('tlToggle').setAttribute('aria-expanded', open);
    $('tlMore').textContent = open ? '접기' : '전체 보기';
  };

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2600);
  }

  /* ---------------- 예측 + 판정 ---------------- */
  let reqId = 0, timer = null;
  function schedule(delay = 180) {
    clearTimeout(timer);
    timer = setTimeout(run, delay);
  }

  async function run() {
    const my = ++reqId;
    $('busy').hidden = false;
    try {
      const pred = await P.predict(state.rain);
      if (my !== reqId) return; // 늦게 도착한 이전 응답은 버림
      state.pred = pred;
      const prevLevel = state.ev ? state.ev.level : null;
      state.ev = E.evaluate(state.alert, pred);
      state.ev.pred = pred;
      if (prevLevel !== null && prevLevel !== state.ev.level) {
        log(`권고 단계 변경: ${O.stages[prevLevel].name} → ${O.stages[state.ev.level].name}`, 'judge');
      }
      if ($('autoConfirm').checked && state.ev.level !== state.confirmed) confirmStage(state.ev.level, true);
      render();
      if (reportPending) { reportPending = false; openReport(); }
    } catch (e) {
      if (e.name === 'AbortError') return;
      console.error(e);
      if (P.mode === 'live') {
        P.setMode('snapshot');
        renderMode();
        log('예측 서버 연결이 끊겨 저장된 예측 결과로 바꿨습니다.', 'warn');
        schedule(0);
      }
    } finally {
      if (my === reqId) $('busy').hidden = true;
    }
  }

  /* ---------------- 단계 확정 ---------------- */
  function confirmStage(level, auto = false) {
    const from = state.confirmed;
    if (from === level) return;
    state.confirmed = level;
    const st = O.stages[level];
    log(`${st.name} ${level > from ? '격상' : '하향'} 확정 (${auto ? '자동' : '담당관 확인'}) — 근거: ${st.basis}`, 'confirm');
    const newDepts = E.depts(level).filter(d => d.level > from);
    if (level > from && newDepts.length) log(`소집 요청: ${newDepts.map(d => d.name).join(', ')}`, 'call');
    const newActs = O.actions.filter(a => a.stage <= level && a.stage > from);
    if (level > from && newActs.length) log(`조치 카드 ${newActs.length}건 발령`, 'call');
    document.body.dataset.stage = level;
    render();
  }

  /* ---------------- 렌더 ---------------- */
  function renderLadder() {
    const proposed = state.ev ? state.ev.level : 0;
    $('ladder').innerHTML = O.stages.map(s => {
      const cls = [
        s.level <= state.confirmed ? 'on' : '',
        s.level === state.confirmed ? 'current' : '',
        s.level === proposed && proposed !== state.confirmed ? 'proposed' : '',
      ].join(' ');
      return `<li class="${cls}" data-level="${s.level}"><span>${s.group}</span><b>${s.name}</b></li>`;
    }).join('');
  }

  function renderJudge() {
    const ev = state.ev;
    if (!ev) return;
    const st = O.stages[ev.level];
    const pending = ev.level !== state.confirmed;
    $('judge').dataset.level = ev.level;
    $('judge').innerHTML = `
      <div class="judge-head">
        <span><b class="no">2</b>권고 단계</span>
        <strong>${st.name}</strong>
        <em>${esc(st.team)}</em>
      </div>
      <p class="why">이렇게 권고하는 이유</p>
      <ul class="reasons">
        ${ev.reasons.map(r => `<li>${esc(r.text)}<cite>조례 ${esc(r.basis)}</cite></li>`).join('')}
      </ul>
      ${ev.advisories.map(a => `<p class="advisory">${esc(a)}</p>`).join('')}
      <div class="judge-foot">
        ${pending
          ? `<button type="button" class="primary confirm" id="confirmBtn">${st.name}${ev.level > state.confirmed ? '로 격상' : '로 하향'} 확정</button>
             <p>지금은 ${O.stages[state.confirmed].name}입니다. 최종 결정은 담당관이 합니다.</p>`
          : `<p class="ok">${st.name}로 운영 중입니다.</p>`}
      </div>`;
    const b = $('confirmBtn');
    if (b) b.onclick = () => confirmStage(ev.level);
  }

  function renderKpi() {
    const ev = state.ev;
    $('kArea').textContent = ev.areaKm2.toFixed(2);
    $('kFac').textContent = ev.impacted.length;
    $('kFacOf').textContent = `/ ${ev.facilities.length}곳`;
    const list = ev.impacted.slice().sort((a, b) => b.maxP - a.maxP);
    $('facList').innerHTML = list.length
      ? list.map(f => `<li data-level="${f.level}"><button type="button" data-fid="${f.id}">
          <i>${T[f.type].glyph}</i><span>${esc(f.name)}</span><b>${f.level === 'high' ? '긴급' : '주의'}</b></button></li>`).join('')
      : '<li class="empty">지금은 위험한 시설이 없습니다.</li>';
    $('facList').querySelectorAll('button').forEach(b => {
      b.onclick = () => window.SituationMap.focus(ev.facilities.find(f => f.id === b.dataset.fid));
    });
  }

  function renderDepts() {
    const ds = E.depts(state.confirmed);
    $('deptCount').textContent = ds.length ? `${ds.length}곳` : '';
    $('depts').innerHTML = ds.length
      ? ds.map(d => `<li data-level="${d.level}" class="${d.level === state.confirmed && state.confirmed > 0 ? 'new' : ''}">${esc(d.name)}</li>`).join('')
      : '<li class="empty">상황실 근무자 2명이 상황을 관리합니다.</li>';
  }

  function broadcastText() {
    const ev = state.ev;
    const dongs = [...new Set(ev.impacted.map(f => f.dong))].slice(0, 3).join('·');
    const parking = ev.impacted.some(f => f.type === 'parking');
    const under = ev.impacted.some(f => f.type === 'underpass');
    let msg = `[용인시] ${ev.alert.name} 발효 중. `;
    msg += dongs ? `${dongs} 저지대 침수 우려. ` : '저지대 침수 우려. ';
    msg += under ? '지하차도·하천변 접근 자제' : '하천변·지하공간 접근 자제';
    msg += parking ? ', 둔치주차장 차량 즉시 이동 바랍니다.' : ' 바랍니다.';
    return msg;
  }

  function renderActions() {
    const acts = E.actions(state.confirmed, state.ev.facilities);
    const done = acts.filter(a => (state.actionStatus[a.id] || {}).status === 'done').length;
    $('actCount').textContent = acts.length ? `${done} / ${acts.length} 완료` : '';
    $('actions').innerHTML = acts.length ? acts.map(a => {
      const st = state.actionStatus[a.id] || { status: 'idle' };
      const btn = st.status === 'idle' ? '지시' : st.status === 'ordered' ? '이행 확인' : '';
      const targets = a.targets.length
        ? `<p class="targets">대상: ${a.targets.map(t => `<span data-level="${t.level}">${esc(t.name)}</span>`).join('')}</p>` : '';
      const bc = a.broadcast ? (() => {
        const t = broadcastText();
        return `<div class="bc"><p>${esc(t)}</p><small>${t.length}자 / 재난문자 권장 90자</small></div>`;
      })() : '';
      return `<li class="act s-${st.status}" data-stage="${a.stage}">
        <div class="act-head"><span class="fn">${esc(a.fn)}</span><span class="dept">${esc(a.dept)}</span></div>
        <p class="task">${esc(a.task)}</p>${targets}${bc}
        <div class="act-foot">
          <span class="st">${st.status === 'idle' ? '대기' : st.status === 'ordered' ? `지시 ${st.orderedAt}` : `이행 완료 ${st.doneAt}`}</span>
          ${btn ? `<button type="button" class="ghost sm" data-act="${a.id}">${btn}</button>` : ''}
        </div></li>`;
    }).join('') : '<li class="empty">비상단계가 확정되면 부서별 조치가 여기에 나타납니다.</li>';

    $('actions').querySelectorAll('button[data-act]').forEach(b => {
      b.onclick = () => {
        const a = O.actions.find(x => x.id === b.dataset.act);
        const st = state.actionStatus[a.id] || { status: 'idle' };
        if (st.status === 'idle') {
          st.status = 'ordered'; st.orderedAt = hhmmss();
          log(`${a.dept}에 지시: ${a.task}`, 'order');
        } else {
          st.status = 'done'; st.doneAt = hhmmss();
          log(`${a.dept} 이행 확인: ${a.task}`, 'done');
        }
        state.actionStatus[a.id] = st;
        renderActions();
        renderFlow();
      };
    });
  }

  function render() {
    if (!state.ev) return;
    window.SituationMap.render(state.pred, state.ev.facilities);
    $('mode').dataset.at = hhmmss();
    renderMode();
    renderFlow();
    renderLadder(); renderJudge(); renderKpi(); renderDepts(); renderActions();
  }

  function renderMode() {
    const live = P.mode === 'live';
    const at = $('mode').dataset.at;
    $('mode').textContent = `훈련 모드 · ${live ? 'AI 예측 연결' : '저장된 AI 예측'}${at ? ' · ' + at.slice(0, 5) + ' 갱신' : ''}`;
    $('mode').dataset.mode = P.mode;
  }

  // 사용 순서 표시: 지금 해야 할 단계를 강조
  function renderFlow() {
    const ev = state.ev;
    const acts = E.actions(state.confirmed, ev.facilities);
    const anyOrdered = acts.some(a => (state.actionStatus[a.id] || {}).status !== undefined);
    const done = {
      1: state.alert !== 'none',
      2: state.alert !== 'none' && ev.level === state.confirmed,
      3: state.confirmed > 0 && anyOrdered,
      4: !!state.lastReport,
    };
    let current = [1, 2, 3, 4].find(n => !done[n]) || 4;
    if (ev.level !== state.confirmed) current = 2;
    document.querySelectorAll('#flow li').forEach(li => {
      const n = +li.dataset.step;
      li.classList.toggle('done', done[n] && n !== current);
      li.classList.toggle('now', n === current);
    });
  }

  /* ---------------- 입력 ---------------- */
  function setAlert(id, fromUser = true) {
    if (state.alert === id && fromUser) return;
    state.alert = id;
    document.querySelectorAll('#alertSeg button').forEach(b => b.setAttribute('aria-checked', b.dataset.alert === id));
    log(`호우 특보: ${E.ALERTS[id].name}`, 'weather');
    schedule(0);
  }

  function setRain(v) {
    state.rain = Math.round(v);
    $('rain').value = state.rain;
    $('rainOut').textContent = state.rain + 'mm';
  }

  document.querySelectorAll('#alertSeg button').forEach(b => (b.onclick = () => setAlert(b.dataset.alert)));
  $('rain').addEventListener('input', e => { setRain(+e.target.value); schedule(); });
  $('rain').addEventListener('change', () => log(`예상 강우량 ${state.rain}mm로 변경`, 'weather'));

  /* ---------------- 시나리오 재생 ---------------- */
  const SCENARIO = [
    { alert: 'none',     rain: 80,  label: '평상시' },
    { alert: 'pre',      rain: 92,  label: '호우 예비특보' },
    { alert: 'advisory', rain: 108, label: '호우주의보' },
    { alert: 'warning',  rain: 126, label: '호우경보' },
    { alert: 'warning',  rain: 148, label: '호우경보 · 강우 집중' },
  ];
  $('steps').innerHTML = SCENARIO.map((s, i) => `<li data-i="${i}">${s.label} <small>${s.rain}mm</small></li>`).join('');

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function tweenRain(to, ms) {
    const from = state.rain, t0 = performance.now();
    while (state.playing) {
      const k = Math.min(1, (performance.now() - t0) / ms);
      setRain(from + (to - from) * (1 - Math.pow(1 - k, 2)));
      schedule(60);
      if (k >= 1) break;
      await sleep(250);
    }
  }

  async function play() {
    if (state.playing) { state.playing = false; return; }
    state.playing = true;
    $('play').textContent = '자동 진행 멈추기';
    log('훈련 시나리오 자동 진행 시작', 'info');
    for (let i = 0; i < SCENARIO.length && state.playing; i++) {
      const s = SCENARIO[i];
      document.querySelectorAll('#steps li').forEach(li => li.classList.toggle('now', +li.dataset.i === i));
      if (s.alert !== state.alert || i === 0) setAlert(s.alert, false);
      await tweenRain(s.rain, i === 0 ? 300 : 2600);
      await sleep(i === 0 ? 1500 : 4200);
    }
    state.playing = false;
    $('play').textContent = '자동 진행 시작';
    document.querySelectorAll('#steps li').forEach(li => li.classList.remove('now'));
  }
  $('play').onclick = play;

  /* ---------------- 회의자료 ---------------- */
  function openReport() {
    if (!state.ev) {
      // AI 엔진이 아직 격자를 불러오는 중이면 끝나는 대로 연다
      reportPending = true;
      toast('침수 위험을 계산하는 중입니다. 끝나면 자료를 바로 엽니다.');
      return;
    }
    try { buildReport(); } catch (e) {
      console.error(e);
      toast('회의자료를 만들지 못했습니다: ' + e.message);
    }
  }
  function buildReport() {
    const sheet = $('sheet');
    sheet.innerHTML = window.Report.build(state);
    window.Report.drawMap(document.getElementById('docMap'), state);
    const [evac, control, etc] = sheet.querySelectorAll('textarea');
    evac.oninput = e => (state.humanNotes.evac = e.target.value);
    control.oninput = e => (state.humanNotes.control = e.target.value);
    etc.oninput = e => (state.humanNotes.etc = e.target.value);
    $('reportTime').textContent = `${hhmmss()} 자동 작성 · 7번 항목만 직접 써 주세요`;
    $('report').showModal();
    sheet.scrollTop = 0;
    state.lastReport = { confirmed: state.confirmed, impacted: state.ev.impacted.length, rain: state.rain };
    log('상황판단회의 자료 작성', 'report');
    renderFlow();
    const a = O.actions.find(x => x.report);
    const st = state.actionStatus[a.id];
    if (state.confirmed >= a.stage && (!st || st.status !== 'done')) {
      state.actionStatus[a.id] = { status: 'done', orderedAt: (st && st.orderedAt) || hhmmss(), doneAt: hhmmss() };
      renderActions();
    }
  }
  $('reportBtn').onclick = openReport;
  $('closeReport').onclick = () => $('report').close();
  $('printBtn').onclick = () => window.print();

  /* ---------------- 시작 ---------------- */
  $('mode').onclick = async () => {
    toast('예측 서버에 다시 연결하는 중');
    const ok = await P.checkLive();
    if (!ok) P.setMode('snapshot'); else P.setMode('live');
    renderMode();
    toast(ok ? 'AI 침수 예측에 연결했습니다.' : '예측 서버에 연결할 수 없어 저장된 AI 예측 결과를 씁니다. api.py가 켜져 있는지 확인하세요.');
    schedule(0);
  };

  setInterval(() => ($('clock').textContent = new Date().toLocaleString('ko-KR', {
    month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  })), 1000);

  (async function start() {
    window.SituationMap.init('map');
    $('glyphLegend').innerHTML = Object.entries(T).map(([k, t]) => `<li><i>${t.glyph}</i>${t.label}</li>`).join('');
    document.querySelectorAll('#alertSeg button').forEach(b => b.setAttribute('aria-checked', b.dataset.alert === 'none'));
    setRain(100);
    renderLadder();
    const mode = await P.init();
    renderMode();
    log(mode === 'live' ? '훈련 모드 시작 · AI 침수 예측 연결됨' : '훈련 모드 시작 · 예측 서버가 꺼져 있어 저장된 AI 예측 결과를 씁니다', mode === 'live' ? 'info' : 'warn');
    schedule(0);
  })();
})();
