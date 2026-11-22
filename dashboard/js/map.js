/* ------------------------------------------------------------------
 * 지도 상황판 — Leaflet + Canvas 한 장 렌더링
 * (원래 프론트의 '버킷별 fillRect + 화면 밖 컬링 + rAF 스로틀' 방식을 Leaflet에 맞게 옮김)
 * ------------------------------------------------------------------ */
window.SituationMap = (function () {
  const C = window.CONFIG;
  let map, layer, markers = {};

  const BUCKETS = [
    { min: 0.8, color: 'rgba(122, 92, 255, 0.82)' },  // 고위험
    { min: 0.5, color: 'rgba(52, 140, 245, 0.70)' },  // 중위험
    { min: 0.0, color: 'rgba(130, 214, 247, 0.50)' }, // 관심
  ];

  const GridLayer = L.Layer.extend({
    initialize() { this.cells = []; this.cellM = 10; this._raf = null; },
    onAdd(m) {
      this._map = m;
      this._canvas = L.DomUtil.create('canvas', 'risk-canvas leaflet-zoom-hide');
      m.getPanes().overlayPane.appendChild(this._canvas);
      m.on('moveend zoomend resize', this._schedule, this);
      this._schedule();
    },
    onRemove(m) {
      L.DomUtil.remove(this._canvas);
      m.off('moveend zoomend resize', this._schedule, this);
    },
    setData(cells, cellM) { this.cells = cells; this.cellM = cellM; this._schedule(); },
    _schedule() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => { this._raf = null; this._draw(); });
    },
    _draw() {
      const m = this._map, size = m.getSize(), cv = this._canvas;
      const dpr = window.devicePixelRatio || 1;
      cv.width = size.x * dpr; cv.height = size.y * dpr;
      cv.style.width = size.x + 'px'; cv.style.height = size.y + 'px';
      L.DomUtil.setPosition(cv, m.containerPointToLayerPoint([0, 0]));
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.x, size.y);

      const lat = m.getCenter().lat;
      const mpp = 40075016.686 * Math.cos(lat * Math.PI / 180) / Math.pow(2, m.getZoom() + 8);
      const px = Math.max(2.6, this.cellM / mpp); // 축소 화면에서도 분포가 보이도록 최소 크기 보장
      const half = px / 2;
      const b = m.getBounds().pad(0.05);

      for (const bucket of BUCKETS) {
        ctx.fillStyle = bucket.color;
        const upper = bucket === BUCKETS[0] ? 2 : BUCKETS[BUCKETS.indexOf(bucket) - 1].min;
        for (const c of this.cells) {
          if (c.proba < bucket.min || c.proba >= upper) continue;
          if (c.lat < b.getSouth() || c.lat > b.getNorth() || c.lng < b.getWest() || c.lng > b.getEast()) continue;
          const p = m.latLngToContainerPoint([c.lat, c.lng]);
          ctx.fillRect(p.x - half, p.y - half, px, px);
        }
      }
    },
  });

  function init(el) {
    map = L.map(el, { zoomControl: false, attributionControl: true, preferCanvas: true })
      .setView(C.MAP_CENTER, C.MAP_ZOOM);
    L.control.zoom({ position: 'topright' }).addTo(map);
    // OpenStreetMap 기본 지도(한글 지명)를 CSS 필터로 어둡게 뒤집어 관제 화면 톤에 맞춤
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, className: 'dark-tiles',
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    layer = new GridLayer().addTo(map);

    for (const f of window.FACILITIES) {
      const t = window.FACILITY_TYPES[f.type];
      const icon = L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13],
        html: `<span class="fac" data-id="${f.id}">${t.glyph}</span>` });
      markers[f.id] = L.marker([f.lat, f.lng], { icon, keyboard: false })
        .bindTooltip('', { direction: 'top', offset: [0, -12], className: 'fac-tip' })
        .addTo(map);
    }
    return map;
  }

  function render(pred, facilities) {
    layer.setData(pred.results, pred.cellM);
    for (const f of facilities) {
      const mk = markers[f.id];
      const el = mk.getElement() && mk.getElement().querySelector('.fac');
      if (el) el.dataset.level = f.level;
      const t = window.FACILITY_TYPES[f.type];
      const p = f.maxP > 0 ? `최대 침수확률 ${Math.round(f.maxP * 100)}%` : '영향권 밖';
      mk.setTooltipContent(`<b>${f.name}</b><br>${t.label} · ${p}`);
      mk.setZIndexOffset(f.level === 'high' ? 1000 : f.level === 'mid' ? 500 : 0);
    }
  }

  function focus(f) { map.flyTo([f.lat, f.lng], 16, { duration: 0.8 }); markers[f.id].openTooltip(); }

  return { init, render, focus, get map() { return map; } };
})();
