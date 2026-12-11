/* ═══════════════════════════════════════════════════════════
   caro-ble.js — ★v1.2 블루투스 스마트키 (안드로이드 앱 3.5.0 이상 · 아이폰 앱 1.0.0 이상)
   ───────────────────────────────────────────────────────────
   무엇: 지하 주차장처럼 차 단말이 통신을 못 하는 곳에서도, 폰 블루투스로 차 문을 바로 열고 잠근다.
   방법: ① 이용 시간이 되면 서버(issueBleKey)에서 이 예약 전용 디지털 키를 받아 둔다 (본인 · 유효 예약 · 정지 아님을 서버가 확인).
         ② [문 열기]·[문 잠금] 을 누르면 블루투스와 서버 명령 중 되는 쪽으로 실행한다.
   권한: 처음 쓸 때 '블루투스 스마트키' 안내 창 → 안드로이드 '근처 기기' 권한 창 → (꺼져 있으면) 블루투스 켜기 창.
   제외: 웹 브라우저 · 예전 앱(안드로이드 3.4.x 이하)에서는 아무것도 하지 않는다.
   ───────────────────────────────────────────────────────────
   ★v1.2 (v110.100) 고객이 차 앞에서 기다리거나 막히던 것을 없앤다
     1. 받아 둔 키가 유효하면 서버를 기다리지 않고 바로 쓴다 (예전 : 받은 지 30분이 넘으면 서버 답을 최대 8초 기다림). 새 키는 뒤에서 받는다.
     2. 순서 : 차가 통신되는 것을 방금 확인했으면 서버 먼저, 아니면 블루투스 먼저(2.5초).
        서버로 보냈는데 5초 안에 차가 못 받으면(지하) 블루투스로 계속 찾는다 — 예전에는 100초를 그냥 기다리다 끝났다.
     3. 폰까지 통신이 안 되면 블루투스만으로 여러 번 찾는다. 문구도 사실대로('통신으로 보낼게요' 라고 하지 않는다).
     4. 블루투스로 열고 잠근 기록을 못 보냈으면 적어 두었다가 통신이 될 때 보낸다.
     5. 반납 : 차가 통신이 안 되는 곳이면 반납 전에 블루투스로 문을 잠근다 (서버의 잠금 명령은 그 차에 닿지 않는다).
     6. 키에 차 이름 · 번호 · 시간을 같이 적어 둔다 → 폰 통신이 끊긴 채 앱을 켜면 뜨는 '스마트키 화면'(caro-offline-sw.js)이 쓴다.
     7. 경적 · 비상등 : 9초 안에 차가 답이 없으면 이유를 알려 준다.
   ═══════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  if(window.__caroBle) return; window.__caroBle = true;
  var B = window.CaroBle;
  if(!B || typeof B.run !== 'function' || typeof B.status !== 'function') return;   // 앱이 아니거나 예전 앱

  var KEY_PFX = 'caro_blekey_', ASK_KEY = 'caro_ble_asked', Q_KEY = 'caro_ble_pending', ARM_KEY = 'caro_live_armed';
  var SCAN_FIRST = 2500, SCAN_NEXT = 9000, NOACK_MS = 5000;
  var cbs = {}, seq = 0, fetching = {}, lastFetch = {}, running = {}, chain = Promise.resolve(), permBlocked = false;

  function noop(){}
  function lsGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
  function lsSet(k, v){ try{ localStorage.setItem(k, v); return true; }catch(e){ return false; } }
  function lsDel(k){ try{ localStorage.removeItem(k); }catch(e){} }
  function online(){ return navigator.onLine !== false; }
  function secure(){ return !!(window.CARO_CONFIG && window.CARO_CONFIG.SECURE_SERVER); }
  function signedIn(){ return !!(window.FB_AUTH && window.FB_AUTH.currentUser); }
  function withTimeout(p, ms){
    return new Promise(function(res, rej){
      var to = setTimeout(function(){ rej(new Error('timeout')); }, ms);
      Promise.resolve(p).then(function(v){ clearTimeout(to); res(v); }, function(e){ clearTimeout(to); rej(e); });
    });
  }

  /* ── 앱 → 웹 결과 ── */
  window.__caroBleCb = function(id, result, code, ms){
    var f = cbs[id]; if(!f) return; delete cbs[id];
    try{ f({ result: String(result || ''), code: Number(code), ms: Number(ms) || 0 }); }catch(e){}
  };
  function st(){ try{ return JSON.parse(B.status()) || {}; }catch(e){ return {}; } }
  function run0(key, cmd, scanMs){
    return new Promise(function(res){
      var id = 'b' + Date.now() + '_' + (++seq);
      var to = setTimeout(function(){ if(cbs[id]){ delete cbs[id]; res({ result: 'timeout', code: -1 }); } }, scanMs + 30000);
      cbs[id] = function(r){ clearTimeout(to); res(r); };
      try{ B.run(JSON.stringify({ id: id, token: key.token, sk: key.sk, devHash: key.devHash, name: key.name, cmd: cmd, scanMs: scanMs })); }
      catch(e){ clearTimeout(to); delete cbs[id]; res({ result: 'error', code: -1 }); }
    });
  }
  /* 앱은 한 번에 하나만 한다 → 줄을 세운다 */
  function runBle(key, cmd, scanMs){ var p = chain.then(function(){ return run0(key, cmd, scanMs); }); chain = p.then(noop, noop); return p; }

  /* ── 예약 고르기 (caro-live 와 같은 기준) ── */
  function t(x){ if(!x) return NaN; return (x instanceof Date) ? x.getTime() : (x && typeof x.toDate === 'function') ? x.toDate().getTime() : new Date(x).getTime(); }
  function live(r){ return r && !r.returned && !r.cancelled && r.status !== 'cancelled' && r.status !== 'returned' && r.start && r.end; }
  function activeRes(){
    var now = Date.now(), best = null;
    (window.myReservations || []).forEach(function(r){
      if(!live(r)) return; var s = t(r.start), e = t(r.end);
      if(isNaN(s) || isNaN(e) || now < s - 10*60000 || now > e + 24*3600000) return;
      if(!best || s < t(best.start)) best = r;
    });
    return best;
  }
  function resForCar(carId){
    var f = null;
    (window.myReservations || []).some(function(x){ if(live(x) && x.car && String(x.car.id) === String(carId)){ f = x; return true; } return false; });
    return f || activeRes();
  }
  /* 예약 목록을 아직 못 불러왔을 때(막 켰거나 폰 통신이 안 될 때) : 받아 둔 키로 대신한다 */
  function resOfKey(){
    var best = null;
    keys().forEach(function(x){ if(keyOk(x.k, 'lock') && (!best || (x.k.fetchedAt || 0) > (best.k.fetchedAt || 0))) best = x; });
    if(!best) return null;
    var known = null;
    (window.myReservations || []).some(function(r){ if(r && String(r.bookNo) === best.bookNo){ known = r; return true; } return false; });
    if(known) return live(known) ? known : null;                          // 목록에 있는데 끝난 예약이면 쓰지 않는다
    return { bookNo: best.bookNo, fromKey: true, start: best.k.start, end: best.k.end, car: { id: best.k.carId, name: best.k.carName, carNumber: best.k.plate } };
  }
  function hasPhotos(r){
    try{ return !!(r && (r.photoCount > 0 || r.firstUnlockAt || (r.photos && Object.keys(r.photos).some(function(k){ return Array.isArray(r.photos[k]) && r.photos[k].length; })))); }catch(e){ return false; }
  }

  /* ── 디지털 키 (이 폰에만 · 끝나면 지움) ── */
  function loadKey(bookNo){ try{ var k = JSON.parse(lsGet(KEY_PFX + bookNo) || 'null'); return k && k.token ? k : null; }catch(e){ return null; } }
  function keys(){
    var out = [];
    try{ for(var i = 0; i < localStorage.length; i++){ var n = localStorage.key(i); if(n && n.indexOf(KEY_PFX) === 0){ var b = n.slice(KEY_PFX.length), k = loadKey(b); if(k) out.push({ bookNo: b, k: k }); } } }catch(e){}
    return out;
  }
  function saveKey(bookNo, k){ lsSet(KEY_PFX + bookNo, JSON.stringify(k)); hint(); }
  function dropKey(bookNo){ lsDel(KEY_PFX + bookNo); hint(); }
  function cleanKeys(){
    try{ var now = Date.now() / 1000;
      for(var i = localStorage.length - 1; i >= 0; i--){ var n = localStorage.key(i); if(n && n.indexOf(KEY_PFX) === 0){ var k = null; try{ k = JSON.parse(localStorage.getItem(n)); }catch(e){} if(!k || !k.token || !(k.exp + 300 > now)) localStorage.removeItem(n); } }
    }catch(e){}
    /* 반납 · 취소된 예약의 키는 바로 지운다 */
    try{ (window.myReservations || []).forEach(function(r){ if(r && r.bookNo != null && !live(r) && loadKey(String(r.bookNo))) lsDel(KEY_PFX + r.bookNo); }); }catch(e){}
    hint();
  }
  function keyOk(k, type){
    if(!k || !k.token) return false; var now = Date.now() / 1000;
    if(now < k.nbf - 120) return false;
    if(type === 'unlock') return !!(k.perms & 1) && now < k.expUnlock + 60;
    return !!(k.perms & 2) && now < k.exp + 60;
  }
  function addMeta(k, r){                                                  // 차 이름 · 번호 · 시간 — 폰 통신이 끊긴 채 뜨는 스마트키 화면이 보여 준다
    try{
      var c = r.car || {};
      k.bookNo = String(r.bookNo);
      k.carId = c.id != null ? String(c.id) : (r.carId != null ? String(r.carId) : null);
      var nm = ''; try{ nm = (!r.fromKey && window.getCarName) ? window.getCarName(c) : c.name; }catch(e){ nm = c.name; }
      k.carName = String(nm || c.name || '').slice(0, 40);
      k.plate = String(c.carNumber || c.plate || c.number || '').slice(0, 20);
      if((!k.plate || !k.carName) && window.CARS_DATA && k.carId != null){
        (window.CARS_DATA || []).some(function(x){ if(x && String(x.id) === k.carId){ if(!k.plate) k.plate = String(x.carNumber || x.plate || x.number || '').slice(0, 20); if(!k.carName) k.carName = String(x.name || '').slice(0, 40); return true; } return false; });
      }
      var s = t(r.start), e = t(r.end); if(isFinite(s)) k.start = s; if(isFinite(e)) k.end = e;
    }catch(e){}
  }
  /* 서비스워커(caro-offline-sw.js)에게 '유효한 키가 언제까지 있다' 만 알려 둔다 → 그동안은 앱이 4초 안에 안 열리면 스마트키 화면을 띄운다 */
  function hint(){
    try{
      if(!window.caches || !caches.open) return;
      var mx = 0; keys().forEach(function(x){ var e = Number(x.k.exp) * 1000; if(e > mx) mx = e; });
      caches.open('caro-offline-meta').then(function(c){
        return c.put('/__caro_key_hint', new Response(JSON.stringify({ exp: mx, at: Date.now() }), { headers: { 'content-type': 'application/json' } }));
      }).catch(noop);
    }catch(e){}
  }
  /* 서버가 '이 예약은 끝났다 · 본인 것이 아니다 · 정지' 라고 한 경우에만 받아 둔 키를 지운다 (통신 오류로는 지우지 않는다) */
  function gone(e){ return /종료된 예약|이용 시간이 지났|정지된 계정|본인 예약이 아닙|예약을 찾을 수 없/.test(String((e && e.message) || '')); }
  function fetchKey(r, ms){
    var b = String(r.bookNo);
    if(!fetching[b]){
      if(typeof window.FB_CALL !== 'function') return Promise.reject(new Error('no FB_CALL'));
      lastFetch[b] = Date.now();
      var p = window.FB_CALL('issueBleKey', { bookNo: b }).then(function(k){
        if(k && k.token){ k.fetchedAt = Date.now(); addMeta(k, r); saveKey(b, k); }
        return k;
      }, function(e){ if(gone(e)) dropKey(b); throw e; });
      fetching[b] = p;
      var clr = function(){ if(fetching[b] === p) delete fetching[b]; }; p.then(clr, clr);
    }
    return withTimeout(fetching[b], ms || 8000);                           // (늦게라도 오면 키는 저장된다)
  }
  function needRefresh(r, k){
    if(!k) return true;
    var age = Date.now() - (k.fetchedAt || 0);
    if(age > 30*60000) return true;
    if(!(k.perms & 1) && hasPhotos(r) && age > 20000) return true;          // 사진을 찍었다 → '열기' 가 들어간 새 키
    var e = t(r.end); if(isFinite(e) && k.end && Math.abs(e - k.end) > 60000) return true;   // 연장 → 끝 시각이 바뀜
    if(r.car && r.car.id != null && k.carId != null && String(r.car.id) !== String(k.carId)) return true;   // 차량 교체
    if(k.carName === undefined) return true;                                // v1.1 이 받은 키(차 이름 없음)
    return false;
  }
  /* 뒤에서 조용히 새 키 받기 */
  function refresh(r, force){
    if(!r || r.fromKey && !signedIn()) return;
    if(!online() || typeof window.FB_CALL !== 'function' || !signedIn()) return;
    var b = String(r.bookNo);
    if(!force && !needRefresh(r, loadKey(b))) return;
    if(Date.now() - (lastFetch[b] || 0) < 20000) return;
    fetchKey(r, 20000).catch(noop);
  }
  function getKey(r, type){
    var b = String(r.bookNo), k = loadKey(b);
    if(k && !r.fromKey && r.car && r.car.id != null && k.carId != null && String(r.car.id) !== String(k.carId)){ dropKey(b); k = null; }   // 차량이 바뀜 → 옛 차의 키
    if(keyOk(k, type)){ setTimeout(function(){ refresh(r); }, 1500); return Promise.resolve(k); }   // ★v1.2 받아 둔 키가 유효하면 서버를 기다리지 않는다
    if(!online() || typeof window.FB_CALL !== 'function') return Promise.resolve(null);
    return fetchKey(r, 8000).then(function(nk){ return keyOk(nk, type) ? nk : null; }, function(){ return null; });
  }

  /* ── 안내 창 — 앱에 원래 있는 아래에서 올라오는 창(modal-overlay · modal-box) 과 버튼(submit-btn · back-bottom-btn) 을 그대로 쓴다 ── */
  function sheet(){
    return new Promise(function(res){
      var old = document.getElementById('caro-ble-sheet'); if(old) old.remove();
      var w = document.createElement('div'); w.id = 'caro-ble-sheet'; w.className = 'modal-overlay'; w.style.zIndex = '9999';
      w.innerHTML =
        '<div class="modal-box" style="padding:0">' +
          '<div class="modal-header" style="padding:16px 20px 14px">' +
            '<span style="display:flex;align-items:center;gap:12px">' +
              '<span aria-hidden="true" style="flex:none;width:36px;height:36px;border-radius:11px;background:var(--accent,#18191c);display:inline-flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.18)">' +
                '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 7l11 10L12 22V2l5.5 5-11 10"/></svg>' +
              '</span>' +
              '<span style="display:flex;flex-direction:column;gap:2px;line-height:1.3">' +
                '<span style="font-family:var(--font);font-size:1.02rem;font-weight:700;color:var(--text-1)">블루투스 스마트키</span>' +
                '<span style="font-size:.8rem;color:var(--text-m)">지하 주차장에서도 문이 바로 열려요</span>' +
              '</span>' +
            '</span>' +
            '<button class="modal-close" type="button" data-x="1">✕</button>' +
          '</div>' +
          '<div class="modal-body" style="padding:14px 20px calc(20px + var(--sab,0px));white-space:nowrap;line-height:1.5;font-size:.88rem;color:var(--text-2)">' +
            '<div style="padding:6px 14px;border:1px solid var(--border);border-radius:var(--r);background:var(--silver-light)">' +
            '<div style="display:flex;align-items:center;gap:10px;height:28px">' + '<span aria-hidden="true" style="flex:none;width:18px;height:18px;border-radius:50%;background:var(--accent,#18191c);display:inline-flex;align-items:center;justify-content:center"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' + '<span>통신이 안 되는 곳에서도 열고 잠가요</span></div>' +
            '<div style="display:flex;align-items:center;gap:10px;height:28px">' + '<span aria-hidden="true" style="flex:none;width:18px;height:18px;border-radius:50%;background:var(--accent,#18191c);display:inline-flex;align-items:center;justify-content:center"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' + '<span><b style="color:var(--text-1)">' + (st().ios ? '‘블루투스’ 권한' : '‘근처 기기’ 권한') + '</b>을 허용해 주세요</span></div>' +
            '<div style="display:flex;align-items:center;gap:10px;height:28px">' + '<span aria-hidden="true" style="flex:none;width:18px;height:18px;border-radius:50%;background:var(--accent,#18191c);display:inline-flex;align-items:center;justify-content:center"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' + '<span>예약 차량에만, 이용 시간에만 쓰여요</span></div>' +
            '<div style="display:flex;align-items:center;gap:10px;height:28px">' + '<span aria-hidden="true" style="flex:none;width:18px;height:18px;border-radius:50%;background:var(--accent,#18191c);display:inline-flex;align-items:center;justify-content:center"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' + '<span>위치는 저장하지 않아요</span></div>' +
            '</div>' +
            '<button class="submit-btn" type="button" data-ok="1" style="margin-top:16px">허용하기</button>' +
            '<button class="back-bottom-btn" type="button" data-x="1" style="margin-top:10px">나중에</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(w);
      requestAnimationFrame(function(){ requestAnimationFrame(function(){ w.classList.add('open'); }); });
      var fin = false;
      function done(v){ if(fin) return; fin = true; w.classList.remove('open'); setTimeout(function(){ try{ w.remove(); }catch(e){} }, 350); res(v); }
      w.addEventListener('click', function(ev){
        var tg = ev.target;
        if(tg === w) return done(false);
        if(tg.closest && tg.closest('[data-ok]')) return done(true);
        if(tg.closest && tg.closest('[data-x]')) return done(false);
      });
    });
  }
  /* 시스템 창(권한 · 블루투스 켜기)이 닫히기를 기다린다.
     ★v1.2 예전에는 무조건 20~25초를 기다렸다 → 권한을 '다시 묻지 않음' 으로 막아 둔 폰은 창도 안 뜨는데 25초 동안 아무 일도 없었다.
     이제 : 창이 안 떴거나(화면이 한 번도 가려지지 않음) 창이 닫혔는데 그대로면 바로 넘어간다. (아이폰은 가려짐을 알 수 없어 예전처럼 기다린다) */
  function waitDialog(check, ms){
    var until = Date.now() + ms, t0 = Date.now(), hid = false, backAt = 0, ios = !!st().ios;
    function vis(){ if(document.hidden){ hid = true; backAt = 0; } else if(hid && !backAt) backAt = Date.now(); }
    function blur(){ hid = true; backAt = 0; }
    function focus(){ if(hid && !backAt) backAt = Date.now(); }
    document.addEventListener('visibilitychange', vis); window.addEventListener('blur', blur); window.addEventListener('focus', focus);
    return new Promise(function(res){
      (function loop(){
        var ok = false; try{ ok = !!check(); }catch(e){}
        var now = Date.now(), stop = ok || now > until;
        if(!stop && !ios){
          if(!hid && now - t0 > 2500) stop = true;                          // 창이 안 떴다
          if(hid && backAt && now - backAt > 1500) stop = true;             // 창이 닫혔는데 그대로다 (거절)
        }
        if(stop){ document.removeEventListener('visibilitychange', vis); window.removeEventListener('blur', blur); window.removeEventListener('focus', focus); return res({ ok: ok, shown: hid }); }
        setTimeout(loop, 300);
      })();
    });
  }
  /* 권한 · 블루투스 켜짐 준비. ask=true 면 안내 창부터 */
  function ready(ask){
    var s = st();
    if(!s.hw) return Promise.resolve(false);
    var p = Promise.resolve(true);
    if(!s.perm){
      if(!ask) return Promise.resolve(false);
      p = sheet().then(function(ok){
        lsSet(ASK_KEY, String(Date.now()));
        if(!ok) return false;
        B.requestPerm();
        return waitDialog(function(){ return st().perm; }, 25000).then(function(w){ permBlocked = !w.ok && !w.shown && !st().ios; return w.ok; });
      });
    }
    return p.then(function(ok){
      if(!ok) return false;
      if(st().on) return true;
      B.requestEnable();
      return waitDialog(function(){ return st().on; }, 20000).then(function(w){ return w.ok; });
    });
  }

  /* ── 블루투스로 열고 잠근 기록 : 통신이 될 때 서버에 알린다 (첫 문열기 시각 · 주행 시작 거리 · 사용 기록) ── */
  var flushing = false;
  function qLoad(){ try{ var a = JSON.parse(lsGet(Q_KEY) || '[]'); return Array.isArray(a) ? a : []; }catch(e){ return []; } }
  function qSave(a){ lsSet(Q_KEY, JSON.stringify(a.slice(-30))); }
  function report(bookNo, type, keyId){ var a = qLoad(); a.push({ bookNo: String(bookNo), action: type, keyId: keyId || '', atMs: Date.now() }); qSave(a); flush(); }
  function flush(){
    if(flushing || !online() || typeof window.FB_CALL !== 'function' || !signedIn()) return;
    var a = qLoad(); if(!a.length) return;
    var it = a[0];
    var drop = function(){ var b = qLoad(); for(var i = 0; i < b.length; i++){ if(b[i].atMs === it.atMs && b[i].action === it.action && b[i].bookNo === it.bookNo){ b.splice(i, 1); break; } } qSave(b); };
    if(!it || !it.bookNo || !(Date.now() - Number(it.atMs) < 7*86400000)){ drop(); setTimeout(flush, 50); return; }
    flushing = true;
    withTimeout(window.FB_CALL('reportBleUse', { bookNo: it.bookNo, action: it.action, keyId: it.keyId, atMs: it.atMs }), 15000).then(function(){
      drop(); flushing = false; setTimeout(flush, 200);
    }, function(e){
      flushing = false;
      if(/invalid-argument|not-found|permission-denied/.test(String((e && e.code) || ''))){ drop(); setTimeout(flush, 200); }   // 다시 보내도 안 되는 것은 버린다
    });
  }

  /* ── 서버 명령 (문 열기 · 잠금) : 보내고, 차가 받았는지 · 끝났는지 지켜본다 ── */
  function errInfo(e){
    var c = String((e && e.code) || ''), m = String((e && e.message) || '').replace(/^FirebaseError:\s*/, '');
    if(/unauthenticated/i.test(c)) return { net: false, text: '로그인이 필요해요 — 앱에서 로그인해 주세요' };
    if(m === 'timeout' || !m || /unavailable|deadline|internal|network/i.test(c + ' ' + m)) return { net: true, text: '서버에 연결하지 못했어요' };
    return { net: false, text: m };
  }
  function serverCmd(r, type, cb){
    var S = { done: false, unsub: null, to: null, acked: false };
    function fin(ok, why){ if(S.done) return; S.done = true; clearTimeout(S.to); try{ S.unsub && S.unsub(); }catch(e){} cb.done(ok, why || ''); }
    if(typeof window.FB_CALL !== 'function'){ setTimeout(function(){ fin(false, 'net:서버에 연결하지 못했어요'); }, 0); }
    else withTimeout(window.FB_CALL('issueCommand', { bookNo: String(r.bookNo), type: type }), 20000).then(function(res){
      if(S.done) return;
      if(!res || !res.cmdId){ fin(false, 'net:명령을 보내지 못했어요'); return; }
      try{ cb.issued && cb.issued(res); }catch(e){}
      S.to = setTimeout(function(){ fin(false, 'late'); }, 100000);        // 주차 절전 중인 차는 최대 80초 뒤에 실행한다
      try{
        var fn = window.FB_FN, db = window.FB_DB;
        S.unsub = fn.onSnapshot(fn.doc(db, 'devices', res.deviceId, 'commands', res.cmdId), function(snap){
          var d = snap && snap.data && snap.data(); if(!d || S.done) return;
          if((d.status === 'acked' || d.status === 'done') && !S.acked){ S.acked = true; try{ cb.ack && cb.ack(); }catch(e){} }
          if(d.status === 'done') fin(true, '');
          else if(d.status === 'failed') fin(false, /expired|stale/i.test(String(d.error || '')) ? 'late' : 'dev:' + String(d.error || ''));
        }, function(){ fin(true, 'sent'); });                               // 상태를 읽을 수 없음 → 보냈다고만 알린다
      }catch(e){ fin(true, 'sent'); }
    }, function(e){ var i = errInfo(e); fin(false, (i.net ? 'net:' : 'err:') + i.text); });
    return { cancel: function(){ if(S.done) return; S.done = true; clearTimeout(S.to); try{ S.unsub && S.unsub(); }catch(e){} }, acked: function(){ return S.acked; } };
  }
  /* 차가 통신되는지 — 차량 제어 화면이 20초마다 서버에 물어 적어 둔 것 (script.js). 45초 안의 것만 믿는다 */
  function carOnline(r){
    try{ var s = window.__caroDevSt; return !!(s && String(s.bookNo) === String(r.bookNo) && s.online === true && Date.now() - s.at < 45000); }catch(e){ return false; }
  }

  /* ── 화면에 알리기 ── */
  function ctrlToast(m){ try{ if(window.showCtrlToast) return window.showCtrlToast(m); if(window.showToast) return window.showToast(m); }catch(e){} }
  /* 반납 화면 · 홈에서는 보통 알림, 차량 제어 창이 맨 위에 있을 때만 그 창의 알림 */
  function anyToast(m){
    try{
      var ret = document.getElementById('caro-ret-ov'), el = document.getElementById('home-ctrl-modal');
      if(!(ret && ret.classList.contains('open')) && el && el.classList.contains('open') && window.showCtrlToast) return window.showCtrlToast(m);
      if(window.showToast) return window.showToast(m);
      if(window.showCtrlToast) return window.showCtrlToast(m);
    }catch(e){}
  }
  var toastUi = { sticky: false, say: function(icon, text){ ctrlToast(icon + ' ' + text); } };
  var liveUi = { sticky: true, say: function(icon, text, kind){
    try{ var N = window.CaroLive; if(N && typeof N.status === 'function') N.status(text, kind === 'busy' ? 'busy' : kind === 'ok' ? 'ok' : kind === 'warn' ? 'warn' : 'fail'); }catch(e){}
    if(kind !== 'busy') ctrlToast(icon + ' ' + text);
  } };
  function prog(ui){                                                        // 진행 문구 — 화면의 알림은 2.5초면 사라지므로 끝날 때까지 다시 띄운다
    var cur = null, iv = null;
    return {
      set: function(icon, text){ cur = [icon, text]; ui.say(icon, text, 'busy'); if(!ui.sticky && !iv) iv = setInterval(function(){ if(cur) ui.say(cur[0], cur[1], 'busy'); }, 2300); },
      stop: function(){ cur = null; if(iv){ clearInterval(iv); iv = null; } }
    };
  }
  /* 잠금화면 카드(caro-live)가 '처음 버튼을 누른 예약' 부터 뜨게 — caro-live v2.1 의 caroLiveArm 을 부른다 (없으면 같은 자리에 직접 적는다) */
  function armLive(r){
    try{
      if(!r || !r.bookNo) return;
      if(typeof window.caroLiveArm === 'function') return window.caroLiveArm(r);
      var N = window.CaroLive; if(!N || typeof N.update !== 'function') return;
      var m = {}; try{ m = JSON.parse(lsGet(ARM_KEY) || '{}') || {}; }catch(e){ m = {}; }
      var k = String(r.bookNo);
      if(!m[k]){ m[k] = Date.now(); lsSet(ARM_KEY, JSON.stringify(m)); }
      if(typeof N.armed === 'function') N.armed();
    }catch(e){}
  }

  /* ── 문 열기 · 잠금 ── */
  var VERB = { unlock: '문 여는 중…', lock: '문 잠그는 중…' };
  var DONE = { unlock: '문이 열렸어요', lock: '문이 잠겼어요' };
  var CHECK = { unlock: '문이 열렸는지', lock: '문이 잠겼는지' };
  var WHY = { 4: '아직 이용 시간이 아니에요', 5: '스마트키 시간이 지났어요', 6: '주행 전 사진을 먼저 찍어 주세요', 8: '차량이 시계를 맞추는 중이에요 — 잠시 뒤 다시 눌러 주세요', 9: '잠시 뒤(1분쯤) 다시 눌러 주세요', 10: '이 예약의 스마트키가 끝났어요', 11: '차량이 다른 명령을 처리하고 있어요 — 잠시 뒤 다시 눌러 주세요' };
  var RETRY = { not_found: 1, connect_fail: 1, disconnected: 1, read_fail: 1, write_fail: 1, scan_fail: 1, timeout: 1, busy: 1, not_caro: 1 };

  /* 결과 : { ok, text } · legacy=true(시험 모드) 이면 블루투스로 안 됐을 때 { ok:false, legacy:true } 만 돌려주고 부른 쪽이 예전 함수로 보낸다 */
  function control(r, type, ui, legacy){
    var k = type + ':' + r.bookNo;
    if(running[k]) return running[k];                                       // 같은 버튼을 또 눌렀다 → 진행 중인 것을 그대로
    var p = control0(r, type, ui, legacy);
    running[k] = p; var clr = function(){ if(running[k] === p) delete running[k]; }; p.then(clr, clr);
    return p;
  }
  function control0(r, type, ui, legacy){
    return new Promise(function(resolve){
      var S = { fin: false, key: null, can: false, srv: null, srvEnd: false, srvWhy: '', acked: false, ble: false, tries: 0, last: null, refetched: false, noAckT: null, noSrv: false };
      var P = prog(ui), cmd = type === 'unlock' ? 1 : 2, book = String(r.bookNo);

      function finish(ok, icon, text, kind){
        if(S.fin) return; S.fin = true; P.stop(); clearTimeout(S.noAckT);
        if(S.srv) S.srv.cancel();                                           // 서버 쪽의 늦은 안내가 뒤에 나오지 않게 (보낸 명령은 단말이 시간이 지나면 스스로 버린다)
        kind = kind || (ok ? 'ok' : 'fail');
        ui.say(icon, text, kind);
        resolve({ ok: !!ok, text: text });
        setTimeout(function(){ ui.say(icon, text, kind); }, 40);            // 부른 쪽이 '명령 전송됨' 으로 덮어써도 결과가 남게
      }
      function failText(){
        var w = S.srvWhy || '', lr = S.last, s = st();
        if(w.indexOf('err:') === 0) return w.slice(4);                      // 서버가 이유를 말해 줌 (사진 · 이용 시간 · 정지 등)
        if(lr && lr.result === 'denied' && WHY[lr.code]) return WHY[lr.code];
        if(lr && lr.result === 'lockout') return WHY[9];
        if(lr && lr.result === 'no_time') return WHY[8];
        var far = online() ? '차가 통신이 약한 곳(지하 등)에 있어요. ' : '';
        if(s.hw && !s.perm){
          lsDel(ASK_KEY);                                                   // 다음에 누르면 안내 창부터 다시
          if(permBlocked) return far + '휴대폰 설정 › 애플리케이션 › CARO › 권한에서 ‘근처 기기’를 허용하면 블루투스로 바로 됩니다';
          return far + '‘' + (s.ios ? '블루투스' : '근처 기기') + '’ 권한을 허용하면 블루투스로 바로 됩니다 — 다시 눌러 주세요';
        }
        if(s.hw && !s.on) return far + '휴대폰 블루투스를 켜고 다시 눌러 주세요';
        if(!S.key && !online()) return '휴대폰 통신이 안 돼 스마트키를 받지 못했어요 — 통신이 되는 곳에서 앱을 한 번 열어 주세요';
        if(S.key && S.tries > 0 && (!online() || w === 'late' || w.indexOf('net:') === 0 || !w)) return '차를 찾지 못했어요 — 차 바로 옆에서 다시 눌러 주세요';
        if(w.indexOf('dev:') === 0) return '차량이 실행하지 못했어요 — 다시 눌러 주세요';
        if(w.indexOf('net:') === 0) return w.slice(4) + ' — 잠시 뒤 다시 눌러 주세요';
        return '차량 응답이 늦어요 — 잠시 뒤 다시 눌러 주세요';
      }
      function waitText(){                                                  // 서버 답을 기다리는 동안 : 블루투스를 못 쓰는 이유가 있으면 그것부터 알려 준다
        var s = st(), w = '차량 응답을 기다리는 중이에요…';
        if(s.hw && !s.perm) return w + (permBlocked ? ' 휴대폰 설정 › 애플리케이션 › CARO › 권한에서 ‘근처 기기’를 허용하면 블루투스로 바로 됩니다' : ' ‘' + (s.ios ? '블루투스' : '근처 기기') + '’ 권한을 허용하면 블루투스로 바로 됩니다');
        if(s.hw && !s.on) return w + ' 휴대폰 블루투스를 켜면 바로 됩니다';
        return w;
      }
      /* 블루투스로 max 번까지. 더 해 볼 것이 없으면 done() */
      function bleLoop(max, done){
        if(S.ble) return; S.ble = true;
        (function next(){
          if(S.fin){ S.ble = false; return; }
          if(!S.key){ S.ble = false; done(); return; }
          var key = S.key, scan = S.tries === 0 ? SCAN_FIRST : SCAN_NEXT;
          S.tries++;
          runBle(key, cmd, scan).then(function(res){
            S.last = res;
            if(res.result === 'ok') report(book, type, key.keyId);
            if(S.fin){ S.ble = false; return; }                             // 그 사이 서버 쪽이 먼저 끝남
            if(res.result === 'ok'){ S.ble = false; finish(true, '✅', DONE[type] + ' (블루투스)'); return; }
            if(res.result === 'lost_after_send'){ S.ble = false; finish(true, '🔵', '명령을 보냈어요 — ' + CHECK[type] + ' 확인해 주세요', 'warn'); return; }
            var c = res.result === 'denied' ? res.code : -1, again = false, gap = 700;
            if(c === 1 || c === 2 || c === 3 || c === 5 || c === 6 || c === 10){
              dropKey(book);                                                // 이 키는 못 쓴다 → 폰이 통신되면 새로 받아 한 번 더
              S.key = null;
              if(!S.refetched && online() && !r.fromKey){
                S.refetched = true;
                fetchKey(r, 8000).then(function(nk){ S.key = keyOk(nk, type) ? nk : null; }, noop).then(function(){ if(S.key && !S.fin) next(); else { S.ble = false; done(); } });
                return;
              }
            }
            else if(c === 7){ again = true; gap = 300; }                    // 난수가 오래됨 → 바로 다시
            else if(c === 11){ again = true; gap = 1500; }
            else if(c === 8 || res.result === 'no_time'){ again = S.tries < 3; gap = 4000; }
            else if(res.result === 'bt_off' || res.result === 'perm' || res.result === 'no_ble'){ S.can = false; }
            else if(RETRY[res.result]) again = true;
            if(again && S.tries < max && !S.fin){ setTimeout(next, gap); return; }
            S.ble = false; done();
          });
        })();
      }
      function afterBle(){                                                  // 블루투스로 더 해 볼 것이 없다
        if(S.fin) return;
        if(S.srv && !S.srvEnd){ P.set('📡', waitText()); return; }           // 서버 명령이 아직 살아 있다 → 그 결과를 기다린다
        if(!S.srv && !S.noSrv && online()){ startServer(); return; }
        finish(false, '⚠️', failText());
      }
      function startServer(){
        if(S.srv || S.fin) return;
        P.set('📡', VERB[type]);
        S.srv = serverCmd(r, type, {
          issued: function(){
            S.noAckT = setTimeout(function(){                               // 5초 안에 차가 명령을 못 받았다 → 통신이 약한 곳 → 블루투스로 같이 찾는다
              if(S.fin || S.acked) return;
              var go = function(){
                if(S.fin || S.acked) return;
                if(S.key && S.can){ P.set('🔵', '차가 통신이 약한 곳에 있어요 — 블루투스로 찾는 중… 차 옆에서 기다려 주세요'); bleLoop(S.tries + 8, afterBle); }
                else P.set('📡', waitText());
              };
              if(S.key && S.can) return go();
              /* 블루투스를 아직 못 쓰는 상태(권한 · 꺼짐 · 키 없음) → 지금이라도 준비해 본다. 권한 안내 창은 '나중에' 를 눌렀던 사람에게도 다시 띄운다(지금은 꼭 필요하다) */
              P.set('📡', '차량 응답을 기다리는 중이에요…');
              (S.can ? Promise.resolve(true) : ready(!permBlocked)).then(function(can){ S.can = !!can; return can ? (S.key || getKey(r, type)) : null; }, function(){ return null; })
                .then(function(key){ S.key = key || null; go(); });
            }, NOACK_MS);
          },
          ack: function(){ S.acked = true; if(!S.ble) P.set('📡', '차량이 명령을 받았어요…'); },
          done: function(ok, why){
            S.srvEnd = true; S.srvWhy = why || '';
            if(ok){ finish(true, why === 'sent' ? '📡' : '✅', why === 'sent' ? '명령을 보냈어요' : DONE[type]); return; }
            if(S.srvWhy.indexOf('net:') === 0 && S.key && S.can && !S.ble && S.tries < 2){ P.set('🔵', '블루투스로 ' + VERB[type]); bleLoop(S.tries + 4, afterBle); return; }   // 서버에 못 닿음 → 블루투스로
            if(!S.ble) finish(false, '⚠️', failText());
            else if(S.srvWhy.indexOf('err:') === 0) finish(false, '⚠️', failText());   // 서버가 안 된다고 했다(사진 등) → 블루투스 결과를 기다리지 않는다
          }
        });
      }

      var asked = Number(lsGet(ASK_KEY) || 0);
      if(!legacy) P.set('🔵', VERB[type]);
      ready(Date.now() - asked > 10*60000).then(function(can){ S.can = !!can; return can ? getKey(r, type) : null; }, function(){ return null; }).then(function(key){
        S.key = key;
        if(legacy){                                                         // 시험 모드(SECURE_SERVER 꺼짐) : 블루투스 한 번 → 안 되면 원래 함수
          if(!key){ resolve({ ok: false, legacy: true }); return; }
          P.set('🔵', '블루투스로 ' + VERB[type]);
          bleLoop(1, function(){ P.stop(); resolve({ ok: false, legacy: true }); });
          return;
        }
        if(!online()){                                                      // 폰이 통신 안 됨 → 블루투스만
          S.noSrv = true;
          if(!key){ finish(false, '⚠️', failText()); return; }
          P.set('🔵', '블루투스로 ' + VERB[type]);
          bleLoop(5, afterBle);
          return;
        }
        if(key && !carOnline(r)){ P.set('🔵', '블루투스로 ' + VERB[type]); bleLoop(1, afterBle); return; }   // 차가 통신되는지 모른다 → 블루투스 먼저 짧게(2.5초), 안 보이면 서버
        startServer();                                                      // 차가 통신된다 → 서버로 (5초 안에 못 받으면 블루투스도 같이)
      });
    });
  }
  window.caroBleTry = function(r, type, ui){                                // (v1.1 이름 — 남겨 둔다)
    if(!r || !(type === 'unlock' || type === 'lock')) return Promise.resolve(false);
    return control(r, type, { sticky: false, say: function(i, m, k){ try{ ui(i + ' ' + m, k); }catch(e){} } }, true).then(function(o){ return !!o.ok; });
  };

  /* 경적 · 비상등 : 9초 안에 끝나지 않으면 이유를 알려 준다 (예전 : 100초 동안 아무 말이 없었다) */
  function slowHint(p, type){
    var to = setTimeout(function(){ ctrlToast('📡 차량 응답을 기다리는 중이에요 — 지하처럼 통신이 약한 곳에서는 ' + (type === 'horn' ? '경적이' : '비상등이') + ' 늦거나 안 될 수 있어요'); }, 9000);
    var clr = function(){ clearTimeout(to); };
    try{ if(p && typeof p.then === 'function') p.then(clr, clr); else clr(); }catch(e){ clr(); }
    return p;
  }
  function hookCmd(){
    var f = window.sendDeviceCommand;
    if(typeof f !== 'function') return false;
    if(f.__caroBle) return true;
    var w = function(carId, type){
      var self = this, args = arguments;
      if(type === 'horn' || type === 'hazard') return slowHint(f.apply(self, args), type);
      if(type !== 'unlock' && type !== 'lock') return f.apply(self, args);
      var r = resForCar(carId) || resOfKey();
      if(!r) return f.apply(self, args);
      if(!secure()) return control(r, type, toastUi, true).then(function(o){ return o.ok ? true : f.apply(self, args); });
      armLive(r);
      return control(r, type, toastUi).then(function(o){ return !!o.ok; });
    };
    w.__caroBle = true; if(f.__caroLive) w.__caroLive = true;               // (caro-live 가 다시 감싸지 않게 — 카드 켜기는 armLive 가 한다)
    window.sendDeviceCommand = w;
    return true;
  }
  function waitRes(ms){
    var until = Date.now() + ms;
    return new Promise(function(res){ (function loop(){ var r = activeRes() || resOfKey(); if(r || Date.now() > until) return res(r); setTimeout(loop, 400); })(); });
  }
  function hookLive(){
    var f = window.caroLiveAction;
    if(typeof f !== 'function') return false;
    if(f.__caroBle) return true;
    var w = function(type, src){
      var self = this, args = arguments;
      if(type !== 'unlock' && type !== 'lock') return f.apply(self, args);
      liveUi.say('', VERB[type], 'busy');
      waitRes(src === 'open' ? 25000 : 4000).then(function(r){
        if(!r){ if(secure()) return f.apply(self, args); liveUi.say('⚠️', '이용 중인 예약을 찾지 못했어요', 'fail'); return; }
        armLive(r);
        if(!secure()) return control(r, type, liveUi, true).then(function(o){ if(!o.ok) f.apply(self, args); });
        return control(r, type, liveUi).then(function(o){
          /* 주행 전 사진이 없어서 문이 안 열리면, 앱이 열린 경우 사진 화면으로 안내 (caro-live 와 같음) */
          if(!o.ok && type === 'unlock' && /사진/.test(o.text || '') && src === 'open'){
            setTimeout(function(){ try{ if(window.toggleCtrlPhoto) window.toggleCtrlPhoto(); else if(window.openPhotoModal) window.openPhotoModal(); }catch(x){} }, 900);
          }
        });
      });
    };
    w.__caroBle = true;
    window.caroLiveAction = w;
    return true;
  }

  /* ── 반납 : 차가 통신이 안 되는 곳(지하)이면 서버의 잠금 명령이 닿지 않는다 → 차 옆에 있는 지금 블루투스로 잠근다 ──
     결과는 서버에 같이 보낸다(bleLock) : online(차가 통신됨 — 서버가 잠근다) · ok(블루투스로 잠금) · fail(확인 못 함 → 운영팀에 알림이 간다) */
  var retLock = null;
  function returnLock(r){
    r = r || activeRes(); if(!r || !r.bookNo) return Promise.resolve(null);
    var out = { bookNo: String(r.bookNo), state: '', at: 0 };
    retLock = out;
    if(!st().hw) return Promise.resolve(out);
    var known = carOnline(r) ? Promise.resolve(true)
      : (online() && typeof window.FB_CALL === 'function' ? withTimeout(window.FB_CALL('myDeviceStatus', { bookNo: String(r.bookNo) }), 4000).then(function(d){ return !!(d && d.found && d.online); }, function(){ return false; }) : Promise.resolve(false));
    return known.then(function(on){
      if(on){ out.state = 'online'; return out; }
      var asked = Number(lsGet(ASK_KEY) || 0);
      return ready(Date.now() - asked > 60000).then(function(can){ return can ? getKey(r, 'lock') : null; }, function(){ return null; }).then(function(key){
        if(!key){ out.state = 'fail'; return out; }
        anyToast('🔵 블루투스로 문을 잠그는 중…');
        var n = 0;
        return (function go(){
          n++;
          return runBle(key, 2, n === 1 ? SCAN_FIRST : 7000).then(function(res){
            if(res.result === 'ok' || res.result === 'lost_after_send'){ if(res.result === 'ok') report(r.bookNo, 'lock', key.keyId); out.state = 'ok'; out.at = Date.now(); anyToast('✅ 문이 잠겼어요 (블루투스)'); return out; }
            if(n < 2 && (RETRY[res.result] || (res.result === 'denied' && (res.code === 7 || res.code === 11)))) return go();
            out.state = 'fail'; anyToast('🔵 차 문이 잠겼는지 확인하지 못했어요 — 차 옆에서 [문 잠금]을 한 번 눌러 주세요'); return out;
          });
        })();
      });
    }).catch(function(){ out.state = out.state || 'fail'; return out; });
  }
  window.caroBleReturnLock = returnLock;
  function waitOnline(ms){
    return new Promise(function(res){
      if(online()) return res(true);
      var fin = false, to = setTimeout(function(){ end(false); }, ms);
      function end(v){ if(fin) return; fin = true; clearTimeout(to); window.removeEventListener('online', on); res(v); }
      function on(){ end(true); }
      window.addEventListener('online', on);
    });
  }
  function hookReturn(){
    var f = window.doReturnCar;
    if(typeof f !== 'function') return false;
    if(f.__caroBle) return true;
    var w = function(){
      var self = this, args = arguments;
      try{                                                                  // 블루투스 잠금 결과를 반납 요청에 같이 싣는다
        var x = window.__caroReturnExtra;
        if(retLock && retLock.state && x && typeof x === 'object' && Date.now() - (retLock.at || Date.now()) < 15*60000){ x.bleLock = retLock.state; if(retLock.at) x.bleLockAt = retLock.at; }
      }catch(e){}
      if(online()) return f.apply(self, args);
      /* 폰이 통신 안 됨 → 지금 보내면 실패만 한다. 통신이 돌아오면 이어서 반납한다 (찍은 사진 · 체크는 그대로) */
      var btn = document.getElementById('rtSubmit'); if(btn){ btn.disabled = true; btn.textContent = '통신을 기다리는 중…'; }
      anyToast('📡 휴대폰 통신이 안 되는 곳이에요 — 통신이 되는 곳으로 가면 자동으로 반납돼요. 이 화면을 닫지 마세요');
      waitOnline(15*60000).then(function(ok){
        if(ok){ anyToast('📡 통신이 돌아왔어요 — 반납을 이어서 할게요'); setTimeout(function(){ f.apply(self, args); }, 1200); return; }
        if(btn){ if(typeof window.caroRetRenderSubmit === 'function') window.caroRetRenderSubmit(); else { btn.disabled = false; btn.textContent = '반납하기'; } }   /* ★[v110.109] 금액이 든 원래 글자로 */
        anyToast('⚠️ 통신이 되는 곳에서 [반납하기]를 다시 눌러 주세요');
      });
    };
    w.__caroBle = true;
    window.doReturnCar = w;
    return true;
  }
  /* 반납이 끝나면 그 예약의 키를 바로 지운다 */
  function hookAfterReturn(){
    var f = window.caroAfterReturn;
    if(typeof f !== 'function') return false;
    if(f.__caroBle) return true;
    var w = function(){ try{ cleanKeys(); retLock = null; }catch(e){} return f.apply(this, arguments); };
    w.__caroBle = true;
    window.caroAfterReturn = w;
    return true;
  }
  /* 주행 전 사진 [촬영 완료] → '열기' 가 들어간 새 키를 받는다 (사진이 올라가는 시간을 두고 두 번) */
  function hookPhoto(){
    var f = window.finishPhotoCapture;
    if(typeof f !== 'function') return false;
    if(f.__caroBle) return true;
    var w = function(){
      var out = f.apply(this, arguments);
      try{ [4000, 15000].forEach(function(ms){ setTimeout(function(){ var r = activeRes(); var k = r && loadKey(String(r.bookNo)); if(r && !(k && (k.perms & 1))) refresh(r, true); }, ms); }); }catch(e){}
      return out;
    };
    /* ★[v110.109] 안쪽 겹들의 표식을 모두 물려받는다. 예전엔 caro-live 것만 물려받아서 바깥의 caro-photo 가 이쪽을 못 알아보고(그쪽도 이쪽을 못 알아봐서)
       서로 계속 다시 감쌌다 → 앱에서 1분쯤 지나면 약 15겹, 사진 [촬영 완료] 한 번에 키 받기 예약이 겹 수만큼 생겼다 */
    Object.keys(f).forEach(function(k){ if(k.indexOf('__') === 0) w[k] = f[k]; });
    w.__caroBle = true;
    window.finishPhotoCapture = w;
    return true;
  }
  function hookAll(){ var a = hookCmd(), b = hookLive(), c = hookReturn(), d = hookAfterReturn(), e = hookPhoto(); return a && b && c && d && e; }

  /* 차량 제어 화면의 '오프라인' 표시가 물어본다 : 블루투스로 열고 잠글 수 있는가 */
  window.caroBleUsable = function(){ try{ var s = st(); if(!s.hw) return false; var r = activeRes() || resOfKey(); return !!(r && keyOk(loadKey(String(r.bookNo)), 'lock')); }catch(e){ return false; } };

  /* ── 이용 시간이 되면 : 권한 안내(처음 한 번) · 키 미리 받기 · 못 보낸 기록 보내기 ── */
  function tick(){
    try{
      hookAll();
      cleanKeys();
      flush();
      var r = activeRes(); if(!r) return;
      if(!signedIn()) return;
      var s = st();
      if(s.hw && !s.perm && !document.getElementById('caro-ble-sheet')){
        var asked = Number(lsGet(ASK_KEY) || 0);
        if(Date.now() - asked > 3*86400000) ready(true);                    // 처음 · 사흘에 한 번만 먼저 묻는다 (버튼을 누를 때는 그때 묻는다)
      }
      refresh(r);
    }catch(e){ console.warn('[caro-ble]', e); }
  }
  try{ var sp0 = window.CARO_CONFIG && window.CARO_CONFIG.supportPhone; if(sp0) lsSet('caro_support_phone', String(sp0)); }catch(e){}   // 스마트키 화면의 [고객센터 전화] 가 쓴다
  cleanKeys();
  setTimeout(tick, 3000);
  setInterval(tick, 60000);
  window.addEventListener('online', function(){ setTimeout(tick, 1500); });                    // 통신이 돌아오면 바로 : 새 키 · 못 보낸 기록
  document.addEventListener('visibilitychange', function(){ if(!document.hidden) setTimeout(tick, 800); });
  var hn = 0, hiv = setInterval(function(){ if(hookAll() || ++hn > 120) clearInterval(hiv); }, 500);
  setInterval(hookAll, 5000);                                               // caro-secure · caro-live 가 나중에 바꿔 끼워도 다시 감싼다
  console.log('✅ 블루투스 스마트키 (caro-ble v1.2)');
})();
