/* ═══════════════════════════════════════════════════════════════════════
   CARO MOBILITY — 접근성 보강 (v110.107)
   ───────────────────────────────────────────────────────────────────────
   화면 모양과 동작은 바꾸지 않고, 화면 읽기 프로그램(TalkBack·VoiceOver)·키보드를 쓰는 분이
   앱을 쓸 수 있도록 '속성'만 덧붙인다. (예전엔 aria·role 이 앱 전체에 하나도 없었다)

   ① 누를 수 있는 div/span(onclick)  → 버튼 역할 · 탭 이동 · Enter/Space 로 누르기
   ② 팝업 창(.modal-overlay)         → 대화상자 역할 · 닫혀 있을 땐 읽기·탭 이동에서 제외 ·
                                        열리면 창으로 포커스 · Tab 이 창 안에서만 돌기 · Esc 로 닫기 · 닫으면 포커스 복귀
   ③ 화면에서 숨겨 둔 체크박스        → 화면 읽기·키보드가 쓸 수 있게(모양은 그대로) · 약관 동의 포함
                                        탈퇴·예약 취소 동의 줄(숨은 체크박스 + 누르는 칸)은 '체크박스' 역할 + Space
   ④ 이름 없는 버튼·입력칸           → 이름 붙이기(✕ → 닫기처럼 뜻이 분명한 것만) · 장식 아이콘은 읽지 않게
   ⑤ 알림 문구(토스트·오류)          → 바뀔 때 읽어 주기
   ⑥ 더블탭 확대 지연 제거            → 두 손가락 확대는 그대로

   이 파일이 실패해도 앱은 그대로 동작한다(모든 처리가 try/catch 안, 다른 파일의 함수는 바꾸지 않는다).
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (window.__caroA11y) return;
  var API = window.__caroA11y = { v: '110.107', unnamed: 0, buttons: 0, dialogs: 0, checks: 0 };
  var uid = 0;
  function nid(p) { return p + (++uid); }
  function safe(fn) { return function () { try { return fn.apply(this, arguments); } catch (e) { try { API.err = String(e && e.message || e); } catch (_) {} } }; }

  /* ── 0. 스타일 ─────────────────────────────────────────────────────── */
  var css = [
    /* ⑥ 더블탭 확대 지연 제거 (두 손가락 확대·스크롤은 그대로) */
    'html{touch-action:manipulation}',
    /* ② 닫힌 팝업 창은 화면 밖에 놓여 있을 뿐 계속 존재했다 → 읽기·탭 이동에서 뺀다.
       열린 상태(.open · .active · .show)는 그대로 보인다. 닫히는 움직임(0.35초)이 끝난 뒤에 감춘다. */
    '.modal-overlay{transition:background .3s,visibility 0s linear .4s}',
    '.modal-overlay:not(.open):not(.active):not(.show){visibility:hidden}',
    '.modal-overlay.open,.modal-overlay.active,.modal-overlay.show{transition:background .3s,visibility 0s}',
    /* ②-2 [v110.109] 홈 메뉴 · 시간 연장 시트 · 사진 창 · 옆면 촬영 · 시간 선택도 같은 문제였다.
       닫혀 있어도 화면 밖(또는 투명)에 '있기만' 해서 Tab·화면낭독기가 보이지 않는 단추(로그아웃 · 시간연장 확정 · 촬영 완료 …)에 멈췄다.
       닫힌 동안은 감추고, 닫히는 움직임이 끝난 뒤에 감춘다. 열린 상태에서는 움직임·모양이 그대로다. */
    '.home-menu-overlay{transition:background .28s,visibility 0s linear .3s}',
    '.home-menu-overlay:not(.open){visibility:hidden}',
    '.home-menu-overlay.open{transition:background .28s,visibility 0s}',
    '.home-menu-panel{transition:right .32s cubic-bezier(.4,0,.2,1),visibility 0s linear .36s}',
    '.home-menu-panel:not(.open){visibility:hidden}',
    '.home-menu-panel.open{transition:right .32s cubic-bezier(.4,0,.2,1),visibility 0s}',
    '.ext-overlay{transition:opacity .28s,visibility 0s linear .3s}',
    '.ext-overlay:not(.show){visibility:hidden}',
    '.ext-overlay.show{transition:opacity .28s,visibility 0s}',
    '.extend-sheet{transition:transform .32s cubic-bezier(.4,0,.2,1),visibility 0s linear .36s}',
    '.extend-sheet:not(.open){visibility:hidden}',
    '.extend-sheet.open{transition:transform .32s cubic-bezier(.4,0,.2,1),visibility 0s}',
    '.photo-modal-overlay{transition:opacity .28s,visibility 0s linear .4s}',
    '.photo-modal-overlay:not(.open){visibility:hidden}',
    '.photo-modal-overlay.open{transition:opacity .28s,visibility 0s}',
    '.side-capture-overlay{transition:opacity .28s,visibility 0s linear .4s}',
    '.side-capture-overlay:not(.open){visibility:hidden}',
    '.side-capture-overlay.open{transition:opacity .28s,visibility 0s}',
    '.drum-overlay{transition:opacity .28s ease,visibility 0s linear .4s}',
    '.drum-overlay:not(.open){visibility:hidden}',
    '.drum-overlay.open{transition:opacity .28s ease,visibility 0s}',
    /* 차종별 · 거점 차량 시트(.caro-cat-sheet · .caro-cat-backdrop)는 화면 쪽 스크립트가 나중에 스타일을 붙이므로,
       뒤에 붙은 규칙에 덮이지 않게 '닫힌/열린' 상태 규칙(우선순위가 높다)에 움직임까지 같이 넣는다. */
    '.caro-cat-backdrop:not(.open){visibility:hidden;transition:opacity .2s,visibility 0s linear .24s}',
    '.caro-cat-backdrop.open{transition:opacity .2s,visibility 0s}',
    '.caro-cat-sheet:not(.open){visibility:hidden;transition:transform .26s cubic-bezier(.4,0,.2,1),visibility 0s linear .3s}',
    '.caro-cat-sheet.open{transition:transform .26s cubic-bezier(.4,0,.2,1),visibility 0s}',
    /* 눈에 안 보이게 숨겨 둔 라디오(사고 유형 카드 · 결제 수단)를 키보드로 고를 때 어느 칸인지 보이게 */
    '.awz-opt:has(input:focus-visible),.pay-item:has(input:focus-visible){outline:2px solid #1a73e8;outline-offset:2px}',
    /* 키보드로 이동해 온 입력칸이 아래 고정 제출 단추 밑에 가려지지 않게(고객센터 문의·사고 접수) */
    '.csd-body{scroll-padding-bottom:96px}',
    '.modal-box:focus{outline:none}',
    /* ③ 숨겨 둔 체크박스를 다시 '있는 것'으로 (눈에는 안 보이게, 모양은 .check-custom 이 그대로 그린다) */
    '.check-wrap{position:relative}',
    '.check-wrap input[type="checkbox"]{display:block!important;position:absolute!important;width:1px!important;height:1px!important;margin:-1px!important;padding:0!important;border:0!important;opacity:0!important;overflow:hidden!important;pointer-events:none!important}',
    '.check-wrap input[type="checkbox"]:focus-visible+.check-custom{outline:2px solid #1a73e8;outline-offset:2px}',
    /* 키보드로 이동할 때만 보이는 초점 표시 */
    'button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,[data-caro-a11y]:focus-visible,[tabindex="0"]:focus-visible{outline:2px solid #1a73e8;outline-offset:2px}'
  ].join('\n');
  safe(function () {
    var st = document.createElement('style'); st.setAttribute('data-caro-a11y-css', '1'); st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
  })();

  /* ── 공통 도구 ─────────────────────────────────────────────────────── */
  var NATIVE = { A: 1, BUTTON: 1, INPUT: 1, SELECT: 1, TEXTAREA: 1, SUMMARY: 1, LABEL: 1, OPTION: 1, IFRAME: 1, VIDEO: 1, AUDIO: 1, HTML: 1, BODY: 1 };
  var INTERACTIVE = 'a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"]),[role="button"],[role="link"],[role="checkbox"]';
  function qa(root, sel) {
    var out = [];
    if (!root || root.nodeType !== 1) return out;
    if (root.matches && root.matches(sel)) out.push(root);
    var l = root.querySelectorAll(sel);
    for (var i = 0; i < l.length; i++) out.push(l[i]);
    return out;
  }
  function text(el) { return (el.textContent || '').replace(/\s+/g, ' ').trim(); }
  function hasName(el) {
    if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title')) return true;
    if (text(el)) return true;
    var im = el.querySelector('img[alt]:not([alt=""])'); if (im) return true;
    var ti = el.querySelector('svg title'); if (ti && text(ti)) return true;
    return false;
  }
  var GLYPH = [
    [/^[✕✖✗×╳⨯❌]$/, '닫기'],
    [/^[←‹❮〈◀＜]$/, '뒤로'],
    [/^[☰≡]$/, '메뉴']
  ];
  function nameFromGlyph(el) {
    var t = text(el); if (!t || t.length > 2) return '';
    for (var i = 0; i < GLYPH.length; i++) if (GLYPH[i][0].test(t)) return GLYPH[i][1];
    return '';
  }
  function nameFromHandler(el) {
    var h = el.getAttribute('onclick') || '';
    if (/\bclose[A-Za-z]*\s*\(/i.test(h)) return '닫기';
    if (/\bopenHomeCtrl\s*\(/.test(h)) return '차량 제어 열기';
    return '';
  }

  /* ── ①-2 '숨은 체크박스 + 누르는 칸' 동의 줄 (탈퇴 동의 · 예약 취소 동의 등) ─────────
   안쪽 체크박스가 display:none 이라 화면 읽기·키보드에는 아예 없던 칸. 칸 자체를 체크박스로 만든다. */
var enhanceCheckRow = safe(function (e) {
  if (NATIVE[e.tagName] || e.hasAttribute('role') || e.hasAttribute('data-caro-a11y')) return;
  if (e.classList.contains('modal-overlay') || e.getAttribute('aria-hidden') === 'true') return;
  var inputs = e.querySelectorAll('input'); if (inputs.length !== 1) return;
  var c = inputs[0]; if (c.type !== 'checkbox' || getComputedStyle(c).display !== 'none') return;
  if (e.querySelector('a[href],button,select,textarea,[tabindex]:not([tabindex="-1"])')) return;
  e.setAttribute('role', 'checkbox'); e.setAttribute('tabindex', '0'); e.setAttribute('data-caro-a11y', 'chk');
  e.setAttribute('aria-checked', c.checked ? 'true' : 'false');
  API.checks++;
});
var syncChecks = safe(function () {
  var l = document.querySelectorAll('[data-caro-a11y="chk"]');
  for (var i = 0; i < l.length; i++) { var c = l[i].querySelector('input'); if (c) l[i].setAttribute('aria-checked', c.checked ? 'true' : 'false'); }
});
document.addEventListener('click', function () { setTimeout(syncChecks, 0); setTimeout(syncChecks, 120); }, true);

/* ── ① 누를 수 있는 div/span ─────────────────────────────────────── */
  var STOP_ONLY = /^\s*(?:(?:event|e|ev)\.stopPropagation\(\)|return\s+false)\s*;?\s*$/;
  var enhanceClickable = safe(function (e) {
    if (NATIVE[e.tagName]) return;
    if (e.hasAttribute('role') || e.hasAttribute('tabindex') || e.hasAttribute('data-caro-a11y')) return;
    if (e.classList.contains('modal-overlay') || e.getAttribute('aria-hidden') === 'true') return;
    if (STOP_ONLY.test(e.getAttribute('onclick') || '')) return;           /* 창 안쪽을 눌러도 안 닫히게 막는 용도 */
    if (e.closest('a[href],button')) return;                               /* 이미 진짜 버튼 안 */
    if (e.querySelector(INTERACTIVE)) return;                              /* 안에 버튼·입력칸이 있으면 '버튼 속 버튼'이 된다 */
    e.setAttribute('role', 'button'); e.setAttribute('tabindex', '0'); e.setAttribute('data-caro-a11y', 'btn');
    API.buttons++;
    if (!hasName(e)) {
      var n = nameFromHandler(e);
      if (n) e.setAttribute('aria-label', n); else API.unnamed++;
    }
  });
  document.addEventListener('keydown', safe(function (ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    var kind = t.getAttribute('data-caro-a11y');
    if (kind === 'btn') { if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') { ev.preventDefault(); t.click(); } }
    else if (kind === 'chk') { if (ev.key === ' ' || ev.key === 'Spacebar') { ev.preventDefault(); t.click(); } }   /* 체크박스는 Space 만 */
  }), true);

  /* ── ② 팝업 창 ──────────────────────────────────────────────────────── */
  var OPEN_SEL = '.modal-overlay.open,.modal-overlay.active,.modal-overlay.show';
  function isOpen(el) { var c = el.classList; return c.contains('open') || c.contains('active') || c.contains('show'); }
  function focusables(root) {
    var l = root.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])');
    var out = [];
    for (var i = 0; i < l.length; i++) { var x = l[i]; if (x.offsetWidth || x.offsetHeight || (x.getClientRects && x.getClientRects().length)) out.push(x); }
    return out;
  }
  function topOpen() {
    var l = document.querySelectorAll(OPEN_SEL), best = null, bz = -1;
    for (var i = 0; i < l.length; i++) {
      var cs = getComputedStyle(l[i]); if (cs.display === 'none') continue;
      var z = parseInt(cs.zIndex, 10); if (isNaN(z)) z = 0;
      if (z >= bz) { bz = z; best = l[i]; }
    }
    return best;
  }
  /* ★[v110.109] 이 창이 지금 다른 층(반납 화면 · 시트)에 가려져 있나 — 창 가운데를 짚어 본다.
     반납 화면은 제어 창을 닫지 않고 그 위에 열린다. 이때 Tab 이 뒤의 제어 창으로 포커스를 끌고 가거나
     Esc 가 뒤의 제어 창을 닫으면 안 된다 → 위에 다른 층이 떠 있으면 그 층의 일로 두고 손대지 않는다. */
  function coveredByOtherLayer(top) {
    try {
      var box = top.querySelector('.modal-box'), r = (box && box.getBoundingClientRect().width > 1) ? box.getBoundingClientRect() : top.getBoundingClientRect();
      if (!(r.width > 1 && r.height > 1)) return false;
      var x = Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 1), window.innerHeight - 1);
      var e = document.elementFromPoint(x, y);
      return !!e && !top.contains(e);
    } catch (_e) { return false; }
  }
  var onOpened = safe(function (el) {
    el.__caroOpener = (document.activeElement && document.activeElement !== document.body) ? document.activeElement : null;
    if (el.contains(document.activeElement)) return;                       /* 이미 안쪽 입력칸에 포커스가 있으면 건드리지 않는다 */
    var box = el.querySelector('.modal-box') || el;
    if (!box.hasAttribute('tabindex')) box.setAttribute('tabindex', '-1');
    box.focus({ preventScroll: true });
  });
  var onClosed = safe(function (el) {
    var op = el.__caroOpener; el.__caroOpener = null;
    var a = document.activeElement;
    if (a && a !== document.body && !el.contains(a)) return;               /* 포커스가 이미 다른 곳에 있으면 그대로 */
    if (op && document.documentElement.contains(op) && typeof op.focus === 'function') op.focus({ preventScroll: true });
  });
  var watchOverlay = safe(function (el) {
    if (el.__caroWatched) return; el.__caroWatched = true;
    el.__caroOpen = isOpen(el);
    new MutationObserver(safe(function () {
      var now = isOpen(el); if (now === el.__caroOpen) return;
      el.__caroOpen = now; if (now) onOpened(el); else onClosed(el);
    })).observe(el, { attributes: true, attributeFilter: ['class'] });
  });
  var enhanceDialog = safe(function (el) {
    if (!el.hasAttribute('role')) { el.setAttribute('role', 'dialog'); API.dialogs++; }
    el.setAttribute('aria-modal', 'true');
    if (!el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')) {
      var t = el.querySelector('.modal-title,h1,h2,h3,h4');                  /* 제목이 열릴 때 채워지는 창도 있어서, 지금 비어 있어도 연결해 둔다 */
      if (t) { if (!t.id) t.id = nid('caro-a11y-t'); el.setAttribute('aria-labelledby', t.id); }
    }
    watchOverlay(el);
  });
  document.addEventListener('keydown', safe(function (ev) {
    if (ev.key !== 'Escape' && ev.key !== 'Tab') return;
    var top = topOpen(); if (!top) return;
    if (coveredByOtherLayer(top)) return;                                  /* 그 위에 다른 층이 떠 있으면 건드리지 않는다 */
    if (ev.key === 'Escape') {
      if (top.hasAttribute('onclick')) { ev.preventDefault(); top.click(); }   /* 바깥을 눌러 닫는 창과 같은 길로 닫는다. 닫을 수 없는 창은 그대로 */
      return;
    }
    var f = focusables(top); if (!f.length) { ev.preventDefault(); return; }
    var first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (!top.contains(a)) { ev.preventDefault(); first.focus(); }
    else if (ev.shiftKey && (a === first || a.getAttribute('tabindex') === '-1')) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && a === last) { ev.preventDefault(); first.focus(); }
  }), true);

  /* ── ④ 이름 없는 버튼·입력칸·아이콘 ───────────────────────────────── */
  var enhanceControl = safe(function (e) {
    if (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby')) return;
    var g = nameFromGlyph(e);
    if (g) { e.setAttribute('aria-label', g); return; }
    if (hasName(e)) { if (!text(e) && e.getAttribute('title')) e.setAttribute('aria-label', e.getAttribute('title')); return; }
    var h = nameFromHandler(e);
    if (h) e.setAttribute('aria-label', h); else API.unnamed++;
  });
  var SKIP_TYPE = /^(hidden|checkbox|radio|submit|button|reset|image|file|range|color)$/i;
  var enhanceField = safe(function (e) {
    if (SKIP_TYPE.test(e.type || '')) return;
    if (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby')) return;
    if (e.id && document.querySelector('label[for="' + e.id.replace(/"/g, '\\"') + '"]')) return;
    if (e.closest('label')) return;
    var ph = e.getAttribute('placeholder') || e.getAttribute('title');
    if (ph) e.setAttribute('aria-label', ph); else API.unnamed++;
  });
  var enhanceGroup = safe(function (g) {                                   /* <label class="input-label">이름</label> + 입력칸 : 서로 이어 준다 */
    var lab = g.querySelector('label:not([for])'); if (!lab || lab.querySelector('input,select,textarea')) return;
    var c = g.querySelector('input,select,textarea'); if (!c || SKIP_TYPE.test(c.type || '')) return;
    if (!c.id) c.id = nid('caro-a11y-f');
    lab.setAttribute('for', c.id);
  });
  var enhanceSvg = safe(function (s) {
    if (s.hasAttribute('role') || s.hasAttribute('aria-label') || s.hasAttribute('aria-labelledby') || s.hasAttribute('aria-hidden')) return;
    var t = s.querySelector('title'); if (t && text(t)) return;
    s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
  });
  var enhanceImg = safe(function (i) { if (!i.hasAttribute('alt')) i.setAttribute('alt', ''); });

  /* ⑤ 알림 문구 */
  var enhanceAlert = safe(function (e) {
    if (e.id === 'toast') { if (!e.hasAttribute('role')) e.setAttribute('role', 'status'); e.setAttribute('aria-live', 'polite'); e.setAttribute('aria-atomic', 'true'); return; }
    if (!e.hasAttribute('role')) e.setAttribute('role', 'alert');
  });

  /* ── 훑기 ──────────────────────────────────────────────────────────── */
  var scan = safe(function (root) {
    if (!root || root.nodeType !== 1) return;
    if (root.closest && root.closest('.leaflet-container')) return;        /* 지도 조각(타일)은 건너뛴다 */
    qa(root, '.modal-overlay,#photo-modal-overlay').forEach(enhanceDialog);
    qa(root, '[onclick]').forEach(enhanceCheckRow);
    qa(root, '[onclick]').forEach(enhanceClickable);
    qa(root, 'button,a[href],[role="button"]').forEach(enhanceControl);
    qa(root, 'input,textarea,select').forEach(enhanceField);
    qa(root, '.input-group').forEach(enhanceGroup);
    qa(root, 'svg').forEach(enhanceSvg);
    qa(root, 'img:not([alt])').forEach(enhanceImg);
    qa(root, '#toast,.login-error,[id$="-error"],[id$="-err"]').forEach(enhanceAlert);
    syncChecks();
  });
  API.scan = scan;

  var queue = [], timer = 0;
  var flush = safe(function () {
    timer = 0; var q = queue; queue = [];
    if (q.length > 300) { scan(document.body); return; }                  /* 한꺼번에 많이 바뀌면 통째로 한 번만 */
    for (var i = 0; i < q.length; i++) if (q[i].isConnected) scan(q[i]);
  });
  safe(function () {
    new MutationObserver(function (ms) {
      for (var i = 0; i < ms.length; i++) {
        var a = ms[i].addedNodes;
        for (var j = 0; j < a.length; j++) {
          var n = a[j];
          if (n.nodeType !== 1 || n.tagName === 'SCRIPT' || n.tagName === 'STYLE' || n.tagName === 'LINK') continue;
          queue.push(n);
        }
      }
      if (queue.length && !timer) timer = setTimeout(flush, 120);
    }).observe(document.documentElement, { childList: true, subtree: true });
  })();

  function start() { scan(document.body); setTimeout(function () { scan(document.body); }, 1500); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', safe(start)); else safe(start)();
})();
