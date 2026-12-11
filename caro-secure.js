/* ═══════════════════════════════════════════════════════════════
   caro-secure.js — 서버 모드 클라이언트 (2026-09, v100)
   ───────────────────────────────────────────────────────────────
   CARO_CONFIG.SECURE_SERVER 가 true 일 때, 돈·안전이 걸린 동작을
   브라우저가 직접 처리하지 않고 Cloud Functions 가 검증하도록 바꾼다.

     · 예약 결제  : createOrder → 토스 결제창 → confirmPayment(서버 승인·이중예약 검사·예약 생성)
     · 연장       : createOrder(extend) → 토스 → confirmPayment(서버가 종료시각 연장)
     · 취소       : cancelReservation(서버가 환불률 계산·토스 환불)
     · 차량 명령  : issueCommand(서버가 '내 유효 예약'인지 확인 후 명령 생성)
     · 반납       : completeReturn(서버가 거점 반경·잠금·초과요금 판정)
     · 차량 가용  : reservations 전체 대신 개인정보 없는 availability 컬렉션 구독
     · 상담봇 AI  : askBot (키는 서버 Secret)

   false 일 때는 아무것도 바꾸지 않고 화면 상단에 '테스트 모드' 띠만 표시한다.
   ═══════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  var CFG = window.CARO_CONFIG || {};
  var SECURE = !!CFG.SECURE_SERVER;
  var toast = function(m){ try{ if(typeof window.showToast==='function') return window.showToast(m); }catch(e){} try{ alert(m); }catch(e){} };
  var log = function(){ try{ console.log.apply(console, ['[caro-secure]'].concat([].slice.call(arguments))); }catch(e){} };

  /* ───────────────────────── 공통: 함수 호출 ───────────────────────── */
  function waitFor(pred, ms, step){
    ms = ms || 10000; step = step || 150;
    return new Promise(function(res, rej){
      var t0 = Date.now();
      (function tick(){
        try{ var v = pred(); if(v){ res(v); return; } }catch(e){}
        if(Date.now() - t0 > ms){ rej(new Error('timeout')); return; }
        setTimeout(tick, step);
      })();
    });
  }
  function callFn(){ return (typeof window.FB_CALL === 'function') ? window.FB_CALL : (typeof window.caroCallFn === 'function' ? window.caroCallFn : null); }
  function call(name, data){
    return waitFor(function(){ return callFn(); }, 12000)
      .catch(function(){ throw Object.assign(new Error('서버 연결 모듈이 준비되지 않았습니다.'), { code: 'functions/unavailable' }); })
      .then(function(f){ return f(name, data || {}); });
  }
  /* ★[v110.109] 고객에게 보이는 오류 문구.
     ① 예전엔 코드가 'functions/not-found' 라서 not-found 가 전부 "서버 기능이 아직 배포되지 않았습니다 (firebase deploy…)" 로 보였다 —
        서버가 일부러 보내는 "예약을 찾을 수 없습니다." 같은 안내가 가려졌다. 한글 안내는 그대로 보여 주고, 한글이 없을 때(=기능 자체가 없을 때)만 고객용 문구를 쓴다.
     ② 서버 안쪽 오류는 'INTERNAL' · 'internal' 같은 영어 한 단어만 와서 그대로 보였다 — 한글이 없으면 고객용 문구로 바꾼다.
     서버가 한글로 보낸 안내(ko)는 어떤 코드든 그대로 보여 준다. */
  function errMsg(e, fallback){
    var c = (e && e.code) || '', m = (e && e.message) || '', ko = /[가-힣]/.test(m);
    if(/not-found/.test(c)){
      if(ko) return m;
      try{ console.warn('[caro-secure] 서버 기능을 찾을 수 없음 — 배포 확인 필요 (firebase deploy --only functions)', c, m); }catch(x){}
      return '서비스를 준비하고 있습니다. 잠시 후 다시 시도해 주세요.';
    }
    if(/unauthenticated/.test(c)) return '로그인이 필요합니다.';
    if(/permission-denied/.test(c)) return '권한이 없습니다.';
    if(/already-exists/.test(c)) return (ko ? m : '이미 예약된 시간입니다.');
    if(/failed-precondition|invalid-argument|out-of-range/.test(c)) return (ko ? m : (fallback || '요청을 처리할 수 없습니다.'));
    if(/resource-exhausted/.test(c)) return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.';
    if(/unavailable|deadline/.test(c)) return '서버에 연결할 수 없습니다. 네트워크를 확인해 주세요.';
    if(/internal|unknown|data-loss|aborted|cancelled|unimplemented/.test(c) && !ko){
      return (typeof navigator !== 'undefined' && navigator.onLine === false) ? '인터넷에 연결되어 있지 않습니다. 네트워크를 확인해 주세요.' : '서버에 일시적인 문제가 있습니다. 잠시 후 다시 시도해 주세요.';
    }
    return ko ? m : (fallback || '잠시 후 다시 시도해 주세요.');
  }
  function tossKey(){ return CFG.TOSS_CLIENT_KEY || ''; }   /* ★[v106] 키는 caro-config.js 한 곳에만 (예전 예비 테스트키 제거) */
  function baseUrl(){ return location.href.split('?')[0].split('#')[0]; }
  /* ★[v110.81] 결제 완료 화면 — 결제창으로 넘어가기 직전에 '무엇을 결제하는지'(차량 · 시간 · 금액)를 이 폰에 적어 둔다.
     결제를 마치고 앱으로 돌아오면 index.html 이 시작 로딩 화면 대신 이 내용으로 '결제 내역' 화면을 바로 띄운다(window.caroPayRet). 카드 정보는 적지 않는다 */
  function savePayCtx(orderId, amount, orderName, kind, extra){
    try{
      var c = { orderId: String(orderId), amount: Number(amount) || 0, name: String(orderName || ''), kind: kind || 'reservation', at: Date.now() }, k;
      if(extra) for(k in extra) if(extra[k] != null) c[k] = extra[k];
      localStorage.setItem('caro_pay_ctx', JSON.stringify(c));
    }catch(e){}
  }
  function requestToss(orderId, amount, orderName, kind, extra){
    if(typeof TossPayments !== 'function'){ toast('토스페이먼츠를 불러오지 못했습니다. 네트워크를 확인해 주세요.'); return Promise.resolve(false); }
    savePayCtx(orderId, amount, orderName, kind, extra);
    var ok = { reservation:'success', extend:'ext_success', settlement:'ret_success' }[kind] || 'success';
    var ng = { reservation:'fail', extend:'ext_fail', settlement:'ret_fail' }[kind] || 'fail';
    try{
      return TossPayments(tossKey()).requestPayment('카드', {
        amount: amount, orderId: orderId, orderName: orderName,
        customerName: (window.userInfo && (userInfo.name || userInfo.id)) || '고객',
        successUrl: baseUrl() + '?payment=' + ok,
        failUrl: baseUrl() + '?payment=' + ng
      }).then(function(){ return true; }).catch(function(err){
        if(!err || err.code !== 'USER_CANCEL') toast('결제 오류: ' + ((err && err.message) || ''));
        return false;
      });
    }catch(e){ toast('토스페이먼츠 호출 오류'); return Promise.resolve(false); }
  }
  function myActiveReservations(){
    var list = window.myReservations || [];
    return list.filter(function(r){ return r && !r.returned && r.status !== 'cancelled'; });
  }
  function currentCtrlRes(){
    try{ if(typeof window.ctrlResIdx === 'number' && ctrlResIdx >= 0 && window.myReservations && myReservations[ctrlResIdx]) return myReservations[ctrlResIdx]; }catch(e){}
    var now = Date.now();
    var act = myActiveReservations().filter(function(r){ var s = +new Date(r.start), e = +new Date(r.end); return s - 10*60000 <= now && now <= e + 30*60000; });
    return act[0] || myActiveReservations()[0] || null;
  }
  function getPosition(){
    return new Promise(function(res, rej){
      if(!navigator.geolocation){ rej(new Error('nogeo')); return; }
      navigator.geolocation.getCurrentPosition(function(p){ res({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }); },
        function(e){ rej(e); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 });
    });
  }
  /* ★[v110.58] 반납용 위치 : 지하주차장처럼 휴대폰 위치가 안 잡히면 실패로 끝내지 않고 '위치 없음' 으로 서버에 보낸다
     → 서버가 차량 단말 위치로 거점 안인지 확인한다 (예전엔 '실외에서 다시 시도' 로 반납 자체가 막혔다) */
  function getReturnPosition(){
    return getPosition().catch(function(e){
      if(e && e.code === 1) throw e;                 /* 위치 권한 거부는 그대로 안내 (단, 아래에서 차량 위치로 한 번 더 시도) */
      return { lat: null, lng: null, accuracy: null, noFix: true };
    }).catch(function(){ return { lat: null, lng: null, accuracy: null, noFix: true, denied: true }; });
  }
  /* 서버가 반납을 확정한 뒤 화면 정리 — 예전엔 옛 반납 함수(doReturnCar)를 불러
     ① 서버와 다른 연료비 1만원 안내를 띄우고 ② 제어 화면에서 연 예약만 반납 표시해 '이용 중' 이 남았다 */
  function finishLocalReturn(r){
    try{ r.returned = true; r.returnedAt = new Date(); r.status = 'returned'; }catch(e){}
    try{ if(window.homeCtrlTimer){ clearInterval(window.homeCtrlTimer); window.homeCtrlTimer = null; } }catch(e){}
    try{ if(window.closeModal) closeModal('home-ctrl-modal'); }catch(e){}
    try{ if(typeof window.saveUserData === 'function') saveUserData(); }catch(e){}
    try{ if(window.renderMyReservations) renderMyReservations(); }catch(e){}
    try{ if(window.renderCars) renderCars(); if(window.updateMapMarkers) updateMapMarkers(); }catch(e){}
    try{ window.ctrlResIdx = -1; }catch(e){}
    try{ if(window.caroAfterReturn) window.caroAfterReturn(); }catch(e){}   /* ★[v110.92] 반납 끝 → 반납 화면 · 차량 제어 닫고 홈(대기화면)으로 */
  }

  /* ───────────────────────── 테스트 모드 띠 ───────────────────────── */
  if(!SECURE){
    log('SECURE_SERVER=false — 테스트 모드(보안 미적용). caro-config.js 에서 켤 수 있음');
    try{
      var showBar = function(){
        if(document.getElementById('caro-testmode-bar')) return;
        /* 6초간 띠로 안내 → 이후 우상단 작은 'TEST' 칩으로 축소 (화면 가림 최소화, 탭하면 다시 설명) */
        var b = document.createElement('div'); b.id = 'caro-testmode-bar';
        var full = 'position:fixed;left:0;right:0;top:0;z-index:2147483000;background:#F2C14E;color:#1a1a1a;font:700 11px/1.3 system-ui,sans-serif;padding:calc(var(--sat,0px) + 4px) 34px 4px 10px;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.25);transition:opacity .25s;';
        var chip = 'position:fixed;right:8px;top:calc(var(--sat,0px) + 6px);z-index:2147483000;background:#F2C14E;color:#1a1a1a;font:800 10px/1 system-ui,sans-serif;padding:5px 8px;border-radius:99px;box-shadow:0 1px 4px rgba(0,0,0,.25);letter-spacing:.06em;';
        var expanded = true;
        function render(){
          if(expanded){
            b.style.cssText = full;
            b.innerHTML = '⚠ 테스트 모드 — 결제·인증·차량제어 보안이 적용되지 않은 상태입니다 (실사용 금지)'
              + '<button aria-label="닫기" style="position:absolute;right:6px;top:calc(var(--sat,0px) + 1px);border:0;background:transparent;font-size:16px;line-height:1;cursor:pointer;color:#1a1a1a">×</button>';
            b.querySelector('button').onclick = function(ev){ ev.stopPropagation(); b.remove(); try{ sessionStorage.setItem('caro_testbar_off','1'); }catch(e){} };
          } else {
            b.style.cssText = chip; b.textContent = 'TEST';
          }
        }
        b.addEventListener('click', function(){ if(!expanded){ expanded = true; render(); setTimeout(function(){ expanded = false; render(); }, 5000); } });
        render();
        setTimeout(function(){ if(document.body.contains(b)){ expanded = false; render(); } }, 6000);
        document.body.appendChild(b);
      };
      var off = false; try{ off = sessionStorage.getItem('caro_testbar_off') === '1'; }catch(e){}
      if(!off){ if(document.body) showBar(); else document.addEventListener('DOMContentLoaded', showBar); }
    }catch(e){}
    return;   /* 테스트 모드에서는 여기서 끝 — 기존 동작 유지 */
  }

  log('SECURE_SERVER=true — 서버 모드 활성');

  /* ─────────────── ① 결제 복귀 URL 선점 (기존 핸들러보다 먼저 실행됨) ─────────────── */
  var pending = null;
  try{
    var q = new URLSearchParams(location.search);
    var pay = q.get('payment');
    if(pay){
      pending = { kind: pay, paymentKey: q.get('paymentKey') || '', orderId: q.get('orderId') || '', amount: Number(q.get('amount') || 0), code: q.get('code') || '', message: q.get('message') || '' };
      try{ history.replaceState(null, '', location.pathname); }catch(e){}
      try{ localStorage.removeItem('caro_pay_data'); localStorage.removeItem('caro_ext_pending'); localStorage.removeItem('caro_ret_pending'); }catch(e){}
      window.__caroSecurePay = pending;
    }
  }catch(e){}

  function afterAppReady(){
    return waitFor(function(){ return window.FB_AUTH && window.FB_AUTH.currentUser && callFn(); }, 20000);
  }
  function processPending(){
    if(!pending) return;
    var p = pending; pending = null;
    var PR = function(){ var w = window.caroPayRet; return (w && w.open && w.open()) ? w : null; };   /* ★[v110.81] 결제 내역 화면이 떠 있으면 안내 글자(토스트) 대신 그 화면에 결과를 적는다 */
    if(/fail$/.test(p.kind)){ try{ localStorage.removeItem('caro_pay_ctx'); }catch(e){} toast(p.message ? ('결제가 완료되지 않았습니다: ' + p.message) : '결제가 취소되었습니다.'); return; }
    if(!p.orderId){ if(PR()) PR().fail('결제 정보를 확인할 수 없습니다.'); else toast('결제 정보를 확인할 수 없습니다.'); return; }
    if(!PR()) toast('결제를 확인하고 있습니다…');
    afterAppReady().then(function(){
      return call('confirmPayment', { paymentKey: p.paymentKey, orderId: p.orderId, amount: p.amount });
    }).then(function(r){
      var t = (r && r.type) || 'reservation';
      try{ localStorage.removeItem('caro_pay_ctx'); }catch(e){}
      if(PR()){ PR().done(r || {}); return; }                       /* 결제 내역 화면에 '결제 완료' 로 바꿔 적는다 — 고객이 [예약 내역 보기] · [확인] 을 누르면 닫힌다 */
      if(t === 'reservation'){ toast('✅ 결제가 완료되어 예약이 확정되었습니다.'); try{ if(window.goTo) setTimeout(function(){ goTo('my-reservation-screen'); }, 600); }catch(e){} }
      else if(t === 'extend'){ toast('✅ 결제 완료 — 이용 시간이 ' + (r.mins || '') + '분 연장되었습니다.'); }
      else if(t === 'settlement'){ toast('✅ 정산 결제 완료 — 반납이 처리되었습니다. 이용해 주셔서 감사합니다 🚗'); }
      else toast('✅ 결제가 완료되었습니다.');
    }).catch(function(e){
      console.error('[caro-secure] confirmPayment', e);
      var c = (e && e.code) || '', em;
      if(/already-exists/.test(c)) em = '결제 직전에 다른 고객이 같은 시간을 예약해 자동 환불 처리되었습니다. 다른 시간을 선택해 주세요.';
      else if(/timeout/.test(e && e.message || '')) em = '로그인 확인이 늦어져 결제 확인을 완료하지 못했습니다. 앱을 다시 열면 자동으로 확인합니다.';
      else em = '결제 확인 실패: ' + errMsg(e, '잠시 후 다시 시도해 주세요.');
      if(PR()) PR().fail(em); else toast((/already-exists/.test(c) ? '⚠️ ' : '') + em);
    });
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(processPending, 300); });
  else setTimeout(processPending, 300);

  /* ─────────────── ② 예약 결제: 서버 주문 → 토스 ─────────────── */
  var busy = false;
  /* ★[v110.109] 결제창(토스)으로 갔다가 '뒤로가기'로 돌아오면 브라우저(특히 아이폰)가 이 화면을 그대로 되살린다 — 이때 토스 쪽 약속(Promise)은 영영 끝나지 않아
     busy 가 true 로 남아 결제 확인 · 연장 · 취소 단추가 아무 반응이 없었다. 되살려졌을 때만 풀어 준다(처음 열 때는 일어나지 않는 일) */
  window.addEventListener('pageshow', function(ev){ if(ev && ev.persisted) busy = false; });
  function securePayment(){
    if(busy) return; busy = true;
    var pd = window._payData || {};
    var car = pd.car || window.selectedCar, ins = pd.ins || window.selectedIns;
    var s = pd.start instanceof Date ? pd.start : (pd.start ? new Date(pd.start) : null);
    var e = pd.end instanceof Date ? pd.end : (pd.end ? new Date(pd.end) : null);
    if(!car || !s || !e || isNaN(s) || isNaN(e)){ busy = false; toast('예약 정보가 올바르지 않습니다. 다시 시도해 주세요.'); return; }
    /* ★[v110.81] '주문을 생성하고 있습니다…' 안내 글자를 없앴다 — 누르면 바로 결제창으로 넘어간다 */
    call('createOrder', {
      type: 'reservation',
      carId: String(car.id), col: car.isBlackLabel ? 'bl_cars' : 'cars',
      start: s.toISOString(), end: e.toISOString(),
      insId: (ins && ins.id) || 'premium',
      coupon: '',   /* ★[v110.7] CARO30 종료 — 첫 1시간 무료는 서버가 자동 적용 */
      points: Number(window.pointDiscount || 0),
      biz: !!(window.__caroPayBiz && window.CARO_BIZ && window.CARO_BIZ.active)   /* ★[v110.97] 업무용(비즈) — 할인율은 서버가 정한다 */
    }).then(function(r){
      if(!r || !r.orderId) throw new Error('주문 생성 실패');
      if(r.amount !== pd.total){ log('금액 재계산: 화면', pd.total, '→ 서버', r.amount); }
      if(r.amount <= 0){
        return call('confirmPayment', { orderId: r.orderId, amount: 0 }).then(function(){ toast('✅ 예약이 확정되었습니다.'); try{ goTo('my-reservation-screen'); }catch(x){} });
      }
      var name = (window.getCarName ? getCarName(car) : (car.name || '차량')) + ' 대여';
      return requestToss(r.orderId, r.amount, name, 'reservation', { car: (window.getCarName ? getCarName(car) : (car.name || '차량')), start: s.getTime(), end: e.getTime(), ins: (ins && ins.name) || '' });
    }).catch(function(e){ console.error('[caro-secure] createOrder', e); toast('예약을 진행할 수 없습니다: ' + errMsg(e, '잠시 후 다시 시도해 주세요.')); })
      .then(function(){ busy = false; });
  }
  window.handlePayment = securePayment;
  window.__caroSecurePayment = securePayment;

  /* ─────────────── ③ 연장: 서버 주문 → 토스 ─────────────── */
  function secureExtend(){
    var mins = window.selectedExtendMins || 0;
    var selEl = document.querySelector('.extend-option.selected');
    if(!mins && selEl) mins = +selEl.getAttribute('data-mins') || 0;
    if(!mins){ toast('연장 시간을 선택해 주세요.'); return; }
    var r = currentCtrlRes(); if(!r){ toast('연장할 예약을 찾을 수 없습니다.'); return; }
    if(busy) return; busy = true;
    call('createOrder', { type: 'extend', bookNo: r.bookNo, mins: mins }).then(function(o){
      if(o.amount <= 0) return call('confirmPayment', { orderId: o.orderId, amount: 0 }).then(function(){ toast('✅ ' + mins + '분 연장되었습니다.'); });
      var name = ((r.car && (window.getCarName ? getCarName(r.car) : r.car.name)) || '차량') + ' ' + mins + '분 연장';
      return requestToss(o.orderId, o.amount, name, 'extend', { car: ((r.car && (window.getCarName ? getCarName(r.car) : r.car.name)) || '차량'), mins: mins, bookNo: r.bookNo });
    }).catch(function(e){ toast('연장할 수 없습니다: ' + errMsg(e, '잠시 후 다시 시도해 주세요.')); })
      .then(function(){ busy = false; try{ if(window.closeExtendSheet) closeExtendSheet(); }catch(x){} });
  }
  function hookExtend(){
    if(typeof window.confirmExtendSheet !== 'function' || window.confirmExtendSheet.__caroSecure) return false;
    window.confirmExtendSheet = secureExtend; window.confirmExtendSheet.__caroSecure = true; return true;
  }
  if(!hookExtend()){ var hx = 0, hiv = setInterval(function(){ if(hookExtend() || ++hx > 50) clearInterval(hiv); }, 200); }

  /* ─────────────── ④ 취소: 서버 환불 ─────────────── */
  function secureCancel(){
    var idx = (typeof window.cancelTargetIdx === 'number') ? cancelTargetIdx : -1;
    try{ if(typeof window.caroCancelIdx === 'function') idx = window.caroCancelIdx(idx); }catch(x){}   /* ★[v110.109] 창에 보인 예약 번호로 다시 찾는다(그 사이 목록이 바뀌어도 다른 예약을 취소하지 않음) */
    var r = (window.myReservations || [])[idx];
    if(!r){ try{ window.cancelTargetIdx = -1; window.__caroCancelBook = null; if(window.closeModal) closeModal('cancel-confirm-modal'); }catch(x){} toast('취소할 예약을 찾을 수 없습니다.'); return; }
    if(busy) return; busy = true;
    toast('취소를 처리하고 있습니다…');
    call('cancelReservation', { bookNo: r.bookNo }).then(function(res){
      try{ window.cancelTargetIdx = -1; window.__caroCancelBook = null; if(window.closeModal) closeModal('cancel-confirm-modal'); }catch(e){}
      var pct = res && res.refundPct || 0, amt = res && res.refundAmt || 0;
      if(pct > 0 && res && res.manualRefund) toast('예약이 취소되었습니다. 환불 ' + amt.toLocaleString() + '원(' + pct + '%)은 운영팀 확인 후 처리됩니다.');
      else toast(pct > 0 ? ('예약이 취소되었습니다. ' + amt.toLocaleString() + '원(' + pct + '%)이 환불됩니다.') : '예약이 취소되었습니다. (환불 대상 아님)');
    }).catch(function(e){ toast('취소할 수 없습니다: ' + errMsg(e, '잠시 후 다시 시도해 주세요.')); })
      .then(function(){ busy = false; });
  }
  window.doConfirmCancel = secureCancel;

  /* ─────────────── ⑤ 차량 명령: 서버 발급 ─────────────── */
  var _ctrlToast = function(m){ try{ if(typeof window.showCtrlToast === 'function') return window.showCtrlToast(m); }catch(e){} toast(m); };
  function secureCommand(carId, cmdType){
    var r = null;
    (window.myReservations || []).some(function(x){ if(x && x.car && String(x.car.id) === String(carId) && !x.returned && x.status !== 'cancelled'){ r = x; return true; } return false; });
    if(!r) r = currentCtrlRes();
    if(!r){ _ctrlToast('⚠️ 이 차량의 유효한 예약이 없습니다'); return Promise.resolve(false); }
    return call('issueCommand', { bookNo: r.bookNo, type: cmdType }).then(function(res){
      if(!res || !res.cmdId) return false;
      _ctrlToast('📡 명령 전송 (' + (cmdType === 'unlock' ? '문 열기' : cmdType === 'lock' ? '문 잠금' : cmdType === 'horn' ? '경적' : cmdType === 'hazard' ? '비상등' : cmdType) + ')');
      return new Promise(function(resolve){
        try{
          var fn = window.FB_FN, db = window.FB_DB;
          var ref = fn.doc(db, 'devices', res.deviceId, 'commands', res.cmdId);
          var done = false, unsub = null;
          /* ★[v110.58] 30초 → 100초 : 주차 절전 중인 단말은 최대 80초 뒤에 실행한다. 30초에 '응답 없음' 을 띄우면 고객이 다시 누르는 사이 문이 열린다 */
          var to = setTimeout(function(){ if(done) return; done = true; try{ unsub && unsub(); }catch(e){} _ctrlToast('⏱ 차량 응답이 늦습니다 — 잠시 뒤 차량 상태를 확인해 주세요'); resolve(false); }, 100000);
          unsub = fn.onSnapshot(ref, function(snap){
            var d = snap && snap.data && snap.data(); if(!d) return;
            if(d.status === 'acked') _ctrlToast('📡 디바이스 응답 받음');
            if(d.status === 'done' || d.status === 'failed'){
              if(done) return; done = true; clearTimeout(to); try{ unsub && unsub(); }catch(e){}
              _ctrlToast(d.status === 'done' ? (cmdType === 'unlock' ? '✅ 차량 문 열림' : cmdType === 'lock' ? '✅ 차량 문 잠김' : cmdType === 'horn' ? '✅ 경적이 울렸습니다' : '✅ 명령 완료') : '❌ 명령 실패: ' + (d.error || ''));
              resolve(d.status === 'done');
            }
          }, function(){ if(done) return; done = true; clearTimeout(to); resolve(true); });
        }catch(e){ resolve(true); }
      });
    }).catch(function(e){ _ctrlToast('⚠️ ' + errMsg(e, '명령을 보낼 수 없습니다')); return false; });
  }
  window.sendDeviceCommand = secureCommand;

  /* ─────────────── ⑥ 반납: 서버 검증 ─────────────── */
  var origReturn = window.doReturnCar;
  var returning = false;
  /* ★[v110.109] 반납이 안 됐을 때 반납 버튼을 되돌린다. 예전엔 '반납하기' 로 글자가 바뀌어 금액이 사라졌고, 서버가 이상한 답을 주면 눌리지 않는 채로 남았다 */
  function resetRetBtn(){
    try{
      if(typeof window.caroRetRenderSubmit === 'function'){ window.caroRetRenderSubmit(); return; }
      var rb = document.getElementById('rtSubmit'); if(rb){ rb.disabled = false; rb.textContent = '반납하기'; }
    }catch(x){}
  }
  function secureReturn(){
    if(returning) return; returning = true;
    var r = currentCtrlRes();
    if(!r){ returning = false; toast('반납할 예약을 찾을 수 없습니다.'); return; }
    toast('반납 위치를 확인하고 있습니다…');
    getReturnPosition().then(function(pos){
      var extra = window.__caroReturnExtra || {}; window.__caroReturnExtra = null;   /* ★[24차] 체크리스트·반납 사진 */
      return call('completeReturn', Object.assign({ bookNo: r.bookNo, lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy }, extra));
    }).then(function(res){
      if(!res || !res.returned){ resetRetBtn(); toast('반납 처리 결과를 확인할 수 없습니다. 고객센터로 문의해 주세요.'); return; }
      try{ if(window.caroCloseReturnScreen) window.caroCloseReturnScreen(); }catch(e){}
      /* 서버가 반납을 확정(잠금 명령 포함). 화면 정리는 서버 결과 기준으로 */
      finishLocalReturn(r);
      if(res.amount > 0 && res.orderId){
        var why = (res.breakdown || []).map(function(b){ return b.label + ' ' + Number(b.amount).toLocaleString() + '원'; }).join(', ');
        toast('✅ ' + (res.stationName || '거점') + ' 반납 완료. 추가 요금 ' + Number(res.amount).toLocaleString() + '원' + (why ? ' (' + why + ')' : '') + (res.altReturn ? ' · 탁송료 · 주차비는 운영팀 확인 뒤 따로 안내' : '') + ' — 결제 화면으로 이동합니다.');
        return new Promise(function(r2){ setTimeout(r2, 1200); }).then(function(){ return requestToss(res.orderId, res.amount, '차량 반납 정산', 'settlement'); });
      }
      toast(res.altReturn ? '✅ 반납 완료 — 지정 거점이 아닌 곳이라 탁송료 · 주차비는 운영팀이 확인한 뒤 안내드립니다'   /* ★[v110.92] */
                          : '✅ ' + (res.stationName || '거점') + ' 반납 완료. 이용해 주셔서 감사합니다 🚗');
    }).catch(function(e){
      resetRetBtn();
      var m = (e && e.code === 1) ? '위치 권한이 꺼져 있어 반납 위치를 확인할 수 없습니다. 설정에서 위치 권한을 허용해 주세요.'
            : (e && (e.code === 2 || e.code === 3 || e.message === 'nogeo')) ? '현재 위치를 확인할 수 없습니다. 실외에서 잠시 후 다시 시도해 주세요.'
            : errMsg(e, '반납을 처리할 수 없습니다.');
      toast('⚠️ ' + m);
    }).then(function(){ returning = false; });
  }
  window.doReturnCar = secureReturn;

  /* ─────────────── ⑦ 차량 가용: availability 구독 (개인정보 없음) ─────────────── */
  var _availUnsub = null;
  function subscribeAvailability(){
    waitFor(function(){ return window.FB_DB && window.FB_FN && typeof window.FB_FN.onSnapshot === 'function' && window.FB_AUTH; }, 20000).then(function(){
      var fn = window.FB_FN, db = window.FB_DB;
      function start(){
        if(_availUnsub){ try{ _availUnsub(); }catch(e){} _availUnsub = null; }
        if(!window.FB_AUTH.currentUser) return;                    /* 규칙상 로그인 후에만 읽기 가능 */
        _availUnsub = fn.onSnapshot(fn.collection(db, 'availability'), function(snap){
          var arr = [];
          snap.forEach(function(doc){
            var d = doc.data() || {}; if(!d.start || !d.end) return;
            arr.push({ bookNo: d.bookNo || doc.id, userId: '', car: { id: d.carId }, start: new Date(d.start), end: new Date(d.end), returned: false, returnedAt: null, hrs: 0, total: 0, ins: null });
          });
          window.globalActiveReservations = arr;
          try{ if(window.renderCars) renderCars(); if(window.updateMapMarkers) updateMapMarkers(); }catch(e){}
        }, function(err){ console.warn('[caro-secure] availability 구독 실패', err && err.code); });
      }
      start();
      try{ if(typeof fn.onAuthStateChanged === 'function') fn.onAuthStateChanged(window.FB_AUTH, function(){ start(); }); }catch(e){}
    }).catch(function(){});
  }
  subscribeAvailability();

  /* ─────────────── ⑧ 상담봇 AI (서버 경유) ─────────────── */
  window.caroAskBot = function(question){
    return call('askBot', { question: String(question || '').slice(0, 1000) }).then(function(r){ return (r && r.answer) || ''; });
  };
  /* ★[v110.82] 상담 AI 전체 응답 — { answer, mode, intent, conf, title, suggestions:[{id,title,a}], escalate } */
  window.caroAskBotFull = function(question){
    return call('askBot', { question: String(question || '').slice(0, 1000) }).then(function(r){ return r || {}; });
  };

  /* ─────────────── ⑨ 정산/기타 주문 생성 헬퍼 (customer-redesign 의 정산 결제가 사용) ─────────────── */
  window.caroCreateOrder = function(data){ return call('createOrder', data); };
  window.caroRequestToss = requestToss;   /* (orderId, amount, orderName, kind[, extra]) */
})();
