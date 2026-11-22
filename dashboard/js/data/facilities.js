/* ------------------------------------------------------------------
 * 취약시설 목록 — ⚠ 시연용 예시 데이터
 * 좌표는 수지구 각 동의 대략적인 위치로 잡은 가상의 시설입니다.
 * 실제 운영 시 국가공간정보포털·용인시 공공데이터(지하차도, 둔치주차장,
 * 반지하 주택 밀집구역, 임시주거시설 등)로 교체하세요.
 *
 * type: semi(반지하 밀집) underpass(지하차도) parking(둔치주차장) school(학교)
 *       shelter(임시주거시설) power(전력시설) telecom(통신시설) river(하천 수위관측)
 * ------------------------------------------------------------------ */
window.FACILITY_TYPES = {
  semi:      { label: '반지하 밀집구역', glyph: '반' },
  underpass: { label: '지하차도',       glyph: '지' },
  parking:   { label: '둔치주차장',     glyph: '주' },
  school:    { label: '학교',           glyph: '학' },
  shelter:   { label: '임시주거시설',   glyph: '대' },
  power:     { label: '전력시설',       glyph: '전' },
  telecom:   { label: '통신시설',       glyph: '통' },
  river:     { label: '하천 수위관측',  glyph: '수' },
};

window.FACILITIES = [
  { id: 'f01', type: 'semi',      name: '풍덕천1동 반지하 밀집구역', dong: '풍덕천1동', lat: 37.3226, lng: 127.0962 },
  { id: 'f02', type: 'semi',      name: '신봉동 저지대 주택가',       dong: '신봉동',   lat: 37.3218, lng: 127.0742 },
  { id: 'f03', type: 'underpass', name: '풍덕천 지하차도',            dong: '풍덕천2동', lat: 37.3219, lng: 127.1035 },
  { id: 'f04', type: 'underpass', name: '성복 지하차도',              dong: '성복동',   lat: 37.3072, lng: 127.0712 },
  { id: 'f05', type: 'parking',   name: '풍덕천 둔치주차장',          dong: '풍덕천2동', lat: 37.3231, lng: 127.0998 },
  { id: 'f06', type: 'parking',   name: '성복천 둔치주차장',          dong: '성복동',   lat: 37.3113, lng: 127.0792 },
  { id: 'f07', type: 'school',    name: '풍덕천동 초등학교',          dong: '풍덕천1동', lat: 37.3262, lng: 127.0925 },
  { id: 'f08', type: 'school',    name: '성복동 중학교',              dong: '성복동',   lat: 37.3138, lng: 127.0846 },
  { id: 'f09', type: 'shelter',   name: '수지구 임시주거시설(체육관)', dong: '신봉동',   lat: 37.3330, lng: 127.0820 },
  { id: 'f10', type: 'power',     name: '죽전 변전시설',              dong: '죽전1동',  lat: 37.3249, lng: 127.1132 },
  { id: 'f11', type: 'telecom',   name: '수지 통신시설',              dong: '신봉동',   lat: 37.3213, lng: 127.0868 },
  { id: 'f12', type: 'river',     name: '풍덕천 수위관측 지점',       dong: '풍덕천2동', lat: 37.3229, lng: 127.1068 },
  { id: 'f13', type: 'river',     name: '성복천 수위관측 지점',       dong: '성복동',   lat: 37.3150, lng: 127.0862 },
];
