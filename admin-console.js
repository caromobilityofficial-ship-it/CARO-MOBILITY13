/* ═══════════════════════════════════════════════════════════════
   CARO 관리 — 설치형 관리 프로그램 화면 (v1.1.0 · 2026-12-22)
   ─ 로그인: 비밀번호 → OTP(2단계 인증) → 이 PC 확인(PC 열쇠 서명) → 콘솔 세션(60분, 45분마다 조용히 연장)
   ─ 메뉴: 역할(대표 · 관제 · 예약·고객 · 차량·정비 · 정산)에 맞는 것만 보인다
   ─ 홈: 역할별 '오늘 할 일'과 숫자 카드 — 실제 데이터(실시간)로 센다. 고객 이름 · 전화번호는 홈에 띄우지 않는다
   ─ 기존 화면(실시간 관제 · 운영관리)은 그대로 품고, 겉모습(글꼴 · 색)만 콘솔과 맞춘다
   ─ 화면 색: 회사 스티커 색(밝은 화면 기본 · 어두운 화면 전환, 이 PC에 저장)
   ─ PC 열쇠는 Windows 프로그램(호스트)이 갖고 있다. 이 화면은 서명만 부탁하고 열쇠를 보지 못한다.
   ═══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var VER = '1.2.55';
  var OWNER_EMAIL = 'caro.mobility.official@gmail.com';
  var STAFF_DOMAIN = 'caromobility.kr';
  var LOCK_MIN = 10;
  var THEME_KEY = 'caro_theme';
  /* ★[v1.2.0] 태블릿(현장) 모드 — field.html 이 켠다. 로그인 · OTP · 기기 승인은 PC 와 같은 흐름, 기기 열쇠는 브라우저 안(IndexedDB)에서 만든다 */
  var FIELD = window.CARO_FIELD === true;
  var W = FIELD ? { dev: '태블릿', thisDev: '이 태블릿', no: '기기 번호' } : { dev: 'PC', thisDev: '이 PC', no: 'PC 번호' };
  var SEEN_KEY = 'caro_field_seen';
  var SKIN = 'admin-console-skin.css?v=1';

  /* ───────── 작은 도구 ───────── */
  function $(s, r) { return (r || document).querySelector(s); }
  function el(tag, a) {
    var e = document.createElement(tag), i, k;
    if (a) for (k in a) {
      if (!Object.prototype.hasOwnProperty.call(a, k) || a[k] == null || a[k] === false) continue;
      if (k === 'text') e.textContent = a[k];
      else if (k === 'html') e.innerHTML = a[k];          /* 상수 문자열(아이콘)만 넣는다 */
      else if (k === 'on') { for (var ev in a.on) e.addEventListener(ev, a.on[ev]); }
      else if (k === 'cls') e.className = a[k];
      else if (k === 'style') e.style.cssText = a[k];
      else e.setAttribute(k, a[k] === true ? '' : a[k]);
    }
    for (i = 2; i < arguments.length; i++) add(e, arguments[i]);
    return e;
  }
  function add(p, c) { if (c == null || c === false) return; if (Array.isArray(c)) { c.forEach(function (x) { add(p, x); }); return; } p.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c); }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  var _tt = null;
  function toast(m) { var t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(_tt); _tt = setTimeout(function () { t.classList.remove('show'); }, 3200); }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(ms) { if (!ms) return '—'; var d = new Date(ms); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); }
  function hm(ms) { if (!ms) return '—'; var d = new Date(ms); return p2(d.getHours()) + ':' + p2(d.getMinutes()); }
  function md(ms) { if (!ms) return '—'; var d = new Date(ms); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); }
  function ago(ms) { if (!ms) return '—'; var s = Math.round((Date.now() - ms) / 1000); if (s < 60) return '방금'; if (s < 3600) return Math.floor(s / 60) + '분 전'; if (s < 86400) return Math.floor(s / 3600) + '시간 전'; return Math.floor(s / 86400) + '일 전'; }
  function durTxt(ms) { var m = Math.max(0, Math.round(ms / 60000)); if (m < 60) return m + '분'; if (m < 1440) return Math.floor(m / 60) + '시간' + (m % 60 ? ' ' + (m % 60) + '분' : ''); return Math.floor(m / 1440) + '일' + (Math.floor((m % 1440) / 60) ? ' ' + Math.floor((m % 1440) / 60) + '시간' : ''); }
  function left(ms) { var m = Math.max(0, Math.round((ms - Date.now()) / 60000)); return m >= 60 ? Math.floor(m / 60) + '시간 ' + (m % 60) + '분' : m + '분'; }
  function won(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function dateKo(ms) { var d = new Date(ms || Date.now()); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + '일월화수목금토'.charAt(d.getDay()) + ')'; }
  function msgOf(e) {
    var c = (e && e.code) || '', m = String((e && e.message) || '');
    if (/network|unavailable|deadline/.test(c) || /network/i.test(m)) return '인터넷 연결을 확인하세요.';
    if (/too-many/.test(c)) return '시도가 너무 잦습니다. 잠시 뒤에 다시 하세요.';
    if (/wrong-password|invalid-credential|invalid-login/.test(c)) return '아이디 또는 비밀번호가 올바르지 않습니다.';
    if (/user-not-found/.test(c)) return '등록되지 않은 계정입니다.';
    if (/user-disabled/.test(c)) return '사용이 중지된 계정입니다.';
    if (/invalid-verification-code|invalid-totp|code-expired/.test(c)) return '6자리 번호가 맞지 않습니다. 인증 앱의 새 번호를 넣으세요.';
    if (/requires-recent-login/.test(c)) return '보안을 위해 다시 로그인해야 합니다.';
    if (/user-token-expired|invalid-user-token|user-mismatch/.test(c)) return '보안을 위해 다시 로그인하세요.';
    m = m.replace(/^[a-z-]+:\s*/, '');
    return m || '처리하지 못했습니다' + (c ? ' (' + c + ')' : '');
  }
  function busy(btn, on, label) { if (!btn) return; if (on) { if (!btn._kids) btn._kids = Array.prototype.slice.call(btn.childNodes); btn.disabled = true; clear(btn); add(btn, [el('span', { cls: 'spin' }), ' ' + (label || '확인 중…')]); } else { btn.disabled = false; if (btn._kids) { clear(btn); btn._kids.forEach(function (n) { btn.appendChild(n); }); btn._kids = null; } } }

  var ICON = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    inbox: '<path d="M4 13l2-8h12l2 8v6H4z"/><path d="M4 13h5l1 2h4l1-2h5"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.7 3 2.4 3.5 5.2"/>',
    mega: '<path d="M3 10v4l11 5V5z"/><path d="M14 8h3a3 3 0 0 1 0 8h-3M6 15l1 5h3l-1-4"/>',
    brief: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 12h18"/>',
    car: '<path d="M5 16l1.5-6h11L19 16"/><rect x="3" y="12" width="18" height="6" rx="2"/><circle cx="7.5" cy="18" r="1.6"/><circle cx="16.5" cy="18" r="1.6"/>',
    crown: '<path d="M4 18h16l1-10-5 4-4-7-4 7-5-4z"/>',
    key: '<circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v3M21 12v2"/>',
    won: '<path d="M4 7l3 10 3-8 2 6 2-6 3 8 3-10M3 11h18M3 14h18"/>',
    bill: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    wifi: '<path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M10 6h4M12 17h.01"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    out: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
    tab: '<rect x="4.5" y="2.5" width="15" height="19" rx="2.5"/><path d="M11 18h2"/>',
    finger: '<path d="M7.2 4.6A8.5 8.5 0 0 1 20.5 11.5v1.2"/><path d="M3.6 9.1A8.5 8.5 0 0 1 5 6.6"/><path d="M3.5 13.5v-1.2a8.4 8.4 0 0 1 .2-1.8"/><path d="M7.8 19.6a14 14 0 0 0 .7-4.4V12a3.5 3.5 0 0 1 7 0v1.1"/><path d="M12 12v3.2a17.5 17.5 0 0 1-1.5 7"/><path d="M15.4 16.7a20 20 0 0 1-1 4.8"/><path d="M5.2 16.9a10.5 10.5 0 0 0 .3-2.4v-2.2A6.5 6.5 0 0 1 17.8 9"/><path d="M19.1 15.8c-.1 1.1-.3 2.2-.6 3.3"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
    img: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    map: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    route: '<path d="M3.5 10.5l17-7-7 17-2.2-7.8z"/>',
    sparkle: '<path d="M11 3l1.9 4.9L17.8 9.8 12.9 11.7 11 16.6l-1.9-4.9L4.2 9.8l4.9-1.9z"/><path d="M18.5 14.5l.8 2.1 2.2.9-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.9z"/>',
    bat: '<rect x="2.5" y="7" width="17" height="10" rx="2"/><path d="M22 11v2M6 10v4M9.5 10v4"/>',
    fuel: '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M7 7.5h4"/><path d="M14 9h2a2 2 0 0 1 2 2v5.5a1.5 1.5 0 0 0 3 0V8.5L18 5.5"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>'
  };
  function icon(n, cls) { return el('span', { cls: 'ico' + (cls ? ' ' + cls : ''), html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON[n] || '') + '</svg>' }); }

  var ROLES = {
    owner:   { name: '대표',      desc: '모든 메뉴 + 직원·역할 · PC 승인 · 작업 기록' },
    control: { name: '관제',      desc: '실시간 위치 · 원격 명령(문열기·시동차단) · 기기 진단' },
    cs:      { name: '예약·고객', desc: '예약 · 반납 · 차량 변경 · 회원 · 문의 · 공지 · 기업 비즈' },
    fleet:   { name: '차량·정비', desc: '차량 등록·수정 · 요금표 · 더 블랙 · 월렌트 차량' },
    finance: { name: '정산',      desc: '요금 설정 · 미납 · 추가 요금 · 환불 · 월렌트 정산' },
    field:   { name: '현장',      desc: '태블릿 — 차량 현황 · 정비·청소 이동 · 현장 사진 (PC 메뉴 없음)' }
  };
  var ROLE_ORDER = ['owner', 'control', 'cs', 'fleet', 'finance', 'field'];
  function roleChip(r) { return el('span', { cls: 'chip ' + r, text: (ROLES[r] || { name: r }).name }); }

  var MENU = [
    { g: null, role: null, items: [{ id: 'home', label: '홈', icon: 'home', view: 'home' }] },
    { g: '관제', role: 'control', items: [{ id: 'live', label: '실시간 관제', icon: 'radar', view: 'control', desc: '지도 · 원격 명령 · 기기 진단 · 주차장 층' }] },
    { g: '예약·고객', role: 'cs', items: [
      { id: 'resv', label: '예약', icon: 'cal', view: 'ops', tab: 'resv', desc: '예약 조회 · 취소 · 강제 반납 · 차량 변경' },
      { id: 'inbox', label: '문의함', icon: 'inbox', view: 'ops', tab: 'inbox', desc: '사고 접수 · 1:1 문의' },
      { id: 'chat', label: '상담 통계', icon: 'chat', view: 'ops', tab: 'chat', desc: 'AI 상담 기록 · 통계' },
      { id: 'members', label: '회원', icon: 'users', view: 'ops', tab: 'members', desc: '회원 조회 · 이용 정지' },
      { id: 'notice', label: '공지·이벤트', icon: 'mega', view: 'ops', tab: 'notice', desc: '공지 · 이벤트 등록' },
      { id: 'biz', label: '기업 비즈', icon: 'brief', view: 'ops', tab: 'biz', desc: '기업 신청 승인 · 회원사' }] },
    { g: '차량·정비', role: 'fleet', items: [
      { id: 'cars', label: '차량 관리', icon: 'car', view: 'ops', tab: 'dash', desc: '차량 등록 · 수정 · 삭제 · 기기 연결' },
      { id: 'black', label: '더 블랙', icon: 'crown', view: 'ops', tab: 'black', desc: '더 블랙 차량' },
      { id: 'monthly', label: '월렌트', icon: 'key', view: 'ops', tab: 'monthly', desc: '월렌트 차량 · 계약' }] },
    { g: '정산', role: 'finance', items: [
      { id: 'pricing', label: '요금 설정', icon: 'won', view: 'ops', tab: 'price', desc: '시간 · km 요금 · 성수기 · 주말' },
      { id: 'debt', label: '미납·추가 요금', icon: 'bill', view: 'ops', tab: 'debt', desc: '미납 · 추가 요금 · 이용 정지' },
      { id: 'monthly2', label: '월렌트 정산', icon: 'key', view: 'ops', tab: 'monthly', desc: '월렌트 결제 · 정산' }] },
    { g: '대표', role: 'owner', items: [
      { id: 'staff', label: '직원·역할', icon: 'shield', view: 'staff', desc: '직원 추가 · 역할 · OTP 초기화' },
      { id: 'pcs', label: 'PC 승인', icon: 'pc', view: 'pcs', desc: '새 PC 승인 · 해제' },
      { id: 'audit', label: '작업 기록', icon: 'list', view: 'audit', desc: '누가 · 언제 · 무엇을 했는지' },
      { id: 'settings', label: '설정', icon: 'gear', view: 'ops', tab: 'set', desc: '현황판 · 직원 계정(옛 화면) · 기타' }] }
  ];

  /* ───────── 태블릿(브라우저)용 기기 열쇠 ─────────
     서명 전용 P-256 키를 '밖으로 꺼낼 수 없게(extractable:false)' 만들어 이 브라우저의 IndexedDB 에 둔다.
     서버는 PC 와 똑같이 공개키 → 기기 번호, 1회용 값 서명으로 이 기기임을 확인한다. */
  function b64u(buf) { var u = new Uint8Array(buf), s = ''; for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function b64ud(s) { s = String(s || '').replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; }
  function browserHost() {
    var DBN = 'caro-field', ST = 'keys', KID = 'device', keyP = null;
    var NOSTORE = '이 브라우저는 기기 열쇠를 저장할 수 없습니다 — 사생활 보호(시크릿) 모드라면 끄고, 아이패드는 홈 화면 아이콘으로 여세요.';
    function idb() {
      return new Promise(function (res, rej) {
        var r; try { r = indexedDB.open(DBN, 1); } catch (e) { rej(new Error(NOSTORE)); return; }
        r.onupgradeneeded = function () { try { r.result.createObjectStore(ST); } catch (e) {} };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(new Error(NOSTORE)); };
        r.onblocked = function () { rej(new Error('기기 열쇠 저장소가 다른 창에서 쓰이고 있습니다. 다른 CARO 현장 창을 닫고 다시 여세요.')); };
      });
    }
    function tx(db, mode, fn) {
      return new Promise(function (res, rej) {
        var t; try { t = db.transaction(ST, mode); } catch (e) { rej(new Error(NOSTORE)); return; }
        var r = fn(t.objectStore(ST));
        t.oncomplete = function () { res(r ? r.result : undefined); };
        t.onerror = function () { rej(new Error(NOSTORE)); }; t.onabort = function () { rej(new Error(NOSTORE)); };
      });
    }
    function devId(pub) {
      var raw = new Uint8Array(65); raw[0] = 4; raw.set(new Uint8Array(b64ud(pub.x)), 1); raw.set(new Uint8Array(b64ud(pub.y)), 33);
      return crypto.subtle.digest('SHA-256', raw).then(function (h) { return b64u(h).slice(0, 32); });
    }
    function load() {
      if (keyP) return keyP;
      keyP = (function () {
        if (!window.isSecureContext || !window.crypto || !crypto.subtle) return Promise.reject(new Error('보안 연결(https)에서만 열 수 있습니다.'));
        if (!window.indexedDB) return Promise.reject(new Error(NOSTORE));
        var db;
        return idb().then(function (d) { db = d; return tx(db, 'readonly', function (s) { return s.get(KID); }); }).then(function (rec) {
          if (rec && rec.priv && rec.pub && rec.pub.x && rec.pub.y) return rec;
          return crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']).then(function (kp) {
            return crypto.subtle.exportKey('jwk', kp.publicKey).then(function (j) {
              var nr = { priv: kp.privateKey, pub: { kty: 'EC', crv: 'P-256', x: j.x, y: j.y }, at: Date.now(), v: 1 };
              return tx(db, 'readwrite', function (s) { return s.put(nr, KID); })
                .then(function () { return tx(db, 'readonly', function (s) { return s.get(KID); }); })
                .then(function (back) { if (!back || !back.priv || !back.pub) throw new Error(NOSTORE); return back; });
            });
          });
        }).then(function (rec) {
          try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
          var pub = { kty: 'EC', crv: 'P-256', x: rec.pub.x, y: rec.pub.y };
          return devId(pub).then(function (id) { return { id: id, priv: rec.priv, pub: pub }; });
        });
      })();
      keyP.catch(function () { keyP = null; });
      return keyP;
    }
    function label() {
      var ua = navigator.userAgent || '';
      if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return '아이패드';
      if (/SM-[TXP]\d|Galaxy Tab|GT-P\d/i.test(ua)) return '갤럭시 탭';
      if (/Android/.test(ua)) return /Mobile/.test(ua) ? '안드로이드 휴대폰' : '안드로이드 태블릿';
      if (/iPhone/.test(ua)) return '아이폰';
      return '태블릿';
    }
    function osName() {
      var ua = navigator.userAgent || '', m;
      var os = (m = /Android ([\d.]+)/.exec(ua)) ? 'Android ' + m[1] : (m = /OS (\d+)[_\d]* like Mac OS X/.exec(ua)) ? 'iPadOS ' + m[1] : /Macintosh/.test(ua) ? 'iPadOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
      var br = (m = /SamsungBrowser\/(\d+)/.exec(ua)) ? 'Samsung Internet ' + m[1] : (m = /(?:Chrome|CriOS)\/(\d+)/.exec(ua)) ? 'Chrome ' + m[1] : (m = /Version\/(\d+)[\d.]* .*Safari/.exec(ua)) ? 'Safari ' + m[1] : (m = /Firefox\/(\d+)/.exec(ua)) ? 'Firefox ' + m[1] : '';
      return (os + (os && br ? ' · ' : '') + br).slice(0, 80);
    }
    var SIGN_RX = /^(enroll|session|unlock)\|[A-Za-z0-9_-]{32}\|([A-Za-z0-9_-]{32})\|[A-Za-z0-9:._-]{1,128}$/;
    return {
      ok: true, browser: true,
      hello: function () { return load().then(function (r) { return { deviceId: r.id, pub: r.pub, keyStorage: 'browser', pcName: label(), osUser: '', os: osName(), appVersion: VER, kind: 'tablet', feats: [] }; }); },
      sign: function (msg) {
        return load().then(function (r) {
          var m = SIGN_RX.exec(String(msg || '')); if (!m || m[2] !== r.id) throw new Error('서명할 수 없는 값입니다.');
          return crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, r.priv, new TextEncoder().encode(msg)).then(b64u);
        });
      },
      exit: function () {},
      external: function (url) { try { window.open(url, '_blank', 'noopener'); } catch (e) {} },
      full: function () { return Promise.resolve(false); }
    };
  }

  /* ───────── Windows 프로그램(호스트)과 말하기 ───────── */
  var Host = FIELD ? browserHost() : (function () {
    var wv = window.chrome && window.chrome.webview, seq = 0, pend = {};
    if (wv) wv.addEventListener('message', function (e) {
      var m = e.data; if (typeof m === 'string') { try { m = JSON.parse(m); } catch (x) { return; } }
      if (!m) return;
      if (m.id && pend[m.id]) { var p = pend[m.id]; delete pend[m.id]; if (m.error) p.rej(new Error(m.error)); else p.res(m); return; }
      if (m.t === 'fullscreen') { try { if (window.__caroFull) window.__caroFull(!!m.on); } catch (x) {} return; }
      if (m.t === 'update-ready') newScreen(String(m.v || ''));
    });
    function call(t, data, ms) {
      return new Promise(function (res, rej) {
        if (!wv) { rej(new Error('no-host')); return; }
        var id = 'h' + (++seq); pend[id] = { res: res, rej: rej };
        try { wv.postMessage(Object.assign({ t: t, id: id }, data || {})); } catch (e) { delete pend[id]; rej(e); return; }
        setTimeout(function () { if (pend[id]) { delete pend[id]; rej(new Error('PC 프로그램이 응답하지 않습니다.')); } }, ms || 20000);
      });
    }
    return {
      ok: !!wv,
      hello: function () { return call('hello', null, 30000); },
      sign: function (msg) { return call('sign', { msg: msg }, 30000).then(function (r) { return r.sig; }); },
      exit: function () { try { if (wv) wv.postMessage({ t: 'exit' }); } catch (e) {} },
      external: function (url) { try { if (wv) wv.postMessage({ t: 'openExternal', url: url }); } catch (e) {} },
      full: function (on) { return call('fullscreen', on == null ? {} : { on: !!on }, 8000).then(function (r) { return !!r.on; }); },
      reload: function () { return call('reload', null, 15000); }
    };
  })();

  /* ───────── 상태 ───────── */
  var S = { dev: null, acct: null, session: null, resolver: null, view: null, renewT: null, frames: {}, overview: null, recent: null, recentAt: 0, idleAt: Date.now(), locked: false, menuCount: {} };
  function FB() { return { A: window.FB_AUTH, F: window.FB_FN }; }
  function call(name, data) { return window.FB_CALL(name, data || {}); }
  function waitFirebase() {
    return new Promise(function (res, rej) {
      var n = 0; (function t() { if (window.FB_READY && window.FB_AUTH && window.FB_FN && window.FB_CALL) return res(); if (++n > 150) return rej(new Error('서버(Firebase)에 연결하지 못했습니다. 인터넷 연결을 확인하세요.')); setTimeout(t, 100); })();
    });
  }

  /* ───────── 화면 색 (밝게 / 어둡게) — 품은 화면도 같은 값(caro_theme)을 따른다 ───────── */
  function themeNow() { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
  function themeSet(t, save) {
    t = t === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    if (save !== false) { try { localStorage.setItem(THEME_KEY, t); } catch (e) {} }
    Object.keys(S.frames).forEach(function (k) { try { skinFrame(S.frames[k].querySelector('iframe')); } catch (e) {} });
  }
  function themeToggle() { themeSet(themeNow() === 'dark' ? 'light' : 'dark'); }
  window.addEventListener('storage', function (e) { if (e.key === THEME_KEY && (e.newValue === 'light' || e.newValue === 'dark') && e.newValue !== themeNow()) themeSet(e.newValue, false); });
  ['#gTheme', '#btnTheme'].forEach(function (s) { var b = $(s); if (b) b.addEventListener('click', themeToggle); });

  /* ───────── 시작 · 로그인 화면 ───────── */
  var STEP_NAME = ['비밀번호', 'OTP', FIELD ? '기기 확인' : 'PC 확인'];
  function gate(title, lead, body, step) {
    var g = $('#gate'); g.classList.remove('hide'); $('#app').classList.add('hide');
    var steps = null;
    if (step) {
      steps = el('div', { cls: 'gsteps' });
      STEP_NAME.forEach(function (nm, i) {
        var n = i + 1, st = n < step ? 'done' : n === step ? 'on' : '';
        if (i) steps.appendChild(el('span', { cls: 'gln' + (n <= step ? ' done' : '') }));
        steps.appendChild(el('span', { cls: 'gst ' + st }, el('i', null, n < step ? icon('check') : String(n)), nm));
      });
    }
    var card = el('div', { cls: 'gcard' }, steps,
      title ? el('h1', { text: title }) : null,
      lead ? el('p', { cls: 'lead', text: lead }) : null, body);
    clear($('#gbox')).appendChild(card);
    var f = card.querySelector('input'); if (f) setTimeout(function () { try { f.focus(); } catch (e) {} }, 30);
    return card;
  }
  function keyName(d) { return (d && d.keyStorage === 'tpm') ? 'TPM 보안칩 열쇠' : (d && d.keyStorage === 'browser') ? '기기 보안 열쇠 (꺼낼 수 없는 키)' : '윈도우 보안 저장소 열쇠'; }
  function pcBox(state) {
    var d = S.dev || {};
    return el('div', { cls: 'pcchip' }, icon(FIELD ? 'tab' : 'pc', 'pci'),
      el('div', null, el('b', { text: W.thisDev + ' · ' + (d.pcName || W.dev) }), el('small', { text: keyName(d) + ' · ' + W.no + ' ' + String(d.deviceId || '').slice(0, 8) + '…' })),
      state ? el('span', { cls: 'pill ' + (state === '승인됨' ? 'ok' : state === '해제됨' ? 'bad' : 'warn'), text: state }) : null);
  }
  function linkBtn(t, fn) { return el('button', { cls: 'linkbtn', type: 'button', text: t, on: { click: fn } }); }

  function showNoHost() {
    gate('CARO 관리 프로그램에서 여세요', '이 화면은 보안을 위해 사무실 PC에 설치한 CARO 관리 프로그램 안에서만 열립니다.',
      el('div', null, el('p', { style: 'color:var(--sub);font-size:13px;margin:0', text: '크롬 같은 일반 브라우저로는 로그인할 수 없습니다. 설치 파일은 대표에게 받으세요.' })));
  }

  function showLogin(msg) {
    S.resolver = null;
    var em = el('input', { cls: 'inp', id: 'lgEm', type: 'text', autocomplete: 'username', spellcheck: 'false', placeholder: '회사 아이디 (@ 앞만) 또는 이메일' });
    var pw = el('input', { cls: 'inp', id: 'lgPw', type: 'password', autocomplete: 'current-password', placeholder: '비밀번호' });
    var err = el('div', { cls: 'err', id: 'lgErr', text: msg || '' });
    var go = el('button', { cls: 'btn pri full', id: 'lgGo', type: 'button' }, '다음', icon('arrow'));
    function submit() {
      var e = normEmail(em.value), p = pw.value;
      if (!e || !p) { err.textContent = '아이디와 비밀번호를 넣으세요.'; return; }
      err.textContent = ''; busy(go, true, '확인 중…');
      var f = FB();
      f.F.signInWithEmailAndPassword(f.A, e, p).then(function () { pw.value = ''; afterPassword(); })
        .catch(function (x) {
          busy(go, false);
          if (x && x.code === 'auth/multi-factor-auth-required') { pw.value = ''; try { S.resolver = f.F.getMultiFactorResolver(f.A, x); } catch (y) { err.textContent = '2단계 인증을 처리하지 못했습니다.'; return; } showOtp(e); return; }
          err.textContent = msgOf(x);
        });
    }
    go.addEventListener('click', submit);
    [em, pw].forEach(function (i) { i.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); }); });
    var reset = linkBtn('비밀번호를 잊었어요', function () {
      var e = normEmail(em.value); if (!e) { err.textContent = '먼저 아이디를 넣으세요.'; return; }
      var f = FB(); f.F.sendPasswordResetEmail(f.A, e).then(function () { err.style.color = 'var(--ok)'; err.textContent = e + ' 로 비밀번호 설정 메일을 보냈습니다.'; })
        .catch(function (x) { err.style.color = ''; err.textContent = msgOf(x); });
    });
    gate('로그인', '회사 계정으로 로그인하세요.', el('div', null, S.dev ? pcBox() : null,
      el('label', { cls: 'fld' }, el('span', { text: '아이디' }), em), el('label', { cls: 'fld' }, el('span', { text: '비밀번호' }), pw), go, err, reset,
      el('div', { cls: 'note', text: FIELD ? '다음 단계에서 휴대폰 인증 앱의 6자리 번호(OTP)를 묻고, 이 태블릿이 대표가 승인한 태블릿인지 확인합니다. 처음 한 번만 하면 다음부터는 지문 · 얼굴 인식으로 엽니다.' : '다음 단계에서 휴대폰 인증 앱의 6자리 번호(OTP)를 묻고, 이 PC가 대표가 승인한 PC인지 확인합니다.' })), 1);
  }
  function normEmail(v) {
    v = String(v || '').trim(); if (!v) return '';
    if (v.toUpperCase() === 'CAROMOBILITY') return OWNER_EMAIL;
    if (v.indexOf('@') < 0) return v.toLowerCase() + '@' + STAFF_DOMAIN;
    return v.toLowerCase();
  }

  function showOtp(email) {
    var code = el('input', { cls: 'inp code', id: 'otp', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', placeholder: '000000' });
    var err = el('div', { cls: 'err' });
    var go = el('button', { cls: 'btn pri full', id: 'otpGo', type: 'button', text: '확인' });
    code.addEventListener('input', function () { code.value = code.value.replace(/\D/g, '').slice(0, 6); if (code.value.length === 6) submit(); });
    function submit() {
      if (code.value.length !== 6) { err.textContent = '6자리를 넣으세요.'; return; }
      var r = S.resolver, f = FB(); if (!r) { showLogin('처음부터 다시 로그인하세요.'); return; }
      var hint = (r.hints || []).filter(function (h) { return h.factorId === 'totp'; })[0];
      if (!hint) { err.textContent = '이 계정은 인증 앱(OTP)이 등록되어 있지 않습니다. 대표에게 2단계 초기화를 요청하세요.'; return; }
      busy(go, true, '확인 중…'); err.textContent = '';
      r.resolveSignIn(f.F.TotpMultiFactorGenerator.assertionForSignIn(hint.uid, code.value)).then(function () { S.resolver = null; afterPassword(); })
        .catch(function (x) { busy(go, false); code.value = ''; err.textContent = msgOf(x); try { code.focus(); } catch (e) {} });
    }
    go.addEventListener('click', submit);
    code.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
    var back = linkBtn('← 다른 계정으로', function () { var f = FB(); Promise.resolve(f.F.signOut(f.A)).catch(function () {}).then(function () { showLogin(); }); });
    gate('OTP 6자리', email + ' — 휴대폰 인증 앱(Google OTP 등)에 뜬 번호를 넣으세요.', el('div', null, code, el('div', { style: 'height:12px' }), go, err, back), 2);
  }

  /* 비밀번호(·OTP) 통과 뒤: OTP 미등록이면 등록부터, 아니면 PC 확인 */
  function afterPassword() {
    var f = FB(), u = f.A.currentUser;
    if (!u) { showLogin(); return; }
    u.getIdTokenResult(true).then(function (r) {
      var c = (r && r.claims) || {};
      var mfa = !!(c.firebase && c.firebase.sign_in_second_factor);
      /* 같은 창 새로고침: 이 PC의 콘솔 세션이 살아 있으면 이어서(PC 서명으로 연장) */
      if (FIELD && !mfa && c.con === 1 && S.dev && c.dev === S.dev.deviceId) { fieldReopen(c); return; }
      var con = c.con === 1 && S.dev && c.dev === S.dev.deviceId && Number(c.sx || 0) > Date.now() + 30000;
      if (mfa || con) { checkPc(); return; }
      var fs = []; try { fs = f.F.multiFactor(u).enrolledFactors || []; } catch (e) {}
      if (fs.length) { Promise.resolve(f.F.signOut(f.A)).catch(function () {}).then(function () { showLogin('OTP 번호까지 넣어 다시 로그인하세요.'); }); return; }
      showMfaEnroll();
    }).catch(function (e) { showLogin(msgOf(e)); });
  }

  function showMfaEnroll() {
    var f = FB(), u = f.A.currentUser;
    var box = el('div', null, el('div', { cls: 'gload' }, el('span', { cls: 'spin' }), ' 인증 앱 등록을 준비하는 중…'));
    gate('인증 앱(OTP) 등록', '이 계정은 아직 2단계 인증이 없습니다. 관리 프로그램은 OTP 가 꼭 필요합니다.', box, 2);
    var mf; try { mf = f.F.multiFactor(u); } catch (e) { clear(box).appendChild(el('div', { cls: 'err', text: '2단계 인증을 지원하지 않는 상태입니다.' })); return; }
    /* 먼저 관리 프로그램을 쓸 수 있는 계정인지 서버에 확인(고객 계정에는 OTP 등록을 띄우지 않는다) — 대표 메일 인증 표시도 이때 */
    call('consoleHello', { deviceId: S.dev.deviceId }).then(function () {
      return Promise.resolve(u.reload ? u.reload() : null).catch(function () {}).then(function () { return u.getIdToken(true); });
    }).then(function () { return mf.getSession(); }).then(function (sess) { return f.F.TotpMultiFactorGenerator.generateSecret(sess); }).then(function (secret) {
      var img = el('img', { alt: 'OTP 등록 QR' });
      try {
        var qr = window.qrcode(0, 'M');
        var url = String(secret.generateQrCodeUrl(u.email, 'CARO-Control')).replace(/[^\x21-\x7e]/g, function (c) { return encodeURIComponent(c); });
        qr.addData(url); qr.make(); img.src = qr.createDataURL(6, 0);
      } catch (e) { img = el('div', { cls: 'secret', text: 'QR 을 그리지 못했습니다 — 아래 키를 앱에 직접 넣으세요.' }); }
      var code = el('input', { cls: 'inp code', type: 'text', inputmode: 'numeric', maxlength: '6', placeholder: '000000' });
      var err = el('div', { cls: 'err' });
      var go = el('button', { cls: 'btn pri full', type: 'button', text: '등록 완료' });
      code.addEventListener('input', function () { code.value = code.value.replace(/\D/g, '').slice(0, 6); });
      go.addEventListener('click', function () {
        if (code.value.length !== 6) { err.textContent = '6자리를 넣으세요.'; return; }
        busy(go, true, '등록하는 중…');
        Promise.resolve(mf.enroll(f.F.TotpMultiFactorGenerator.assertionForEnrollment(secret, code.value), '인증앱')).then(function () {
          return Promise.resolve(f.F.signOut(f.A)).catch(function () {});
        }).then(function () { showLogin('등록했습니다. 이제 비밀번호와 OTP 6자리로 다시 로그인하세요.'); $('#lgErr').style.color = 'var(--ok)'; })
          .catch(function (x) { busy(go, false); code.value = ''; err.textContent = msgOf(x); });
      });
      clear(box);
      add(box, [el('p', { style: 'margin:0 0 8px;color:var(--sub);font-size:13px', text: '① 휴대폰에 인증 앱(Google OTP · Microsoft Authenticator)을 설치하고 QR 을 찍으세요.' }),
        el('div', { cls: 'qrwrap' }, img, el('div', { style: 'flex:1' }, el('div', { style: 'font-size:12px;color:var(--mute);margin-bottom:4px', text: 'QR 이 안 되면 이 키를 직접 입력' }), el('div', { cls: 'secret', text: secret.secretKey }))),
        el('p', { style: 'margin:0 0 8px;color:var(--sub);font-size:13px', text: '② 앱에 뜬 6자리를 넣으세요.' }), code, el('div', { style: 'height:12px' }), go, err]);
    }).catch(function (e) {
      var m = msgOf(e); if (/unverified-email|email/.test(String(e && e.code))) m = '이메일 인증이 안 된 계정입니다. 대표에게 계정을 다시 만들어 달라고 하세요.';
      if (/permission-denied/.test(String(e && e.code))) { failToLogin(e); return; }
      clear(box).appendChild(el('div', { cls: 'err', text: m }));
      box.appendChild(el('button', { cls: 'btn full', type: 'button', text: '처음으로', on: { click: function () { var f2 = FB(); Promise.resolve(f2.F.signOut(f2.A)).catch(function () {}).then(function () { showLogin(); }); } } }));
    });
  }

  /* ───────── 이 PC 확인 → 콘솔 세션 ───────── */
  function checkPc() {
    gate(FIELD ? '이 태블릿 확인' : '이 PC 확인', FIELD ? '대표가 승인한 태블릿인지 확인합니다.' : '대표가 승인한 PC인지 확인합니다.', el('div', null, pcBox(), el('div', { cls: 'gload' }, el('span', { cls: 'spin' }), ' 확인 중…')), 3);
    call('consoleHello', { deviceId: S.dev.deviceId }).then(function (h) {
      S.acct = h;
      if (FIELD && !h.field) { failToLogin({ message: NO_FIELD }); return; }
      if (h.status === 'active') return openSession(h, false);
      if (h.status === 'pending') return showPending();
      return showEnroll(h.status === 'revoked');
    }).catch(function (e) { failToLogin(e); });
  }
  function failToLogin(e) {
    var m = msgOf(e);
    var f = FB(); Promise.resolve(f.F.signOut(f.A)).catch(function () {}).then(function () { showLogin(m); });
  }
  function showEnroll(revoked) {
    var nm = el('input', { cls: 'inp', type: 'text', maxlength: '40', value: (S.dev.pcName || ''), placeholder: FIELD ? '예: 현장 태블릿 1, 세차장 태블릿' : '예: 사무실 관제석, 대표 노트북' });
    var err = el('div', { cls: 'err' });
    var go = el('button', { cls: 'btn pri full', type: 'button', text: S.acct && S.acct.superAdmin ? W.thisDev + ' 등록 (대표 — 바로 승인)' : W.thisDev + ' 등록 요청' });
    go.addEventListener('click', function () {
      busy(go, true, '등록하는 중…'); err.textContent = '';
      var uid = FB().A.currentUser.uid;
      call('consoleHello', { deviceId: S.dev.deviceId }).then(function (h) {
        return Host.sign('enroll|' + h.nonce + '|' + S.dev.deviceId + '|' + uid).then(function (sig) {
          var ed = { pub: S.dev.pub, deviceId: S.dev.deviceId, nonce: h.nonce, sig: sig, name: nm.value.trim(), pcName: S.dev.pcName, osUser: S.dev.osUser,
            keyStorage: S.dev.keyStorage, appVersion: S.dev.appVersion, os: S.dev.os };
          if (FIELD) ed.kind = 'tablet';
          return call('consoleEnroll', ed);
        });
      }).then(function (r) { if (r.status === 'active') checkPc(); else showPending(); })
        .catch(function (e) { busy(go, false); err.textContent = msgOf(e); if (/mfa-required|recent/.test(String(e && e.message))) setTimeout(function () { failToLogin(e); }, 1500); });
    });
    gate(revoked ? '사용이 중지된 ' + W.dev : '처음 쓰는 ' + W.dev, FIELD ? (revoked ? '대표가 이 태블릿을 해제했습니다. 계속 쓰려면 다시 승인을 받아야 합니다.' : '이 태블릿을 등록하고 대표 승인을 받으면 들어갈 수 있습니다.') : (revoked ? '대표가 이 PC를 해제했습니다. 계속 쓰려면 다시 승인을 받아야 합니다.' : '이 PC를 등록하고 대표 승인을 받으면 들어갈 수 있습니다.'),
      el('div', null, pcBox(revoked ? '해제됨' : null), el('label', { cls: 'fld' }, el('span', { text: W.dev + ' 이름 (대표 화면에 보일 이름)' }), nm), go, err,
        el('div', { cls: 'note', text: FIELD ? '기기 열쇠는 이 태블릿의 브라우저 안에서만 쓰이고 밖으로 나가지 않습니다. 등록 요청은 대표 화면의 [PC 승인]에 뜹니다. 아이패드는 먼저 홈 화면에 추가한 뒤 그 아이콘으로 열어서 등록하세요.' : 'PC 열쇠는 이 PC 안(가능하면 TPM 보안칩)에서만 쓰이고 밖으로 나가지 않습니다. 등록 요청은 대표 화면의 [PC 승인]에 뜹니다.' }),
        linkBtn('← 로그아웃', function () { failToLogin({ message: '' }); })), 3);
  }
  var _pendT = null;
  function showPending() {
    var st = el('div', { cls: 'gload', style: 'justify-content:flex-start;min-height:0' }, el('span', { cls: 'spin' }), ' 대표 승인을 기다리는 중… (승인되면 자동으로 들어갑니다)');
    gate('승인 대기', FIELD ? '대표가 [PC 승인] 화면에서 이 태블릿을 승인해야 합니다.' : '대표가 [PC 승인] 화면에서 이 PC를 승인해야 합니다.', el('div', null, pcBox('승인 대기'), st,
      el('div', { cls: 'note', text: FIELD ? '대표에게 태블릿 이름과 기기 번호 앞 8자리를 알려 주세요. 15분이 지나면 보안을 위해 다시 로그인하라고 나옵니다.' : '대표에게 PC 이름과 PC 번호 앞 8자리를 알려 주세요. 15분이 지나면 보안을 위해 다시 로그인하라고 나옵니다.' }),
      linkBtn('← 로그아웃', function () { clearTimeout(_pendT); failToLogin({ message: '' }); })), 3);
    clearTimeout(_pendT);
    _pendT = setTimeout(function poll() {
      call('consoleHello', { deviceId: S.dev.deviceId }).then(function (h) {
        if (h.status === 'active') { checkPc(); return; }
        if (h.status === 'revoked') { showEnroll(true); return; }
        if (!h.mfaLogin) { failToLogin({ message: '승인을 기다리는 동안 15분이 지났습니다. 다시 로그인하세요.' }); return; }
        _pendT = setTimeout(poll, 10000);
      }).catch(function (e) { failToLogin(e); });
    }, 10000);
  }
  function openSession(h, renew) {
    var uid = FB().A.currentUser.uid;
    return Host.sign('session|' + h.nonce + '|' + S.dev.deviceId + '|' + uid).then(function (sig) {
      return call('consoleSession', { deviceId: S.dev.deviceId, nonce: h.nonce, sig: sig });
    }).then(function (s) {
      var f = FB();
      return f.F.signInWithCustomToken(f.A, s.token).then(function () { return s; });
    }).then(function (s) {
      S.session = s; S.acct = Object.assign({}, S.acct || {}, { roles: s.roles, superAdmin: s.superAdmin, name: s.name, email: s.email });
      scheduleRenew(s.renewAfterMs);
      if (!renew) { RN.lost = false; RN.dead = 0; RN.unauth = 0; RN.nextAt = 0; if (FIELD) enterField(); else enterApp(); } else renderFoot();
      return s;
    }).catch(function (e) {
      if (renew) throw e;
      var m = String((e && e.message) || '');
      if (/pending/.test(m)) { showPending(); return; }
      failToLogin(e);
    });
  }
  function scheduleRenew(ms) {
    clearTimeout(S.renewT);
    S.renewT = setTimeout(renew, Math.max(60000, ms || 45 * 60000));
  }
  /* ★[1.2.3] 노트북이 잠들었다 깨면 세션이 이미 끝나 있을 수 있다. 그때 서버 규칙은 실시간 구독을 끊고,
     한 번 끊긴 구독은 저절로 살아나지 않는다 → 깨어난 것을 알아채 바로 연장하고, 끊겼던 화면을 다시 건다. */
  var RN = { busy: false, lost: false, dead: 0, unauth: 0, lastLost: 0, nextAt: 0, tick: Date.now() };
  function sxLeft() { return S.session ? Number(S.session.sx || 0) - Date.now() : 0; }
  function netErr(e) { var c = String((e && e.code) || ''), m = String((e && e.message) || ''); return navigator.onLine === false || /functions\/(internal|unavailable|deadline-exceeded|cancelled|unknown)/.test(c) || /network|fetch|offline/i.test(m + c); }
  function retryRenew(ms) { clearTimeout(S.renewT); RN.nextAt = Date.now() + ms; S.renewT = setTimeout(renew, ms); }
  function markLost() {
    if (!S.session) return; RN.lost = true;
    var n = Date.now(); if (n - RN.lastLost < 60000) return;   // 계속 거부되면 1분에 한 번만 다시 시도
    RN.lastLost = n; setTimeout(renew, 300);
  }
  function resumeData() {
    if (FIELD) { fieldPoll(true); return; }
    dataStart();
    Object.keys(S.frames).forEach(function (k) { try { S.frames[k].remove(); } catch (e) {} });
    S.frames = {};
    var f = findItem(S.view);
    if (f && (f.it.view === 'control' || f.it.view === 'ops')) showFrame(f.it);
    renderFoot('실시간 연결을 다시 이었습니다');
    setTimeout(function () { if (S.session && !RN.lost) renderFoot(); }, 8000);
  }
  function wakeCheck(force) { if (S.session && !RN.busy && (force || (sxLeft() < 10 * 60000 && Date.now() >= RN.nextAt))) renew(); }
  setInterval(function () { var n = Date.now(), gap = n - RN.tick; RN.tick = n; wakeCheck(gap > 60000); }, 5000);
  window.addEventListener('online', function () { wakeCheck(RN.lost || RN.dead > 0); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) wakeCheck(false); });
  function renew() {
    if (!S.session || RN.busy) return;
    RN.busy = true;
    var ended = sxLeft() <= 0;
    call('consoleHello', { deviceId: S.dev.deviceId }).then(function (h) { return openSession(h, true); })
      .then(function () {
        RN.busy = false; RN.dead = 0; RN.unauth = 0; RN.nextAt = 0;
        if (ended || RN.lost) { RN.lost = false; resumeData(); }
      })
      .catch(function (e) {
        RN.busy = false;
        if (!S.session) return;
        if (ended) RN.lost = true;
        var m = String((e && e.message) || ''), c = String((e && e.code) || '');
        /* 막 깨어나 인터넷이 아직 안 붙은 동안 : 로그아웃시키지 않고 잠시 기다린다(끝난 뒤 최대 5분) */
        if (!/relogin/.test(m + c) && (netErr(e) || (/unauthenticated/.test(m + c) && ++RN.unauth <= 4))) {
          if (sxLeft() > 60000) { renderFoot('인터넷 연결을 기다리는 중 — 곧 다시 시도합니다'); retryRenew(20000); return; }
          if (++RN.dead <= 60) { renderFoot('인터넷 연결을 기다리는 중 — 곧 다시 시도합니다'); retryRenew(5000); return; }
        }
        if (/relogin/.test(m + c) && FIELD && S.acct && S.acct.passkey) { fieldLock(false, '마지막으로 확인한 지 12시간이 지났습니다.'); return; }
        if (/relogin|unauthenticated/.test(m + c)) { hardLock('로그인한 지 12시간이 지났습니다. 보안을 위해 다시 로그인하세요.'); return; }
        if (/permission-denied/.test(c)) { hardLock(msgOf(e)); return; }
        renderFoot('세션 연장 실패 — 1분 뒤 다시 시도합니다');
        if (S.session && S.session.sx - Date.now() < 60000) { hardLock('세션이 끝났습니다. 다시 로그인하세요.'); return; }
        scheduleRenew(60000);
      });
  }
  /* 다시 로그인해야 하는 경우: 화면을 지우고 로그인으로 */
  function hardLock(m) {
    clearTimeout(S.renewT); S.session = null; S.overview = null; S.recent = null; S.recentAt = 0; S.menuCount = {};
    dataStop();
    if (FIELD) { fieldStop(); fieldSeen(false); var lk0 = $('#lock'); if (lk0) lk0.remove(); S.locked = false; }
    var pal = $('#pal'); if (pal) pal.remove();
    Object.keys(S.frames).forEach(function (k) { try { S.frames[k].remove(); } catch (e) {} });
    S.frames = {}; clear($('#main'));
    if (S.fullAuto) { S.fullAuto = false; fullSet(false); }
    var f = FB(); Promise.resolve(f.F.signOut(f.A)).catch(function () {}).then(function () { showLogin(m); });
  }

  /* ───────── 실제 데이터 (홈 숫자 · 오늘 할 일 · 메뉴 숫자) ─────────
     역할이 읽을 수 있는 것만 구독한다(규칙과 같은 기준). 고객 이름 · 전화번호는 쓰지 않는다. */
  var D = { resv: null, debts: null, inq: null, acc: null, devs: null, cars: null, bl: null, err: {}, had: {}, unsub: [] };
  function canData(k) {
    if (hasRole('owner')) return true;
    if (k === 'resv') return hasRole('cs') || hasRole('control');
    if (k === 'debts') return hasRole('finance');
    if (k === 'inbox') return hasRole('cs');
    if (k === 'devs') return hasRole('control');
    return k === 'cars';
  }
  function dataStop() { D.unsub.forEach(function (u) { try { u(); } catch (e) {} }); D.unsub = []; ['resv', 'debts', 'inq', 'acc', 'devs', 'cars', 'bl'].forEach(function (k) { D[k] = null; }); D.err = {}; D.had = {}; }
  function dataStart() {
    dataStop();
    var db = window.FB_DB, FN = window.FB_FN;
    if (!db || !FN || typeof FN.onSnapshot !== 'function' || typeof FN.collection !== 'function') return;
    function sub(key, col) {
      try {
        D.unsub.push(FN.onSnapshot(FN.collection(db, col), function (s) {
          var a = []; s.forEach(function (d) { var o = d.data() || {}; o._id = d.id; a.push(o); });
          D[key] = a; D.err[key] = null; D.had[key] = true; dataChanged();
        }, function (e) {
          var was = D.had[key]; D.had[key] = false; D[key] = null; D.err[key] = (e && e.code) || 'error'; dataChanged();
          if (was && /permission-denied|unauthenticated/.test(String(e && e.code))) markLost();   /* ★[1.2.3] 보던 자료가 끊겼다 = 세션이 끝났다 */
        }));
      } catch (e) { D.err[key] = 'error'; }
    }
    sub('cars', 'cars'); sub('bl', 'bl_cars');
    if (canData('resv')) sub('resv', 'reservations');
    if (canData('debts')) sub('debts', 'unpaid_debts');
    if (canData('inbox')) { sub('inq', 'support_inquiries'); sub('acc', 'accident_reports'); }
    if (canData('devs')) sub('devs', 'devices');
  }
  var _dcT = null;
  function dataChanged() { if (_dcT) return; _dcT = setTimeout(function () { _dcT = null; refreshAll(); }, 250); }
  function refreshAll() {
    if (!S.session) return;
    var sm = summary(), todos = todoItems(sm);
    S.menuCount = {
      live: (hasRole('control') ? (sm.off ? sm.off.length : 0) + (sm.late ? sm.late.length : 0) : 0),
      resv: (hasRole('cs') && sm.late) ? sm.late.length : 0,
      inbox: (hasRole('cs') && sm.newInq) ? sm.newInq.length + sm.newAcc.length : 0,
      debt: (hasRole('finance') && sm.debts) ? sm.debts.length : 0,
      pcs: (hasRole('owner') && S.overview) ? (S.overview.pending || 0) : 0
    };
    renderNav();
    var bd = $('#bellDot'); if (bd) bd.classList.toggle('hide', !todos.length);
    var bb = $('#btnBell'); if (bb) bb.title = todos.length ? '오늘 할 일 ' + todos.length + '건' : '오늘 할 일 — 없음';
    if (S.view === 'home') { var v = $('#v-home'); if (v) renderHome(v, sm, todos); }
  }

  /* 운영관리 화면과 같은 기준으로 예약 상태를 센다 */
  function toMs(t) { try { if (!t) return 0; if (t.toDate) return t.toDate().getTime(); if (typeof t === 'number') return t; if (typeof t.seconds === 'number') return t.seconds * 1000; var d = new Date(t); return isNaN(d.getTime()) ? 0 : d.getTime(); } catch (e) { return 0; } }
  function fixedStatus(d) {
    if (d.cancelled) return '취소';
    if (d.returned) return '반납완료';
    var raw = ('' + (d.status || '')).toLowerCase();
    if (raw.indexOf('취소') >= 0 || raw.indexOf('cancel') >= 0) return '취소';
    if (raw.indexOf('반납') >= 0 || raw.indexOf('returned') >= 0 || raw.indexOf('complete') >= 0) return '반납완료';
    if (raw.indexOf('사고') >= 0 || raw.indexOf('고장') >= 0 || raw.indexOf('accident') >= 0 || raw.indexOf('break') >= 0 || raw.indexOf('repair') >= 0 || raw.indexOf('점검') >= 0) return '사고·고장';
    return '';
  }
  function timeStatus(sMs, eMs, now) {
    if (eMs && now > eMs) return '반납지연';
    if (sMs && eMs && now >= sMs && now <= eMs) return '대여중';
    return '예약확정';
  }
  function resvCar(d) {
    if (typeof d.carName === 'string') return d.carName;
    if (typeof d.carTitle === 'string') return d.carTitle;
    var c = d.car;
    if (typeof c === 'string') return c;
    if (c && typeof c === 'object') return c.name || c.carName || c.title || c.model || '차량';
    return '차량';
  }
  function carDocName(c) { return String(c.name || c.model || c._id || '차량'); }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  /* 실시간 관제와 같은 '통신 끊김' 기준(보고 주기 × 2 + 30초) + 홈에서는 1분 더 기다린다 */
  function devOnline(d, now) {
    var ls = toMs(d.lastSeen); if (!ls) return false;
    var vbat = num(d.vbat), batLow = num(d.batLow), protNext = num(d.protNext);
    var lowbat = vbat != null && vbat >= 5 && vbat < ((batLow > 0 ? batLow : 11.6) + 0.05) && d.acc !== true;
    var win = d.prot === true ? (((protNext > 0 ? Math.min(protNext, 300) : 240) + 20) * 60000) : (d.park === true ? 630000 : (lowbat ? 1230000 : 150000));
    if (d.status === 'online' && now - ls < win + 60000) return true;
    return d.status === 'online' && now - liveAt(d) < 180000;      /* ★1.2.35 : 지하에서 자세한 보고가 늦어도 작은 신호가 오면 살아 있는 차 */
  }
  /* 관제 화면이 적어 둔 마지막 작은 신호 시각 (주차장 안의 차만 적힌다) */
  function liveAt(d) { try { var o = JSON.parse(localStorage.getItem('caroUdp_' + d._id) || 'null'); return o && typeof o.at === 'number' ? o.at : 0; } catch (e) { return 0; } }
  function inboxNew(d) { var v = d.status || 'new'; return v === 'received' || v === 'new'; }
  function inboxTs(d) { if (d.createdTs) return d.createdTs; if (d.createdAtMs) return d.createdAtMs; return toMs(d.createdAt); }
  function debtTs(d) { return d.createdTs || d.ts || toMs(d.createdAt) || 0; }
  function summary() {
    var now = Date.now(), d0 = new Date(); d0.setHours(0, 0, 0, 0);
    var t0 = d0.getTime(), t1 = t0 + 86400000, sm = { now: now };
    if (D.resv) {
      var R = D.resv.map(function (d) { var sMs = toMs(d.startAt || d.startTime || d.start), eMs = toMs(d.endAt || d.endTime || d.end); return { id: d._id, car: resvCar(d), sMs: sMs, eMs: eMs, st: fixedStatus(d) || timeStatus(sMs, eMs, now) }; });
      sm.inUse = R.filter(function (r) { return r.st === '대여중' || r.st === '반납지연'; });
      sm.late = R.filter(function (r) { return r.st === '반납지연'; }).sort(function (a, b) { return a.eMs - b.eMs; });
      sm.today = R.filter(function (r) { return r.st !== '취소' && r.sMs >= t0 && r.sMs < t1; });
      sm.soon = R.filter(function (r) { return r.st === '예약확정' && r.sMs > now && r.sMs < now + 2 * 3600000; }).sort(function (a, b) { return a.sMs - b.sMs; });
    }
    if (D.debts) {
      sm.debts = D.debts.filter(function (d) { var st = String(d.status || 'unpaid'); return st === 'unpaid' || st === 'due'; }).sort(function (a, b) { return debtTs(a) - debtTs(b); });
      sm.debtSum = sm.debts.reduce(function (s, d) { return s + (+d.amount || 0); }, 0);
    }
    if (D.inq || D.acc) {
      sm.newInq = (D.inq || []).filter(inboxNew).sort(function (a, b) { return inboxTs(b) - inboxTs(a); });
      sm.newAcc = (D.acc || []).filter(inboxNew).sort(function (a, b) { return inboxTs(b) - inboxTs(a); });
    }
    if (D.devs) sm.off = D.devs.filter(function (d) { var ls = toMs(d.lastSeen); return ls && now - ls < 7 * 86400000 && !devOnline(d, now); });
    if (D.cars || D.bl) {
      var C = (D.cars || []).concat(D.bl || []);
      sm.carsTotal = C.length; sm.blTotal = (D.bl || []).length;
      sm.maint = C.filter(function (c) { return c.status === '점검' || !!(c.staffMove && typeof c.staffMove === 'object' && c.staffMove.mode); });
    }
    return sm;
  }
  function shortId(id) { id = String(id || ''); return id.length > 10 ? id.slice(0, 10) + '…' : id; }
  function devLabel(d) { return String(d.carName || d.plate || d.name || d._id || '기기'); }
  function todoItems(sm) {
    var out = [], now = sm.now;
    if (sm.late && (hasRole('cs') || hasRole('control'))) sm.late.forEach(function (r) {
      out.push({ lvl: 'bad', icon: 'clock', title: '반납 지연 · ' + r.car, sub: '반납 시각 ' + md(r.eMs) + ' · ' + durTxt(now - r.eMs) + ' 지남 · 예약 ' + shortId(r.id), tag: hasRole('cs') ? 'cs' : 'control', acts: [{ t: '예약 보기', go: 'resv' }, { t: '관제', go: 'live' }] });
    });
    if (hasRole('owner') && S.overview) {
      var ov = S.overview;
      if (ov.pending) out.push({ lvl: 'acc', icon: 'pc', title: '승인을 기다리는 PC ' + ov.pending + '대', sub: '직원이 새 PC에서 등록을 요청했습니다 — PC 번호 앞 8자리를 확인하고 승인하세요.', tag: 'owner', acts: [{ t: 'PC 승인', go: 'pcs', pri: true }] });
      var noMfa = (ov.staff || []).filter(function (x) { return x.active && !x.mfa; });
      if (noMfa.length) out.push({ lvl: 'warn', icon: 'shield', title: 'OTP 를 등록하지 않은 직원 ' + noMfa.length + '명', sub: noMfa.map(function (x) { return x.name || x.email; }).join(', ') + ' — 첫 로그인 때 등록 화면이 나옵니다.', tag: 'owner', acts: [{ t: '직원·역할', go: 'staff' }] });
    }
    if (sm.off && hasRole('control')) sm.off.forEach(function (d) {
      out.push({ lvl: 'bad', icon: 'wifi', title: '통신 끊김 · ' + devLabel(d), sub: '마지막 보고 ' + ago(toMs(d.lastSeen)) + (d.prot === true ? ' · 배터리 보호 잠' : '') + ' · 마지막 위치를 관제에서 볼 수 있습니다', tag: 'control', acts: [{ t: '관제 보기', go: 'live' }] });
    });
    if (sm.debts && hasRole('finance')) sm.debts.forEach(function (d) {
      var t = debtTs(d), days = t ? Math.max(0, Math.floor((now - t) / 86400000)) : 0;
      out.push({ lvl: 'warn', icon: 'bill', title: '미납 · ' + won(d.amount) + '원', sub: String(d.title || d.carName || '추가 요금') + (d.carNumber ? ' · ' + d.carNumber : '') + (t ? ' · ' + days + '일째' : ''), tag: 'finance', acts: [{ t: '미납 화면', go: 'debt' }] });
    });
    if (sm.newAcc && hasRole('cs')) sm.newAcc.forEach(function (d) {
      out.push({ lvl: 'bad', icon: 'alert', title: '사고 접수' + (d.carName ? ' · ' + d.carName : ''), sub: (inboxTs(d) ? ago(inboxTs(d)) + ' 접수' : '새로 접수') + ' · 문의함에서 처리', tag: 'cs', acts: [{ t: '문의함', go: 'inbox' }] });
    });
    if (sm.newInq && hasRole('cs')) sm.newInq.forEach(function (d) {
      var t = String((d.category ? '[' + d.category + '] ' : '') + (d.title || '1:1 문의'));
      out.push({ lvl: 'info', icon: 'chat', title: '새 문의 · ' + (t.length > 40 ? t.slice(0, 40) + '…' : t), sub: inboxTs(d) ? ago(inboxTs(d)) + ' 접수' : '새로 접수', tag: 'cs', acts: [{ t: '문의함', go: 'inbox' }] });
    });
    if (sm.soon && hasRole('cs')) sm.soon.forEach(function (r) {
      out.push({ lvl: 'acc', icon: 'cal', title: '곧 출발 · ' + r.car, sub: hm(r.sMs) + ' 시작 (' + durTxt(r.sMs - now) + ' 뒤) · 예약 ' + shortId(r.id), tag: 'cs', acts: [{ t: '예약 보기', go: 'resv' }] });
    });
    if (sm.maint && hasRole('fleet')) sm.maint.forEach(function (c) {
      var mv = c.staffMove && c.staffMove.mode;
      out.push({ lvl: 'warn', icon: 'wrench', title: (mv ? '정비 · 청소 이동 · ' : '점검 중 · ') + carDocName(c), sub: String(c.plate || c.number || '') || '번호 없음', tag: 'fleet', acts: [{ t: '차량 관리', go: 'cars' }] });
    });
    return out;
  }

  /* ───────── 본 화면 ───────── */
  function hasRole(r) { var a = S.acct || {}; return a.superAdmin === true || (a.roles || []).indexOf(r) >= 0; }
  function visibleMenu() {
    var seen = {}, out = [];
    MENU.forEach(function (g) {
      if (g.role && !hasRole(g.role)) return;
      var items = g.items.filter(function (it) { var k = it.view + ':' + (it.tab || it.id); if (seen[k]) return false; seen[k] = 1; return true; });
      if (items.length) out.push({ g: g.g, role: g.role, items: items });
    });
    return out;
  }
  function canGo(id) { var f = findItem(id); if (!f || (f.g.role && !hasRole(f.g.role))) return false; return visibleMenu().some(function (g) { return g.items.some(function (it) { return it.id === id; }); }); }
  /* ★[v1.1.5] 전체 화면 — 로그인하면 자동으로 켜고, 로그아웃하면 끈다. 위쪽 단추 · F11 로 켜고 끈다 (프로그램 v1.1.2 부터) */
  /* ★[1.2.8] 새 화면이 준비됨 — 예전에는 3초 동안만 알려 줘서 놓치기 쉬웠고, 껐다 켜야 바뀌었다. 로그인 전이면 바로 바꾸고, 쓰는 중이면 왼쪽 아래 단추로 바꾼다(로그인은 그대로 이어진다) */
  function reloadOk() { return !!(Host.ok && S.dev && Array.isArray(S.dev.feats) && S.dev.feats.indexOf('reload') >= 0); }
  function applyScreen() { return Host.reload().catch(function (e) { toast('새 화면으로 바꾸지 못했습니다 — 프로그램을 껐다 켜 주세요.'); console.warn('[화면]', e); }); }
  function newScreen(v) {
    var fresh = !!v && v !== S.newV; S.newV = v || S.newV || '';
    if (!S.dev) { setTimeout(function () { newScreen(v); }, 3000); return; }
    if (!S.session && reloadOk() && !$('#otp') && !(($('#lgPw') || {}).value)) { applyScreen(); return; }
    if (S.session) renderFoot(); if (fresh) toast(reloadOk() ? '새 화면 ' + S.newV + ' 이 준비됐습니다 — 왼쪽 아래 [새 화면으로 바꾸기]' : '새 화면 ' + S.newV + ' 을 받았습니다 — 프로그램을 껐다 켜면 바뀝니다');
  }
  function fullOk() { return !!(Host.ok && S.dev && Array.isArray(S.dev.feats) && S.dev.feats.indexOf('fullscreen') >= 0); }
  function fullPaint(on) { S.full = !!on; var b = $('#btnFull'); if (!b) return; b.classList.toggle('on', S.full); b.title = S.full ? '전체 화면 끄기 (F11)' : '전체 화면 (F11)'; b.setAttribute('aria-pressed', S.full ? 'true' : 'false'); }
  window.__caroFull = fullPaint;
  function fullSet(on) { if (!fullOk()) return Promise.resolve(false); return Host.full(on).then(function (v) { fullPaint(v); return v; }, function () { return S.full; }); }
  function fullToggle() { if (fullOk() && S.session) fullSet(!S.full); }
  function enterApp() {
    $('#gate').classList.add('hide'); $('#app').classList.remove('hide');
    var bf = $('#btnFull'); if (bf) bf.classList.toggle('hide', !fullOk());
    if (fullOk() && !S.fullAuto) { S.fullAuto = true; fullSet(true); }
    $('#sbVer').textContent = 'CARO MOBILITY · v' + VER;
    S.overview = null; S.recent = null; S.recentAt = 0;
    renderNav(); renderWho(); renderFoot();
    go('home');
    dataStart();
    if (hasRole('owner')) { refreshOverview(true).catch(function () {}); loadRecent(); }
  }
  function renderNav() {
    var nav = $('#nav'); if (!nav) return;
    var top = nav.scrollTop; clear(nav);
    visibleMenu().forEach(function (g) {
      if (g.g) nav.appendChild(el('div', { cls: 'grp', text: g.g }));
      g.items.forEach(function (it) {
        var n = S.menuCount[it.id];
        var b = el('button', { cls: 'item' + (S.view === it.id ? ' on' : ''), type: 'button', 'data-id': it.id, 'data-n': n ? String(n > 99 ? '99+' : n) : null, title: it.desc ? it.label + ' — ' + it.desc + (n ? ' (' + n + '건)' : '') : null }, icon(it.icon), el('span', { text: it.label }));
        b.addEventListener('click', function () { go(it.id); });
        nav.appendChild(b);
      });
    });
    nav.scrollTop = top;
  }
  function renderWho() {
    var a = S.acct || {}, w = clear($('#who'));
    var nm = a.name || (a.email || '').split('@')[0];
    add(w, [el('div', { cls: 'av', text: (nm || 'C').slice(0, 1).toUpperCase() }), el('div', null, el('b', { text: nm }), el('small', { text: (a.roles || []).map(function (r) { return (ROLES[r] || {}).name || r; }).join(' · ') }))]);
  }
  function renderFoot(warn) {
    var s = S.session, d = S.dev || {}, f = clear($('#sfoot'));
    add(f, [
      el('div', { cls: 'r' }, el('span', { cls: 'dot' + (warn ? ' warn' : '') }), el('b', { text: (s && s.deviceName) || d.pcName || '이 PC' }), s ? el('span', { cls: 'pill ok', text: '승인됨' }) : null),
      el('small', { text: keyName(d) }),
      s ? el('small', { cls: warn ? 'w' : null, text: warn || ('OTP 다시 확인까지 ' + left(s.mfaUntil)) }) : null,
      s && s.enforce === false ? el('small', { cls: 'w', text: '시험 기간 — 크롬 관리자 화면도 열려 있음' }) : null,
      S.newV && !FIELD ? (reloadOk() ? el('button', { cls: 'btn full newscr', type: 'button', text: '새 화면으로 바꾸기 (' + S.newV + ')', on: { click: function () { applyScreen(); } } }) : el('small', { cls: 'w', text: '새 화면 ' + S.newV + ' 준비됨 — 프로그램을 껐다 켜면 바뀝니다' })) : null
    ]);
  }
  function findItem(id) { var r = null; MENU.forEach(function (g) { g.items.forEach(function (it) { if (it.id === id) r = { it: it, g: g }; }); }); return r; }
  function go(id) {
    var f = findItem(id); if (!f) return;
    if (f.g.role && !hasRole(f.g.role)) return;
    var it = f.it; S.view = id;
    $('#title').textContent = it.label; $('#crumb').textContent = f.g.g ? f.g.g : dateKo();
    document.querySelectorAll('#nav .item').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-id') === id); });
    var main = $('#main');
    Array.prototype.forEach.call(main.children, function (c) { c.classList.add('hide'); });
    if (it.view === 'control' || it.view === 'ops') { showFrame(it); return; }
    var v = $('#v-' + it.view);
    if (!v) { v = el('div', { cls: 'view', id: 'v-' + it.view }); main.appendChild(v); }
    v.classList.remove('hide');
    if (it.view === 'home') { renderHome(v); if (hasRole('owner') && Date.now() - S.recentAt > 60000) loadRecent(); return; }
    ({ staff: renderStaff, pcs: renderPcs, audit: renderAudit }[it.view] || function () {})(v);
  }

  /* 품은 화면(관제 · 운영관리): 콘솔과 같은 글꼴 · 색을 입힌다 — 동작 코드는 그대로 */
  function skinFrame(fr) {
    try {
      var w = fr && fr.contentWindow, d = w && w.document;
      if (!d || !d.documentElement || !/\/admin-(control|ops)\.html$/.test(w.location.pathname)) return false;
      d.documentElement.setAttribute('data-theme', themeNow());
      if (!d.head) return false;
      if (!d.getElementById('caro-skin')) { var l = d.createElement('link'); l.id = 'caro-skin'; l.rel = 'stylesheet'; l.href = SKIN; d.head.appendChild(l); }
      if (!w.__caroKeys) { w.__caroKeys = true; d.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openSearch(); } else if (e.key === 'F11') { e.preventDefault(); fullToggle(); } }); }
      return true;
    } catch (e) { return false; }
  }
  function showFrame(it) {
    var key = it.view, main = $('#main'), box = S.frames[key];
    var src = it.view === 'control' ? 'admin-control.html?console=1' : 'admin-ops.html?console=1&tab=' + encodeURIComponent(it.tab || 'resv');
    if (!box) {
      var ld = el('div', { cls: 'loading' }, el('span', { cls: 'spin' }), '화면을 불러오는 중…');
      var fr = el('iframe', { title: it.label, src: src, referrerpolicy: 'same-origin' });
      box = el('div', { cls: 'view frame', id: 'f-' + key }, ld, fr);
      var t0 = Date.now(), tick = setInterval(function () { if (skinFrame(fr) || Date.now() - t0 > 20000) clearInterval(tick); }, 25);
      fr.addEventListener('load', function () {
        skinFrame(fr);
        setTimeout(function () { ld.classList.add('hide'); }, 120);
        /* 불러오는 사이 다른 운영 메뉴를 눌렀으면 그 탭으로 */
        if (box.dataset.tab) { try { fr.contentWindow.postMessage({ caro: 'console-tab', tab: box.dataset.tab }, location.origin); } catch (e) {} }
      });
      S.frames[key] = box; main.appendChild(box);
    } else if (it.view === 'ops') {
      try { box.querySelector('iframe').contentWindow.postMessage({ caro: 'console-tab', tab: it.tab }, location.origin); } catch (e) {}
    }
    if (it.view === 'ops') box.dataset.tab = it.tab || '';
    box.classList.remove('hide');
  }
  $('#btnReload').addEventListener('click', function () {
    if (FIELD) { fieldPoll(true); if (FD.open) loadPhotos(FD.open); return; }
    var f = findItem(S.view); if (!f) return;
    var it = f.it;
    if (it.view === 'control' || it.view === 'ops') {
      var box = S.frames[it.view]; if (box) { box.remove(); delete S.frames[it.view]; }
      showFrame(it);
    } else go(S.view);
  });
  $('#btnBell').addEventListener('click', function () {
    if (FIELD) return;
    go('home');
    setTimeout(function () { var c = $('#todoCard'); if (c) { c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash'); c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }, 60);
  });

  /* ── 홈 ── */
  function pageHead(title, sub, acts) {
    return el('div', { cls: 'phd' }, el('div', null, el('h1', { text: title }), sub ? el('p', null, sub) : null), el('span', { cls: 'sp' }), acts && acts.length ? el('div', { cls: 'acts' }, acts) : null);
  }
  function btnI(t, ic, fn, pri, sm) { return el('button', { cls: 'btn' + (pri ? ' pri' : '') + (sm ? ' sm' : ''), type: 'button', on: { click: fn } }, ic ? icon(ic) : null, t); }
  function dState(keys) {
    var err = null, load = false;
    keys.forEach(function (k) { if (D.err[k]) err = D.err[k]; else if (D[k] == null) load = true; });
    return err ? 'err' : load ? 'load' : 'ok';
  }
  function errTxt(code) { return /permission/.test(String(code)) ? '이 역할로는 볼 수 없음' : '불러오지 못함'; }
  function kpiCards(sm) {
    var out = [], now = sm.now;
    function k(o) {
      var cls = 'k' + (o.cls ? ' ' + o.cls : '') + (o.v == null ? ' dim' : '');
      var b = el(o.go && canGo(o.go) ? 'button' : 'div', { cls: cls, type: o.go && canGo(o.go) ? 'button' : null, title: o.go && canGo(o.go) ? o.l + ' 화면 열기' : null },
        el('div', { cls: 'l' }, icon(o.icon), el('span', { text: o.l })),
        el('div', { cls: 'v' }, o.v == null ? '—' : String(o.v), o.v == null ? null : el('small', { text: o.unit })),
        el('div', { cls: 'f', text: o.f || '' }), el('div', { cls: 'bar' }));
      if (o.go && canGo(o.go)) b.addEventListener('click', function () { go(o.go); });
      out.push(b);
    }
    function val(keys, fn) { var st = dState(keys); return st === 'ok' ? fn() : null; }
    function foot(keys, fn) { var st = dState(keys); if (st === 'err') { var c = null; keys.forEach(function (x) { if (D.err[x]) c = D.err[x]; }); return errTxt(c); } return st === 'load' ? '불러오는 중…' : fn(); }
    var resvGo = hasRole('cs') ? 'resv' : 'live';
    if (canData('resv')) {
      k({ l: '이용 중', icon: 'car', unit: '대', go: hasRole('control') ? 'live' : 'resv', v: val(['resv'], function () { return sm.inUse.length; }), f: foot(['resv'], function () { return sm.carsTotal != null ? '전체 ' + sm.carsTotal + '대 중' : '대여 중 + 반납 지연'; }) });
      if (hasRole('cs')) k({ l: '오늘 예약', icon: 'cal', unit: '건', go: 'resv', v: val(['resv'], function () { return sm.today.length; }), f: foot(['resv'], function () { return sm.soon.length ? '2시간 안에 출발 ' + sm.soon.length + '건' : '오늘 시작 · 취소 제외'; }) });
      var nl = dState(['resv']) === 'ok' ? sm.late.length : 0;
      k({ l: '반납 지연', icon: 'clock', unit: '건', go: resvGo, cls: nl ? 'bad' : '', v: val(['resv'], function () { return sm.late.length; }), f: foot(['resv'], function () { return sm.late.length ? '가장 오래 ' + durTxt(now - sm.late[0].eMs) + ' 지남' : '없음'; }) });
    }
    if (canData('debts')) {
      var nd = dState(['debts']) === 'ok' ? sm.debts.length : 0;
      k({ l: '미납', icon: 'bill', unit: '건', go: 'debt', cls: nd ? 'warn' : '', v: val(['debts'], function () { return sm.debts.length; }), f: foot(['debts'], function () { return '합계 ' + won(sm.debtSum) + '원'; }) });
    }
    if (canData('inbox')) {
      var na = dState(['inq', 'acc']) === 'ok' ? sm.newAcc.length : 0;
      k({ l: '새 문의', icon: 'chat', unit: '건', go: 'inbox', cls: na ? 'bad' : '', v: val(['inq', 'acc'], function () { return sm.newInq.length + sm.newAcc.length; }), f: foot(['inq', 'acc'], function () { return '사고 접수 ' + sm.newAcc.length + '건 포함'; }) });
    }
    if (canData('devs')) {
      var no = dState(['devs']) === 'ok' ? sm.off.length : 0;
      k({ l: '통신 끊김', icon: 'wifi', unit: '대', go: 'live', cls: no ? 'bad' : 'ok', v: val(['devs'], function () { return sm.off.length; }), f: foot(['devs'], function () { return sm.off.length ? '관제에서 마지막 위치 확인' : '모든 기기 정상'; }) });
    }
    if (hasRole('fleet') && !hasRole('owner')) {
      k({ l: '전체 차량', icon: 'car', unit: '대', go: 'cars', v: val(['cars', 'bl'], function () { return sm.carsTotal; }), f: foot(['cars', 'bl'], function () { return '더 블랙 ' + sm.blTotal + '대 포함'; }) });
      var nm2 = dState(['cars', 'bl']) === 'ok' ? sm.maint.length : 0;
      k({ l: '점검 · 정비', icon: 'wrench', unit: '대', go: 'cars', cls: nm2 ? 'warn' : '', v: val(['cars', 'bl'], function () { return sm.maint.length; }), f: foot(['cars', 'bl'], function () { return nm2 ? '차량 관리에서 확인' : '없음'; }) });
    }
    return out;
  }
  function todoCard(todos) {
    var card = el('div', { cls: 'card', id: 'todoCard' }, el('div', { cls: 'ch' }, el('h3', { text: '오늘 할 일' }), el('span', { cls: 'c', text: String(todos.length) })));
    if (!todos.length) {
      card.appendChild(el('div', { cls: 'alldone' }, icon('check'), el('b', { text: '지금 처리할 일이 없습니다' }), el('span', { text: '새 일이 생기면 여기와 왼쪽 메뉴 숫자, 위쪽 종에 바로 뜹니다.' })));
      return card;
    }
    var MAX = 10;
    todos.slice(0, MAX).forEach(function (t) {
      var acts = (t.acts || []).filter(function (a) { return canGo(a.go); });
      card.appendChild(el('div', { cls: 'todo' }, icon(t.icon, 'ti ' + (t.lvl || '')), el('div', { cls: 'tx' }, el('b', { text: t.title }), el('small', { text: t.sub || '' })),
        t.tag ? el('span', { cls: 'tag', text: (ROLES[t.tag] || {}).name || t.tag }) : null,
        el('div', { cls: 'acts' }, acts.map(function (a) { return el('button', { cls: 'btn sm' + (a.pri ? ' pri' : ''), type: 'button', text: a.t, on: { click: function () { go(a.go); } } }); }))));
    });
    if (todos.length > MAX) card.appendChild(el('div', { cls: 'todo more', text: '외 ' + (todos.length - MAX) + '건 — 각 화면에서 확인하세요' }));
    return card;
  }
  function fleetCard(sm) {
    var card = el('div', { cls: 'card' }, el('div', { cls: 'ch' }, el('h3', { text: '차량 상태' }), canGo('live') ? el('button', { cls: 'more', type: 'button', on: { click: function () { go('live'); } } }, '관제', icon('arrow')) : canGo('cars') ? el('button', { cls: 'more', type: 'button', on: { click: function () { go('cars'); } } }, '차량 관리', icon('arrow')) : null));
    if (dState(['cars', 'bl']) !== 'ok') { card.appendChild(el('div', { cls: 'empty' }, dState(['cars', 'bl']) === 'err' ? '차량 정보를 불러오지 못했습니다.' : '불러오는 중…')); return card; }
    var total = sm.carsTotal || 0, maint = sm.maint.length;
    var useK = canData('resv') && dState(['resv']) === 'ok', inUse = useK ? Math.min(sm.inUse.length, total) : 0;
    var avail = Math.max(0, total - inUse - maint);
    var segs = [];
    if (useK) segs.push({ n: inUse, c: 'var(--acc)', l: '이용 중' });
    segs.push({ n: avail, c: 'var(--ok)', l: useK ? '이용 가능' : '운행 가능' });
    segs.push({ n: maint, c: 'var(--warn)', l: '점검 · 정비' });
    if (canData('devs') && dState(['devs']) === 'ok') segs.push({ n: sm.off.length, c: 'var(--bad)', l: '통신 끊김', noBar: true });
    var bars = el('div', { cls: 'bars' });
    segs.forEach(function (s) { if (!s.noBar && s.n > 0 && total > 0) bars.appendChild(el('i', { style: 'width:' + (s.n / total * 100).toFixed(2) + '%;background:' + s.c })); });
    card.appendChild(el('div', { cls: 'fleet' }, bars, el('div', { cls: 'leg' }, segs.map(function (s) { return el('div', null, el('i', { style: 'background:' + s.c }), s.l, el('b', { text: String(s.n) })); })),
      el('div', { style: 'margin-top:10px;font-size:12px;color:var(--mute)', text: '전체 ' + total + '대 (더 블랙 ' + (sm.blTotal || 0) + '대 포함)' + (useK ? '' : ' · 이용 중 숫자는 예약을 볼 수 있는 역할에만 보입니다') })));
    return card;
  }
  function secCard() {
    var s = S.session || {}, d = S.dev || {}, ov = S.overview;
    var card = el('div', { cls: 'card' }, el('div', { cls: 'ch' }, el('h3', { text: '보안' }), el('span', { cls: 'pill ' + (s.enforce === false ? 'warn' : 'ok'), style: 'margin-left:auto', text: s.enforce === false ? '시험 기간' : '보호 중' })));
    var rows = el('div', { cls: 'secl' });
    function row(ic, t, v) { rows.appendChild(el('div', { cls: 'srow' }, icon(ic), el('span', { text: t }), el('b', null, v))); }
    if (hasRole('owner') && ov) {
      var act = (ov.devices || []).filter(function (x) { return x.status === 'active'; }).length;
      var st = (ov.staff || []).filter(function (x) { return x.active; }), mf = st.filter(function (x) { return x.mfa; }).length;
      row('pc', '승인된 PC', act + '대');
      row('clock', '승인 대기', ov.pending ? el('span', { cls: 'pill warn', text: ov.pending + '대' }) : '0대');
      row('shield', 'OTP 등록 직원', mf + ' / ' + st.length + '명');
    }
    row('chip', '이 PC 열쇠', d.keyStorage === 'tpm' ? 'TPM 보안칩' : '윈도우 보안 저장소');
    if (s.mfaUntil) row('phone', 'OTP 다시 확인까지', left(s.mfaUntil));
    card.appendChild(rows);
    return card;
  }
  function recentCard() {
    var card = el('div', { cls: 'card' }, el('div', { cls: 'ch' }, el('h3', { text: '최근 작업' }), el('button', { cls: 'more', type: 'button', on: { click: function () { go('audit'); } } }, '작업 기록', icon('arrow'))));
    var rows = S.recent;
    if (!rows) { card.appendChild(el('div', { cls: 'empty' }, el('span', { cls: 'spin' }), ' 불러오는 중…')); return card; }
    if (!rows.length) { card.appendChild(el('div', { cls: 'empty', text: '아직 기록이 없습니다.' })); return card; }
    var log = el('div', { cls: 'log' });
    rows.slice(0, 6).forEach(function (x) {
      var r = x.result || '', good = /^(ok|login|renew|active|pending)$/.test(r);
      log.appendChild(el('div', { cls: 'lr' }, el('time', { text: hm(x.atMs) }), el('span', null, el('b', { text: (x.email || '—').split('@')[0] }), ' ' + (ACT_NAME[x.action] || x.action)),
        el('span', { cls: 'pill ' + (good ? 'ok' : 'bad'), text: RES_NAME[r] || r })));
    });
    card.appendChild(log);
    return card;
  }
  function linksCard() {
    var tiles = el('div', { cls: 'tiles' });
    visibleMenu().forEach(function (g) {
      g.items.forEach(function (it) {
        if (it.id === 'home') return;
        tiles.appendChild(el('button', { cls: 'tile', type: 'button', on: { click: function () { go(it.id); } } },
          el('div', { cls: 'g', text: g.g || '' }), el('div', { cls: 't' }, icon(it.icon), el('span', { text: it.label })), el('div', { cls: 'd', text: it.desc || '' })));
      });
    });
    return el('div', { cls: 'card' }, el('div', { cls: 'ch' }, el('h3', { text: '내 업무 바로 가기' })), tiles);
  }
  function renderHome(v, sm, todos) {
    sm = sm || summary(); todos = todos || todoItems(sm);
    var a = S.acct || {}, nm = a.name || (a.email || '').split('@')[0];
    var acts = [];
    if (canGo('resv')) acts.push(btnI('예약 보기', 'cal', function () { go('resv'); }, !canGo('live')));
    if (canGo('live')) acts.push(btnI('실시간 관제 열기', 'radar', function () { go('live'); }, true));
    if (!canGo('live') && !canGo('resv')) {
      if (canGo('debt')) acts.push(btnI('미납 · 추가 요금', 'bill', function () { go('debt'); }, true));
      else if (canGo('cars')) acts.push(btnI('차량 관리', 'car', function () { go('cars'); }, true));
    }
    var hello = el('div', { cls: 'phd' }, el('div', null, el('h1', { text: '안녕하세요, ' + nm + '님' }),
      el('p', null, todos.length ? ['지금 확인할 일이 ', el('b', { text: todos.length + '건' }), ' 있습니다.'] : '지금 급한 일은 없습니다. 맡은 역할의 메뉴만 보입니다.'),
      el('div', { cls: 'chips' }, ROLE_ORDER.filter(function (r) { return (a.roles || []).indexOf(r) >= 0; }).map(roleChip))), el('span', { cls: 'sp' }), el('div', { cls: 'acts' }, acts));
    var pad = el('div', { cls: 'pad' }, hello);
    var ks = kpiCards(sm); if (ks.length) pad.appendChild(el('div', { cls: 'kpis' }, ks));
    pad.appendChild(el('div', { cls: 'grid2' }, todoCard(todos), el('div', { cls: 'col' }, fleetCard(sm), secCard(), hasRole('owner') ? recentCard() : linksCard())));
    var st = v.scrollTop; clear(v).appendChild(pad); v.scrollTop = st;
  }
  setInterval(function () { if (S.session && !S.locked) refreshAll(); }, 30000);

  /* ── 대표: 직원·PC 목록 · 최근 작업 불러오기 ── */
  function refreshOverview(quiet) {
    return call('consoleAdmin', { op: 'overview' }).then(function (o) {
      S.overview = o; refreshAll();
      return o;
    }).catch(function (e) { if (!quiet) toast('대표 정보를 불러오지 못했습니다: ' + msgOf(e)); throw e; });
  }
  function loadRecent() {
    S.recentAt = Date.now();
    return call('consoleAdmin', { op: 'audit', limit: 6, before: 0, email: '', action: '' }).then(function (r) {
      S.recent = (r && r.rows) || []; if (S.view === 'home') refreshAll();
    }).catch(function () { S.recent = []; if (S.view === 'home') refreshAll(); });
  }
  setInterval(function () { if (S.session && !S.locked && hasRole('owner')) { refreshOverview(true).catch(function () {}); if (S.view === 'home') loadRecent(); } }, 120000);

  /* ── 대표: 직원·역할 ── */
  function renderStaff(v) {
    var pad = clear(v).appendChild(el('div', { cls: 'pad' }));
    pad.appendChild(pageHead('직원 · 역할', '직원 계정 · 역할(보이는 메뉴) · OTP · 사용 여부를 관리합니다. 역할은 여러 개를 줄 수 있습니다.'));
    var tb = el('div', { cls: 'toolbar' }, el('button', { cls: 'btn pri sm', type: 'button', text: '+ 직원 추가', on: { click: function () { staffDialog(null); } } }),
      el('button', { cls: 'btn sm', type: 'button', text: '다시 불러오기', on: { click: function () { renderStaff(v); } } }));
    pad.appendChild(tb);
    var holder = pad.appendChild(el('div', { cls: 'card' }, el('div', { cls: 'empty' }, el('span', { cls: 'spin' }), ' 불러오는 중…')));
    refreshOverview().then(function (o) {
      var rows = (o.staff || []).slice().sort(function (a, b) { return (b.active ? 1 : 0) - (a.active ? 1 : 0) || String(a.name || a.email).localeCompare(String(b.name || b.email)); });
      var hasOwnerRow = rows.some(function (x) { return x.email === OWNER_EMAIL; });
      var t = el('table', { cls: 'tbl' }, el('thead', null, el('tr', null, ['이름 · 이메일', '역할', 'OTP', '상태', '마지막 로그인', ''].map(function (h) { return el('th', { text: h }); }))));
      var tbd = el('tbody'); t.appendChild(tbd);
      if (!hasOwnerRow) tbd.appendChild(el('tr', null, el('td', null, el('b', { text: '대표' }), el('span', { cls: 'sub', text: o.owner || OWNER_EMAIL })), el('td', null, roleChip('owner')), el('td', { text: '—' }), el('td', null, el('span', { cls: 'chip st-active', text: '사용' })), el('td', { text: '—' }), el('td')));
      rows.forEach(function (x) {
        tbd.appendChild(el('tr', null,
          el('td', null, el('b', { text: x.name || '(이름 없음)' }), el('span', { cls: 'sub', text: x.email + (x.position ? ' · ' + x.position : '') })),
          el('td', null, el('div', { cls: 'kv', style: 'gap:5px' }, (x.roles || []).length ? ROLE_ORDER.filter(function (r) { return x.roles.indexOf(r) >= 0; }).map(roleChip) : el('span', { cls: 'chip', text: '역할 없음' }))),
          el('td', null, x.mfa ? el('span', { cls: 'res-ok', text: '등록됨' }) : el('span', { cls: 'res-warn', text: '미등록' })),
          el('td', null, el('span', { cls: 'chip ' + (x.active ? 'st-active' : 'st-revoked'), text: x.active ? '사용' : '중지' })),
          el('td', { text: x.lastSignIn ? fmtTime(Date.parse(x.lastSignIn)) : '—' }),
          el('td', { cls: 'act' },
            el('button', { cls: 'btn sm', type: 'button', text: '역할', on: { click: function () { staffDialog(x); } } }),
            el('button', { cls: 'btn sm', type: 'button', text: x.active ? '중지' : '재개', on: { click: function () { staffActive(x, !x.active, v); } } }),
            x.mfa ? el('button', { cls: 'btn sm', type: 'button', text: 'OTP 초기화', on: { click: function () { staffMfaReset(x, v); } } }) : null,
            el('button', { cls: 'btn sm ghost', type: 'button', text: '비밀번호 메일', on: { click: function () { staffResetMail(x); } } }))));
      });
      if (!rows.length) tbd.appendChild(el('tr', null, el('td', { colspan: '6', cls: 'empty', text: '등록된 직원이 없습니다. [+ 직원 추가] 로 회사 메일(@' + STAFF_DOMAIN + ') 계정을 만드세요.' })));
      clear(holder).appendChild(t);
      pad.appendChild(el('div', { cls: 'note', text: '역할을 바꾸면 그 직원은 다음 로그인(또는 최대 60분 안의 세션 연장)부터 새 메뉴를 봅니다. 중지하면 데이터 접근이 바로 막힙니다.' }));
    }).catch(function (e) { clear(holder).appendChild(el('div', { cls: 'empty res-bad', text: msgOf(e) })); });
  }
  function modal(title, lead, body, buttons) {
    var m = el('div', { cls: 'modal' });
    var box = el('div', { cls: 'mbox' }, el('h3', { text: title }), lead ? el('p', { text: lead }) : null, body, el('div', { cls: 'btns' }, buttons.map(function (b) { return b; })));
    m.appendChild(box); document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    var f = box.querySelector('input'); if (f) setTimeout(function () { try { f.focus(); } catch (x) {} }, 30);
    return m;
  }
  function confirmBox(title, lead, okText, danger) {
    return new Promise(function (res) {
      var m; var ok = el('button', { cls: 'btn sm ' + (danger ? 'bad' : 'pri'), type: 'button', text: okText || '확인', on: { click: function () { m.remove(); res(true); } } });
      var no = el('button', { cls: 'btn sm', type: 'button', text: '취소', on: { click: function () { m.remove(); res(false); } } });
      m = modal(title, lead, null, [no, ok]);
    });
  }
  function staffDialog(x) {
    var isNew = !x, cur = (x && x.roles) || [];
    var em = isNew ? el('input', { cls: 'inp', type: 'text', placeholder: '아이디 (예: kim → kim@' + STAFF_DOMAIN + ')' }) : null;
    var nm = el('input', { cls: 'inp', type: 'text', maxlength: '60', placeholder: '이름', value: x ? x.name || '' : '' });
    var pos = el('input', { cls: 'inp', type: 'text', maxlength: '40', placeholder: '직책 (선택)', value: x ? x.position || '' : '' });
    var picks = el('div', { cls: 'rolepick' }, ROLE_ORDER.map(function (r) {
      var cb = el('input', { type: 'checkbox', value: r }); cb.checked = cur.indexOf(r) >= 0;
      if (x && x.email === OWNER_EMAIL) cb.disabled = true;
      return el('label', null, cb, el('div', null, el('b', { text: ROLES[r].name }), el('small', { text: ROLES[r].desc })));
    }));
    var err = el('div', { cls: 'err' });
    var save = el('button', { cls: 'btn pri sm', type: 'button', text: isNew ? '추가' : '저장' });
    var m = modal(isNew ? '직원 추가' : '역할 바꾸기 — ' + (x.name || x.email), isNew ? '회사 메일(@' + STAFF_DOMAIN + ')로 계정을 만들고 비밀번호 설정 메일을 보냅니다.' : null,
      el('div', null, em ? el('label', { cls: 'fld' }, el('span', { text: '회사 메일' }), em) : null, el('label', { cls: 'fld' }, el('span', { text: '이름' }), nm), el('label', { cls: 'fld' }, el('span', { text: '직책' }), pos),
        el('div', { style: 'font-size:12px;color:var(--sub);margin:4px 0 6px', text: '역할 (여러 개 고를 수 있음)' }), picks, err),
      [el('button', { cls: 'btn sm', type: 'button', text: '취소', on: { click: function () { m.remove(); } } }), save]);
    save.addEventListener('click', function () {
      var roles = Array.prototype.map.call(picks.querySelectorAll('input:checked'), function (c) { return c.value; });
      var email = isNew ? normEmail(em.value) : x.email;
      if (!email || email.indexOf('@') < 0) { err.textContent = '회사 메일을 넣으세요.'; return; }
      if (isNew && email.split('@')[1] !== STAFF_DOMAIN) { err.textContent = '새 직원은 회사 메일(@' + STAFF_DOMAIN + ')만 만들 수 있습니다.'; return; }
      if (!roles.length) { err.textContent = '역할을 하나 이상 고르세요.'; return; }
      if (roles.indexOf('owner') >= 0 && (!x || x.roles.indexOf('owner') < 0)) { if (!window.confirm('대표 역할은 모든 메뉴와 직원·PC 관리까지 할 수 있습니다. 정말 줄까요?')) return; }
      busy(save, true, '저장하는 중…'); err.textContent = '';
      call('setAdminAccount', { email: email, name: nm.value.trim(), position: pos.value.trim(), role: x ? x.role || '' : '', roles: roles, active: x ? x.active : true, create: isNew })
        .then(function (r) {
          if (isNew && r && r.created) { var f = FB(); return f.F.sendPasswordResetEmail(f.A, email).then(function () { toast(email + ' 계정을 만들고 비밀번호 설정 메일을 보냈습니다.'); }, function () { toast('계정은 만들었지만 메일을 보내지 못했습니다 — [비밀번호 메일] 로 다시 보내세요.'); }); }
          toast('저장했습니다.');
        }).then(function () { m.remove(); renderStaff($('#v-staff')); })
        .catch(function (e) { busy(save, false); err.textContent = msgOf(e); });
    });
  }
  function staffActive(x, on, v) {
    confirmBox(on ? '다시 사용하게 할까요?' : '이 직원을 중지할까요?', (x.name || x.email) + (on ? ' — 다시 로그인할 수 있게 됩니다.' : ' — 바로 데이터 접근이 막히고 프로그램에서 로그아웃됩니다.'), on ? '재개' : '중지', !on).then(function (ok) {
      if (!ok) return;
      call('setAdminAccount', { email: x.email, name: x.name || '', position: x.position || '', role: x.role || '', roles: x.roles || [], active: on })
        .then(function () { toast(on ? '재개했습니다.' : '중지했습니다.'); renderStaff(v); }).catch(function (e) { toast(msgOf(e)); });
    });
  }
  function staffMfaReset(x, v) {
    confirmBox('OTP 를 초기화할까요?', (x.name || x.email) + ' — 휴대폰을 잃어버렸거나 바꿨을 때만. 다음 로그인 때 새 휴대폰으로 다시 등록합니다.', '초기화', true).then(function (ok) {
      if (!ok) return;
      call('resetStaffMfa', { email: x.email }).then(function () { toast('초기화했습니다.'); renderStaff(v); }).catch(function (e) { toast(msgOf(e)); });
    });
  }
  function staffResetMail(x) {
    var f = FB(); f.F.sendPasswordResetEmail(f.A, x.email).then(function () { toast(x.email + ' 로 비밀번호 설정 메일을 보냈습니다.'); }).catch(function (e) { toast(msgOf(e)); });
  }

  /* ── 대표: PC 승인 ── */
  var ST_NAME = { active: '사용 중', pending: '승인 대기', revoked: '해제됨' };
  function renderPcs(v) {
    var pad = clear(v).appendChild(el('div', { cls: 'pad' }));
    pad.appendChild(pageHead('PC 승인', '관리 프로그램을 쓸 수 있는 PC와 현장 태블릿 목록입니다. 승인된 기기에서만 로그인할 수 있습니다.'));
    pad.appendChild(el('div', { cls: 'toolbar' }, el('button', { cls: 'btn sm', type: 'button', text: '다시 불러오기', on: { click: function () { renderPcs(v); } } }),
      el('span', { style: 'color:var(--mute);font-size:12.5px', text: '직원이 새 PC나 태블릿에서 로그인하면 여기 [승인 대기]로 뜹니다.' })));
    var holder = pad.appendChild(el('div', { cls: 'card' }, el('div', { cls: 'empty' }, el('span', { cls: 'spin' }), ' 불러오는 중…')));
    refreshOverview().then(function (o) {
      var t = el('table', { cls: 'tbl' }, el('thead', null, el('tr', null, ['기기', '상태', '열쇠', '요청 · 승인', '마지막 사용', ''].map(function (h) { return el('th', { text: h }); }))));
      var tbd = el('tbody'); t.appendChild(tbd);
      (o.devices || []).forEach(function (d) {
        var mine = S.session && S.dev && d.dev === S.dev.deviceId;
        tbd.appendChild(el('tr', null,
          el('td', null, el('b', { text: d.name || d.pcName || (d.kind === 'tablet' ? '태블릿' : 'PC') }), d.kind === 'tablet' ? el('span', { cls: 'chip field', text: '태블릿', style: 'margin-left:6px' }) : null, mine ? el('span', { cls: 'chip owner', text: '지금 이 PC', style: 'margin-left:6px' }) : null,
            el('span', { cls: 'sub', text: (d.pcName || '') + (d.kind === 'tablet' ? (d.os ? ' · ' + d.os : '') : (d.osUser ? ' · 윈도우 사용자 ' + d.osUser : '')) + ' · 번호 ' + d.dev.slice(0, 8) + '…' })),
          el('td', null, el('span', { cls: 'chip st-' + d.status, text: ST_NAME[d.status] || d.status })),
          el('td', { text: d.keyStorage === 'tpm' ? 'TPM 보안칩' : d.keyStorage === 'browser' ? '기기 브라우저' : '소프트웨어' }),
          el('td', null, el('span', { text: (d.requestedBy || '—').split('@')[0] + ' · ' + fmtTime(d.requestedAtMs) }),
            el('span', { cls: 'sub', text: d.status === 'revoked' ? '해제: ' + (d.revokedBy || '').split('@')[0] + ' · ' + fmtTime(d.revokedAtMs) : d.approvedAtMs ? '승인: ' + (d.approvedBy || '').split('@')[0] + ' · ' + fmtTime(d.approvedAtMs) : '' })),
          el('td', null, el('span', { text: ago(d.lastSeenAtMs) }), el('span', { cls: 'sub', text: (d.lastEmail ? d.lastEmail.split('@')[0] : '') + (d.lastIp ? ' · ' + d.lastIp : '') })),
          el('td', { cls: 'act' },
            d.status !== 'active' ? el('button', { cls: 'btn sm ok', type: 'button', text: '승인', on: { click: function () { pcApprove(d, v); } } }) : null,
            el('button', { cls: 'btn sm', type: 'button', text: '이름', on: { click: function () { pcRename(d, v); } } }),
            d.status === 'active' && !mine ? el('button', { cls: 'btn sm bad', type: 'button', text: '해제', on: { click: function () { pcRevoke(d, v); } } }) : null,
            d.status !== 'active' ? el('button', { cls: 'btn sm ghost', type: 'button', text: '지우기', on: { click: function () { pcDelete(d, v); } } }) : null)));
      });
      if (!(o.devices || []).length) tbd.appendChild(el('tr', null, el('td', { colspan: '6', cls: 'empty', text: '등록된 PC가 없습니다.' })));
      clear(holder).appendChild(t);
      pad.appendChild(el('div', { cls: 'note', text: '해제하면 그 기기는 30초 안에 모든 명령이 거부되고, 쓰던 직원은 로그아웃됩니다. 모르는 요청은 승인하지 말고 [지우기]를 누르세요. 태블릿은 \'현장\' 역할이 있는 직원만 등록할 수 있고, 태블릿에서는 차량 현황 · 정비/청소 이동 · 현장 사진만 됩니다.' }));
    }).catch(function (e) { clear(holder).appendChild(el('div', { cls: 'empty res-bad', text: msgOf(e) })); });
  }
  function pcAct(d, action, extra, v, okMsg) {
    return call('consoleAdmin', Object.assign({ op: 'device', dev: d.dev, action: action }, extra || {})).then(function () { toast(okMsg); renderPcs(v); }).catch(function (e) { toast(msgOf(e)); });
  }
  function pcApprove(d, v) {
    var nm = el('input', { cls: 'inp', type: 'text', maxlength: '40', value: d.name || d.pcName || '' });
    var m; var ok = el('button', { cls: 'btn pri sm', type: 'button', text: '승인', on: { click: function () { m.remove(); pcAct(d, 'approve', { name: nm.value.trim() }, v, d.kind === 'tablet' ? '승인했습니다. 그 태블릿에서 곧 들어갈 수 있습니다.' : '승인했습니다. 그 PC에서 곧 들어갈 수 있습니다.'); } } });
    var tab = d.kind === 'tablet';
    m = modal(tab ? '이 태블릿을 승인할까요?' : '이 PC를 승인할까요?', '요청한 사람: ' + (d.requestedBy || '—') + ' · ' + (tab ? '기기' : 'PC') + ' 번호 앞자리 ' + d.dev.slice(0, 8) + ' — 직원 ' + (tab ? '태블릿' : 'PC') + ' 화면의 번호와 같은지 확인하세요.',
      el('label', { cls: 'fld' }, el('span', { text: tab ? '태블릿 이름' : 'PC 이름' }), nm), [el('button', { cls: 'btn sm', type: 'button', text: '취소', on: { click: function () { m.remove(); } } }), ok]);
  }
  function pcRename(d, v) {
    var nm = el('input', { cls: 'inp', type: 'text', maxlength: '40', value: d.name || '' });
    var m; var ok = el('button', { cls: 'btn pri sm', type: 'button', text: '저장', on: { click: function () { m.remove(); pcAct(d, 'rename', { name: nm.value.trim() }, v, '이름을 바꿨습니다.'); } } });
    m = modal('PC 이름 바꾸기', null, el('label', { cls: 'fld' }, el('span', { text: 'PC 이름' }), nm), [el('button', { cls: 'btn sm', type: 'button', text: '취소', on: { click: function () { m.remove(); } } }), ok]);
  }
  function pcRevoke(d, v) { var tab = d.kind === 'tablet'; confirmBox(tab ? '이 태블릿을 해제할까요?' : '이 PC를 해제할까요?', (d.name || d.pcName) + ' — 바로 사용이 막히고, ' + (tab ? '이 태블릿을' : '이 PC를') + ' 쓰던 직원은 로그아웃됩니다.', '해제', true).then(function (ok) { if (ok) pcAct(d, 'revoke', null, v, '해제했습니다.'); }); }
  function pcDelete(d, v) { confirmBox('목록에서 지울까요?', (d.name || d.pcName) + ' — 다시 쓰려면 그 ' + (d.kind === 'tablet' ? '태블릿' : 'PC') + '에서 새로 등록을 요청해야 합니다.', '지우기', true).then(function (ok) { if (ok) pcAct(d, 'delete', null, v, '지웠습니다.'); }); }

  /* ── 대표: 작업 기록 ── */
  var ACT_NAME = {
    'console.session': '프로그램 로그인', 'console.enroll': 'PC 등록 요청', consoleAdmin: 'PC 관리', setAdminAccount: '직원 · 역할 변경', resetStaffMfa: 'OTP 초기화',
    staffCommand: '차량 명령', staffMove: '차량 이동 기록', staffReturn: '강제 반납', staffSwapCar: '차량 변경', staffCharge: '추가 요금 · 미납', cancelReservation: '예약 취소 · 환불',
    staffRevealPii: '개인정보 열람', staffListCustomers: '회원 목록 보기', staffAudit: '접속 · 내보내기', bizDecide: '비즈 승인 · 거절', bizAdminList: '비즈 목록', bizAdminGet: '비즈 상세',
    bizAdminCompany: '비즈 회사 관리', boardPairCreate: '현황판 연결', boardKeys: '현황판 키', deleteAccount: '회원 탈퇴 처리', myDeviceStatus: '차량 상태 보기', issueCommand: '고객 명령(본인 예약)'
  };
  var RES_NAME = { ok: '성공', login: '로그인', renew: '연장', 'permission-denied': '거부', 'failed-precondition': '조건 안 맞음', 'invalid-argument': '잘못된 값', 'not-found': '없음', 'bad-signature': '위조 서명', unauthenticated: '로그인 필요', error: '오류', pending: '승인 대기', active: '바로 승인', 'resource-exhausted': '횟수 초과' };
  var KEY_NAME = { type: '명령', value: '값', deviceId: '차량 기기', bookNo: '예약번호', carId: '차량', col: '종류', debtId: '미납', action: '처리', kind: '구분', op: '작업', email: '직원', roles: '역할', active: '사용', page: '화면', count: '건수', reason: '사유', amount: '금액', refundPct: '환불률', id: '번호' };
  var PCNAME = {};
  function renderAudit(v) {
    PCNAME = {}; ((S.overview && S.overview.devices) || []).forEach(function (d) { PCNAME[d.dev] = d.name || d.pcName || ''; });
    var pad = clear(v).appendChild(el('div', { cls: 'pad' }));
    pad.appendChild(pageHead('작업 기록', '직원이 서버 기능을 부른 기록입니다 — 누가 · 언제 · 어느 PC에서 · 무엇을 · 결과.'));
    var who = el('input', { cls: 'inp', type: 'text', placeholder: '사람 (이메일)' });
    var what = el('select', { cls: 'inp' }, el('option', { value: '', text: '모든 작업' }), Object.keys(ACT_NAME).map(function (k) { return el('option', { value: k, text: ACT_NAME[k] }); }));
    var holder = el('div', { cls: 'card' });
    var more = el('button', { cls: 'btn sm hide', type: 'button', text: '더 보기' });
    var rows = [], next = 0;
    function load(reset) {
      if (reset) { rows = []; next = 0; clear(holder).appendChild(el('div', { cls: 'empty' }, el('span', { cls: 'spin' }), ' 불러오는 중…')); }
      busy(more, true, '불러오는 중…');
      call('consoleAdmin', { op: 'audit', limit: 150, before: next || 0, email: normEmail(who.value) || '', action: what.value }).then(function (r) {
        rows = rows.concat(r.rows || []); next = r.next || 0; draw(); busy(more, false); more.classList.toggle('hide', !next);
      }).catch(function (e) { busy(more, false); clear(holder).appendChild(el('div', { cls: 'empty res-bad', text: msgOf(e) })); });
    }
    function draw() {
      var t = el('table', { cls: 'tbl' }, el('thead', null, el('tr', null, ['시각', '사람', '작업', '결과', '대상 · 내용', 'PC · IP'].map(function (h) { return el('th', { text: h }); }))));
      var tbd = el('tbody'); t.appendChild(tbd);
      rows.forEach(function (x) {
        var r = x.result || '', good = /^(ok|login|renew|active|pending)$/.test(r);
        var isCon = x.console || /^console\./.test(x.action);
        var dev = x.dev || (/^console\./.test(x.action) ? x.target : '');
        var kv = el('div', { cls: 'kv' }, Object.keys(x.data || {}).filter(function (k) { return !(k === 'deviceId' && x.data[k] === dev) && k !== 'dev'; }).map(function (k) { return el('span', { text: (KEY_NAME[k] || k) + ': ' + x.data[k] }); }));
        if (x.target && x.target !== dev) kv.insertBefore(el('span', { text: '대상: ' + x.target.slice(0, 12) }), kv.firstChild);
        tbd.appendChild(el('tr', null, el('td', { text: fmtTime(x.atMs) }), el('td', { text: (x.email || '—').split('@')[0] }), el('td', { text: ACT_NAME[x.action] || x.action }),
          el('td', null, el('span', { cls: good ? 'res-ok' : 'res-bad', text: RES_NAME[r] || r }), x.msg ? el('span', { cls: 'sub', text: x.msg.slice(0, 60) }) : null),
          el('td', null, kv), el('td', null, el('span', { text: isCon ? 'CARO 관리' + (PCNAME[dev] ? ' · ' + PCNAME[dev] : '') : '웹(크롬)' }), el('span', { cls: 'sub', text: (dev ? dev.slice(0, 8) + '… · ' : '') + (x.ip || '') }))));
      });
      if (!rows.length) tbd.appendChild(el('tr', null, el('td', { colspan: '6', cls: 'empty', text: '기록이 없습니다.' })));
      clear(holder).appendChild(t);
    }
    pad.appendChild(el('div', { cls: 'toolbar' }, who, what, el('button', { cls: 'btn sm pri', type: 'button', text: '찾기', on: { click: function () { load(true); } } })));
    pad.appendChild(holder); pad.appendChild(el('div', { style: 'margin-top:10px' }, more));
    pad.appendChild(el('div', { cls: 'note', text: '서버 기능을 부른 모든 직원 작업(성공 · 거부)이 남습니다. 화면에서 직접 고친 차량 · 요금 · 공지 등은 다음 단계에서 함께 남깁니다.' }));
    if (!FIELD) pad.appendChild(errCard());      /* ★[v1.2.48] */
    more.addEventListener('click', function () { load(false); });
    who.addEventListener('keydown', function (e) { if (e.key === 'Enter') load(true); });
    load(true);
  }

  /* ★[v1.2.48] 이 PC 의 프로그램 오류 — 화면에서 난 오류를 모아 둔 것(caro-err.js). 어디로도 보내지 않는다. 캡처하거나 파일로 저장해 보내면 고칠 수 있다 */
  function errCard() {
    var card = el('div', { cls: 'card', style: 'margin-top:16px' }), E = window.caroErr;
    function draw() {
      var L = E ? E.list().slice().sort(function (a, b) { return b.t - a.t; }) : [];
      clear(card).appendChild(el('div', { cls: 'ch' }, el('h3', { text: '이 PC 의 프로그램 오류 ' + (L.length ? L.length + '가지' : '없음') }),
        L.length ? el('button', { cls: 'more', type: 'button', text: '파일로 저장', on: { click: function () { try { var b = new Blob([JSON.stringify({ ver: VER, at: new Date().toISOString(), errs: L }, null, 1)], { type: 'application/json' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'caro_errors_' + fmtTime(Date.now()).replace(/[^0-9]+/g, '-').replace(/^-|-$/g, '') + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); } catch (e) { toast('저장하지 못했습니다.'); } } } }) : null,
        L.length ? el('button', { cls: 'more', type: 'button', text: '비우기', on: { click: function () { E.clear(); draw(); } } }) : null));
      if (!L.length) { card.appendChild(el('div', { cls: 'empty', text: '모아 둔 오류가 없습니다.' })); return; }
      var tb = el('tbody'), t = el('table', { cls: 'tbl' }, el('thead', null, el('tr', null, ['마지막', '화면', '횟수', '내용'].map(function (h) { return el('th', { text: h }); }))), tb);
      L.slice(0, 20).forEach(function (x) { tb.appendChild(el('tr', null, el('td', { text: fmtTime(x.t) }), el('td', { text: (E.name[x.p] || x.p) + ' · ' + (x.k || '') }), el('td', { text: String(x.n || 1) }), el('td', null, el('span', { text: x.m }), x.w ? el('span', { cls: 'sub', text: x.w }) : null))); });
      card.appendChild(t); if (L.length > 20) card.appendChild(el('div', { cls: 'note', text: '최근 20가지만 보입니다. 나머지는 파일로 저장하면 들어 있습니다.' }));
    }
    draw(); return card;
  }

  /* ───────── 찾기 (Ctrl + K) — 메뉴 · 차량 · 예약번호 ───────── */
  function searchFind(q) {
    q = String(q || '').trim().toLowerCase(); var qs = q.replace(/\s+/g, ''), out = [];
    function hit(h) { h = h.toLowerCase(); return h.indexOf(q) >= 0 || h.replace(/\s+/g, '').indexOf(qs) >= 0; }
    visibleMenu().forEach(function (g) { g.items.forEach(function (it) {
      if (!q || hit(it.label + ' ' + (it.desc || '') + ' ' + (g.g || ''))) out.push({ kind: '메뉴', icon: it.icon, title: it.label, sub: (g.g ? g.g + ' · ' : '') + (it.desc || '홈 화면'), run: function () { go(it.id); } });
    }); });
    if (!q) return out.slice(0, 12);
    var carGo = canGo('live') ? 'live' : canGo('cars') ? 'cars' : canGo('resv') ? 'resv' : null;
    [[D.cars, '차량'], [D.bl, '더 블랙']].forEach(function (p) {
      (p[0] || []).forEach(function (c) {
        var nm = carDocName(c), pl = String(c.plate || c.number || '');
        if (!hit(nm + ' ' + pl + ' ' + c._id)) return;
        out.push({ kind: p[1], icon: 'car', title: nm, sub: [pl || '번호 없음', c.status || ''].filter(Boolean).join(' · '), run: function () { if (carGo) { go(carGo); toast(nm + (pl ? ' (' + pl + ')' : '') + ' — 이 화면에서 찾으세요.'); } else toast('차량 화면을 볼 수 있는 역할이 아닙니다.'); } });
      });
    });
    if (D.resv && qs.length >= 3) {
      var now = Date.now();
      D.resv.forEach(function (d) {
        var id = String(d._id || ''); if (id.toLowerCase().indexOf(qs) < 0) return;
        var sMs = toMs(d.startAt || d.startTime || d.start), eMs = toMs(d.endAt || d.endTime || d.end);
        out.push({ kind: '예약', icon: 'cal', title: '예약 ' + id, sub: resvCar(d) + ' · ' + md(sMs) + ' ~ ' + md(eMs) + ' · ' + (fixedStatus(d) || timeStatus(sMs, eMs, now)), run: function () {
          go(canGo('resv') ? 'resv' : 'live');
          try { navigator.clipboard.writeText(id).then(function () { toast('예약번호 ' + id + ' 를 복사했습니다 — 화면의 찾기 칸에 붙여 넣으세요.'); }, function () {}); } catch (e) {}
        } });
      });
    }
    return out.slice(0, 14);
  }
  function openSearch() {
    if (FIELD) return;
    if (!S.session || S.locked || $('#pal') || $('.modal')) return;
    var inp = el('input', { type: 'text', placeholder: '메뉴 · 차량 이름이나 번호 · 예약번호', spellcheck: 'false', autocomplete: 'off', 'aria-label': '찾기' });
    var list = el('div', { cls: 'plist' });
    var pal = el('div', { cls: 'pal', id: 'pal' }, el('div', { cls: 'pbox', role: 'dialog', 'aria-label': '찾기' }, el('div', { cls: 'phead' }, icon('search'), inp, el('kbd', { text: 'Esc' })), list, el('div', { cls: 'pfoot', text: '↑ ↓ 고르기 · Enter 열기 · Esc 닫기 — 고객 이름 · 전화번호는 찾지 않습니다' })));
    var res = [], sel = 0;
    function close() { pal.remove(); }
    function mark() { Array.prototype.forEach.call(list.querySelectorAll('.pit'), function (b, i) { b.classList.toggle('on', i === sel); if (i === sel) b.scrollIntoView({ block: 'nearest' }); }); }
    function draw() {
      res = searchFind(inp.value); sel = Math.min(sel, Math.max(0, res.length - 1)); clear(list);
      if (!res.length) { list.appendChild(el('div', { cls: 'pempty', text: '찾은 것이 없습니다.' })); return; }
      res.forEach(function (r, i) {
        var b = el('button', { cls: 'pit' + (i === sel ? ' on' : ''), type: 'button' }, icon(r.icon), el('div', { cls: 'tx' }, el('b', { text: r.title }), r.sub ? el('small', { text: r.sub }) : null), el('span', { cls: 'kind', text: r.kind }));
        b.addEventListener('click', function () { close(); r.run(); });
        b.addEventListener('mousemove', function () { if (sel !== i) { sel = i; mark(); } });
        list.appendChild(b);
      });
    }
    inp.addEventListener('input', function () { sel = 0; draw(); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (res.length) { sel = (sel + 1) % res.length; mark(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (res.length) { sel = (sel - 1 + res.length) % res.length; mark(); } }
      else if (e.key === 'Enter') { e.preventDefault(); var r = res[sel]; if (r) { close(); r.run(); } }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    pal.addEventListener('mousedown', function (e) { if (e.target === pal) close(); });
    document.body.appendChild(pal); draw(); setTimeout(function () { try { inp.focus(); } catch (e) {} }, 20);
  }
  $('#btnSearch').addEventListener('click', openSearch);
  document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openSearch(); } });
  document.addEventListener('keydown', function (e) { if (e.key === 'F11') { e.preventDefault(); fullToggle(); } });
  (function () { var b = $('#btnFull'); if (b) b.addEventListener('click', fullToggle); })();

  /* ═════════════ 태블릿 현장 화면 (FIELD) ═════════════
     · 처음 한 번 : 비밀번호 + OTP → 대표가 태블릿 승인 → 지문 · 얼굴(패스키) 등록
     · 그 뒤 : 10분 동안 안 쓰거나 다시 열면 잠금 → 지문 · 얼굴로 열기
       (서버가 패스키 서명과 이 기기 열쇠 서명을 둘 다 확인하고 새 세션을 준다)
     · 보는 것 : 차량 현황(현황판과 같은 자료 · 고객 이름 없음 · 대여 중인 차는 위치 숨김) · 정비/청소 이동 시작 · 끝 · 현장 사진
     · 서버는 태블릿 세션에서 이 기능들만 받는다(TAB_FNS) */
  var NO_FIELD = "이 계정에는 '현장' 역할이 없습니다 — 대표에게 [직원·역할]에서 '현장'을 켜 달라고 하세요.";
  var FD = { v: null, sk: null, feed: null, at: 0, t: null, busy: false, err: '', filter: 'all', q: '', open: null, detail: null, kind: 'before', sheet: null, upBusy: false, pk: null };
  var FL = { prep: null, t: null };
  var FCLS = { ok: 'ok', bad: 'bad', warn: 'warn', use: 'info', gold: 'staff', idle: 'idle' };
  var PH_KIND = [['before', '청소 전'], ['after', '청소 후'], ['maint', '정비'], ['damage', '손상'], ['etc', '기타']];
  var FILTERS = [['all', '전체'], ['wait', '대기'], ['rent', '대여 중'], ['staff', '정비 · 청소'], ['need', '확인'], ['off', '끊김 · 미연결']];

  /* 다시 연 태블릿 : 방금(10분 안) 쓰던 것이면 이어서, 아니면 잠금 화면 */
  function fieldReopen(c) {
    gate('잠금 확인', null, el('div', null, pcBox(), el('div', { cls: 'gload' }, el('span', { cls: 'spin' }), ' 확인 중…')));
    call('consoleHello', { deviceId: S.dev.deviceId }).then(function (h) {
      S.acct = h;
      if (!h.field) { failToLogin({ message: NO_FIELD }); return; }
      if (h.status !== 'active') { failToLogin({ message: (h.status === 'revoked' ? '대표가 이 태블릿을 해제했습니다. ' : '') + '다시 로그인하세요.' }); return; }
      if (Number(c.sx || 0) > Date.now() + 30000 && Date.now() - fieldSeen() < LOCK_MIN * 60000) { openSession(h, false); return; }
      fieldLock(true);
    }).catch(function (e) { failToLogin(e); });
  }

  /* 잠금 화면 — 지문 · 얼굴(패스키)이 있으면 그것으로, 없으면 비밀번호로 */
  function fieldLock(atBoot, msg) {
    var old = $('#lock'); if (old) { if (S.locked) return; old.remove(); }
    if (!atBoot && !S.session) return;
    S.locked = true; fieldPause(); fieldSeen(false); clearTimeout(FL.t); FL.prep = null;
    if (FD.sheet && FD.sheet.mm) FD.sheet.mm.destroy(); pkStop();
    Array.prototype.forEach.call(document.querySelectorAll('.modal,.fsheet,.flight,#pal'), function (n) { n.remove(); });
    FD.open = null; FD.detail = null; FD.sheet = null;
    var a = S.acct || {}, pk = !!a.passkey;
    var err = el('div', { cls: 'err' }), body;
    var lk = el('div', { cls: 'lock flock', id: 'lock' });
    function done(s) { clearTimeout(FL.t); FL.prep = null; fieldUnlocked(s, atBoot, lk); }
    if (pk) {
      var go = el('button', { cls: 'btn pri huge', type: 'button', id: 'fpkGo' }, icon('finger'), '지문 · 얼굴로 열기');
      body = el('div', null, go);
      var prep = function () {
        clearTimeout(FL.t);
        return call('consolePasskey', { op: 'authBegin', deviceId: S.dev.deviceId }).then(function (b) {
          FL.prep = { b: b, at: Date.now() };
          FL.t = setTimeout(function () { if (lk.isConnected) prep().catch(function () {}); }, 90000);   // 1회용 값은 2분 — 미리 받아 둬야 누르자마자 지문 창이 뜬다
          return FL.prep;
        });
      };
      prep().catch(function (e) { err.textContent = pkErr(e); if (/no-passkey/.test(String(e && e.message))) { go.disabled = true; a.passkey = false; } });
      go.addEventListener('click', function () {
        err.textContent = ''; busy(go, true, '지문 · 얼굴 확인 중…');
        var uid = (FB().A.currentUser || {}).uid;
        var p0 = FL.prep && Date.now() - FL.prep.at < 100000 ? Promise.resolve(FL.prep) : prep();
        p0.then(function (pp) {
          FL.prep = null; clearTimeout(FL.t);
          var b = pp.b, o = b.publicKey;
          return navigator.credentials.get({ publicKey: { challenge: b64ud(o.challenge), rpId: o.rpId, timeout: o.timeout, userVerification: o.userVerification || 'required',
            allowCredentials: (o.allowCredentials || []).map(function (x) { return { type: 'public-key', id: b64ud(x.id), transports: x.transports }; }) } }).then(function (cr) {
            if (!cr) throw new Error('지문 · 얼굴 확인을 취소했습니다.');
            return Host.sign('unlock|' + b.nonce + '|' + S.dev.deviceId + '|' + uid).then(function (sig) {
              return call('consolePasskey', { op: 'authFinish', deviceId: S.dev.deviceId, chId: b.chId, nonce: b.nonce, sig: sig,
                credential: { id: cr.id, type: cr.type, response: { clientDataJSON: b64u(cr.response.clientDataJSON), authenticatorData: b64u(cr.response.authenticatorData), signature: b64u(cr.response.signature) } } });
            });
          });
        }).then(function (s) { var f = FB(); return f.F.signInWithCustomToken(f.A, s.token).then(function () { return s; }); })
          .then(done)
          .catch(function (e) { busy(go, false); err.textContent = pkErr(e); if (/no-passkey/.test(String(e && e.message))) { go.disabled = true; a.passkey = false; return; } prep().catch(function () {}); });
      });
    } else {
      var pw = el('input', { cls: 'inp', type: 'password', autocomplete: 'current-password', placeholder: '비밀번호' });
      var go2 = el('button', { cls: 'btn pri full', type: 'button', text: '잠금 풀기' });
      body = el('div', null, pw, el('div', { style: 'height:12px' }), go2);
      var tries = 0, waitUntil = 0;
      var submit = function () {
        if (Date.now() < waitUntil) { err.textContent = Math.ceil((waitUntil - Date.now()) / 1000) + '초 뒤에 다시 하세요.'; return; }
        if (!pw.value) { err.textContent = '비밀번호를 넣으세요.'; return; }
        var f = FB(), u = f.A.currentUser; if (!u) { logout(); return; }
        busy(go2, true, '확인 중…');
        /* 비밀번호만 확인한다 — OTP 가 걸린 계정은 '2단계 필요' 오류가 나면 비밀번호가 맞은 것 */
        f.F.reauthenticateWithCredential(u, f.F.EmailAuthProvider.credential(u.email || a.email, pw.value)).then(function () {
          pw.value = ''; busy(go2, false); hardLock('보안을 위해 다시 로그인하세요.');
        }).catch(function (e) {
          busy(go2, false); pw.value = '';
          if (e && e.code === 'auth/multi-factor-auth-required') {
            tries = 0;
            if (!atBoot && S.session) { done(null); return; }
            busy(go2, true, '세션 여는 중…');   // 다시 연 경우 : 기기 서명으로 세션 이어 받기 (OTP 로그인 뒤 12시간 안)
            call('consoleHello', { deviceId: S.dev.deviceId }).then(function (h) { S.acct = Object.assign({}, S.acct || {}, h); lk.remove(); S.locked = false; return openSession(h, false); })
              .catch(function (x) { busy(go2, false); err.textContent = msgOf(x); });
            return;
          }
          tries++; err.textContent = msgOf(e);
          if (tries >= 5) { tries = 0; waitUntil = Date.now() + 30000; err.textContent = '5번 틀렸습니다. 30초 뒤에 다시 하세요.'; }
        });
      };
      go2.addEventListener('click', submit);
      pw.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
      setTimeout(function () { try { pw.focus(); } catch (e) {} }, 30);
    }
    var lead = msg || (atBoot ? 'CARO 현장을 다시 열었습니다.' : LOCK_MIN + '분 동안 쓰지 않아 잠갔습니다.');
    lk.appendChild(el('div', { cls: 'gcard' },
      el('div', { cls: 'lhd' }, icon('lock'), el('div', null, el('b', { text: '화면 잠김' }), el('small', { text: (a.name ? a.name + ' · ' : '') + (a.email || '') }))),
      el('p', { cls: 'fll', text: lead + (pk ? ' 지문이나 얼굴 인식으로 여세요.' : ' 비밀번호를 넣으세요.') }),
      body, err,
      linkBtn(pk ? '비밀번호와 OTP 로 다시 로그인' : '로그아웃', function () { logout(); })));
    document.body.appendChild(lk);
  }
  function fieldUnlocked(s, atBoot, lk) {
    if (s) {
      S.session = s; S.acct = Object.assign({}, S.acct || {}, { roles: s.roles, superAdmin: s.superAdmin, name: s.name, email: s.email, passkey: true });
      scheduleRenew(s.renewAfterMs);
    }
    S.locked = false; S.idleAt = Date.now(); fieldSeen(true);
    if (lk) lk.remove();
    if (atBoot || !S.fieldOn) enterField(); else { renderWho(); fieldPkBtn(); fieldPoll(); }
  }

  /* 지문 · 얼굴(패스키) 등록 · 지우기 */
  function pkAvail() {
    try {
      if (!window.PublicKeyCredential || !navigator.credentials || typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return Promise.resolve(false);
      return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function pkCreate(b) {
    var o = b.publicKey;
    return navigator.credentials.create({ publicKey: { challenge: b64ud(o.challenge), rp: o.rp, user: { id: b64ud(o.user.id), name: o.user.name, displayName: o.user.displayName },
      pubKeyCredParams: o.pubKeyCredParams, timeout: o.timeout, attestation: o.attestation || 'none', authenticatorSelection: o.authenticatorSelection,
      excludeCredentials: (o.excludeCredentials || []).map(function (x) { return { type: 'public-key', id: b64ud(x.id) }; }) } }).then(function (cr) {
      if (!cr) throw new Error('등록을 취소했습니다.');
      return call('consolePasskey', { op: 'regFinish', deviceId: S.dev.deviceId, chId: b.chId,
        credential: { id: cr.id, type: cr.type, response: { clientDataJSON: b64u(cr.response.clientDataJSON), attestationObject: b64u(cr.response.attestationObject) } } });
    });
  }
  function pkErr(e) {
    var n = e && e.name, m = String((e && e.message) || '');
    if (n === 'NotAllowedError' || n === 'AbortError') return '지문 · 얼굴 확인이 취소되었거나 시간이 지났습니다. 다시 눌러 주세요.';
    if (n === 'InvalidStateError') return '이 태블릿에는 이미 등록되어 있습니다.';
    if (n === 'NotSupportedError' || n === 'SecurityError') return '이 브라우저에서는 지문 · 얼굴 인식을 쓸 수 없습니다.';
    if (/no-passkey/.test(m)) return '이 태블릿에 등록된 지문 · 얼굴이 없습니다 — 아래 [비밀번호와 OTP 로 다시 로그인]을 누르세요.';
    return msgOf(e);
  }
  function fieldPkBtn() {
    var b = $('#btnPk');
    if (!b) {
      b = el('button', { cls: 'ib', id: 'btnPk', type: 'button' }, icon('finger'));
      var lock = $('#btnLock'); if (lock && lock.parentNode) lock.parentNode.insertBefore(b, lock);
      b.addEventListener('click', fieldPkMenu);
    }
    var on = !!(S.acct && S.acct.passkey);
    b.classList.toggle('on', on); b.title = on ? '지문 · 얼굴 잠금 풀기 — 등록됨' : '지문 · 얼굴 잠금 풀기 등록'; b.setAttribute('aria-label', b.title);
  }
  function fieldPkMenu() {
    if (!(S.acct && S.acct.passkey)) { fieldOfferPasskey(true); return; }
    var m, del = el('button', { cls: 'btn sm bad', type: 'button', text: '등록 지우기' });
    var cl = el('button', { cls: 'btn sm', type: 'button', text: '닫기', on: { click: function () { m.remove(); } } });
    m = modal('지문 · 얼굴 잠금 풀기', '이 태블릿에 등록되어 있습니다. 잠기면 지문이나 얼굴 인식으로 엽니다. 다른 직원에게 이 태블릿을 넘길 때는 지우세요.', null, [cl, del]);
    del.addEventListener('click', function () {
      busy(del, true, '지우는 중…');
      call('consolePasskey', { op: 'remove', deviceId: S.dev.deviceId }).then(function () { m.remove(); S.acct.passkey = false; try { sessionStorage.setItem('caro_pk_later', '1'); } catch (e) {} fieldPkBtn(); toast('지웠습니다 — 다음 잠금부터는 비밀번호로 엽니다.'); })
        .catch(function (e) { busy(del, false); toast(msgOf(e)); });
    });
  }
  function fieldOfferPasskey(force) {
    if (!S.session || S.locked || !S.fieldOn) return;
    if (!force && S.acct && S.acct.passkey) return;
    if (!force) { try { if (sessionStorage.getItem('caro_pk_later') === '1') return; } catch (e) {} }
    pkAvail().then(function (ok) {
      if (!S.session || S.locked) return;
      if (!force && (($('.modal')) || (S.acct && S.acct.passkey))) return;   // 다른 창이 떠 있거나 그사이 등록됐으면 묻지 않는다
      if (!ok) { if (force) toast('이 기기에서는 지문 · 얼굴 인식을 쓸 수 없습니다 — 기기 설정에서 화면 잠금과 지문 · 얼굴 인식을 먼저 켜세요.'); return; }
      var prep = null, err = el('div', { cls: 'err' });
      var go = el('button', { cls: 'btn pri sm', type: 'button', id: 'fpkReg' }, icon('finger'), '지금 등록');
      var later = el('button', { cls: 'btn sm', type: 'button', text: '나중에' });
      var m = modal('지문 · 얼굴로 잠금 풀기', LOCK_MIN + '분 동안 쓰지 않으면 화면이 잠깁니다. 등록하면 비밀번호 · OTP 대신 이 태블릿의 지문이나 얼굴 인식으로 바로 엽니다.',
        el('div', null, el('div', { cls: 'fpkart' }, icon('finger')), el('div', { cls: 'note', style: 'margin-top:6px', text: '지문 · 얼굴 자료는 태블릿 밖으로 나가지 않습니다. 서버는 등록된 열쇠의 서명만 확인합니다.' }), err), [later, go]);
      m.id = 'fpkModal';
      later.addEventListener('click', function () { try { sessionStorage.setItem('caro_pk_later', '1'); } catch (e) {} m.remove(); });
      var getPrep = function () { return call('consolePasskey', { op: 'regBegin', deviceId: S.dev.deviceId }).then(function (b) { prep = { b: b, at: Date.now() }; return prep; }); };
      getPrep().catch(function (e) { err.textContent = pkErr(e); });
      go.addEventListener('click', function () {
        err.textContent = ''; busy(go, true, '확인 중…');
        var p0 = prep && Date.now() - prep.at < 100000 ? Promise.resolve(prep) : getPrep();
        p0.then(function (pp) { prep = null; return pkCreate(pp.b); }).then(function () {
          m.remove(); S.acct = Object.assign({}, S.acct || {}, { passkey: true }); fieldPkBtn(); toast('등록했습니다 — 다음부터 지문 · 얼굴로 엽니다.');
        }).catch(function (e) { busy(go, false); err.textContent = pkErr(e); getPrep().catch(function () {}); });
      });
    });
  }

  /* 현장 화면 들어가기 · 자료 받기 */
  function enterField() {
    $('#gate').classList.add('hide'); $('#app').classList.remove('hide');
    document.body.classList.add('field');
    S.fieldOn = true; S.view = 'field'; fieldSeen(true);
    $('#title').textContent = '현장'; $('#crumb').textContent = dateKo();
    $('#sbVer').textContent = 'CARO 현장 · v' + VER;
    renderWho(); renderFoot(); fieldPkBtn();
    var main = clear($('#main'));
    FD.v = el('div', { cls: 'view fview', id: 'v-field' }); main.appendChild(FD.v);
    FD.sk = null; FD.feed = null; FD.open = null; FD.detail = null; FD.err = ''; FD.sheet = null;
    fieldDraw(); fieldPoll();
    setTimeout(function () { fieldOfferPasskey(false); }, 800);
  }
  function fieldPoll() {
    clearTimeout(FD.t);
    if (!S.session || S.locked || !S.fieldOn || document.hidden) return;
    if (FD.busy) { FD.t = setTimeout(fieldPoll, 1500); return; }
    FD.busy = true;
    var k = FD.open, rq = {};
    if (k) { rq.car = k; rq.pkKey = (FD.pk && FD.pk.car === k) ? FD.pk.key : ''; }
    call('fieldBoard', rq).then(function (r) {
      FD.err = ''; FD.feed = r; FD.at = Date.now(); try { gpCars(r.cars || []); } catch (e) { try { console.error(e); } catch (x) {} }
      if (k && FD.open === k) {
        FD.detail = r.detail || null;
        var pk = r.detail && r.detail.pk;
        if (pk) { if (!FD.pk || FD.pk.car !== k) FD.pk = { car: k, key: '', sess: [], live: null }; FD.pk.live = pk.live || null; if (pk.same) FD.pk.key = pk.key; else if (Array.isArray(pk.sess)) { FD.pk.sess = pk.sess; FD.pk.key = pk.key; } }
        else if (r.detail && r.detail.rent) FD.pk = null;
      }
    }, function (e) {
      FD.err = msgOf(e);
      if (/permission-denied|unauthenticated/.test(String((e && e.code) || ''))) return 'stop';
    }).then(function (x) {
      FD.busy = false;
      if (x === 'stop') { hardLock(FD.err); return; }
      if (!S.session || !S.fieldOn) return;
      fieldDraw(); if (FD.open) fieldSheetUpdate();
      if (!S.locked) FD.t = setTimeout(fieldPoll, 20000);
    }).catch(function (e) { FD.busy = false; try { console.error(e); } catch (x) {} });
  }
  function fieldPause() { clearTimeout(FD.t); }
  function fieldStop() {
    clearTimeout(FD.t); clearTimeout(FL.t); FL.prep = null;
    if (FD.sheet && FD.sheet.mm) FD.sheet.mm.destroy(); pkStop(); if (FM.m) { FM.m.destroy(); FM.m = null; FM.box = null; }
    S.fieldOn = false; FD.feed = null; FD.open = null; FD.detail = null; FD.sk = null; FD.sheet = null; FD.busy = false; FD.pk = null;
    Array.prototype.forEach.call(document.querySelectorAll('.fsheet,.flight,#fpkModal'), function (n) { n.remove(); });
    document.body.classList.remove('field');
  }

  /* 목록 */
  function fieldIn(c, fl) {
    if (fl === 'wait') return !c.rent && !c.staff && c.st !== 'off' && c.st !== 'none';
    if (fl === 'rent') return !!c.rent;
    if (fl === 'staff') return !!c.staff;
    if (fl === 'need') return c.need > 0;
    if (fl === 'off') return c.st === 'off' || c.st === 'none';
    return true;
  }
  function fieldGroup(c) { return c.staff ? 0 : (c.st === 'off' || c.st === 'none') ? 3 : c.rent ? 2 : 1; }
  function fieldCar(k) { var f = FD.feed; if (!f || !k) return null; for (var i = 0; i < (f.cars || []).length; i++) if (f.cars[i].k === k) return f.cars[i]; return null; }
  function carCol(k) { return String(k || '').charAt(0) === 'B' ? 'bl_cars' : 'cars'; }
  function carIdOf(k) { return String(k || '').slice(2); }
  function carTone(c) { return FCLS[c.c] || 'idle'; }
  function staffName(m) { return m === 'clean' ? '청소 이동' : '정비 이동'; }
  function floorKo(fl) { if (fl == null || !isFinite(fl)) return ''; var f = Math.round(fl * 2) / 2; return f >= 1 ? '지상 ' + f + '층' : '지하 ' + (1 - f) + '층'; }
  function agoSec(s) { if (s == null) return '—'; if (s < 60) return '방금'; if (s < 3600) return Math.floor(s / 60) + '분 전'; if (s < 86400) return Math.floor(s / 3600) + '시간 전'; return Math.floor(s / 86400) + '일 전'; }
  function hh(h) { var m = Math.round(h * 60); return p2(Math.floor(m / 60) % 24) + ':' + p2(m % 60); }
  function sigBars(n) {
    var s = el('span', { cls: 'fsig', title: n < 0 ? '신호 세기 모름' : '통신 신호 ' + n + '/4' });
    for (var i = 1; i <= 4; i++) s.appendChild(el('i', { cls: n >= i ? 'on' : null, style: 'height:' + (3 + i * 2.25) + 'px' }));
    return s;
  }
  function metaChips(c) {
    var a = [];
    if (c.vbat != null) a.push(el('span', { cls: 'fchip' + (c.vbat >= 5 && c.vbat < 11.6 && !c.nap ? ' warn' : ''), title: '차 배터리 전압' }, icon('bat'), c.vbat >= 5 ? c.vbat.toFixed(1) + 'V' : '측정 안 됨'));
    if (c.fuel != null) a.push(el('span', { cls: 'fchip' + (c.fuel <= 15 ? ' warn' : ''), title: '연료' }, icon('fuel'), c.fuel + '%'));
    if (c.soc != null) a.push(el('span', { cls: 'fchip' + (c.soc <= 20 && c.chg !== 3 ? ' warn' : ''), title: '주행 배터리' }, icon('fuel'), c.soc + '%' + (c.chg === 3 ? ' 충전 중' : '')));   // ★[1.2.28] 전기차
    if (!c.rent && c.inPark && c.floor != null) a.push(el('span', { cls: 'fchip', title: '주차장 층' }, icon('layers'), floorKo(c.floor)));
    if (c.st !== 'none') a.push(el('span', { cls: 'fchip', title: '통신 신호' }, sigBars(c.sig)));
    if (c.age != null && c.st !== 'none') a.push(el('span', { cls: 'fchip mute', title: '마지막 보고' }, icon('clock'), agoSec(c.age)));
    return a;
  }
  function evTxt(c) { var a = c.socAge; return c.soc == null ? '아직 못 읽음' : c.soc + '%' + ({ 2: ' · 충전기 꽂음', 3: ' · 충전 중', 4: ' · 충전 다 됨' }[c.chg] || '') + (a != null && a >= 600 ? ' · ' + agoSec(a) : ''); }   // ★[1.2.28]
  function dayBar(c) {
    var f = FD.feed || {}, h0 = f.h0 || 6, h1 = f.h1 || 24, sp = Math.max(1, h1 - h0), now = f.nowH;
    var bar = el('div', { cls: 'fbar', title: '오늘 대여 (' + h0 + '시 ~ ' + h1 + '시)' });
    (c.bars || []).forEach(function (b) {
      var a = Math.max(h0, b[0]), z = b[1] < 0 ? (now != null ? now : h1) : Math.min(h1, b[1]); if (!(z > a)) return;
      bar.appendChild(el('i', { cls: 'b-' + b[2], style: 'left:' + ((a - h0) / sp * 100).toFixed(2) + '%;width:' + ((z - a) / sp * 100).toFixed(2) + '%' }));
    });
    if (now != null && now >= h0 && now <= h1) bar.appendChild(el('b', { cls: 'now', style: 'left:' + ((now - h0) / sp * 100).toFixed(2) + '%' }));
    return bar;
  }
  function fieldCard(c) {
    return el('button', { cls: 'fcar c-' + carTone(c), type: 'button', 'data-k': c.k, on: { click: function () { fieldOpen(c.k); } } },
      el('div', { cls: 'fh' }, el('i', { cls: 'fdot' }), el('div', { cls: 'fn' }, el('b', { text: c.name || '차량' }), el('small', { text: c.plate || ' ' })),
        c.staff ? el('span', { cls: 'pill staff', text: staffName(c.staff) }) : c.rent ? el('span', { cls: 'pill info', text: '대여 중' }) : null,
        c.immob ? el('span', { cls: 'pill bad', text: '시동 차단' }) : null),
      el('div', { cls: 'fm', text: c.main || '' }),
      el('div', { cls: 'fs', text: c.sub || ' ' }),
      el('div', { cls: 'fchips' }, metaChips(c)),
      dayBar(c));
  }
  function fieldDraw() {
    var v = FD.v; if (!v || !S.fieldOn) return;
    if (!FD.sk) {
      var q = el('input', { cls: 'inp fq', type: 'search', placeholder: '차 이름 · 번호판으로 찾기', value: FD.q, autocomplete: 'off', enterkeyhint: 'search', 'aria-label': '차 찾기' });
      q.addEventListener('input', function () { FD.q = q.value; fieldCars(); });
      FD.sk = { kpi: el('div', { cls: 'fkpis' }), map: el('div', { cls: 'fmap', id: 'fMapBox' }), mapN: el('small', { cls: 'fmapn' }), top: el('div', { cls: 'fcols' }), stamp: el('small', { cls: 'fstamp' }), grid: el('div', { cls: 'fgrid', id: 'fGrid' }), q: q };
      clear(v).appendChild(el('div', { cls: 'fpad' }, FD.sk.kpi,
        el('div', { cls: 'fbox fmapcard' }, el('div', { cls: 'fhd' }, icon('map'), el('b', { text: '지도' }), el('span', { cls: 'fmapsub', text: '대여 안 나간 차 · 점을 누르면 자세히' }), FD.sk.mapN,
          el('button', { cls: 'btn sm fmaphome', type: 'button', text: '전체 보기', on: { click: fmHome } })), FD.sk.map),
        FD.sk.top, el('div', { cls: 'ftool' }, q, FD.sk.stamp), FD.sk.grid));
      fmAttach(FD.sk.map);
    }
    var f = FD.feed, sk = FD.sk;
    if (!f) {
      clear(sk.kpi); clear(sk.top); sk.stamp.textContent = '';
      clear(sk.grid).appendChild(el('div', { cls: 'card fempty' }, FD.err ? el('span', { cls: 'res-bad', text: FD.err }) : [el('span', { cls: 'spin' }), ' 차량 현황을 불러오는 중…']));
      return;
    }
    var cars = f.cars || [], cnt = {};
    FILTERS.forEach(function (x) { cnt[x[0]] = cars.filter(function (c) { return fieldIn(c, x[0]); }).length; });
    clear(sk.kpi);
    FILTERS.forEach(function (x) {
      sk.kpi.appendChild(el('button', { cls: 'fkpi' + (FD.filter === x[0] ? ' on' : '') + (x[0] === 'need' && cnt.need ? ' warn' : ''), type: 'button', 'data-f': x[0], 'aria-pressed': FD.filter === x[0] ? 'true' : 'false',
        on: { click: function () { FD.filter = (FD.filter === x[0] && x[0] !== 'all') ? 'all' : x[0]; fieldDraw(); } } }, el('b', { text: String(cnt[x[0]]) }), el('span', { text: x[1] })));
    });
    clear(sk.top);
    var att = f.att || [], nx = (f.next || []).slice(0, 6);
    sk.top.appendChild(el('div', { cls: 'fbox' }, el('div', { cls: 'fhd' }, icon('alert'), el('b', { text: '확인할 것' }), el('span', { cls: 'pill ' + (att.length ? 'warn' : 'ok'), text: att.length ? att.length + '건' : '없음' })),
      att.length ? att.slice(0, 6).map(function (a) {
        return el('button', { cls: 'frow', type: 'button', on: { click: function () { fieldOpen(a.k); } } }, el('span', { cls: 'pill ' + (a.c === 'bad' ? 'bad' : a.c === 'warn' ? 'warn' : ''), text: a.tag || '' }), el('b', { text: a.title || '' }), el('small', { text: a.metric || '' }), el('span', { cls: 'ft', text: a.text || '' }));
      }) : el('div', { cls: 'fempty', text: '지금 확인할 차가 없습니다.' })));
    sk.top.appendChild(el('div', { cls: 'fbox' }, el('div', { cls: 'fhd' }, icon('clock'), el('b', { text: '다음 출발 · 반납' }), el('span', { cls: 'pill', text: '24시간' })),
      nx.length ? nx.map(function (n) {
        var car = cars.filter(function (c) { return c.name === n.title; })[0];
        return el('button', { cls: 'frow' + (n.late ? ' late' : ''), type: 'button', on: { click: function () { if (car) fieldOpen(car.k); } } }, el('span', { cls: 'pill ' + (n.late ? 'warn' : n.kind === 'out' ? 'info' : ''), text: n.late ? '지연' : n.kind === 'out' ? '출발' : '반납' }), el('b', { text: n.title || '' }), el('small', { text: hm(n.t) }), el('span', { cls: 'ft', text: n.sub || '' }));
      }) : el('div', { cls: 'fempty', text: '24시간 안에 출발 · 반납이 없습니다.' })));
    sk.stamp.textContent = (FD.err ? '갱신 실패 · ' + FD.err + ' · ' : '') + hm(FD.at) + ' 갱신 · 20초마다';
    sk.stamp.classList.toggle('bad', !!FD.err);
    fieldCars();
    try { fmDraw(false); } catch (e) { try { console.error(e); } catch (x) {} }
  }
  function fieldCars() {
    var sk = FD.sk, f = FD.feed; if (!sk || !f) return;
    var q = String(FD.q || '').toLowerCase().replace(/\s+/g, '');
    var list = (f.cars || []).filter(function (c) { return fieldIn(c, FD.filter) && (!q || String((c.name || '') + (c.plate || '')).toLowerCase().replace(/\s+/g, '').indexOf(q) >= 0); });
    list.sort(function (a, b) { return (b.need || 0) - (a.need || 0) || fieldGroup(a) - fieldGroup(b) || String(a.name || '').localeCompare(String(b.name || ''), 'ko'); });
    clear(sk.grid);
    if (!list.length) { sk.grid.appendChild(el('div', { cls: 'card fempty', text: q ? '찾는 차가 없습니다.' : '이 조건에 맞는 차가 없습니다.' })); return; }
    list.forEach(function (c) { sk.grid.appendChild(fieldCard(c)); });
  }

  /* 차 한 대 — 상세 시트 */
  function fieldOpen(k) {
    if (!fieldCar(k)) return;
    if (FD.sheet && FD.sheet.mm) FD.sheet.mm.destroy();
    pkStop(); PKF.car = null; PKF.view = null;
    if (!FD.pk || FD.pk.car !== k) FD.pk = null;
    FD.open = k; FD.detail = null;
    fieldSheet(); fieldPoll(); loadPhotos(k);
  }
  function fieldClose() { if (FD.sheet && FD.sheet.mm) FD.sheet.mm.destroy(); pkStop(); FD.open = null; FD.detail = null; FD.sheet = null; var s = $('#fsheet'); if (s) s.remove(); try { fmDraw(false); } catch (e) {} }
  function fieldSheet() {
    var c = fieldCar(FD.open); if (!c) return;
    var old = $('#fsheet'); if (old) old.remove();
    var X = FD.sheet = { hd: el('div', { cls: 'fshd' }), info: el('div', { cls: 'fsec' }), map: el('div'), pk: el('div', { cls: 'fsec fpk hide', id: 'fPk' }), staff: el('div'), today: el('div', { cls: 'fsec' }), photos: el('div', { cls: 'fphs', id: 'fPh' }), up: el('div', { cls: 'fup' }), staffKey: null, mapKey: null };
    var note = el('input', { cls: 'inp', id: 'fNote', type: 'text', maxlength: '120', placeholder: '메모 (선택) — 예: 뒷좌석 얼룩, 앞 범퍼 긁힘' });
    var kinds = el('div', { cls: 'fkind', role: 'radiogroup', 'aria-label': '사진 종류' });
    PH_KIND.forEach(function (p) {
      var b = el('button', { cls: FD.kind === p[0] ? 'on' : null, type: 'button', role: 'radio', 'data-kind': p[0], 'aria-checked': FD.kind === p[0] ? 'true' : 'false', text: p[1] });
      b.addEventListener('click', function () { FD.kind = p[0]; Array.prototype.forEach.call(kinds.querySelectorAll('button'), function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on ? 'true' : 'false'); }); });
      kinds.appendChild(b);
    });
    var cam = el('button', { cls: 'btn pri', type: 'button', id: 'fCam' }, icon('camera'), '사진 찍기');
    var alb = el('button', { cls: 'btn', type: 'button', id: 'fAlb' }, icon('img'), '앨범에서 고르기');
    var fin = el('input', { type: 'file', accept: 'image/*', cls: 'hide', id: 'fFile' }), fin2 = el('input', { type: 'file', accept: 'image/*', capture: 'environment', cls: 'hide', id: 'fFileCam' });
    [fin, fin2].forEach(function (i) { i.addEventListener('change', function () { var file = i.files && i.files[0]; if (file) sendPhoto(file); try { i.value = ''; } catch (e) {} }); });
    cam.addEventListener('click', function () { fin2.click(); });
    alb.addEventListener('click', function () { fin.click(); });
    var sh = el('div', { cls: 'fsheet', id: 'fsheet' }, el('div', { cls: 'fsback', on: { click: fieldClose } }),
      el('section', { cls: 'fsbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': (c.name || '차량') + ' 상세' }, X.hd,
        el('div', { cls: 'fsb' }, X.info, X.map, X.pk, X.staff, X.today,
          el('div', { cls: 'fsec' }, el('h4', null, icon('camera'), '현장 사진'), kinds, note, el('div', { cls: 'fact', style: 'margin-top:10px' }, cam, alb), X.up, X.photos, fin, fin2))));
    document.body.appendChild(sh);
    fieldSheetUpdate();
  }
  function fieldSheetUpdate() {
    var X = FD.sheet, c = fieldCar(FD.open); if (!X) return;
    if (!c) { fieldClose(); return; }
    clear(X.hd);
    add(X.hd, [el('i', { cls: 'fdot c-' + carTone(c) }),
      el('div', null, el('b', { text: c.name || '차량' }), el('small', { text: (c.plate ? c.plate + ' · ' : '') + (c.main || '') })),
      c.staff ? el('span', { cls: 'pill staff', text: staffName(c.staff) }) : c.rent ? el('span', { cls: 'pill info', text: '대여 중' }) : null,
      el('button', { cls: 'ib', type: 'button', title: '닫기', 'aria-label': '닫기', id: 'fClose', on: { click: fieldClose } }, icon('x'))]);
    var cells = [['지금 상태', c.main || '—'], ['자세히', c.sub || '—'],
      ['차 배터리', c.vbat == null ? '—' : c.vbat >= 5 ? c.vbat.toFixed(1) + 'V' + (c.nap ? ' · 차가 잠듦' : c.vbat < 11.6 ? ' · 방전 주의' : '') : '측정 안 됨'],
      c.ev ? ['주행 배터리', evTxt(c)] : ['연료', c.fuel == null ? '—' : c.fuel + '%'],
      ['위치', c.rent ? '대여 중 — 표시 안 함' : (c.inPark && c.floor != null ? '주차장 ' + floorKo(c.floor) : (c.lat != null ? '아래 지도 단추' : '기록 없음'))],
      ['마지막 보고', c.st === 'none' ? '기기 없음' : agoSec(c.age)]];
    if (c.odo != null) cells.splice(4, 0, ['주행거리', c.odo.toLocaleString('ko-KR') + ' km']);   // ★[1.2.28]
    clear(X.info);
    add(X.info, [el('h4', null, icon('car'), '차량 상태'), el('div', { cls: 'finfo' }, cells.map(function (x) { return el('div', null, el('small', { text: x[0] }), el('b', { text: x[1] })); }))]);
    if (c.immob) X.info.appendChild(el('div', { cls: 'fnote res-bad', text: '시동 차단이 걸려 있습니다 — 풀기는 관제(PC)에서만 할 수 있습니다.' }));
    var mk = [c.rent ? 1 : 0, c.lat != null && c.lng != null ? 1 : 0].join(',');
    if (mk !== X.mapKey) { X.mapKey = mk; if (X.mm) { X.mm.destroy(); X.mm = null; X.mmPin = null; } X.mapBox = null; clear(X.map).appendChild(mapArea(c)); }
    mapAreaUpdate(c);
    pkSection(X.pk, c);
    var sk = [c.staff || '', c.rent ? 1 : 0, c.sub || ''].join(',');
    if (sk !== X.staffKey) { X.staffKey = sk; clear(X.staff).appendChild(staffArea(c)); }
    todayArea(X.today, c);
  }
  function mapArea(c) {
    var X = FD.sheet, box = el('div', { cls: 'fsec' }, el('h4', null, icon('map'), '위치'));
    if (c.rent) { box.appendChild(el('div', { cls: 'fnote', text: '대여 중인 차의 위치는 고객의 위치라서 현장 화면에는 보이지 않습니다. 필요하면 관제에 물어보세요.' })); return box; }
    if (c.lat == null || c.lng == null) { box.appendChild(el('div', { cls: 'fnote', text: '위치 기록이 없습니다.' })); return box; }
    X.mapBox = el('div', { cls: 'fsmap', id: 'fsMap' });
    X.mapNote = el('div', { cls: 'fnote' });
    add(box, [X.mapBox, X.mapNote]);
    return box;
  }
  function mapAreaUpdate(c) {
    var X = FD.sheet; if (!X || !X.mapBox || c.rent || c.lat == null || c.lng == null) return;
    X.mapNote.textContent = (c.inPark && c.floor != null) ? '주차장 ' + floorKo(c.floor) + (c.gp === '옮김' || c.gp === '안에 있음' ? ' — 지도의 점은 기기가 센서로 잰 자리입니다(10m 안팎 다를 수 있음). 들어온 길은 아래 원기둥을 보세요.' : ' — 지하에서는 지도의 점이 입구 쪽에 보일 수 있습니다. 주차장 안 자리는 아래 원기둥을 보세요.') : (!c.live ? '위성 신호가 약해 마지막으로 잡힌 위치입니다.' : '');
    fsMapSet(c);
  }
  function staffArea(c) {
    var box = el('div', { cls: 'fsec' }, el('h4', null, icon('wrench'), '정비 · 청소 이동'));
    if (c.staff) {
      box.appendChild(el('div', { cls: 'fstaff' }, el('b', { text: staffName(c.staff) + ' 중' }), el('span', { text: c.sub || '' })));
      box.appendChild(el('div', { cls: 'fact' }, el('button', { cls: 'btn pri', type: 'button', id: 'fStaffOff', on: { click: function () { staffGo(c, 'off'); } } }, icon('check'), '이동 끝내기')));
      box.appendChild(el('div', { cls: 'fnote', text: '[이동 끝내기]를 눌러야 고객이 다시 빌릴 수 있습니다.' }));
    } else if (c.rent) {
      box.appendChild(el('div', { cls: 'fnote', text: '대여 중인 차는 이동을 시작할 수 없습니다. 반납된 뒤에 누르세요.' }));
    } else {
      box.appendChild(el('div', { cls: 'fact' },
        el('button', { cls: 'btn', type: 'button', id: 'fStaffMaint', on: { click: function () { staffGo(c, 'maint'); } } }, icon('wrench'), '정비 이동 시작'),
        el('button', { cls: 'btn', type: 'button', id: 'fStaffClean', on: { click: function () { staffGo(c, 'clean'); } } }, icon('sparkle'), '청소 이동 시작')));
      box.appendChild(el('div', { cls: 'fnote', text: '시작하면 끝낼 때까지 이 차는 고객이 빌릴 수 없습니다. 3시간이 넘으면 관제 화면에 확인 알림이 뜹니다.' }));
    }
    return box;
  }
  function staffGo(c, mode) {
    var off = mode === 'off';
    confirmBox(off ? '이동을 끝낼까요?' : staffName(mode) + '을 시작할까요?', (c.name || '차량') + (c.plate ? ' ' + c.plate : '') + (off ? ' — 끝내면 고객이 다시 빌릴 수 있습니다.' : ' — 시작하면 끝낼 때까지 고객 대여가 막힙니다.'), off ? '끝내기' : '시작').then(function (ok) {
      if (!ok) return;
      call('staffMove', { col: carCol(c.k), carId: carIdOf(c.k), mode: mode }).then(function (r) {
        if (off) toast(r && r.rentable === false ? '끝냈습니다 — 원래 점검 중이던 차라 대여는 막힌 채로 둡니다.' : '끝냈습니다 — 이제 고객이 빌릴 수 있습니다.');
        else toast(staffName(mode) + '을 시작했습니다' + (r && r.nextText ? ' · 다음 예약 ' + r.nextText : '') + '.');
        fieldPoll();
      }).catch(function (e) { toast(msgOf(e)); });
    });
  }
  function todayArea(box, c) {
    var d = FD.detail && FD.detail.k === c.k ? FD.detail : null, f = FD.feed || {};
    clear(box).appendChild(el('h4', null, icon('cal'), '오늘'));
    box.appendChild(dayBar(c));
    box.appendChild(el('div', { cls: 'fbarlbl' }, el('span', { text: (f.h0 || 6) + '시' }), el('span', { text: '회색 끝남 · 파랑 대여 중 · 연파랑 예약 · 주황 지연' }), el('span', { text: (f.h1 || 24) + '시' })));
    if (c.rent) { box.appendChild(el('div', { cls: 'fnote', text: '대여 중인 차는 오늘 기록을 보이지 않습니다.' })); return; }
    if (!d) { box.appendChild(el('div', { cls: 'fempty' }, el('span', { cls: 'spin' }), ' 오늘 기록을 불러오는 중…')); return; }
    if (d.none) { box.appendChild(el('div', { cls: 'fnote', text: '기기가 연결되지 않은 차입니다.' })); return; }
    box.appendChild(el('div', { cls: 'finfo', style: 'margin-top:10px' }, el('div', null, el('small', { text: '오늘 달린 거리' }), el('b', { text: (d.km != null ? d.km : 0) + 'km' })), el('div', null, el('small', { text: '오늘 주행 시간' }), el('b', { text: durTxt((d.driveMin || 0) * 60000) }))));
    if ((d.floors || []).length) box.appendChild(el('div', { cls: 'fnote', text: '주차장 층: ' + d.floors.slice(-6).map(function (x) { return hh(x[0]) + ' ' + floorKo(x[1]); }).join(' → ') }));
    var ev = d.ev || [];
    box.appendChild(ev.length ? el('div', { cls: 'fevs' }, ev.slice(0, 12).map(function (e) { return el('div', { cls: 'fev' }, el('time', { text: hm(e.t) }), el('span', { cls: 'pill ' + (e.c === 'bad' ? 'bad' : e.c === 'warn' ? 'warn' : e.c === 'ok' ? 'ok' : ''), text: e.tag || '' }), el('span', { text: e.text || '' })); }))
      : el('div', { cls: 'fnote', text: '오늘 기록된 일이 없습니다.' }));
  }

  /* 현장 사진 — 태블릿에서 줄여서(긴 변 1600px JPEG) 올리고, 목록은 작은 미리보기로 */
  function loadPhotos(k) {
    var X = FD.sheet; if (!X) return;
    clear(X.photos).appendChild(el('div', { cls: 'fempty' }, el('span', { cls: 'spin' }), ' 사진을 불러오는 중…'));
    call('fieldPhotos', { k: k }).then(function (r) { if (FD.open !== k || !FD.sheet) return; drawPhotos(r.photos || []); })
      .catch(function (e) { if (FD.sheet && FD.open === k) clear(FD.sheet.photos).appendChild(el('div', { cls: 'fempty res-bad', text: msgOf(e) })); });
  }
  function drawPhotos(list) {
    var box = clear(FD.sheet.photos);
    if (!list.length) { box.appendChild(el('div', { cls: 'fempty', text: '아직 올린 사진이 없습니다.' })); return; }
    list.forEach(function (p) {
      var th = /^data:image\/jpeg;base64,/.test(String(p.thumb || '')) ? p.thumb : null;
      box.appendChild(el('button', { cls: 'fph', type: 'button', on: { click: function () { viewPhoto(p); } } },
        th ? el('img', { src: th, alt: (p.kindName || '사진') + ' ' + md(p.atMs), loading: 'lazy' }) : el('span', { cls: 'fphx' }, icon('img')),
        el('small', { text: (p.kindName || '사진') + ' · ' + md(p.atMs) + (p.byName ? ' · ' + p.byName : '') })));
    });
  }
  function viewPhoto(p) {
    var k = FD.open;
    var img = el('img', { src: /^data:image\/jpeg;base64,/.test(String(p.thumb || '')) ? p.thumb : '', alt: p.kindName || '사진' });
    var st = el('p', { cls: 'fls', text: '원본을 불러오는 중…' });
    var lb = el('div', { cls: 'flight', role: 'dialog', 'aria-label': '사진 크게 보기' }, img,
      el('p', { text: (p.kindName || '사진') + ' · ' + fmtTime(p.atMs) + (p.byName ? ' · ' + p.byName : '') + (p.note ? ' — ' + p.note : '') }), st,
      el('button', { cls: 'btn', type: 'button', text: '닫기', style: 'margin-top:12px', on: { click: function () { lb.remove(); } } }));
    lb.addEventListener('click', function (e) { if (e.target === lb || e.target === img) lb.remove(); });
    document.body.appendChild(lb);
    call('fieldPhotos', { k: k, id: p.id }).then(function (r) {
      var x = (r.photos || []).filter(function (y) { return y.id === p.id; })[0];
      if (x && x.url && /^https:\/\//.test(x.url)) { var big = new Image(); big.onload = function () { img.src = x.url; st.textContent = ''; }; big.onerror = function () { st.textContent = '원본을 불러오지 못했습니다.'; }; big.src = x.url; }
      else st.textContent = '원본을 불러오지 못했습니다.';
    }).catch(function (e) { st.textContent = msgOf(e); });
  }
  function sendPhoto(file) {
    var X = FD.sheet, k = FD.open; if (!X || !k) return;
    if (FD.upBusy) { toast('앞 사진을 올리는 중입니다.'); return; }
    if (file.type && !/^image\//.test(file.type)) { toast('사진 파일만 올릴 수 있습니다.'); return; }
    FD.upBusy = true;
    var kind = FD.kind, nEl = $('#fNote'), note = nEl ? nEl.value.trim() : '';
    var st = function (m) { clear(X.up); if (m) X.up.appendChild(el('div', { cls: 'fnote' }, el('span', { cls: 'spin' }), ' ' + m)); };
    st('사진을 줄이는 중…');
    readImg(file).then(function (img) {
      return shrinkJpeg(img, 1600, 0.82, 2800000).then(function (big) { return shrinkJpeg(img, 320, 0.72, 85000).then(function (th) { return { big: big, th: th }; }); });
    }).then(function (p) { st('올리는 중…'); return call('fieldPhoto', { k: k, kind: kind, note: note, jpeg: p.big.slice(p.big.indexOf(',') + 1), thumb: p.th }); })
      .then(function () { FD.upBusy = false; st(''); toast('사진을 올렸습니다.'); if (nEl && FD.sheet === X) nEl.value = ''; if (FD.open === k) loadPhotos(k); })
      .catch(function (e) { FD.upBusy = false; st(''); toast(msgOf(e)); });
  }
  function readImg(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { res(img); setTimeout(function () { URL.revokeObjectURL(url); }, 3000); };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('사진을 읽지 못했습니다 — 카메라로 찍은 사진(JPEG · PNG · HEIC)만 됩니다.')); };
      img.src = url;
    });
  }
  function shrinkJpeg(img, max, q, limit) {
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    if (!w || !h) return Promise.reject(new Error('사진 크기를 읽지 못했습니다.'));
    var tries = [[max, q], [max, q - 0.14], [Math.round(max * 0.78), q - 0.24], [Math.round(max * 0.6), 0.45]];
    for (var i = 0; i < tries.length; i++) {
      var s = Math.min(1, tries[i][0] / Math.max(w, h)), cw = Math.max(1, Math.round(w * s)), ch = Math.max(1, Math.round(h * s));
      var cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
      var cx = cv.getContext('2d'); cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, cw, ch); cx.drawImage(img, 0, 0, cw, ch);
      var u = cv.toDataURL('image/jpeg', Math.max(0.3, tries[i][1]));
      if (u.indexOf('data:image/jpeg;base64,') !== 0) return Promise.reject(new Error('이 브라우저는 사진을 줄일 수 없습니다.'));
      if (Math.floor((u.length - 23) * 0.75) <= limit) return Promise.resolve(u);
    }
    return Promise.reject(new Error('사진이 너무 큽니다.'));
  }
  if (FIELD) document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var lb = $('.flight'); if (lb) { lb.remove(); return; }
    if ($('.modal')) return;
    if ($('#fsheet')) fieldClose();
  });

  /* ═════════════ 현장 화면 : 지도 · 주차장 원기둥 ═════════════
     · 지도 : 카카오 지도(못 열면 일반 지도). 서버가 대여 중인 차의 좌표를 보내지 않으므로 대여 안 나간 차만 점으로 나온다
     · 원기둥 : 관제 화면과 같은 값(기기가 잰 입구 기준 동 · 북 · 높이)으로 주차장 안 위치와 층을 그린다 */
  var KAK = { st: 0, q: [] };
  function kakaoWhen(cb) {
    if (window.kakao && kakao.maps && typeof kakao.maps.Map === 'function') { cb(true); return; }
    if (KAK.st === -1) { cb(false); return; }
    KAK.q.push(cb);
    if (KAK.st === 1) return;
    KAK.st = 1; var t0 = Date.now();
    function done(ok) { KAK.st = ok ? 2 : -1; var q = KAK.q; KAK.q = []; q.forEach(function (f) { try { f(ok); } catch (e) { try { console.error(e); } catch (x) {} } }); }
    (function wait() {
      if (window.kakao && kakao.maps && typeof kakao.maps.load === 'function') { try { kakao.maps.load(function () { done(true); }); } catch (e) { done(false); } return; }
      if (window.__kakaoSdkErr || Date.now() - t0 > 8000) { done(false); return; }
      setTimeout(wait, 200);
    })();
  }
  /* 지도 하나 (목록 위 큰 지도 · 상세의 작은 지도) */
  function geoMap(box, opt) {
    opt = opt || {};
    var M = { box: box, kind: null, k: null, l: null, userAt: 0, dead: false, ready: [] };
    var touch = function () { M.userAt = Date.now(); };
    ['wheel', 'touchmove', 'dblclick', 'pointerdown'].forEach(function (n) { box.addEventListener(n, touch, { passive: true, capture: true }); });
    function fire() { var q = M.ready; M.ready = []; q.forEach(function (f) { try { f(); } catch (e) { try { console.error(e); } catch (x) {} } }); }
    function mkLeaf() {
      if (M.dead || M.kind) return;
      if (typeof L === 'undefined' || !L.map) { M.kind = 'none'; box.appendChild(el('div', { cls: 'fmapmsg', text: '지도를 불러오지 못했습니다 — 인터넷 연결을 확인하세요.' })); return; }
      var st = !!opt.fixed;
      M.l = L.map(box, { zoomControl: false, attributionControl: true, dragging: !st, touchZoom: !st, scrollWheelZoom: !st, doubleClickZoom: !st, boxZoom: false, keyboard: false }).setView([opt.lat || 37.4563, opt.lng || 126.7052], opt.zoom || 12);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(M.l);
      M.kind = 'leaflet'; fire();
    }
    kakaoWhen(function (ok) {
      if (M.dead || M.kind) return;
      if (!ok) { mkLeaf(); return; }
      try { M.k = new kakao.maps.Map(box, { center: new kakao.maps.LatLng(opt.lat || 37.4563, opt.lng || 126.7052), level: opt.level || 7 }); if (opt.fixed) { try { M.k.setDraggable(false); M.k.setZoomable(false); } catch (e) {} } M.kind = 'kakao'; fire(); }
      catch (e) { mkLeaf(); }
    });
    M.when = function (f) { if (M.kind && M.kind !== 'none') f(); else if (!M.kind) M.ready.push(f); };
    M.add = function (lat, lng, node, z) {
      if (M.kind === 'kakao') { var o = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(lat, lng), content: node, xAnchor: 0, yAnchor: 0, zIndex: z || 1, clickable: true }); o.setMap(M.k); return o; }
      if (M.kind === 'leaflet') return L.marker([lat, lng], { icon: L.divIcon({ className: 'fpinw', html: node, iconSize: [0, 0], iconAnchor: [0, 0] }), keyboard: false, zIndexOffset: (z || 1) * 100 }).addTo(M.l);
      return null;
    };
    M.move = function (o, lat, lng) { try { if (M.kind === 'kakao') o.setPosition(new kakao.maps.LatLng(lat, lng)); else if (M.kind === 'leaflet') o.setLatLng([lat, lng]); } catch (e) {} };
    M.set = function (o, node, z) { try { if (M.kind === 'kakao') { o.setContent(node); o.setZIndex(z || 1); } else if (M.kind === 'leaflet') { o.setIcon(L.divIcon({ className: 'fpinw', html: node, iconSize: [0, 0], iconAnchor: [0, 0] })); o.setZIndexOffset((z || 1) * 100); } } catch (e) {} };
    M.rm = function (o) { try { if (M.kind === 'kakao') o.setMap(null); else if (M.kind === 'leaflet') M.l.removeLayer(o); } catch (e) {} };
    M.ring = function (lat, lng, r) {
      try {
        if (M.kind === 'kakao') { var c = new kakao.maps.Circle({ center: new kakao.maps.LatLng(lat, lng), radius: r, strokeWeight: 2, strokeColor: '#6b7280', strokeOpacity: 0.8, strokeStyle: 'dash', fillColor: '#6b7280', fillOpacity: 0.10 }); c.setMap(M.k); return c; }
        if (M.kind === 'leaflet') return L.circle([lat, lng], { radius: r, color: '#6b7280', weight: 2, dashArray: '6 6', fillColor: '#6b7280', fillOpacity: 0.10, interactive: false }).addTo(M.l);
      } catch (e) {}
      return null;
    };
    M.fit = function (pts) {
      if (!pts.length) return;
      try {
        if (M.kind === 'kakao') {
          if (pts.length === 1) { M.k.setLevel(4); M.k.setCenter(new kakao.maps.LatLng(pts[0][0], pts[0][1])); return; }
          var b = new kakao.maps.LatLngBounds(); pts.forEach(function (p) { b.extend(new kakao.maps.LatLng(p[0], p[1])); });
          M.k.setBounds(b, 56, 48, 40, 48); if (M.k.getLevel() < 3) M.k.setLevel(3);
        } else if (M.kind === 'leaflet') {
          if (pts.length === 1) { M.l.setView(pts[0], 16, { animate: false }); return; }
          M.l.fitBounds(pts, { padding: [48, 48], animate: false, maxZoom: 17 });
        }
      } catch (e) {}
    };
    M.center = function (lat, lng, level) { try { if (M.kind === 'kakao') { M.k.setLevel(level || 3); M.k.setCenter(new kakao.maps.LatLng(lat, lng)); } else if (M.kind === 'leaflet') M.l.setView([lat, lng], 20 - (level || 3), { animate: false }); } catch (e) {} };
    M.relayout = function () { try { if (M.kind === 'kakao') M.k.relayout(); else if (M.kind === 'leaflet') M.l.invalidateSize(); } catch (e) {} };
    M.destroy = function () { M.dead = true; M.ready = []; try { if (M.kind === 'leaflet') M.l.remove(); } catch (e) {} };
    return M;
  }
  /* ═══ ★[1.2.31] 지하에 세운 차의 점은 그 건물 안에 ═══
     지하에서는 기기가 센서로 자리를 세므로 조금씩 어긋난다(12/29 : 건물 옆 철길에 찍힘). 주차장은 들어간 건물의 대지 밖으로 나갈 수 없다
     → 들어간 자리 둘레와 세운 자리 쪽을 카카오 '주소 찾기' 로 물어 그 건물을 알아내고, 점이 밖이면 그 건물 안에서 가장 가까운 자리로 옮긴다.
     답은 화면이 떠 있는 동안만 기억한다. 한 주차에 1200번까지만 묻고, 달리는 동안에는 묻지 않는다(들어간 자리에 두었다가 서면 옮긴다) */
  var GP = { A: {}, q: [], qk: {}, run: 0, gc: null, off: false, LIM: 1200, err: 0, hold: 0, n: {}, fix: {}, G: 3, KY: 111320, KX: 111320 * Math.cos(37.5 * 0.0174532925) };
  function gpK(i, j) { return i + '_' + j; }
  function gpAt(i, j) { return GP.A[gpK(i, j)]; }
  /* en 들어간 자리 · la,lo 기기가 말한 자리 → {need 물을 칸, at 놓을 자리(모르면 null)} */
  function gpNear(en, la, lo) {
    var G = GP.G, need = [], nk = {}, ei = Math.round(en[0] * GP.KY / G), ej = Math.round(en[1] * GP.KX / G), pi = la * GP.KY / G, pj = lo * GP.KX / G, kc = GP.KY * Math.cos(en[0] * 0.0174532925) / GP.KX, i, j, k;
    var want = function (a, b) { var z = gpK(a, b); if (GP.A[z] === undefined && !nk[z]) { nk[z] = 1; need.push([a, b]); } }, dist = function (a, b) { var x = (b - pj) * kc, y = a - pi; return Math.sqrt(x * x + y * y) * G; };
    var L = [], sx = pj - ej, sy = pi - ei, sl = Math.sqrt(sx * sx + sy * sy) || 1; for (i = -4; i <= 4; i++) for (j = -4; j <= 4; j++) if (i * i + j * j <= 17) L.push([ei + i, ej + j, Math.sqrt(i * i + j * j)]);
    for (k = 5; k <= Math.min(18, sl); k++) L.push([Math.round(ei + sy / sl * k), Math.round(ej + sx / sl * k), k]);
    L.forEach(function (c) { want(c[0], c[1]); }); if (need.length) return { need: need, at: null };
    var V = {}, lots = {}, top = '', tv = 0; L.forEach(function (c) { var a = gpAt(c[0], c[1]); if (a.r) V[a.r] = (V[a.r] || 0) + 1 / (1 + c[2] / 6); }); Object.keys(V).forEach(function (r) { if (V[r] > tv) { tv = V[r]; top = r; } }); if (tv < 1.2) return { need: [], at: null, why: '건물 없음' };
    var inn = function (a, b) { var z = gpAt(a, b); return z === undefined ? -1 : ((z.r === top || (!z.r && lots[z.l])) ? 1 : 0); };
    L.forEach(function (c) { var a = gpAt(c[0], c[1]); if (a.r === top && a.l) lots[a.l] = 1; });
    var p0 = [Math.round(pi), Math.round(pj)]; want(p0[0], p0[1]); if (need.length) return { need: need, at: null }; if (inn(p0[0], p0[1]) === 1) return { need: [], at: [la, lo], why: '안에 있음' };
    var cur = null, cd = 1e9; L.forEach(function (c) { if (gpAt(c[0], c[1]).r === top) { var d = dist(c[0], c[1]); if (d < cd) { cd = d; cur = c; } } }); if (!cur) return { need: [], at: null, why: '건물 없음' };
    for (var st = 0; st < 140; st++) { var best = null, bd = cd - 0.01, un = 0; for (i = -2; i <= 2; i++) for (j = -2; j <= 2; j++) { if (!i && !j) continue; var a = cur[0] + i, b = cur[1] + j, d = dist(a, b); if (d >= bd) continue; var v = inn(a, b); if (v < 0) { want(a, b); un++; } else if (v === 1) { bd = d; best = [a, b]; } } if (un) return { need: need, at: null }; if (!best) break; cur = best; cd = bd; }
    /* 벽에 딱 붙지 않게 : 가까운 칸 가운데 네 이웃이 모두 안인 칸 */
    var fin = null, fd = 1e9; for (i = -2; i <= 2; i++) for (j = -2; j <= 2; j++) { var a2 = cur[0] + i, b2 = cur[1] + j; want(a2, b2); [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (z) { want(a2 + z[0], b2 + z[1]); }); } if (need.length) return { need: need, at: null };
    for (i = -2; i <= 2; i++) for (j = -2; j <= 2; j++) { var a3 = cur[0] + i, b3 = cur[1] + j; if (inn(a3, b3) !== 1) continue; if ([[1, 0], [-1, 0], [0, 1], [0, -1]].every(function (z) { return inn(a3 + z[0], b3 + z[1]) === 1; })) { var d3 = dist(a3, b3); if (d3 < fd) { fd = d3; fin = [a3, b3]; } } }
    fin = fin || cur; return { need: [], at: [fin[0] * G / GP.KY, fin[1] * G / GP.KX], why: '옮김', d: dist(fin[0], fin[1]) };
  }
  function gpPump() {
    if (!GP.q.length || Date.now() < GP.hold) { if (GP.q.length) { GP.q = []; GP.qk = {}; } return; }
    if (!GP.gc) { try { if (!(window.kakao && kakao.maps && kakao.maps.services && kakao.maps.services.Geocoder)) { GP.q = []; GP.qk = {}; GP.off = true; gpDone(); return; } GP.gc = new kakao.maps.services.Geocoder(); } catch (e) { GP.q = []; GP.qk = {}; return; } }
    while (GP.run < 6 && GP.q.length) gpOne(GP.q.shift());
  }
  function gpOne(it) {
    var done = false, to = 0, z = gpK(it[0], it[1]), fin = function (v) { if (done) return; done = true; clearTimeout(to); GP.run--; delete GP.qk[z]; if (v) { GP.A[z] = v; GP.err = 0; } else if (++GP.err >= 6) { GP.err = 0; GP.hold = Date.now() + 60000; GP.q = []; GP.qk = {}; } if (GP.q.length) gpPump(); else if (!GP.run) gpDone(); };
    GP.run++; GP.n[it[2]] = (GP.n[it[2]] || 0) + 1; to = setTimeout(function () { fin(null); }, 7000);
    try { GP.gc.coord2Address(it[1] * GP.G / GP.KX, it[0] * GP.G / GP.KY, function (res, st) { var S = kakao.maps.services.Status; if (st === S.ZERO_RESULT) return fin({ l: '', r: '' }); if (st !== S.OK || !res || !res[0]) return fin(null); var a = res[0].address, r = res[0].road_address, s = function (x) { return x == null ? '' : String(x); };
      fin({ l: a ? (s(a.region_3depth_name) + ' ' + s(a.main_address_no) + '-' + s(a.sub_address_no)) : '', r: (r && r.underground_yn !== 'Y') ? (s(r.road_name) + ' ' + s(r.main_building_no) + '-' + s(r.sub_building_no)) : '' }); }); } catch (e) { fin(null); }
  }
  var gpT = 0; function gpDone() { if (gpT) return; gpT = setTimeout(function () { gpT = 0; try { if (FD.feed) { gpCars(FD.feed.cars || []); fmDraw(); var c = fieldCar(FD.open); if (c) mapAreaUpdate(c); } } catch (e) { try { console.error(e); } catch (x) {} } }, 60); }
  /* 받은 차 목록에 : 지하에 세운 차의 자리를 건물 안으로 (기기가 말한 자리는 lat0 · lng0 에 남긴다) */
  function gpCars(cars) {
    cars.forEach(function (c) { if (c.rent || !c.inPark || !c.ent || typeof c.lat !== 'number' || typeof c.lng !== 'number') return; if (c.lat0 == null) { c.lat0 = c.lat; c.lng0 = c.lng; }
      var key = c.k + '|' + c.ent[0].toFixed(5) + ',' + c.ent[1].toFixed(5), pk = key + '|' + c.lat0.toFixed(5) + ',' + c.lng0.toFixed(5), F = GP.fix[c.k]; if (F && F.pk === pk) { c.lat = F.at[0]; c.lng = F.at[1]; c.gp = F.why; return; }
      var put = function (la, lo, why) { c.lat = la; c.lng = lo; c.gp = why; }, old = F && F.key === key ? F : null;
      if (GP.off || c.st === 'drive' || c.spd > 3) { if (old) put(old.at[0], old.at[1], old.why); else put(c.ent[0], c.ent[1], '입구'); return; }      // 물어볼 수 없거나 달리는 중 : 앞서 맞춘 자리 → 들어간 자리
      var r = null; try { r = gpNear(c.ent, c.lat0, c.lng0); } catch (e) { put(c.lat0, c.lng0, ''); return; }
      if (r.at) { GP.fix[c.k] = { pk: pk, key: key, at: r.at, why: r.why }; put(r.at[0], r.at[1], r.why); return; }
      if (!r.need.length || (GP.n[key] || 0) >= GP.LIM) { put(c.lat0, c.lng0, ''); return; }                                                       // 건물이 없는 곳(공영 지하주차장 등) : 기기가 말한 그대로
      if (old) put(old.at[0], old.at[1], old.why); else put(c.ent[0], c.ent[1], '묻는 중');
      r.need.forEach(function (q) { var z = gpK(q[0], q[1]); if (!GP.qk[z] && (GP.n[key] || 0) < GP.LIM) { GP.qk[z] = 1; GP.q.push([q[0], q[1], key]); } }); });
    if (GP.q.length) kakaoWhen(function (ok) { if (ok) gpPump(); else { GP.q = []; GP.qk = {}; GP.off = true; gpDone(); } });
  }
  function floorShort(fl) { if (fl == null || !isFinite(fl)) return ''; var f = Math.round(fl * 2) / 2; return f >= 1 ? f + 'F' : 'B' + (1 - f); }
  function fieldPin(c, cur) {
    var fl = (c.inPark && c.floor != null) ? floorShort(c.floor) : '';
    var tag = c.staff ? (c.staff === 'clean' ? '청소' : '정비') : (c.st === 'drive' ? (c.spd || 0) + 'km/h' : (c.st === 'off' ? '끊김' : ''));
    var b = el('button', { cls: 'fpin c-' + carTone(c) + (cur ? ' cur' : ''), type: 'button', 'data-k': c.k, title: (c.name || '') + (c.plate ? ' ' + c.plate : '') },
      el('i', { cls: 'fdot' }), el('span', { cls: 'fpl' }, el('b', { text: c.name || '차량' }), fl ? el('em', { text: fl }) : null, tag ? el('small', { text: tag }) : null));
    b.addEventListener('click', function (e) { e.stopPropagation(); fieldOpen(c.k); });
    return { node: b, sig: [c.name, carTone(c), fl, tag, cur ? 1 : 0].join('|') };
  }
  /* 목록 위 큰 지도 */
  var FM = { m: null, box: null, objs: {}, rings: [], ringSig: '', sig: '', fitAt: 0 };
  function fmAttach(box) {
    if (FM.box === box && FM.m) return;
    if (FM.m) FM.m.destroy();
    FM.box = box; FM.objs = {}; FM.rings = []; FM.ringSig = ''; FM.sig = ''; FM.fitAt = 0;
    FM.m = geoMap(box, { level: 7 });
    FM.m.when(function () { fmDraw(true); });
  }
  function fmCars() { return ((FD.feed && FD.feed.cars) || []).filter(function (c) { return !c.rent && typeof c.lat === 'number' && typeof c.lng === 'number' && fieldIn(c, FD.filter); }); }
  function fmDraw(force) {
    var M = FM.m; if (!M || !M.kind || M.kind === 'none' || !FD.feed) return;
    var cars = fmCars(), st = FD.feed.stations || [], seen = {};
    var rs = st.map(function (s) { return [s.lat, s.lng, s.r].join(':'); }).join('|');
    if (rs !== FM.ringSig) { FM.rings.forEach(M.rm); FM.rings = []; FM.ringSig = rs; st.forEach(function (s) { if (typeof s.lat === 'number' && typeof s.lng === 'number') { var r = M.ring(s.lat, s.lng, s.r || 120); if (r) FM.rings.push(r); } }); }
    cars.forEach(function (c) {
      var p = fieldPin(c, FD.open === c.k), z = FD.open === c.k ? 9 : (c.need > 0 ? 5 : 2), o = FM.objs[c.k]; seen[c.k] = 1;
      if (!o) { var ov = M.add(c.lat, c.lng, p.node, z); if (ov) FM.objs[c.k] = { o: ov, sig: p.sig, lat: c.lat, lng: c.lng }; return; }
      if (o.sig !== p.sig) { o.sig = p.sig; M.set(o.o, p.node, z); }
      if (o.lat !== c.lat || o.lng !== c.lng) { o.lat = c.lat; o.lng = c.lng; M.move(o.o, c.lat, c.lng); }
    });
    Object.keys(FM.objs).forEach(function (k) { if (!seen[k]) { M.rm(FM.objs[k].o); delete FM.objs[k]; } });
    var sig = cars.map(function (c) { return c.k; }).join(',') + '|' + FD.filter;
    if (force || (sig !== FM.sig && Date.now() - M.userAt > 60000)) {
      FM.sig = sig; FM.fitAt = Date.now();
      var pts = cars.map(function (c) { return [c.lat, c.lng]; });
      if (!pts.length) st.forEach(function (s) { if (typeof s.lat === 'number') pts.push([s.lat, s.lng]); });
      M.fit(pts);
    }
    var n = FD.sk && FD.sk.mapN; if (n) n.textContent = cars.length ? '지도에 ' + cars.length + '대' : '지도에 표시할 차가 없습니다';
  }
  function fmHome() { if (!FM.m) return; FM.m.userAt = 0; fmDraw(true); }

  /* 상세 시트의 작은 지도 */
  function fsMapSet(c) {
    var X = FD.sheet; if (!X || !X.mapBox) return;
    if (!X.mm) {
      var mm = X.mm = geoMap(X.mapBox, { lat: c.lat, lng: c.lng, level: 3, zoom: 17 });   // ★[v1.2.2] 손가락으로 옮기고 두 손가락으로 확대 · 1분 동안 안 만지면 차 자리로 돌아옴
      mm.when(function () { var cc = fieldCar(FD.open); if (cc && cc.lat != null && FD.sheet === X) fsMapSet(cc); });
      setTimeout(function () { if (FD.sheet !== X || X.mm !== mm || mm.dead) return; mm.relayout(); var cc = fieldCar(FD.open); if (cc && cc.lat != null) mm.center(cc.lat, cc.lng, 3); }, 320);   // 시트가 열리는 움직임이 끝난 뒤 크기 다시 맞춤
      return;
    }
    var M = X.mm; if (!M.kind || M.kind === 'none' || c.lat == null || c.lng == null) return;
    var p = fieldPin(c, true);
    if (!X.mmPin) { X.mmPin = M.add(c.lat, c.lng, p.node, 9); X.mmAt = [c.lat, c.lng]; X.mmSig = p.sig; M.center(c.lat, c.lng, 3); return; }
    if (X.mmSig !== p.sig) { X.mmSig = p.sig; M.set(X.mmPin, p.node, 9); }
    if (X.mmAt[0] !== c.lat || X.mmAt[1] !== c.lng) { X.mmAt = [c.lat, c.lng]; M.move(X.mmPin, c.lat, c.lng); if (Date.now() - M.userAt > 60000) M.center(c.lat, c.lng, 3); }
  }

  /* ── 주차장 원기둥 ── */
  var PKF = { az: -32, z: 1, fx: 0, fy: 0, ptrs: {}, pinch: null, drag: null, hold: 0, raf: 0, last: 0, view: null, car: null };
  function cssv(n, d) { try { var v = getComputedStyle(document.documentElement).getPropertyValue(n).trim(); return v || d; } catch (e) { return d; } }
  function rgbOf(c) {
    var m = /^#([0-9a-f]{6})$/i.exec(c); if (m) { var n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
    m = /^#([0-9a-f]{3})$/i.exec(c); if (m) { var s = m[1]; return [parseInt(s[0] + s[0], 16), parseInt(s[1] + s[1], 16), parseInt(s[2] + s[2], 16)]; }
    m = /rgba?\(([^)]+)\)/.exec(c); if (m) { var a = m[1].split(',').map(function (x) { return parseFloat(x); }); return [a[0] || 0, a[1] || 0, a[2] || 0]; }
    return [128, 128, 128];
  }
  /* 지금 보여 줄 기록 고르기 : 주차장 안이면 '지금', 아니면 오늘 마지막 주차장 */
  function pkModel(c) {
    var P = FD.pk && FD.pk.car === c.k ? FD.pk : null; if (!P) return null;
    var S = P.sess || [], lv = P.live || null, online = c.st !== 'off' && c.st !== 'none';
    var inside = !!(lv && online && (lv.ctx === 'park' || lv.ctx === 'cand'));
    var liveIdx = -1;
    if (inside && S.length) { var ls = S[S.length - 1]; if ((lv.psess != null && ls.sess === lv.psess) || Date.now() - ls.t1 < 300000) liveIdx = S.length - 1; }
    var choices = []; for (var i = 0; i < S.length; i++) if (i !== liveIdx) choices.push(i); if (inside) choices.push('live');
    if (!choices.length) return { none: true, inside: inside };
    if (PKF.car !== c.k || choices.indexOf(PKF.view) < 0) { PKF.car = c.k; PKF.view = choices[choices.length - 1]; }
    var v = PKF.view, m = { inside: inside, choices: choices, pos: choices.indexOf(v), floorH: (lv && lv.floorH >= 2 && lv.floorH <= 6) ? lv.floorH : 3.0 };
    if (v === 'live') {
      var o = liveIdx >= 0 ? S[liveIdx] : null, pts = o ? o.pts.slice() : [], lp = pts[pts.length - 1];
      var cur = [(lv.relOk && lv.relE != null) ? lv.relE : (lp ? lp[0] : 0), (lv.relOk && lv.relN != null) ? lv.relN : (lp ? lp[1] : 0), lv.alt != null ? lv.alt : (lp ? lp[2] : 0), lv.heading != null ? lv.heading : (lp ? lp[3] : 0)];
      /* ★[1.2.8] 서버가 바로잡은 길에 이어 붙인다 : 지금 자리 = 길의 끝 + (기기가 말하는 지금 자리 − 그 길의 마지막 점을 보낼 때 기기가 말한 자리) */
      if (o && o.raw && lp) { var dx = (lv.relOk && lv.relE != null) ? lv.relE - o.raw[0] : 0, dy = (lv.relOk && lv.relN != null) ? lv.relN - o.raw[1] : 0; if (Math.abs(dx) + Math.abs(dy) > 60) { dx = 0; dy = 0; } cur[0] = lp[0] + dx; cur[1] = lp[1] + dy; if (lv.heading != null) cur[3] = lv.heading + lp[3] - o.raw[2]; }
      if (!pts.length) pts = [cur];
      var fm = Object.assign({}, (o && o.fm) || {}); if (lv.ctx === 'park' && lv.floor != null && lv.alt != null) { var fk = String(Math.round(lv.floor * 2) / 2); if (fm[fk] == null || Math.abs(fm[fk] - lv.alt) >= 2.2) fm[fk] = lv.alt; }   /* ★[1.2.22] 층 원판이 차와 같이 오르내리지 않게 */
      Object.assign(m, { live: true, mode: o ? o.mode : '', pts: pts, cur: cur, relOk: !!(lv.relOk || (o && o.relOk)), curF: lv.floor, fm: fm, fc: (o && o.fc) || {}, altErr: lv.altErr, lift: lv.lift, lv: lv, t0: o ? o.t0 : null });
    } else {
      var h = S[v], hp = h.pts[h.pts.length - 1];
      Object.assign(m, { live: false, mode: h.mode, pts: h.pts, cur: hp, relOk: !!h.relOk, curF: h.floor, fm: Object.assign({}, h.fm || {}), fc: h.fc || {}, h: h });
    }
    return pkFlatten(m);
  }
  /* ★[1.2.22] 관제 화면과 같은 규칙 : 같은 층에 있는 동안 길은 그 층 바닥에 */
  /* ═══ ★[v110.144] 같은 층에 있는 동안 길은 그 층 바닥에 딱 붙인다 ═══
     12/28 저녁 : 지하 1층 평평한 바닥을 달렸는데 원기둥의 선이 1~2m 씩 오르내렸다. 차가 달리면 차 안 기압이 떨어져(속도의 제곱에 비례 · 이 차는 시속 30km 에 0.7m, 40km 에 1.3m 어치)
     높아진 것처럼 재진다. 멈추면 돌아온다. 그래서 잰 높이를 그대로 그리지 않고
     ① 12초 안에 솟았다 돌아온 것은 없애고(내려가고 올라가는 경사로는 그대로 남는다)
     ② 점마다 어느 층 바닥 위인지 정하고 — 기기가 센 층의 높이 + 기기가 못 센 층은 '평평하게 10m 넘게 달리거나 20초 넘게 선 높이' 로 찾는다
     ③ 층이 바뀌는 곳의 경사로만 비스듬히, 나머지는 그 층 높이 그대로 그린다.  잰 값(표 · CSV · 진단 파일)은 그대로 둔다 */
  var PKFT=1.6;   /* 기기가 센 층에서 이만큼(m) 넘게 떨어진 평평한 곳 = 기기가 못 센 다른 층 */
  function pkFlat(Q,P,FM,live,FA,left){
    var n=Q.length, i, j, k, a=Q.map(function(q){ return q.a; }), out={z:a.slice(),f:null,L:[],on:false,ramp:false,FM:FM||{}}; if(n<2) return out; P=P||[];
    var T=[0], D=[0]; for(i=1;i<n;i++){ var dt=(P[i]&&P[i].x)?P[i].x[0]*0.1:((P[i]&&P[i].t&&P[i-1].t)?(P[i].t-P[i-1].t)/1000:1); if(P[i]&&P[i].t&&P[i-1].t&&P[i].x&&P[i].x[0]>=255) dt=Math.max(dt,(P[i].t-P[i-1].t)/1000); T.push(T[i-1]+Math.max(0.1,Math.min(600,dt))); D.push(D[i-1]+Math.hypot(Q[i].x-Q[i-1].x,Q[i].y-Q[i-1].y)); }
    /* ① 12초 안에 솟았다 돌아온 것 없애기 : 그 점이 든 12초 구간들의 '가장 낮은 값' 가운데 가장 높은 것 (한쪽으로 이어지는 경사로는 그대로 남는다) */
    var low=function(S){ var o=new Array(n), i, j, m; for(i=0;i<n;i++){ var rm=[a[i]], best=-1e9; for(j=i+1;j<n&&T[j]-T[i]<=S+30;j++){ rm.push(Math.min(rm[rm.length-1],a[j])); if(T[j]-T[i]>=S) break; } m=a[i];
        for(var p=i;p>=0;p--){ if(a[p]<m) m=a[p]; if(m<=best) break; var q=i; while(q<n-1&&T[q]-T[p]<S&&q-i<rm.length-1) q++; var w=Math.min(m,rm[q-i]); if(w>best) best=w; if(p===0&&m>best) best=m; if(T[i]-T[p]>=S) break; } o[i]=best; } return o; };
    var b=low(12), b2=low(24);
    /* ② 층 높이 */
    var L=[]; Object.keys(FM||{}).forEach(function(c){ var h=(FA&&FA[c]&&FA[c].length)?FA[c]:[FM[c]], z=FM[c]; L.push({c:Number(c),z:z,h:h.filter(function(q){ return q<=z+0.6&&q>=z-2&&(Math.abs(q-z)<=0.6||h.filter(function(r){ return Math.abs(r-q)<=0.25; }).length>=3); }).concat([z])}); }); if(!L.some(function(q){ return q.c===1||(q.c<1&&Math.abs(q.z)<0.8); })) L.push({c:1,z:0,h:[0]});
    L.sort(function(p,q){ return p.z-q.z; }); for(i=1;i<L.length;i++) if(L[i].z-L[i-1].z<1.1||L[i].c<=L[i-1].c){ var dr=(L[i].c===1)?i-1:((L[i-1].c===1)?i:((Math.abs(L[i].z)<Math.abs(L[i-1].z))?i:i-1)); L.splice(dr,1); i=Math.max(0,i-2); }
    var far=function(q,z){ var m=1e9; for(var u=0;u<q.h.length;u++){ var d=Math.abs(q.h[u]-z); if(d<m) m=d; } return m; };
    var add=function(z,w){ for(var q=0;q<L.length;q++) if(far(L[q],z)<(L[q].c===1?2.4:PKFT)){ if(L[q].c==null){ L[q].z=(L[q].z*L[q].w+z*w)/(L[q].w+w); L[q].w+=w; L[q].h.push(z); } return; } L.push({c:null,z:z,w:w,h:[z]}); };
    [b2,b].forEach(function(B_){ for(i=0;i<n;){ var mn=B_[i], mx=B_[i]; j=i; while(j+1<n&&Math.max(mx,B_[j+1])-Math.min(mn,B_[j+1])<=0.6){ j++; if(B_[j]<mn) mn=B_[j]; if(B_[j]>mx) mx=B_[j]; } var ln=D[j]-D[i], tm=T[j]-T[i];
      if(ln>=12||tm>=20){ var sl=B_.slice(i,j+1).sort(function(p,q){ return p-q; }); add(sl[sl.length>>1],Math.max(1,Math.min(60,tm))); i=j+1; } else i++; } });
    if(left&&a.some(function(q){ return Math.abs(q-a[n-1])>=2.5; })){ var la_=a[n-1], tp_=null; L.forEach(function(q){ if(q.c==null&&Math.abs(q.z-la_)<1.6&&Math.abs(q.z)<4.5&&!L.some(function(u){ return u.c!=null&&u.c!==1&&Math.abs(u.z-q.z)<2.2; })) tp_=q; }); if(tp_){ var g1=L.filter(function(q){ return q.c===1; })[0]; if(g1){ g1.h=g1.h.concat(tp_.h); L.splice(L.indexOf(tp_),1); } } }   /* 나간 뒤 길가에 선 높이 = 바깥(1층) */
    L.sort(function(p,q){ return p.z-q.z; }); var nl=L.length;
    /* 어느 층 바닥 위인가 (층을 바꾸는 데 값을 매겨, 잠깐 다른 층 높이가 된 것은 옮긴 것으로 보지 않는다) */
    var K, vit=function(){ var C=[], B=[], cost=function(i,k){ var d=far(L[k],b[i]); return Math.min(d*d,9)/0.64*Math.min(3,i?T[i]-T[i-1]:1); }; C[0]=L.map(function(q,k){ return cost(0,k); }); B[0]=[];
    for(i=1;i<n;i++){ var g=C[i-1], bk=0; for(k=1;k<nl;k++) if(g[k]<g[bk]) bk=k; C[i]=[]; B[i]=[]; for(k=0;k<nl;k++){ var stay=g[k], mv=g[bk]+14; if(bk!==k&&mv<stay){ C[i][k]=mv+cost(i,k); B[i][k]=bk; } else { C[i][k]=stay+cost(i,k); B[i][k]=k; } } }
    K=new Array(n); var bb=0; for(k=1;k<nl;k++) if(C[n-1][k]<C[n-1][bb]) bb=k; for(i=n-1;i>=0;i--){ K[i]=bb; if(i) bb=B[i][bb]; } };
    vit(); /* 층 높이를 이 길에서 다시 잰다 : 그 층에 있는 동안의 아래쪽 값(천천히 갈 때)의 가운데 */
    L.forEach(function(q,k){ if(q.c===1) return; var s=[]; for(var u=0;u<n;u++) if(K[u]===k&&far(q,b2[u])<1.2) s.push(b2[u]); if(s.length>=8){ s.sort(function(x,y){ return x-y; }); var zz=s[s.length>>1]; if(Math.abs(zz-q.z)<1.5){ q.z=zz; q.h.push(zz); } } }); vit();
    /* ③ 경사로만 비스듬히 */
    var z=K.map(function(q){ return L[q].z; }), runs=[]; for(i=0;i<n;){ j=i; while(j+1<n&&K[j+1]===K[i]) j++; runs.push({a:i,b:j,k:K[i]}); i=j+1; }
    runs.forEach(function(r){ var bi=r.a, bd=1e9; for(var q=r.a;q<=r.b;q++){ var d=far(L[r.k],b[q]); if(d<bd-0.05){ bd=d; bi=q; } } r.c=bi; });
    for(var r=1;r<runs.length;r++){ var A=runs[r-1], N=runs[r], up=L[N.k].z>L[A.k].z?1:-1, c=A.b, s0=c, e0=c+1, lim0=(r>1)?A.c:A.a, lim1=(r<runs.length-1)?N.c:N.b;
      var rate=function(p,q){ return up*(b[q]-b[p])/Math.max(0.5,T[q]-T[p]); }, v3=function(i){ var p=Math.max(0,i-1), q=Math.min(n-1,i+1); return rate(p,q); };
      var bad=0; for(i=c;i>lim0;i--){ if(v3(i)>=0.12) { s0=i-1; bad=0; } else if(++bad>2) break; } if(s0<lim0) s0=lim0; bad=0; for(i=c+1;i<lim1;i++){ if(v3(i)>=0.12){ e0=i+1; bad=0; } else if(++bad>2) break; } if(e0>lim1) e0=lim1;
      var za=L[A.k].z, zb=L[N.k].z, ra=b[s0], rb=b[e0], span=rb-ra, tp=0; for(i=s0;i<=e0;i++){ var f=(Math.abs(span)>0.3)?(b[i]-ra)/span:((T[i]-T[s0])/Math.max(0.1,T[e0]-T[s0])); if(f<tp) f=tp; if(f>1) f=1; tp=f; z[i]=za+(zb-za)*f; } z[s0]=za; z[e0]=zb; }
    /* 지금 경사로를 가는 중(끝이 아직 없음) : 마지막 층에서 한쪽으로 벗어나고 있으면 잰 만큼만 옮긴다. 위로는 속도 때문에 솟는 것(1.6m 까지)과 가려야 해서 문턱이 높다 */
    if(live){ var Z=runs[runs.length-1], h_=L[Z.k].h, dv=1e9; h_.forEach(function(q){ if(Math.abs(b[n-1]-q)<Math.abs(dv)) dv=b[n-1]-q; }); var p_=Math.max(0,n-4), vr=(b[n-1]-b[p_])/Math.max(0.5,T[n-1]-T[p_]);
      if((dv<=-1.1||dv>=2)&&vr*dv>0&&Math.abs(vr)>=0.12){ var q0=n-1, sg=dv<0?-1:1; while(q0>Z.c&&(b[q0]-b[q0-1])*sg>=-0.05) q0--; for(i=q0;i<n;i++) z[i]=L[Z.k].z+(b[i]-b[q0]); out.ramp=true; } }
    out.z=z; out.f=K.map(function(q){ return L[q].c; }); out.L=L; out.on=true; out.FM={}; Object.keys(FM||{}).forEach(function(c){ out.FM[c]=FM[c]; }); L.forEach(function(q){ if(q.c!=null) out.FM[String(q.c)]=q.z; }); return out; }
  function pkFlatten(m) {
    try {
      var FM = m.fm || {}; if (FM['1'] != null && Math.abs(FM['1']) < 0.8 && Object.keys(FM).some(function (k) { return Number(k) < 1 && Math.abs(FM[k]) < 0.8; })) delete FM['1']; { var ub = null; Object.keys(FM).forEach(function (k) { if (Number(k) < 1 && (ub == null || FM[k] > ub)) ub = FM[k]; }); if (ub != null && ub < -1.2 && FM['1'] != null && FM['1'] - ub < 1.2) FM['1'] = 0; } if (FM['1'] != null && Math.abs(FM['1']) < 2.6) FM['1'] = 0;   /* ★[1.2.31] 1층이 지하층보다 높지 않을 수는 없다 */
      var Q = m.pts.map(function (p) { return { x: p[0], y: p[1], a: p[2] }; }); if (Q.length < 2) return m;
      var R = pkFlat(Q, null, FM, !!m.live, {}, !m.live && !!(m.h && m.h.out)), n = Q.length, la = Q[n - 1].a, lz = R.z[n - 1], a = m.cur[2], z = lz, f = (typeof m.curF === 'number') ? FM[String(Math.round(m.curF * 2) / 2)] : null;
      m.pts = m.pts.map(function (p, i) { return [p[0], p[1], R.z[i], p[3], p[4]]; }); m.fm = R.FM; m.F_ = R.f; m.L_ = R.L; f = (typeof m.curF === 'number') ? R.FM[String(Math.round(m.curF * 2) / 2)] : null;
      if (m.live) { if (R.ramp && Math.abs(a - la) < 6) z = lz + (a - la); else if (Math.abs(a - la) < 1.2) z = lz; else if (f != null && a - f < 2 && a - f > -1.4) z = f; else z = Math.abs(a - la) < 6 ? lz + (a - la) : a; }
      m.cur = [m.cur[0], m.cur[1], z, m.cur[3]]; m.flat = true;
    } catch (e) { try { console.warn('flat', e); } catch (x) {} }
    return m;
  }
  function pkLabSel(anc, curF, cnt, yOf) {
    var pr = function (a) { return (curF != null && Math.abs(curF - a.c) < 0.25) ? 1e9 : (a.c === 1 ? 1e8 : (cnt[String(a.c)] || 0)); };
    var Lx = anc.map(function (a) { return { c: a.c, z: a.z, y: yOf(a.z), p: pr(a) }; }).sort(function (a, b) { return b.p - a.p; }), out = [];
    Lx.forEach(function (a) { if (out.every(function (b) { return Math.abs(a.y - b.y) >= 13 && ((a.c > b.c) ? (a.y < b.y) : (a.y > b.y)); })) out.push(a); });
    return out;
  }
  function pkPaint(cv, box, m) {
    var W = box.clientWidth, H = box.clientHeight; if (!W || !H) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    var g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    var FONT = "'Pretendard',-apple-system,'Malgun Gothic',system-ui,sans-serif";
    var LINE = cssv('--line2', '#cfd3d9'), MUTED = cssv('--sub', '#555a63'), SUB = cssv('--mute', '#878c95'), CUR = cssv('--info', '#3b6fd6'), GRND = cssv('--ok', '#1f9d63'), TXT = cssv('--txt', '#23262b'), PAN = cssv('--panel', '#ffffff');
    var CR = rgbOf(CUR), MR = rgbOf(SUB), TR = rgbOf(TXT);
    function msg(t, t2) { g.fillStyle = MUTED; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 14px ' + FONT; g.fillText(t, W / 2, H / 2 - (t2 ? 10 : 0)); if (t2) { g.font = '400 12px ' + FONT; g.fillStyle = SUB; g.fillText(t2, W / 2, H / 2 + 14); } }
    if (!m || m.none || !m.pts || !m.pts.length) { msg('주차장 안 기록이 없습니다', '차가 주차장에 들어가면 그려집니다'); return; }
    var pts = m.pts, useRel = !!m.relOk, FH = m.floorH || 3.0, HR = 14;
    function XY(p) { if (useRel) return [p[0], p[1]]; var r = p[3] * Math.PI / 180; return [HR * Math.sin(r), HR * Math.cos(r)]; }
    var x0 = useRel ? 0 : -HR, x1 = useRel ? 0 : HR, y0 = useRel ? 0 : -HR, y1 = useRel ? 0 : HR, a0 = 0, a1 = 0;
    pts.concat([m.cur]).forEach(function (p) { var q = XY(p); if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; if (p[2] < a0) a0 = p[2]; if (p[2] > a1) a1 = p[2]; });
    var cx0 = (x0 + x1) / 2, cy0 = (y0 + y1) / 2, need = Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0)) / 2 * 1.12, R = 20;
    [20, 30, 40, 60, 80, 120, 160, 240, 400].some(function (c) { R = c; return c >= need; });
    var k0 = Math.floor(a0 / FH - 0.35), k1 = Math.ceil(a1 / FH + 0.35), need0 = k1 - k0, NF = need0;
    [4, 6, 9, 12, 16, 24].some(function (n) { NF = n; return n >= need0; }); if (NF < need0) NF = need0;
    if (a1 > 1) k1 = k0 + NF; else k0 = k1 - NF;
    var zLo = k0 * FH, zHi = k1 * FH;
    var padR = Math.round(Math.max(76, Math.min(108, W * 0.24))), padL = padR, padT = 44, padB = 14, ell = 0.36;
    var cw = W - padL - padR, AH = H - padT - padB - 26, RXF = Math.max(34, Math.min(cw / 2 - 6, AH * 0.42)), s = RXF / R;
    var ry = R * s * ell, BODY = Math.max(56, Math.min(AH - 2 * ry, 3.6 * RXF)), zs = BODY / (zHi - zLo);
    var cxp = padL + cw / 2, base = padT + (AH - (BODY + 2 * ry)) / 2 + ry + BODY;
    var az = PKF.az * Math.PI / 180, ca = Math.cos(az), sa = Math.sin(az);
    function P(x, y, z) { var dx = x - cx0, dy = y - cy0, xr = dx * ca - dy * sa, yr = dx * sa + dy * ca; return { x: cxp + xr * s, y: base - (z - zLo) * zs - yr * s * ell, d: yr }; }
    function ring(z, col, lw, fill) { var cy = base - (z - zLo) * zs;
      if (fill) { g.fillStyle = fill; g.beginPath(); g.ellipse(cxp, cy, R * s, ry, 0, 0, Math.PI * 2); g.fill(); }
      g.strokeStyle = col; g.lineWidth = lw;
      g.setLineDash([3, 4]); g.beginPath(); g.ellipse(cxp, cy, R * s, ry, 0, Math.PI, Math.PI * 2); g.stroke();
      g.setLineDash([]); g.beginPath(); g.ellipse(cxp, cy, R * s, ry, 0, 0, Math.PI); g.stroke(); return cy; }
    var curF = (typeof m.curF === 'number') ? m.curF : null, cur = m.cur;
    var ZM = PKF.z > 1.001; if (ZM) g.setTransform(dpr * PKF.z, 0, 0, dpr * PKF.z, dpr * PKF.fx * (1 - PKF.z), dpr * PKF.fy * (1 - PKF.z));
    g.strokeStyle = LINE; g.lineWidth = 1; g.beginPath(); g.moveTo(cxp - R * s, base - (zHi - zLo) * zs); g.lineTo(cxp - R * s, base); g.moveTo(cxp + R * s, base - (zHi - zLo) * zs); g.lineTo(cxp + R * s, base); g.stroke();
    var FMx = m.fm || {}, anc = Object.keys(FMx).map(function (k) { return { c: Number(k), z: FMx[k] }; }).filter(function (a) { return isFinite(a.c) && isFinite(a.z); });
    anc = pkLabSel(anc, curF, m.fc || {}, function (z) { return base - (z - zLo) * zs; });
    var curFill = 'rgba(' + CR.join(',') + ',.10)', grFill = 'rgba(' + rgbOf(GRND).join(',') + ',.06)';
    anc.forEach(function (an) { var isC = (curF != null && Math.abs(curF - an.c) < 0.25);
      var cya = ring(an.z, isC ? CUR : (an.c === 1 ? GRND : LINE), isC ? 1.8 : (an.c === 1 ? 1.4 : 1.1), isC ? curFill : (an.c === 1 ? grFill : null));
      g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = (isC ? '760 ' : '640 ') + '13px ' + FONT; g.fillStyle = isC ? CUR : (an.c === 1 ? GRND : MUTED);
      g.fillText(floorKo(an.c) + (an.c === 1 ? ' · 입구' : ''), cxp + R * s + 10, cya - 1); });
    for (var k = k0; k <= k1; k++) { var code = 1 + k, z = k * FH, isG = (k === 0), isCc = (curF != null && Math.round(curF) === code);
      if (anc.length) { var near = anc.some(function (an) { return Math.abs(an.z - z) < FH * 0.45; }); if (!near) ring(z, LINE, 0.6, null); continue; }
      var cy = ring(z, isCc ? CUR : (isG ? GRND : LINE), isCc ? 1.8 : (isG ? 1.4 : 1), isCc ? curFill : (isG ? grFill : null));
      g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = (isCc ? '760 ' : '640 ') + '13px ' + FONT; g.fillStyle = isCc ? CUR : (isG ? GRND : MUTED);
      g.fillText(floorKo(code) + (isG ? ' · 입구' : ''), cxp + R * s + 10, cy - 1);
      g.font = '400 10.5px ' + FONT; g.fillStyle = SUB; g.fillText((z >= 0 ? '+' : '') + z.toFixed(1) + ' m', cxp + R * s + 10, cy + 12); }
    var zE = (FMx['1'] != null) ? FMx['1'] : 0;
    if (useRel) { var pe = P(0, 0, zE); g.fillStyle = GRND; g.beginPath(); g.moveTo(pe.x, pe.y - 9); g.lineTo(pe.x + 6, pe.y + 3); g.lineTo(pe.x - 6, pe.y + 3); g.closePath(); g.fill();
      g.font = '700 11px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'bottom'; g.fillStyle = GRND; g.fillText('입구', pe.x, pe.y - 11); }
    var n = pts.length, prev = null;
    if (useRel && n) { var q0 = XY(pts[0]), pA = P(0, 0, 0), pB = P(q0[0], q0[1], pts[0][2]);
      g.strokeStyle = 'rgba(' + rgbOf(GRND).join(',') + ',.55)'; g.lineWidth = 1.3; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(pA.x, pA.y); g.lineTo(pB.x, pB.y); g.stroke(); g.setLineDash([]); }
    for (var i = 0; i < n; i++) { var q = XY(pts[i]), p = P(q[0], q[1], pts[i][2]);
      if (prev) { var t = n > 1 ? i / (n - 1) : 1, far = p.d > 0 ? 0.55 : 1;
        g.strokeStyle = 'rgba(' + Math.round(MR[0] + (CR[0] - MR[0]) * t) + ',' + Math.round(MR[1] + (CR[1] - MR[1]) * t) + ',' + Math.round(MR[2] + (CR[2] - MR[2]) * t) + ',' + ((0.35 + 0.6 * t) * far).toFixed(2) + ')';
        g.lineWidth = 1.3 + 1.5 * t; g.lineCap = 'round'; g.beginPath(); g.moveTo(prev.x, prev.y); g.lineTo(p.x, p.y); g.stroke(); }
      prev = p; }
    for (var j = 0; j < n; j++) { if (n > 160 && j % Math.ceil(n / 160)) continue; var q2 = XY(pts[j]), p2 = P(q2[0], q2[1], pts[j][2]);
      g.fillStyle = 'rgba(' + TR.join(',') + ',' + (0.2 + 0.45 * j / n).toFixed(2) + ')'; g.beginPath(); g.arc(p2.x, p2.y, 1.6, 0, Math.PI * 2); g.fill(); }
    var qc = XY(cur), pc = P(qc[0], qc[1], cur[2]), col = m.live ? CUR : SUB;
    var zfk = (curF != null) ? FMx[String(Math.round(curF * 2) / 2)] : null, zf = zfk != null ? zfk : ((curF != null) ? (Math.round(curF) - 1) * FH : Math.round(cur[2] / FH) * FH), pf = P(qc[0], qc[1], zf);
    g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.ellipse(pf.x, pf.y, 7, 7 * ell, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(' + rgbOf(col).join(',') + ',.55)'; g.setLineDash([2, 3]); g.lineWidth = 1; g.beginPath(); g.moveTo(pc.x, pc.y); g.lineTo(pf.x, pf.y); g.stroke(); g.setLineDash([]);
    if (m.live && typeof m.altErr === 'number' && m.altErr > 0) { var eb = m.altErr * zs; g.strokeStyle = 'rgba(' + TR.join(',') + ',.7)'; g.lineWidth = 1.2; g.beginPath();
      g.moveTo(pc.x + 13, pc.y - eb); g.lineTo(pc.x + 13, pc.y + eb); g.moveTo(pc.x + 9, pc.y - eb); g.lineTo(pc.x + 17, pc.y - eb); g.moveTo(pc.x + 9, pc.y + eb); g.lineTo(pc.x + 17, pc.y + eb); g.stroke(); }
    g.shadowColor = col; g.shadowBlur = m.live ? 12 : 0; g.fillStyle = col; g.beginPath(); g.arc(pc.x, pc.y, 6.5, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    g.strokeStyle = PAN; g.lineWidth = 1.6; g.beginPath(); g.arc(pc.x, pc.y, 6.5, 0, Math.PI * 2); g.stroke();
    var hr = cur[3] * Math.PI / 180, hx = Math.sin(hr), hy = Math.cos(hr), ax = (hx * ca - hy * sa), ay = -(hx * sa + hy * ca) * ell, al = Math.sqrt(ax * ax + ay * ay) || 1;
    g.strokeStyle = col; g.lineWidth = 2.4; g.lineCap = 'round'; g.beginPath(); g.moveTo(pc.x, pc.y); g.lineTo(pc.x + ax / al * 17, pc.y + ay / al * 17); g.stroke();
    var cA = cur[2] - zE, lbT = (m.live ? floorKo(curF) : (m.h ? '세워 둔 자리' : '마지막 위치')) + '  ' + (cA >= 0 ? '+' : '') + cA.toFixed(1) + 'm' + ((m.live && typeof m.altErr === 'number') ? ' ±' + m.altErr.toFixed(1) : '');
    g.font = '740 12.5px ' + FONT; var lbR = (pc.x > cxp), lbX = pc.x + (lbR ? -12 : 22), lbY = pc.y - 9, lbW = g.measureText(lbT).width;
    if (lbY - 18 < padT - 14) lbY = pc.y + 26;
    g.textAlign = lbR ? 'right' : 'left'; g.textBaseline = 'bottom';
    g.fillStyle = 'rgba(' + rgbOf(PAN).join(',') + ',.88)'; g.fillRect((lbR ? lbX - lbW : lbX) - 4, lbY - 17, lbW + 8, 19);
    g.fillStyle = col; g.fillText(lbT, lbX, lbY);
    if (ZM) g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.textAlign = 'left'; g.textBaseline = 'top'; g.font = '520 11.5px ' + FONT; g.fillStyle = MUTED;
    g.fillText(useRel ? ((m.mode === 'est' ? '달린 길 · 위치 신호가 없어 어림' : (m.mode === 'dr' ? '달린 길 · 기기가 계산' : '달린 길 · 위성으로 잰 위치')) + ' · 원기둥 반지름 ' + R + ' m') : '위치 신호 없음 — 방위(회전)로 감아 표시', 12, 8);
    var hint = (PKF.z > 1.001) ? ('확대 ' + PKF.z.toFixed(1) + '배 · 손을 떼면 원래대로') : '끌어서 돌리기 · 두 손가락으로 확대';
    g.font = '400 10.5px ' + FONT; var hw = g.measureText(hint).width, bl = useRel ? Math.min(10 * s * PKF.z, W * 0.35) : 0; var tw = useRel ? g.measureText('10 m').width : 0;
    var fw = (useRel ? bl + 6 + tw + 16 : 0) + hw, fx = Math.max(8, Math.min(W - 8 - fw, cxp - fw / 2)), fy = Math.min(H - 6, Math.round(base + ry + 24));
    if (useRel) { g.strokeStyle = MUTED; g.lineWidth = 1.5; g.beginPath(); g.moveTo(fx, fy - 4); g.lineTo(fx + bl, fy - 4); g.moveTo(fx, fy - 8); g.lineTo(fx, fy); g.moveTo(fx + bl, fy - 8); g.lineTo(fx + bl, fy); g.stroke();
      g.textAlign = 'left'; g.textBaseline = 'bottom'; g.fillStyle = MUTED; g.fillText('10 m', fx + bl + 6, fy + 2); }
    g.textAlign = 'left'; g.textBaseline = 'bottom'; g.fillStyle = SUB; g.fillText(hint, fx + (useRel ? bl + 6 + tw + 16 : 0), fy + 2);
    if (useRel) { var nx = Math.max(18, cxp - R * s - 22), ny = Math.max(padT + 16, base - BODY - ry + 4), vx = -sa, vy = -ca * ell, vl = Math.sqrt(vx * vx + vy * vy) || 1;
      g.strokeStyle = SUB; g.lineWidth = 1.6; g.beginPath(); g.moveTo(nx - vx / vl * 10, ny - vy / vl * 10); g.lineTo(nx + vx / vl * 12, ny + vy / vl * 12); g.stroke();
      g.font = '700 10.5px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = SUB; g.fillText('N', nx + vx / vl * 21, ny + vy / vl * 21); }
  }
  function pkInfo(m) {
    var out = [];
    if (m.live) {
      var lv = m.lv || {}, zE = (m.fm && m.fm['1'] != null) ? m.fm['1'] : 0, a = (lv.alt != null) ? lv.alt - zE : null;
      out.push(['층', floorKo(lv.floor) || '—', lv.ctx === 'park' && typeof lv.floorConf === 'number' ? '신뢰도 ' + lv.floorConf + '%' : (lv.ctx === 'cand' ? '주차장인지 확인 중' : (m.lift ? '승강기' : ''))]);
      out.push(['입구 대비 높이', a != null ? (a >= 0 ? '+' : '') + a.toFixed(1) + ' m' : '—', typeof lv.altErr === 'number' ? '오차 ±' + lv.altErr.toFixed(1) + ' m' : '']);
      out.push(['입구에서 위치', lv.relOk && lv.relE != null && lv.relN != null ? (lv.relE >= 0 ? '동 ' : '서 ') + Math.abs(lv.relE).toFixed(0) + ' · ' + (lv.relN >= 0 ? '북 ' : '남 ') + Math.abs(lv.relN).toFixed(0) + ' m' : '—', lv.relOk && lv.relE != null ? '직선 ' + Math.round(Math.sqrt(lv.relE * lv.relE + lv.relN * lv.relN)) + ' m' : '위치 신호 없음 (방위로 표시)']);
      out.push(['주차장 안 이동', typeof lv.pathM === 'number' ? Math.round(lv.pathM) + ' m' : '—', typeof lv.turn === 'number' ? Math.round(lv.turn) + '° 돎' : '']);
      out.push(['들어온 지', typeof lv.inSec === 'number' ? durTxt(lv.inSec * 1000) : '—', m.t0 ? hm(m.t0) + ' 들어옴' : '']);
      out.push(['오르내림', typeof lv.vz === 'number' ? (Math.abs(lv.vz) < 0.05 ? '수평' : (lv.vz > 0 ? '올라가는 중' : '내려가는 중')) : '—', typeof lv.vz === 'number' ? Math.abs(lv.vz).toFixed(2) + ' m/s' : '']);
    } else {
      var h = m.h, lp = m.cur, zE2 = (m.fm && m.fm['1'] != null) ? m.fm['1'] : 0, pm = 0;
      for (var i = 1; i < h.pts.length; i++) { var p0 = h.pts[i - 1], p1 = h.pts[i]; pm += Math.sqrt((p1[0] - p0[0]) * (p1[0] - p0[0]) + (p1[1] - p0[1]) * (p1[1] - p0[1])); }
      out.push(['층', floorKo(h.floor) || '—', '가장 오래 머문 층']);
      out.push(['입구 대비 높이', ((lp[2] - zE2) >= 0 ? '+' : '') + (lp[2] - zE2).toFixed(1) + ' m', '마지막 위치']);
      out.push(['입구에서 위치', h.relOk ? (lp[0] >= 0 ? '동 ' : '서 ') + Math.abs(lp[0]).toFixed(0) + ' · ' + (lp[1] >= 0 ? '북 ' : '남 ') + Math.abs(lp[1]).toFixed(0) + ' m' : '—', h.relOk ? '직선 ' + Math.round(Math.sqrt(lp[0] * lp[0] + lp[1] * lp[1])) + ' m' : '위치 신호 없음']);
      out.push(['주차장 안 이동', h.relOk ? Math.round(pm) + ' m' : '—', h.detail ? '1초 간격 기록' : '보고 간격 기록']);
      out.push(['머문 시간', durTxt(h.t1 - h.t0), hm(h.t0) + ' ~ ' + hm(h.t1)]);
    }
    return out;
  }
  /* ═══ ★[1.2.25] 위에서 본 길 — 원기둥은 비스듬히 보는 그림이라 같은 층의 길이 한 줄로 겹친다. 층마다 위에서 본 길을 그 아래에 그린다.
     색 = 먼저(파랑) → 나중(빨강) · 번호 = 지나간 순서 · 꺾쇠 = 가는 방향 · 같은 자리를 또 지나면 옆으로 벌린다 · ▶ 로 처음부터 다시 달려 본다.  관제 화면(admin-control.html)의 코드를 그대로 옮긴 것이다(patch1225c.py) ═══ */
  var PKO=[[79,141,247],[45,190,205],[72,199,116],[242,201,76],[242,146,60],[235,80,80]], PKO_L=[[38,98,214],[8,145,160],[30,150,72],[190,140,10],[214,104,14],[205,44,44]];
  function pkOrd(t,lt){ var L=lt?PKO_L:PKO, x=Math.max(0,Math.min(1,t))*(L.length-1), i=Math.min(L.length-2,Math.floor(x)), f=x-i, a=L[i], b=L[i+1]; return Math.round(a[0]+(b[0]-a[0])*f)+','+Math.round(a[1]+(b[1]-a[1])*f)+','+Math.round(a[2]+(b[2]-a[2])*f); }
  function pkpBase(Q,F,L,P,FM){
    var n=Q.length, i, j, k, o={n:n,D:[0],T:[],K:[],fl:[],stop:[],node:[],turn:[0,0]}; if(!n) return o;
    var tl=null; for(i=0;i<n;i++){ var p=P&&P[i], t=p&&p.t?p.t:null; if(t==null) t=(tl==null?0:tl+1000); if(tl!=null&&t<tl) t=tl; o.T.push(t); tl=t; if(i) o.D.push(o.D[i-1]+Math.hypot(Q[i].x-Q[i-1].x,Q[i].y-Q[i-1].y)); }
    var key={}, near=function(a){ var b=null, d=1.7; Object.keys(FM||{}).forEach(function(c){ var e=Math.abs(FM[c]-a); if(e<d){ d=e; b=Number(c); } }); return b; };
    for(i=0;i<n;i++){ var c=F?F[i]:near(Q[i].a), z=null; if(c==null){ var bz=null; (L||[]).forEach(function(q){ if(q.c==null&&(bz==null||Math.abs(q.z-Q[i].a)<Math.abs(bz-Q[i].a))) bz=q.z; }); z=bz==null?Q[i].a:bz; }
      var id=c!=null?'f'+c:'z'+(Math.round(z*2)/2).toFixed(1); if(key[id]==null){ key[id]=o.fl.length; o.fl.push({id:id,c:c,z:c!=null?(FM&&FM[c]!=null?FM[c]:Q[i].a):z,len:0,sec:0,n:0}); } k=key[id]; o.K.push(k); o.fl[k].n++;
      if(i&&o.K[i-1]===k){ o.fl[k].len+=o.D[i]-o.D[i-1]; o.fl[k].sec+=(o.T[i]-o.T[i-1])/1000; } }
    o.runs=[]; for(i=0;i<n;){ j=i; while(j+1<n&&o.K[j+1]===o.K[i]) j++; o.runs.push({a:i,b:j,k:o.K[i]}); i=j+1; }
    o.gap=[]; for(i=1;i<n;i++) if(o.D[i]-o.D[i-1]>=20){ var sp_=(o.T[i]-o.T[i-1])/1000; if(!(P&&P[i]&&P[i].t)||sp_>12||(o.D[i]-o.D[i-1])/Math.max(0.5,sp_)>9) o.gap.push([o.D[i-1],o.D[i]]); }   /* 20m 넘게 건너뛴 곳 = 그 사이 기록이 없다 */
    /* 선 곳 : 2.5m 안에서 90초 넘게 */
    for(i=0;i<n-1;){ j=i; while(j+1<n&&o.D[j+1]-o.D[i]<2.5&&Math.hypot(Q[j+1].x-Q[i].x,Q[j+1].y-Q[i].y)<2.5) j++; if(j>i&&o.T[j]-o.T[i]>=90000){ o.stop.push({a:i,b:j,t0:o.T[i],t1:o.T[j],k:o.K[j]}); i=j+1; } else i++; }
    /* 번호 : 고른 거리마다 (많아야 15개) */
    var tot=o.D[n-1], st=[5,8,10,15,20,25,30,40,50,60,80,100,150,200,300,500], s=st[st.length-1]; for(i=0;i<st.length;i++) if(tot/st[i]<=14){ s=st[i]; break; } o.step=s; o.tot=tot;
    for(k=0;k*s<=tot-s*0.35||k===0;k++) o.node.push(k*s); 
    o.turn=pkpTurns(Q,o);
    return o; }
  function pkpTurns(Q,B){ var n=Q.length, K=[], i, j, L=0, R=0, dd=3, lx, ly, brk=true;
    var inStop=function(i){ for(var z=0;z<B.stop.length;z++) if(i>B.stop[z].a&&i<B.stop[z].b) return true; return false; };
    for(i=0;i<n;i++){ if(inStop(i)) continue; if(!K.length){ K.push([Q[i].x,Q[i].y,1]); continue; } var a=K[K.length-1], g=i&&B.gap.some(function(u){ return Math.abs(u[1]-B.D[i])<0.02; }); if(g){ K.push([Q[i].x,Q[i].y,1]); continue; }
      var d=Math.hypot(Q[i].x-a[0],Q[i].y-a[1]); if(d<dd) continue; var m=Math.max(1,Math.round(d/dd)); for(j=1;j<=m;j++) K.push([a[0]+(Q[i].x-a[0])*j/m,a[1]+(Q[i].y-a[1])*j/m,0]); }
    var ac=0, qt=0, end=function(){ var c=Math.floor((Math.abs(ac)+35)/90); if(ac>0) R+=c; else L+=c; ac=0; qt=0; }, ph=null;
    for(i=1;i<K.length;i++){ if(K[i][2]){ end(); ph=null; continue; } var dx=K[i][0]-K[i-1][0], dy=K[i][1]-K[i-1][1], h=Math.atan2(dx,dy)*57.29578; if(ph==null){ ph=h; continue; } var t=((h-ph)%360+540)%360-180; ph=h; if(Math.abs(t)>100){ end(); continue; }
      if(Math.abs(t)<6){ qt+=dd; ac+=t; if(qt>=9) end(); continue; } if(ac*t<0&&Math.abs(t)>6){ var back=Math.abs(ac)<18; if(back) ac=0; else end(); } qt=0; ac+=t; }
    end(); return [L,R]; }
  function pkpGap(B,s){ for(var i=0;i<B.gap.length;i++) if(s>B.gap[i][0]+0.01&&s<B.gap[i][1]-0.01) return B.gap[i]; return null; }
  function pkpIdx(D,s){ var a=0, b=D.length-1; while(b-a>1){ var m=(a+b)>>1; if(D[m]<=s) a=m; else b=m; } return a; }
  function pkpAt(Q,D,s,hint){ var n=Q.length; if(n<2) return {x:Q[0].x,y:Q[0].y,a:Q[0].a,i:0,f:0}; var i=hint?hint-1:pkpIdx(D,s), l=D[i+1]-D[i], f=l>0?Math.max(0,Math.min(1,(s-D[i])/l)):0, p=Q[i], q=Q[i+1]; return {x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f,a:p.a+(q.a-p.a)*f,i:i,f:f}; }
  function pkpGeo(Q,B,k,gap){
    var out=[], n=B.n, ds=Math.max(0.6,B.tot/2400), G={}, cs=3, R=[], i, j, z; if(n<2) return {runs:out};
    B.runs.forEach(function(r,ri){ if(r.k!==k) return; var s0=B.D[r.a], s1=B.D[r.b]; if(ri>0) s0=(B.D[r.a]+B.D[r.a-1])/2; if(ri<B.runs.length-1) s1=(B.D[r.b]+B.D[r.b+1])/2; var S=[], m=Math.max(1,Math.ceil((s1-s0)/ds)); for(i=0;i<=m;i++){ var s=s0+(s1-s0)*i/m, p=pkpAt(Q,B.D,s); S.push({s:s,x:p.x,y:p.y,a:p.a,i:p.i}); } R.push({r:r,ri:ri,S:S}); });
    R.forEach(function(u){ var S=u.S, m=S.length, w=Math.max(1,Math.round(1.5/ds)), X=S.map(function(p){ return p.x; }), Y=S.map(function(p){ return p.y; }); for(z=0;z<2;z++){ var A=X.slice(), C=Y.slice(); for(i=1;i<m-1;i++){ var e=Math.min(w,i,m-1-i), a=0, b=0; for(j=-e;j<=e;j++){ a+=A[i+j]; b+=C[i+j]; } X[i]=a/(2*e+1); Y[i]=b/(2*e+1); } } for(i=0;i<m;i++){ S[i].x=X[i]; S[i].y=Y[i]; }
      var h=Math.max(1,Math.round(1.5/ds)); for(i=0;i<m;i++){ var p=S[Math.max(0,i-h)], q=S[Math.min(m-1,i+h)], dx=q.x-p.x, dy=q.y-p.y, l=Math.hypot(dx,dy); S[i].ux=l>0.05?dx/l:0; S[i].uy=l>0.05?dy/l:0; } });
    /* 앞서 지나간 길과 겹치는가 (3m 바둑판) : 14m 넘게 앞서 지나간 나란한 길이 2.7m 안에 있으면, 몇 번째로 지나는지만큼 오른쪽 줄로 */
    R.forEach(function(u){ var S=u.S, m=S.length, off=new Array(m), hit=new Uint8Array(m);
      var add=function(t){ var y=Math.floor(t.x/cs)+'_'+Math.floor(t.y/cs); (G[y]||(G[y]=[])).push({x:t.x,y:t.y,ux:t.ux,uy:t.uy,s:t.s}); };
      for(i=0;i<m;i++){ var p=S[i], cx=Math.floor(p.x/cs), cy=Math.floor(p.y/cs), H=[], a, b; off[i]=0; add(p); if(!(p.ux||p.uy)) continue;
        for(a=-1;a<=1;a++) for(b=-1;b<=1;b++){ var c=G[(cx+a)+'_'+(cy+b)]; if(c) for(j=0;j<c.length;j++){ var q=c[j]; if(p.s-q.s<14) continue; var vx=q.x-p.x, vy=q.y-p.y, dd=vx*vx+vy*vy; if(dd>7.3) continue; var cz=q.ux*p.ux+q.uy*p.uy; if(Math.abs(cz)<0.8) continue; if(Math.abs(vx*p.ux+vy*p.uy)>ds*1.2) continue; H.push({s:q.s,e:vx*p.uy-vy*p.ux,g:cz>0?1:-1}); } }
        if(!H.length) continue; H.sort(function(x,y){ return x.s-y.s; }); var ps=[], last=-1e9; H.forEach(function(q){ if(q.s-last>12) ps.push(q); last=q.s; }); var sm=0; ps.forEach(function(q){ if(q.g>0) sm++; }); var bs=ps[0], slot=sm+(bs.g<0?1:0); off[i]=Math.max(-3.4,Math.min(4*gap+2.4,bs.e+slot*gap)); hit[i]=1; }
      /* 짧은 겹침(교차로)은 벌리지 않고, 벌리는 양은 천천히 바꾼다 */
      for(i=0;i<m;){ if(!hit[i]){ i++; continue; } j=i; var ls=i; while(j+1<m&&(hit[j+1]||(j+1-ls)*ds<4)){ j++; if(hit[j]) ls=j; } if((ls-i)*ds<4.5){ for(z=i;z<=ls;z++){ off[z]=0; hit[z]=0; } } else { var lv=off[i]; for(z=i;z<=ls;z++){ if(hit[z]) lv=off[z]; else off[z]=lv; } } i=j+1; }
      var W=Math.max(1,Math.round(3.2/ds)); for(z=0;z<2;z++){ var O=off.slice(), cum=[0]; for(i=0;i<m;i++) cum.push(cum[i]+O[i]); for(i=0;i<m;i++){ var a0=Math.max(0,i-W), b0=Math.min(m-1,i+W); off[i]=(cum[b0+1]-cum[a0])/(b0-a0+1); } }
      for(i=0;i<m;i++) S[i].of=off[i];
      var V=S.map(function(t){ return {s:t.s,x:t.x+t.uy*t.of,y:t.y-t.ux*t.of,a:t.a,i:t.i}; }), w2=Math.max(1,Math.round(0.9/ds)); for(i=1;i<m-1;i++){ var e2=Math.min(w2,i,m-1-i), xa=0, ya=0; for(j=-e2;j<=e2;j++){ xa+=S[i+j].x+S[i+j].uy*S[i+j].of; ya+=S[i+j].y-S[i+j].ux*S[i+j].of; } V[i].x=xa/(2*e2+1); V[i].y=ya/(2*e2+1); }
      out.push({r:u.r,ri:u.ri,V:V}); });
    return {runs:out,ds:ds}; }
  function pkpOn(geo,s){ for(var r=0;r<geo.runs.length;r++){ var V=geo.runs[r].V, m=V.length; if(s<V[0].s-0.01||s>V[m-1].s+0.01) continue; var a=0, b=m-1; while(b-a>1){ var c=(a+b)>>1; if(V[c].s<=s) a=c; else b=c; } var p=V[a], q=V[Math.min(m-1,a+1)], l=q.s-p.s, f=l>0?(s-p.s)/l:0, p2=V[Math.max(0,a-2)], q2=V[Math.min(m-1,a+3)]; return {x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f,ux:q2.x-p2.x,uy:q2.y-p2.y}; } return null; }
  var PKP={f:null,z:1,ox:0,oy:0,drag:null,W0:0,big:false}, PKR={s:null,on:false,w:0,hold:0,k:'',done:{}};
  var PKSPD=[1,2,4,8];
  function pkpShow(B){ return B.fl.map(function(f,k){ return {f:f,k:k}; }).filter(function(u){ return u.f.c!=null?(u.f.len>=2||u.f.sec>=20||B.fl.length===1):(u.f.len>=8||u.f.sec>=40); }).sort(function(a,b){ return b.f.z-a.f.z; }); }
  function pkpPick(B,live){ var n=B.n, i; if(PKR.s!=null) return B.K[Math.max(0,Math.min(n-1,pkpIdx(B.D,PKR.s)+(PKR.s>=B.tot-0.01?1:0)))]; if(PKP.f!=null) for(i=0;i<B.fl.length;i++) if(B.fl[i].id===PKP.f) return i; if(live) return B.K[n-1];
    var L=pkpShow(B), b=null; L.forEach(function(u){ var w=u.f.len+Math.min(60,u.f.sec*0.1); if(u.f.c===1&&L.length>1) w*=0.15; if(!b||w>b.w) b={w:w,k:u.k}; }); return b?b.k:B.K[n-1]; }
  function pkpName(f){ return f.c!=null?floorStr(f.c):('약 '+(f.z>=0?'+':'')+f.z.toFixed(1)+' m'); }
  function pkpGeoOf(B,k,gap){ var g=Math.round(gap*5)/5, y=k+'|'+g; if(!B.geo[y]) B.geo[y]=pkpGeo(B.Q,B,k,g); return B.geo[y]; }
  function pkpDraw(g,X0,Y0,W,H,B,k,S){
    var LT=S.LT, INK=LT?'#1b2027':'#eef0f3', MUT=LT?'#626975':'#a2a8b2', SUB=LT?'#939aa5':'#6d7480', FONT="'Pretendard Variable',Pretendard,'Noto Sans KR',system-ui,'Malgun Gothic',sans-serif", f=B.fl[k], n=B.n, i, j, r;
    g.save(); g.beginPath(); g.rect(X0,Y0,W,H); g.clip(); g.fillStyle=LT?'rgba(30,40,55,.035)':'rgba(255,255,255,.028)'; g.fillRect(X0,Y0,W,H);
    var top=Y0+Math.max(38,14+(S.fh||0)), bot=Y0+H-62, ix=X0+24, iw=W-48, ih=bot-top-12, gm=pkpGeoOf(B,k,1.8), x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    var ext=function(x,y){ if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y; }; gm.runs.forEach(function(u){ u.V.forEach(function(p){ ext(p.x,p.y); }); }); if(S.live&&S.cur&&B.K[n-1]===k) ext(S.cur.x,S.cur.y); if(x0>x1){ g.restore(); return; }
    var wm=Math.max(12,x1-x0), hm=Math.max(12,y1-y0), sc=Math.min(iw/wm,ih/hm,16)*PKP.z, cx=(x0+x1)/2, cy=(y0+y1)/2, mx=ix+iw/2+PKP.ox, my=top+6+ih/2+PKP.oy; var gap=Math.max(1.5,Math.min(5,7.5/sc)); gm=pkpGeoOf(B,k,gap);
    var XY=function(x,y){ return [mx+(x-cx)*sc,my-(y-cy)*sc]; };
    /* 바둑판 눈금 */
    var gs=10; while(gs*sc<26) gs*=(gs===10||gs===100)?2:2.5; g.lineWidth=1; g.strokeStyle=LT?'rgba(40,52,70,.09)':'rgba(255,255,255,.055)'; g.beginPath(); var a0=(X0-mx)/sc+cx, a1=(X0+W-mx)/sc+cx, b0=cy-(Y0+H-my)/sc, b1=cy+(my-Y0)/sc; for(i=Math.ceil(a0/gs)*gs;i<=a1;i+=gs){ var gx=Math.round(XY(i,0)[0])+0.5; g.moveTo(gx,top-4); g.lineTo(gx,bot); } for(i=Math.ceil(b0/gs)*gs;i<=b1;i+=gs){ var gy=Math.round(XY(0,i)[1])+0.5; if(gy<top-4||gy>bot) continue; g.moveTo(X0+8,gy); g.lineTo(X0+W-8,gy); } g.stroke();
    g.save(); g.beginPath(); g.rect(X0,top-6,W,bot-top+8); g.clip();
    var tot=Math.max(0.01,B.tot), hd=PKR.s, fz=f.c===1?0:f.z, LW=Math.max(3,Math.min(5,2.6+sc*0.16)); g.lineCap='round'; g.lineJoin='round';
    var ramp=function(p){ return Math.abs(p.a-fz)>0.35; };
    /* 길 : 바탕 테두리 → 색 → 꺾쇠 */
    gm.runs.forEach(function(u){ var V=u.V, m=V.length, q=V.map(function(p){ return XY(p.x,p.y); }); u._q=q; g.strokeStyle=LT?'rgba(255,255,255,.95)':'rgba(12,14,18,.85)'; g.lineWidth=LW+3.2; g.beginPath(); q.forEach(function(p,z){ if(z) g.lineTo(p[0],p[1]); else g.moveTo(p[0],p[1]); }); g.globalAlpha=hd==null?1:0.35; g.stroke(); g.globalAlpha=1; });
    gm.runs.forEach(function(u){ var V=u.V, q=u._q, m=V.length, st=Math.max(1,Math.round(5/Math.max(0.5,sc*gm.ds))); for(i=0;i<m-1;i+=st){ var e=Math.min(m-1,i+st), on=hd==null||V[i].s<=hd, rp=ramp(V[(i+e)>>1]); if(B.gap.length&&pkpGap(B,(V[i].s+V[e].s)/2)){ g.strokeStyle=LT?'rgba(60,68,80,'+(on?0.75:0.2)+')':'rgba(190,196,206,'+(on?0.75:0.2)+')'; g.lineWidth=1.6; g.setLineDash([2,5]); g.beginPath(); g.moveTo(q[i][0],q[i][1]); g.lineTo(q[e][0],q[e][1]); g.stroke(); g.setLineDash([]); continue; } g.strokeStyle='rgba('+pkOrd(V[i].s/tot,LT)+','+(on?1:0.16)+')'; g.lineWidth=LW; if(rp) g.setLineDash([1.5,LW*1.7]); g.beginPath(); g.moveTo(q[i][0],q[i][1]); for(j=i+1;j<=e;j++) g.lineTo(q[j][0],q[j][1]); g.stroke(); if(rp) g.setLineDash([]); } });
    gm.runs.forEach(function(u){ var V=u.V, q=u._q, m=V.length, ac=14, w=Math.max(1,Math.round(1/gm.ds)); for(i=1;i<m;i++){ ac+=Math.hypot(q[i][0]-q[i-1][0],q[i][1]-q[i-1][1]); if(ac<25) continue; if(hd!=null&&V[i].s>hd) break; if(B.gap.length&&pkpGap(B,V[i].s)) continue; var p=q[Math.max(0,i-w)], z=q[Math.min(m-1,i+w)], an=Math.atan2(z[1]-p[1],z[0]-p[0]); if(Math.hypot(z[0]-p[0],z[1]-p[1])<1) continue; ac=0; var t=LW*0.5+3.4; g.beginPath(); g.moveTo(q[i][0]-t*Math.cos(an-0.75),q[i][1]-t*Math.sin(an-0.75)); g.lineTo(q[i][0]+t*0.35*Math.cos(an),q[i][1]+t*0.35*Math.sin(an)); g.lineTo(q[i][0]-t*Math.cos(an+0.75),q[i][1]-t*Math.sin(an+0.75)); g.strokeStyle=LT?'rgba(255,255,255,.98)':'rgba(10,12,16,.9)'; g.lineWidth=3.6; g.stroke(); g.strokeStyle=LT?'#1b2027':'#ffffff'; g.lineWidth=1.7; g.stroke(); } });
    /* 이름표 자리 : 서로 겹치지 않게 */
    var BX=[], hitb=function(x,y,w,h){ var s=0; for(var z=0;z<BX.length;z++){ var b=BX[z], ox=Math.min(x+w,b[0]+b[2])-Math.max(x,b[0]), oy=Math.min(y+h,b[1]+b[3])-Math.max(y,b[1]); if(ox>0&&oy>0) s+=ox*oy; } return s; };
    var PX=[]; gm.runs.forEach(function(u){ for(i=0;i<u._q.length;i+=Math.max(1,Math.round(4/Math.max(0.5,sc*gm.ds)))) PX.push(u._q[i]); }); var over=function(x,y,w,h){ var c=0; for(var z=0;z<PX.length;z++){ var p=PX[z]; if(p[0]>x-2&&p[0]<x+w+2&&p[1]>y-2&&p[1]<y+h+2) c++; } return c; };
    var put=function(px,py,w,h,dl){ var b=null; for(var z=0;z<12;z++) for(var q=0;q<dl.length;q++){ var an=z*Math.PI/6, x=px+Math.cos(an)*(dl[q]+w/2*Math.abs(Math.cos(an)))-w/2, y=py+Math.sin(an)*(dl[q]+h/2)-h/2; if(x<X0+4||x+w>X0+W-4||y<top-4||y+h>bot) continue; var c=hitb(x-2,y-2,w+4,h+4)*4+over(x,y,w,h)*14+q*3; if(!b||c<b.c) b={x:x,y:y,c:c}; } if(!b){ b={x:Math.max(X0+4,Math.min(X0+W-4-w,px-w/2)),y:Math.max(top-2,Math.min(bot-h,py-h-10)),c:999}; } BX.push([b.x,b.y,w,h]); return b; };
    var pill=function(px,py,t,bg,fg,dl){ g.font='700 11px '+FONT; var w=g.measureText(t).width+12, h=18, b=put(px,py,w,h,dl||[12,20,30]); g.strokeStyle=bg; g.lineWidth=1.2; g.beginPath(); g.moveTo(px,py); g.lineTo(b.x+w/2,b.y+h/2); g.stroke(); g.fillStyle=bg; g.beginPath(); if(g.roundRect) g.roundRect(b.x,b.y,w,h,6); else g.rect(b.x,b.y,w,h); g.fill(); g.fillStyle=fg; g.textAlign='center'; g.textBaseline='middle'; g.fillText(t,b.x+w/2,b.y+h/2+0.5); };
    /* 들어온 곳 · 나간 곳 · 선 곳 */
    var vis=function(s){ return hd==null||s<=hd+0.01; }, GR=LT?'#23875a':'#3fae7c', PK=LT?'#1b2027':'#eef0f3', PKt=LT?'#ffffff':'#15171c';
    gm.runs.forEach(function(u){ var V=u.V, q=u._q, m=V.length, pr=u.ri>0?B.fl[B.runs[u.ri-1].k]:null, nx=u.ri<B.runs.length-1?B.fl[B.runs[u.ri+1].k]:null, sm=function(x){ return x&&(x.c!=null||x.len>=8||x.sec>=40); }; if(!vis(V[0].s)) return;
      if(u.ri===0){ g.fillStyle=GR; g.beginPath(); g.moveTo(q[0][0],q[0][1]-8); g.lineTo(q[0][0]+7,q[0][1]+5); g.lineTo(q[0][0]-7,q[0][1]+5); g.closePath(); g.fill(); pill(q[0][0],q[0][1],f.c===1||!f.c?'입구':'들어온 곳',GR,LT?'#fff':'#0f1512'); }
      else if(sm(pr)) pill(q[0][0],q[0][1],pkpName(pr)+'에서 '+(pr.z>f.z?'내려옴':'올라옴'),GR,LT?'#fff':'#0f1512');
      if(sm(nx)&&vis(V[m-1].s)) pill(q[m-1][0],q[m-1][1],pkpName(nx)+'로 '+(nx.z<f.z?'내려감':'올라감'),LT?'#8a6a26':'#dcc28f',LT?'#fff':'#15161a'); });
    B.stop.forEach(function(s){ if(s.k!==k) return; var sD=B.D[s.b]; if(!vis(B.D[s.a])) return; var p=pkpOn(gm,sD)||pkpOn(gm,B.D[s.a]); if(!p) return; var c=XY(p.x,p.y), mn=Math.round((((S.live&&s.b>=n-1)?Math.max(s.t1,Date.now()):s.t1)-s.t0)/60000); g.fillStyle=PK; g.beginPath(); if(g.roundRect) g.roundRect(c[0]-8,c[1]-8,16,16,4); else g.rect(c[0]-8,c[1]-8,16,16); g.fill(); g.fillStyle=PKt; g.font='800 11px '+FONT; g.textAlign='center'; g.textBaseline='middle'; g.fillText('P',c[0],c[1]+0.5); BX.push([c[0]-9,c[1]-9,18,18]); pill(c[0],c[1],pkHm(s.t0)+' 세움 · '+(mn>=60?Math.floor(mn/60)+'시간 '+(mn%60)+'분':mn+'분'),PK,PKt,[14,22,32]); });
    /* 순서 번호 */
    B.gap.forEach(function(u){ var c0=pkpOn(gm,(u[0]+u[1])/2), k0=B.K[pkpIdx(B.D,u[0])]; if(!c0||k0!==k||!vis(u[1])) return; var w=XY(c0.x,c0.y); pill(w[0],w[1],'이 사이 기록 없음',LT?'#8b929d':'#565c67',LT?'#fff':'#eef0f3',[10,18]); });
    B.node.forEach(function(s,z){ if(!vis(s)||(B.gap.length&&pkpGap(B,s))) return; var p=pkpOn(gm,s); if(!p) return; var kk=B.K[Math.min(n-1,pkpIdx(B.D,s))]; if(kk!==k&&B.fl.length>1&&z) return; var c=XY(p.x,p.y); if(z===0&&n) return; var t=String(z), w=t.length>1?19:16, b=put(c[0],c[1],w,16,[8,13,19]); if(b.c>=60&&BX.length>6){ BX.pop(); return; } g.strokeStyle='rgba('+pkOrd(s/tot,LT)+',1)'; g.lineWidth=1.4; g.beginPath(); g.moveTo(c[0],c[1]); g.lineTo(b.x+w/2,b.y+8); g.stroke(); g.fillStyle=LT?'#ffffff':'#14161b'; g.beginPath(); if(g.roundRect) g.roundRect(b.x,b.y,w,16,8); else g.rect(b.x,b.y,w,16); g.fill(); g.stroke(); g.fillStyle=INK; g.font='700 10.5px '+FONT; g.textAlign='center'; g.textBaseline='middle'; g.fillText(t,b.x+w/2,b.y+8.5); });
    /* 차 */
    var mk=null, hv=null, col=LT?'#8a6a26':'#ffd98a'; if(hd!=null){ var w0=pkpOn(gm,hd); if(w0){ mk=XY(w0.x,w0.y); hv=Math.atan2(-w0.uy,w0.ux); } } else if(S.live&&B.K[n-1]===k&&S.cur){ mk=XY(S.cur.x,S.cur.y); hv=(S.cur.h-90)*Math.PI/180; } else if(B.K[n-1]===k&&!B.stop.some(function(s){ return s.b>=n-2; })){ var e_=gm.runs.length?gm.runs[gm.runs.length-1]._q:null; if(e_&&e_.length){ var c_=e_[e_.length-1]; g.fillStyle=PK; g.beginPath(); g.arc(c_[0],c_[1],5,0,Math.PI*2); g.fill(); pill(c_[0],c_[1],S.left?'나간 곳':'마지막',PK,PKt); } }
    if(mk){ if(hv!=null&&isFinite(hv)){ g.save(); g.translate(mk[0],mk[1]); g.rotate(hv); g.beginPath(); g.moveTo(11,0); g.lineTo(-7,7.5); g.lineTo(-3.5,0); g.lineTo(-7,-7.5); g.closePath(); g.strokeStyle=LT?'#ffffff':'#14161b'; g.lineWidth=4; g.stroke(); g.fillStyle=col; g.fill(); g.restore(); } else { g.fillStyle=col; g.beginPath(); g.arc(mk[0],mk[1],7,0,Math.PI*2); g.fill(); } if(hd==null) pill(mk[0],mk[1],'지금',col,LT?'#fff':'#15161a',[14,22]); }
    g.restore();
    /* 머리 · 아래 글 */
    g.textAlign='left'; g.textBaseline='middle'; g.fillStyle=INK; g.font='800 15px '+FONT; var nm=pkpName(f); g.fillText(nm,X0+12,Y0+20); var nw=g.measureText(nm).width; g.font='500 11.5px '+FONT; g.fillStyle=MUT; g.fillText('위에서 본 길',X0+12+nw+8,Y0+21);
    var ly=bot+13; g.font='500 11px '+FONT; g.fillStyle=MUT; g.fillText('먼저',X0+12,ly); var lw=g.measureText('먼저').width, gw=46, gd=g.createLinearGradient(X0+18+lw,0,X0+18+lw+gw,0); for(i=0;i<=5;i++) gd.addColorStop(i/5,'rgb('+pkOrd(i/5,LT)+')'); g.fillStyle=gd; g.fillRect(X0+18+lw,ly-2.5,gw,5); g.fillStyle=MUT; g.fillText('나중',X0+24+lw+gw,ly);
    g.textAlign='right'; g.fillText('한 칸 '+gs+' m · 위가 북쪽',X0+W-12,ly);
    g.restore(); return {sc:sc}; }
  function pkpFloor(id){ PKP.f=(PKP.f===id&&PKR.s==null)?null:id; PKR.on=false; PKR.s=null; PKP.z=1; PKP.ox=PKP.oy=0; pkDraw(); }
  function pkpPlay(){ var B=PKP.B; if(!B||!(B.tot>0.5)) return; if(PKR.on){ PKR.on=false; } else { if(PKR.s==null||PKR.s>=B.tot-0.05){ PKR.s=0; PKR.done={}; PKP.z=1; PKP.ox=PKP.oy=0; } PKR.on=true; PKR.w=0; PKR.hold=0; } pkDraw(); }
  function pkpSeek(v){ var B=PKP.B; if(!B) return; PKR.on=false; PKR.s=Number(v)/1000*B.tot; PKR.done={}; if(PKR.s>=B.tot-0.01) PKR.s=null; pkDraw(); }
  function pkpSp(){ if(PKR.v==null){ var v=4; try{ v=Number(localStorage.getItem('caroPkpV'))||4; }catch(e){} PKR.v=PKSPD.indexOf(v)>=0?v:4; } return PKR.v; }
  function pkpSpeed(v){ PKR.v=PKSPD.indexOf(v)>=0?v:4; try{ localStorage.setItem('caroPkpV',String(PKR.v)); }catch(e){} pkDraw(); }
  function pkpVel(B,s){ var a=pkpIdx(B.D,Math.max(0,s-4)), b=Math.min(B.n-1,pkpIdx(B.D,Math.min(B.tot,s+4))+1), t=0, z; for(z=a+1;z<=b;z++) t+=Math.min(4000,B.T[z]-B.T[z-1]); var v=t>0?(B.D[b]-B.D[a])/t*1000:2.5; return Math.max(0.7,Math.min(12,v)); }
  function pkpStep(dt){ var B=PKP.B; if(!PKR.on||!B) return false; if(PKR.hold>0){ PKR.hold-=dt; return true; } var s0=PKR.s||0, s1=s0+pkpVel(B,s0)*pkpSp()*dt; for(var i=0;i<B.stop.length;i++){ var q=B.D[B.stop[i].b]; if(q>s0-0.01&&q<=s1&&!PKR.done[i]&&q<B.tot-1){ PKR.done[i]=1; PKR.hold=pkpSp()>=4?0.7:1.1; s1=Math.max(s0,q); break; } } PKR.s=s1; if(s1>=B.tot){ PKR.s=B.tot; PKR.on=false; } return true; }
  /* ── 위에서 본 길 : 화면 붙이기 (그리는 법은 위의 관제 화면 코드 그대로) ── */
  var PLC = { key: '', B: null, vk: '' };
  function floorStr(f) { return floorKo(f); }
  function pkHm(t) { return hm(t); }
  function pkDraw() { plPaint(); }
  function plOf(m, c) {
    if (!m || m.none || !m.relOk || !m.pts || m.pts.length < 2) return null;
    var lp = m.pts[m.pts.length - 1], vk = c.k + '|' + (m.live ? 'live' : (m.h ? m.h.t0 : m.pos)), key = vk + '|' + m.pts.length + '|' + lp.join(',') + '|' + JSON.stringify(m.fm);
    if (PLC.vk !== vk) { PLC.vk = vk; PKR.on = false; PKR.s = null; PKR.done = {}; PKP.f = null; PKP.z = 1; PKP.ox = PKP.oy = 0; }
    if (PLC.key !== key) {
      var t0 = m.t0 || (m.h && m.h.t0) || 0, Q = m.pts.map(function (p) { return { x: p[0], y: p[1], a: p[2] }; }), P = m.pts.map(function (p) { return { t: (t0 && p[4] != null) ? t0 + p[4] * 1000 : null }; });
      var B = pkpBase(Q, m.F_ || null, m.L_ || [], P, m.fm || {}); B.Q = Q; B.geo = {}; B.timed = P.some(function (p) { return p.t; }); PLC.key = key; PLC.B = B;
    }
    if (PKR.s != null && PKR.s > PLC.B.tot) PKR.s = PLC.B.tot;
    return PLC.B.tot >= 8 ? PLC.B : null;
  }
  function plPaint() {
    var X = FD.sheet, B = X && X.plB, m = X && X.pkM; if (!B || !m || !X.plCv) return; PKP.B = B;
    var cv = X.plCv, W = X.plWrap.clientWidth, H = X.plWrap.clientHeight; if (!W || !H) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2), w = Math.round(W * dpr), h = Math.round(H * dpr); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    var g = cv.getContext('2d'), q = rgbOf(cssv('--panel', '#ffffff')), LT = q[0] + q[1] + q[2] > 380, k = pkpPick(B, m.live);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    pkpDraw(g, 0, 0, W, H - 14, B, k, { live: !!m.live, cur: m.live ? { x: m.cur[0], y: m.cur[1], h: m.cur[3] } : null, LT: LT, left: !m.live });
    var L = pkpShow(B), sig = (L.length > 1 ? L.map(function (u) { return u.f.id; }).join(',') : '') + '|' + k;
    if (X.plFl._s !== sig) { X.plFl._s = sig; clear(X.plFl); if (L.length > 1) L.forEach(function (u) { X.plFl.appendChild(el('button', { cls: 'fplf' + (u.k === k ? ' on' : ''), type: 'button', text: pkpName(u.f), on: { click: function () { pkpFloor(u.f.id); } } })); }); }
    var ic = PKR.on ? '❚❚' : '▶'; if (X.plGo.textContent !== ic) { X.plGo.textContent = ic; X.plGo.setAttribute('aria-label', PKR.on ? '멈춤' : '들어올 때부터 다시 달려 보기'); }
    var sp = pkpSp() + '배'; if (X.plSp.textContent !== sp) X.plSp.textContent = sp;
    var v = Math.round((PKR.s == null ? 1 : PKR.s / Math.max(0.01, B.tot)) * 1000); if (Number(X.plRg.value) !== v && (PKR.on || document.activeElement !== X.plRg)) X.plRg.value = v;
    var x; if (PKR.s == null) x = Math.round(B.tot) + ' m · 왼쪽 ' + B.turn[0] + '번 · 오른쪽 ' + B.turn[1] + '번 꺾음'; else { var i = pkpIdx(B.D, PKR.s), a = pkpAt(B.Q, B.D, PKR.s), tm = B.T[i] + (B.T[Math.min(B.n - 1, i + 1)] - B.T[i]) * a.f; x = (B.timed ? hm(tm) + ' · ' : '') + Math.round(PKR.s) + ' / ' + Math.round(B.tot) + ' m'; }
    if (X.plTx.textContent !== x) X.plTx.textContent = x;
    var ta = PKP.z > 1.01 ? 'none' : 'pan-y'; if (X.plWrap.style.touchAction !== ta) X.plWrap.style.touchAction = ta;
  }
  function plMake(X) {
    X.plCv = el('canvas', { cls: 'fpkc', 'aria-label': '위에서 본 길' }); X.plFl = el('div', { cls: 'fplfl' });
    X.plGo = el('button', { cls: 'fplgo', type: 'button', text: '▶', 'aria-label': '들어올 때부터 다시 달려 보기', on: { click: function () { pkpPlay(); pkRun(); } } });
    X.plRg = el('input', { type: 'range', min: '0', max: '1000', value: '1000', 'aria-label': '길 위의 자리', on: { input: function () { pkpSeek(X.plRg.value); } } }); X.plTx = el('small');
    X.plSp = el('button', { cls: 'fplsp', type: 'button', text: pkpSp() + '배', 'aria-label': '재생 속도 바꾸기', on: { click: function () { pkpSpeed(PKSPD[(PKSPD.indexOf(pkpSp()) + 1) % PKSPD.length]); } } });   /* 누를 때마다 1 · 2 · 4 · 8배 (1배 = 실제로 달린 빠르기) */
    X.plWrap = el('div', { cls: 'fpkwrap fplwrap' }, [X.plCv, X.plFl, el('div', { cls: 'fplbar' }, [X.plGo, el('div', null, [X.plRg, X.plTx]), X.plSp])]);
    var P = {}, pin = null, last = 0, pos = function (e) { var r = X.plWrap.getBoundingClientRect(); return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - (r.height / 2 - 19) }; };
    var zoom = function (z, x, y) { z = Math.max(1, Math.min(12, z)); var k = z / PKP.z; PKP.ox = x - (x - PKP.ox) * k; PKP.oy = y - (y - PKP.oy) * k; PKP.z = z; if (z <= 1.001) { PKP.z = 1; PKP.ox = PKP.oy = 0; } plPaint(); };
    var two = function () { var k = Object.keys(P); if (k.length < 2) return null; var a = P[k[0]], b = P[k[1]]; return { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
    X.plCv.addEventListener('pointerdown', function (e) { P[e.pointerId] = pos(e); try { X.plCv.setPointerCapture(e.pointerId); } catch (x) {} var n = Object.keys(P).length; if (n === 2) { var q = two(); pin = { d: q.d, z: PKP.z }; } else if (n === 1) { if (e.timeStamp - last < 320 && PKP.z > 1.01) { PKP.z = 1; PKP.ox = PKP.oy = 0; plPaint(); } last = e.timeStamp; } });
    X.plCv.addEventListener('pointermove', function (e) { var o = P[e.pointerId]; if (!o) return; var p = pos(e); P[e.pointerId] = p; if (pin) { var q = two(); if (q) zoom(pin.z * q.d / pin.d, q.x, q.y); return; } if (PKP.z > 1.01) { PKP.ox += p.x - o.x; PKP.oy += p.y - o.y; plPaint(); } });
    ['pointerup', 'pointercancel'].forEach(function (t) { X.plCv.addEventListener(t, function (e) { delete P[e.pointerId]; if (Object.keys(P).length < 2) pin = null; }); });
    X.plCv.addEventListener('wheel', function (e) { e.preventDefault(); var p = pos(e); zoom(PKP.z * Math.exp(-e.deltaY * 0.0016), p.x, p.y); }, { passive: false });
    return X.plWrap;
  }
  function pkSection(box, c) {
    var X = FD.sheet; if (!X) return;
    var m = pkModel(c);
    if (c.rent || !m || m.none) { X.pkM = null; X.pkCv = null; clear(box); box.classList.add('hide'); pkStop(); return; }
    box.classList.remove('hide');
    if (!X.pkCv) {
      X.pkChip = el('span', { cls: 'pill' }); X.pkNav = el('span', { cls: 'fpknav' });
      X.pkCv = el('canvas', { cls: 'fpkc', 'aria-label': '주차장 원기둥' }); X.pkWrap = el('div', { cls: 'fpkwrap' }, X.pkCv); X.pkInfo = el('div', { cls: 'finfo fpkinfo' });
      clear(box); add(box, [el('h4', null, icon('layers'), '주차장 원기둥', X.pkChip, X.pkNav), X.pkWrap, plMake(X), X.pkInfo]);
      pkBind(X.pkWrap);
    }
    X.pkM = m;
    X.pkChip.className = 'pill ' + (m.live ? 'info' : '');
    X.pkChip.textContent = m.live ? (m.lv && m.lv.ctx === 'cand' ? '주차장인지 확인 중' : '지금 주차장 안') : (m.inside ? '앞서 다녀온 곳 · ' + hm(m.h.t0) : '오늘 다녀온 주차장 · ' + hm(m.h.t0));
    clear(X.pkNav);
    if (m.choices.length > 1) {
      var go = function (d) { var np = m.pos + d; if (np < 0 || np >= m.choices.length) return; PKF.view = m.choices[np]; PKF.z = 1; pkSection(box, fieldCar(FD.open) || c); };
      add(X.pkNav, [el('button', { cls: 'ib sm', type: 'button', title: '앞 기록', disabled: m.pos <= 0 ? 'disabled' : null, on: { click: function () { go(-1); } } }, '‹'),
        el('small', { text: (m.pos + 1) + ' / ' + m.choices.length }),
        el('button', { cls: 'ib sm', type: 'button', title: '다음 기록', disabled: m.pos >= m.choices.length - 1 ? 'disabled' : null, on: { click: function () { go(1); } } }, '›')]);
    }
    clear(X.pkInfo); pkInfo(m).forEach(function (x) { X.pkInfo.appendChild(el('div', null, el('small', { text: x[0] }), el('b', { text: x[1] }), x[2] ? el('span', { text: x[2] }) : null)); });
    X.plB = null; try { X.plB = plOf(m, c); } catch (e) { try { console.warn('plan', e); } catch (x) {} } X.plWrap.classList.toggle('hide', !X.plB);
    pkPaint(X.pkCv, X.pkWrap, m); try { plPaint(); } catch (e) { try { console.warn('plan', e); } catch (x) {} } pkRun();
  }
  function pkBind(b) {
    var pos = function (e) { var r = b.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, cx: e.clientX }; };
    var nP = function () { return Object.keys(PKF.ptrs).length; };
    var two = function () { var k = Object.keys(PKF.ptrs); if (k.length < 2) return null; var a = PKF.ptrs[k[0]], c = PKF.ptrs[k[1]]; return { d: Math.max(1, Math.sqrt((a.x - c.x) * (a.x - c.x) + (a.y - c.y) * (a.y - c.y))), x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }; };
    var draw = function () { var X = FD.sheet; if (X && X.pkM && X.pkCv) pkPaint(X.pkCv, X.pkWrap, X.pkM); };
    b.addEventListener('pointerdown', function (e) { PKF.ptrs[e.pointerId] = pos(e); try { b.setPointerCapture(e.pointerId); } catch (x) {} PKF.hold = Infinity;
      if (nP() === 1) { PKF.drag = { x: e.clientX, az: PKF.az }; PKF.pinch = null; }
      else if (nP() === 2) { PKF.drag = null; var q = two(); PKF.pinch = { d0: q.d, z0: PKF.z }; if (PKF.z <= 1.001) { PKF.fx = q.x; PKF.fy = q.y; } } });
    b.addEventListener('pointermove', function (e) { if (!PKF.ptrs[e.pointerId]) return; PKF.ptrs[e.pointerId] = pos(e);
      if (PKF.pinch) { var q = two(); if (q) { var z = Math.max(1, Math.min(6, PKF.pinch.z0 * q.d / PKF.pinch.d0)); if (PKF.z <= 1.001 && z > 1.001) { PKF.fx = q.x; PKF.fy = q.y; } PKF.z = z; draw(); } return; }
      if (PKF.drag) { PKF.az = PKF.drag.az + (e.clientX - PKF.drag.x) * 0.5 / Math.max(1, PKF.z); draw(); } });
    var up = function (e) { if (!PKF.ptrs[e.pointerId]) return; delete PKF.ptrs[e.pointerId]; var n = nP();
      if (n < 2) PKF.pinch = null;
      if (n === 1) { var k = Object.keys(PKF.ptrs)[0]; PKF.drag = { x: PKF.ptrs[k].cx, az: PKF.az }; }
      if (n === 0) { PKF.drag = null; PKF.hold = Date.now() + 1500; } };
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (t) { b.addEventListener(t, up); });
    b.addEventListener('wheel', function (e) { e.preventDefault(); var p = pos(e); var z = Math.max(1, Math.min(6, PKF.z * Math.exp(-e.deltaY * 0.0015))); if (PKF.z <= 1.001 && z > 1.001) { PKF.fx = p.x; PKF.fy = p.y; } PKF.z = z; PKF.hold = Date.now() + 1500; draw(); }, { passive: false });
  }
  /* 원기둥이 보일 때만 천천히 돌린다(초당 6도 · 약 20번 그림). 손을 떼면 확대는 원래대로 */
  function pkRun() {
    if (PKF.raf) return;
    var step = function (ts) {
      var X = FD.sheet;
      if (!X || !X.pkM || !X.pkWrap || !X.pkWrap.isConnected || S.locked) { PKF.raf = 0; PKF.last = 0; return; }
      PKF.raf = requestAnimationFrame(step);
      if (document.hidden || !X.pkWrap.clientWidth) { PKF.last = 0; return; }
      if (PKF.last && ts - PKF.last < 45) return;
      var dt = PKF.last ? Math.min(0.2, (ts - PKF.last) / 1000) : 0; PKF.last = ts; if (!dt) return;
      var now = Date.now(), touching = Object.keys(PKF.ptrs).length > 0, dirty = false;
      if (!touching && PKF.z > 1.001 && now >= PKF.hold) { PKF.z = 1 + (PKF.z - 1) * Math.pow(0.002, dt); if (PKF.z < 1.004) PKF.z = 1; dirty = true; }
      if (!touching && PKF.z <= 1.001 && now >= PKF.hold) { PKF.az += 6 * dt; if (PKF.az > 3600 || PKF.az < -3600) PKF.az = PKF.az % 360; dirty = true; }
      if (dirty) { try { pkPaint(X.pkCv, X.pkWrap, X.pkM); } catch (e) {} }
      if (PKR.on && X.plB) { PKP.B = X.plB; pkpStep(dt); try { plPaint(); } catch (e) {} }
    };
    if (window.requestAnimationFrame) PKF.raf = requestAnimationFrame(step);
  }
  function pkStop() { if (PKF.raf) { try { cancelAnimationFrame(PKF.raf); } catch (e) {} } PKF.raf = 0; PKF.last = 0; PKF.ptrs = {}; PKF.pinch = null; PKF.drag = null; PKF.z = 1; PKR.on = false; }
  window.addEventListener('resize', function () { try { if (FM.m) FM.m.relayout(); var X = FD.sheet; if (X) { if (X.mm) X.mm.relayout(); if (X.pkM) { pkPaint(X.pkCv, X.pkWrap, X.pkM); plPaint(); } } } catch (e) {} });

  /* ───────── 자리 비움 잠금 ───────── */
  var _seenW = 0;
  function fieldSeen(set) { try { if (set === true) { localStorage.setItem(SEEN_KEY, String(Date.now())); _seenW = Date.now(); return 0; } if (set === false) { localStorage.removeItem(SEEN_KEY); _seenW = 0; return 0; } return Number(localStorage.getItem(SEEN_KEY) || 0); } catch (e) { return 0; } }
  function touch() { if (!S.locked) { S.idleAt = Date.now(); if (FIELD && S.session && Date.now() - _seenW > 10000) fieldSeen(true); } }
  if (FIELD) document.addEventListener('visibilitychange', function () {
    if (document.hidden) { fieldPause(); return; }
    if (S.session && !S.locked && Date.now() - S.idleAt > LOCK_MIN * 60000) { softLock(); return; }
    if (S.session && !S.locked && S.fieldOn) fieldPoll(true);
  });
  ['pointerdown', 'keydown', 'wheel', 'mousemove', 'touchstart'].forEach(function (ev) { window.addEventListener(ev, touch, { passive: true, capture: true }); });
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin || !e.data) return;
    if (e.data.caro === 'admin-activity') touch();
    if (e.data === 'caro-admin-exit') logout();
  });
  setInterval(function () { if (S.session && !S.locked && Date.now() - S.idleAt > LOCK_MIN * 60000) softLock(); }, 15000);
  function softLock() {
    if (FIELD) { fieldLock(false); return; }
    if (S.locked || !S.session) return; S.locked = true;
    var pal = $('#pal'); if (pal) pal.remove();
    var a = S.acct || {};
    var pw = el('input', { cls: 'inp', type: 'password', autocomplete: 'current-password', placeholder: '비밀번호' });
    var err = el('div', { cls: 'err' });
    var go = el('button', { cls: 'btn pri full', type: 'button', text: '잠금 풀기' });
    var tries = 0, waitUntil = 0;
    var lk = el('div', { cls: 'lock', id: 'lock' }, el('div', { cls: 'gcard' }, el('div', { cls: 'lhd' }, icon('lock'), el('div', null, el('b', { text: '화면 잠김' }), el('small', { text: a.email || '' }))),
      el('p', { style: 'color:var(--sub);font-size:13px;margin:0 0 16px', text: LOCK_MIN + '분 동안 조작이 없어 잠갔습니다(또는 잠그기 단추). 실시간 수신과 경보는 계속됩니다.' }), pw, el('div', { style: 'height:12px' }), go, err,
      linkBtn('로그아웃', function () { logout(); })));
    document.body.appendChild(lk);
    setTimeout(function () { try { pw.focus(); } catch (e) {} }, 30);
    function unlock() { S.locked = false; S.idleAt = Date.now(); lk.remove(); }
    function submit() {
      if (Date.now() < waitUntil) { err.textContent = Math.ceil((waitUntil - Date.now()) / 1000) + '초 뒤에 다시 하세요.'; return; }
      if (!pw.value) { err.textContent = '비밀번호를 넣으세요.'; return; }
      var f = FB(), u = f.A.currentUser; if (!u) { logout(); return; }
      busy(go, true, '확인 중…');
      /* 지금 세션은 그대로 두고 비밀번호만 확인한다 — OTP 가 걸린 계정은 '2단계 필요' 오류가 나면 비밀번호가 맞은 것 */
      f.F.reauthenticateWithCredential(u, f.F.EmailAuthProvider.credential(u.email || a.email, pw.value)).then(function () {
        pw.value = ''; busy(go, false); hardLock('보안을 위해 다시 로그인하세요.'); lk.remove(); S.locked = false;
      }).catch(function (e) {
        busy(go, false); pw.value = '';
        if (e && e.code === 'auth/multi-factor-auth-required') { tries = 0; unlock(); return; }
        tries++; err.textContent = msgOf(e);
        if (tries >= 5) { tries = 0; waitUntil = Date.now() + 30000; err.textContent = '5번 틀렸습니다. 30초 뒤에 다시 하세요.'; }
      });
    }
    go.addEventListener('click', submit);
    pw.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
  }
  $('#btnLock').addEventListener('click', function () { softLock(); });
  function logout() {
    var lk = $('#lock'); if (lk) lk.remove(); S.locked = false;
    hardLock('');
  }
  $('#btnLogout').addEventListener('click', function () {
    confirmBox('로그아웃할까요?', '다시 들어오려면 비밀번호와 OTP 가 필요합니다.', '로그아웃', true).then(function (ok) { if (ok) logout(); });
  });
  setInterval(function () { if (S.session) renderFoot(); }, 60000);

  /* ───────── 시작 ───────── */
  function boot() {
    if (!Host.ok) { showNoHost(); return; }
    Promise.all([Host.hello(), waitFirebase()]).then(function (r) {
      S.dev = r[0];
      if (!S.dev || !/^[A-Za-z0-9_-]{32}$/.test(String(S.dev.deviceId || '')) || !S.dev.pub) throw new Error(FIELD ? '기기 열쇠를 읽지 못했습니다. 화면을 다시 열어 보세요.' : 'PC 열쇠를 읽지 못했습니다. 프로그램을 다시 켜 보세요.');
      var gf = $('#gFoot'); if (gf) gf.textContent = FIELD ? '© CARO MOBILITY · 현장 화면 v' + VER : '© CARO MOBILITY · 관리 프로그램' + (S.dev.appVersion ? ' v' + S.dev.appVersion : '') + ' · 화면 v' + VER;
      var f = FB();
      /* 프로그램을 새로 켜면 로그인부터(세션 저장 없음). 같은 창 새로고침이면 이어서 확인 */
      var done = false;
      f.F.onAuthStateChanged(f.A, function (u) {
        if (done) { if (!u && S.session) hardLock('로그아웃되었습니다.'); return; }
        done = true;
        if (u) afterPassword(); else showLogin();
      });
    }).catch(function (e) {
      gate('시작하지 못했습니다', null, el('div', null, el('div', { cls: 'err', text: msgOf(e) }), el('button', { cls: 'btn full', type: 'button', text: '다시 시도', on: { click: function () { location.reload(); } } })));
    });
  }
  window.CaroConsole = { version: VER, go: go, state: S, renewNow: function () { renew(); }, lockNow: function () { softLock(); }, theme: themeSet, search: openSearch, field: FIELD ? FD : null, fieldPoll: FIELD ? fieldPoll : null, fieldMap: FIELD ? FM : null };
  boot();
})();
