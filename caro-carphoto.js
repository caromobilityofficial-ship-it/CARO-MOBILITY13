/* ═══════════════════════════════════════════════════════════════
   caro-carphoto.js — 차량 사진 올리기 (운영 관리)
   ───────────────────────────────────────────────────────────────
   ★v110.94  [사진 올리기] 단추 — 촬영 · 앨범 · 파일 · 끌어다 놓기 · Ctrl+V
             Firebase Storage cars/photos 에 올리고 주소를 칸에 자동으로 (거부되면 칸에 직접)
   ★v110.95  ① 규격 자동 맞춤 : 모든 차 사진을 1280×720 (16:9) 한 가지 틀로
                · 배경 없는 그림(투명 PNG) · 단색 배경 사진 → 차만 찾아서 폭 88% · 바퀴 바닥선 90% 에 맞춰 가운데
                · 일반 사진 → 16:9 로 가운데 맞춰 자르기 (모자란 곳은 흐린 배경으로 채움)
                · [위치 조정] : 끌어서 옮기기 · 휠/막대로 크기 → [이대로 쓰기]  (지금 들어 있는 사진도 맞출 수 있음)
             ② 같은 차종 사진 가져오기 : 이미 등록된 차 가운데 이름이 같은 차종의 사진을 골라 그대로 쓰기
                · 사진 칸이 비어 있고 같은 차종이 있으면 저절로 펼쳐서 보여 줌
   ★v110.95  ③ 차 사진을 저장하면 그 차의 이용 중 · 예정 예약 화면 사진도 바로 바뀜 (caroCarPhotoSync)
   붙는 곳 : 차량 수정(#em-image) · 차량 등록(#carImage) · 블랙 차량 등록(#blkImage)
   저장 방식(필드 image · img)은 그대로 — 각 창의 [저장] / [등록] 이 하던 대로 저장한다
   ═══════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  if(window.__caroCarPhoto) return; window.__caroCarPhoto = true;

  var IDS = ['em-image', 'carImage', 'blkImage'];
  var NAME_OF  = { 'em-image': 'em-name',  carImage: 'carName',  blkImage: 'blkName' };
  var PLATE_OF = { 'em-image': 'em-plate', carImage: 'carPlate', blkImage: 'blkPlate' };
  var W = 1280, H = 720;                 /* 규격 : 16:9 */
  var CAR_W = 0.88, CAR_H = 0.80, BASE = 0.90;
  var WORK = 2400;                       /* 작업용 원본 최대 px */
  var DOC_MAX = 650000;                  /* 칸에 직접 넣을 때 최대 글자 수 */
  var CAM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5h3l1.6-2.5h6.8L17 8.5h3v10H4z"/><circle cx="12" cy="13.2" r="3.4"/></svg>';
  var CARS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 15.5v-3l2-4.5h10l3.5 4.5H21v3z"/><circle cx="7.5" cy="16" r="1.8"/><circle cx="16.5" cy="16" r="1.8"/></svg>';
  var HINT0 = '휴대폰 : 촬영 · 앨범 / PC : 파일 · 끌어다 놓기 · Ctrl+V  →  규격(16:9)으로 자동 맞춤';

  function say(m){ try{ if(typeof window.toast === 'function'){ window.toast(m); return; } }catch(e){} console.log('[차량 사진] ' + m); }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function cv(w, h){ var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  /* ── 스타일 ── */
  var st = document.createElement('style');
  st.textContent =
    '.cph-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0 2px;}'
   +'.cph-btn,.cph-btn2{display:inline-flex;align-items:center;gap:7px;border-radius:9px;padding:9px 13px;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;}'
   +'.cph-btn{border:1px solid var(--accent,#c8a96e);background:var(--accent,#c8a96e);color:var(--on-accent,#111);}'
   +'.cph-btn2{border:1px solid var(--border2,#444);background:var(--panel2,#222);color:var(--txt,#eee);}'
   +'.cph-btn svg,.cph-btn2 svg{width:17px;height:17px;}'
   +'.cph-btn[disabled],.cph-btn2[disabled]{opacity:.55;cursor:wait;}'
   +'.cph-badge{min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--accent,#c8a96e);color:var(--on-accent,#111);font-size:11px;line-height:18px;text-align:center;}'
   +'.cph-hint{flex:1 1 100%;font-size:11.5px;color:var(--muted,#8b919c);line-height:1.45;}'
   +'.cph-hint a{color:var(--accent,#c8a96e);font-weight:700;cursor:pointer;text-decoration:underline;margin-left:6px;}'
   +'.cph-thumb{display:none;width:72px;height:40.5px;object-fit:cover;border-radius:7px;border:1px solid var(--border2,#444);}'
   +'.cph-drop{outline:2px dashed var(--accent,#c8a96e)!important;outline-offset:2px;}'
   +'.ephoto.cph-click{cursor:pointer;position:relative;}'
   +'.ephoto.cph-click::after{content:"눌러서 사진 바꾸기";position:absolute;right:8px;bottom:8px;font-size:11px;font-weight:700;padding:4px 8px;border-radius:7px;background:rgba(0,0,0,.55);color:#fff;pointer-events:none;}'
   /* 같은 차종 고르기 */
   +'.cph-pick{display:none;margin:8px 0 4px;padding:10px;border:1px solid var(--border2,#444);border-radius:11px;background:var(--panel2,#1e2126);}'
   +'.cph-pick.show{display:block;}'
   +'.cph-pkhd{display:flex;align-items:center;gap:8px;margin-bottom:8px;font-size:12.5px;font-weight:700;color:var(--txt,#eee);}'
   +'.cph-pkhd .sp{flex:1;}'
   +'.cph-pkhd a{font-size:11.5px;font-weight:700;color:var(--accent,#c8a96e);cursor:pointer;}'
   +'.cph-pkhd .x{border:0;background:none;color:var(--muted,#999);font-size:15px;cursor:pointer;padding:0 4px;}'
   +'.cph-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(118px,1fr));gap:8px;max-height:230px;overflow:auto;}'
   +'.cph-item{border:1px solid var(--border,#333);border-radius:9px;background:var(--panel,#181a1e);padding:6px;cursor:pointer;text-align:left;font-family:inherit;color:var(--txt,#eee);}'
   +'.cph-item:hover{border-color:var(--accent,#c8a96e);}'
   +'.cph-item img{display:block;width:100%;aspect-ratio:16/9;object-fit:contain;border-radius:6px;background:rgba(127,127,127,.12);}'
   +'.cph-item b{display:block;font-size:11.5px;margin-top:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
   +'.cph-item span{display:block;font-size:10.5px;color:var(--muted,#999);}'
   +'.cph-empty{font-size:12px;color:var(--muted,#999);padding:6px 2px;}'
   /* 위치 조정 창 */
   +'.cph-ed{position:fixed;inset:0;z-index:100001;display:none;align-items:center;justify-content:center;background:rgba(8,9,11,.72);}'
   +'.cph-ed.show{display:flex;}'
   +'.cph-edbox{width:min(760px,94vw);background:var(--panel,#181a1e);color:var(--txt,#eee);border:1px solid var(--border2,#353941);border-radius:16px;overflow:hidden;font-family:inherit;}'
   +'.cph-edhd{padding:14px 18px;font-size:15px;font-weight:700;border-bottom:1px solid var(--border,#2a2d34);}'
   +'.cph-edhd small{display:block;font-size:11.5px;font-weight:400;color:var(--muted,#8b919c);margin-top:3px;}'
   +'.cph-stage{padding:14px 18px 6px;}'
   +'.cph-stage canvas{display:block;width:100%;aspect-ratio:16/9;border-radius:10px;cursor:grab;touch-action:none;'
   +'background:repeating-conic-gradient(rgba(127,127,127,.18) 0 25%,transparent 0 50%) 0 0/20px 20px;}'
   +'.cph-stage canvas.drag{cursor:grabbing;}'
   +'.cph-edctl{display:flex;align-items:center;gap:10px;padding:6px 18px 12px;font-size:12px;color:var(--muted,#8b919c);}'
   +'.cph-edctl input[type=range]{flex:1;accent-color:var(--accent,#c8a96e);}'
   +'.cph-edctl button{width:30px;height:30px;border-radius:8px;border:1px solid var(--border2,#353941);background:var(--panel2,#1e2126);color:var(--txt,#eee);font-size:16px;cursor:pointer;}'
   +'.cph-edft{display:flex;gap:9px;justify-content:flex-end;padding:12px 18px;border-top:1px solid var(--border,#2a2d34);}'
   +'.cph-edft button{border:1px solid var(--border2,#353941);background:var(--panel,#181a1e);color:var(--txt,#eee);border-radius:9px;padding:9px 14px;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;}'
   +'.cph-edft .go{background:var(--accent,#c8a96e);border-color:var(--accent,#c8a96e);color:var(--on-accent,#141518);}';
  document.head.appendChild(st);

  /* ═════ 사진 읽기 ═════ */
  function viaImg(src, cors){
    return new Promise(function(res, rej){
      var im = new Image(); if(cors) im.crossOrigin = 'anonymous';
      im.onload = function(){ res(im); }; im.onerror = function(){ rej(new Error('decode')); }; im.src = src;
    });
  }
  function readFile(file){
    if(typeof window.createImageBitmap === 'function'){
      return createImageBitmap(file, { imageOrientation: 'from-image' })
        .catch(function(){ return createImageBitmap(file); })
        .catch(function(){ var u = URL.createObjectURL(file); return viaImg(u).then(function(im){ setTimeout(function(){ URL.revokeObjectURL(u); }, 3000); return im; }); });
    }
    var u = URL.createObjectURL(file); return viaImg(u);
  }
  function toWork(img){
    var w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight;
    var k = Math.min(1, WORK / Math.max(w0, h0)), w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    var c = cv(w, h), x = c.getContext('2d'); try{ x.imageSmoothingQuality = 'high'; }catch(e){}
    x.drawImage(img, 0, 0, w, h); return c;
  }

  /* ═════ 차 찾기 : 투명 배경 → 보이는 부분 / 단색 배경 → 배경색과 다른 부분 ═════ */
  function analyse(src, mayAlpha){
    var w = src.width, h = src.height, k = Math.min(1, 640 / Math.max(w, h));
    var aw = Math.max(1, Math.round(w * k)), ah = Math.max(1, Math.round(h * k));
    var a = cv(aw, ah), ax = a.getContext('2d'); ax.drawImage(src, 0, 0, aw, ah);
    var d; try{ d = ax.getImageData(0, 0, aw, ah).data; }catch(e){ return { kind: 'photo' }; }
    var i, n = aw * ah, transp = 0;
    if(mayAlpha){ for(i = 0; i < n; i += 3){ if(d[i * 4 + 3] < 200) transp++; } }
    var kind = null, bg = null, test;
    if(mayAlpha && transp > n / 3 * 0.02){ kind = 'alpha'; test = function(p){ return d[p + 3] > 24; }; }
    else {
      /* 테두리 색이 고르면 단색 배경 */
      var sx = 0, sy = 0, sz = 0, m = 0, xs = [], b = Math.max(1, Math.round(Math.min(aw, ah) * 0.03));
      for(var yy = 0; yy < ah; yy++){ for(var xx = 0; xx < aw; xx++){
        if(xx >= b && xx < aw - b && yy >= b && yy < ah - b) continue;
        var p = (yy * aw + xx) * 4; xs.push(p); sx += d[p]; sy += d[p + 1]; sz += d[p + 2]; m++;
      } }
      var mr = sx / m, mg = sy / m, mb = sz / m, dev = 0;
      for(i = 0; i < xs.length; i++){ var q = xs[i]; dev += Math.abs(d[q] - mr) + Math.abs(d[q + 1] - mg) + Math.abs(d[q + 2] - mb); }
      dev = dev / xs.length / 3;
      if(dev < 10){ kind = 'plain'; bg = [Math.round(mr), Math.round(mg), Math.round(mb)];
        test = function(p){ return Math.abs(d[p] - mr) + Math.abs(d[p + 1] - mg) + Math.abs(d[p + 2] - mb) > 54; }; }
    }
    if(!kind) return { kind: 'photo' };
    var col = new Array(aw).fill(0), row = new Array(ah).fill(0);
    for(var y2 = 0; y2 < ah; y2++){ for(var x2 = 0; x2 < aw; x2++){ if(test((y2 * aw + x2) * 4)){ col[x2]++; row[y2]++; } } }
    function span(arr, other){ var t = Math.max(2, other * 0.01), lo = -1, hi = -1;
      for(var j = 0; j < arr.length; j++){ if(arr[j] > t){ if(lo < 0) lo = j; hi = j; } } return [lo, hi]; }
    var cx = span(col, ah), cy = span(row, aw);
    if(cx[0] < 0 || cy[0] < 0 || (cx[1] - cx[0]) < aw * 0.08 || (cy[1] - cy[0]) < ah * 0.05) return { kind: 'photo' };
    return { kind: kind, bg: bg, box: { x: cx[0] / k, y: cy[0] / k, w: (cx[1] - cx[0] + 1) / k, h: (cy[1] - cy[0] + 1) / k } };
  }
  function makeJob(src, mayAlpha){
    var a = analyse(src, mayAlpha);
    return { src: src, w: src.width, h: src.height, kind: a.kind, bg: a.bg || null, box: a.box || null };
  }
  /* 자동 위치 : 그림 · 단색 배경 = 차를 틀에 맞춤 / 사진 = 16:9 가운데 자르기 */
  function autoState(job){
    if(job.box){
      var b = job.box, s = Math.min(W * CAR_W / b.w, H * CAR_H / b.h);
      return { s: s, x: W / 2 - (b.x + b.w / 2) * s, y: H * BASE - (b.y + b.h) * s };
    }
    var s2 = Math.max(W / job.w, H / job.h);
    return { s: s2, x: (W - job.w * s2) / 2, y: (H - job.h * s2) / 2 };
  }
  function covers(job, s){ return s.x <= 0.5 && s.y <= 0.5 && s.x + job.w * s.s >= W - 0.5 && s.y + job.h * s.s >= H - 0.5; }
  function avgColor(job){
    var c = cv(1, 1), x = c.getContext('2d'); x.drawImage(job.src, 0, 0, 1, 1);
    try{ var d = x.getImageData(0, 0, 1, 1).data; return 'rgb(' + d[0] + ',' + d[1] + ',' + d[2] + ')'; }catch(e){ return '#7f8389'; }
  }
  function compose(job, s, ow, oh){
    ow = ow || W; oh = oh || H; var k = ow / W;
    var c = cv(ow, oh), x = c.getContext('2d'); try{ x.imageSmoothingQuality = 'high'; }catch(e){}
    if(job.kind === 'plain'){ x.fillStyle = 'rgb(' + job.bg.join(',') + ')'; x.fillRect(0, 0, ow, oh); }
    else if(job.kind === 'photo' && !covers(job, s)){
      var s0 = Math.max(W / job.w, H / job.h) * 1.12, bw = job.w * s0 * k, bh = job.h * s0 * k;
      x.fillStyle = avgColor(job); x.fillRect(0, 0, ow, oh);
      if('filter' in x){ x.filter = 'blur(' + Math.max(8, Math.round(28 * k)) + 'px) brightness(0.92)'; x.drawImage(job.src, (ow - bw) / 2, (oh - bh) / 2, bw, bh); x.filter = 'none'; }
    }
    x.drawImage(job.src, s.x * k, s.y * k, job.w * s.s * k, job.h * s.s * k);
    return c;
  }
  var WEBP = (function(){ try{ return cv(2, 2).toDataURL('image/webp').indexOf('data:image/webp') === 0; }catch(e){ return false; } })();
  function encode(c, alpha, q){
    if(alpha) return WEBP ? { url: c.toDataURL('image/webp', Math.max(q, 0.82)), type: 'image/webp', ext: 'webp' }
                          : { url: c.toDataURL('image/png'), type: 'image/png', ext: 'png' };
    return { url: c.toDataURL('image/jpeg', q), type: 'image/jpeg', ext: 'jpg' };
  }

  /* ═════ Storage 에 올리기 (firebase-config.js : FB_STORAGE · FN.storageRef · uploadString · getDownloadURL) ═════ */
  function upload(enc){
    var stg = window.FB_STORAGE, FN = window.FB_FN, au = window.FB_AUTH;
    if(!stg || !FN || typeof FN.storageRef !== 'function' || typeof FN.uploadString !== 'function' || typeof FN.getDownloadURL !== 'function')
      return Promise.reject(new Error('no-storage'));
    if(!(au && au.currentUser)) return Promise.reject(new Error('no-auth'));
    var d = new Date(), p = function(n){ return (n < 10 ? '0' : '') + n; };
    var path = 'cars/photos/' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds())
             + '_' + Math.random().toString(36).slice(2, 7) + '.' + enc.ext;
    var ref = FN.storageRef(stg, path);
    var job = FN.uploadString(ref, enc.url, 'data_url', { contentType: enc.type, cacheControl: 'public,max-age=31536000' })
                .then(function(){ return FN.getDownloadURL(ref); });
    var timer = new Promise(function(_, rej){ setTimeout(function(){ rej(new Error('timeout')); }, 30000); });
    return Promise.race([job, timer]);
  }
  /* 규격 사진 만들고 → 올리기 (거부되면 칸에 직접 : 글자 수 제한 안으로) */
  function finish(job, s){
    var alpha = (job.kind === 'alpha');
    var enc = encode(compose(job, s), alpha, 0.86);
    return upload(enc).then(function(url){ return { url: url, how: 'storage' }; }, function(err){
      console.warn('[차량 사진] Storage 저장 실패 → 칸에 직접 넣음', err && (err.code || err.message));
      var tries = [[W, 0.8], [960, 0.76], [800, 0.72]], out = null;
      for(var i = 0; i < tries.length; i++){
        out = encode(compose(job, s, tries[i][0], Math.round(tries[i][0] * 9 / 16)), alpha, tries[i][1]);
        if(out.url.length <= DOC_MAX) break;
      }
      if(out.url.length > DOC_MAX && alpha) out = encode(compose(job, s, 800, 450), false, 0.75);
      return { url: out.url, how: 'doc' };
    });
  }

  /* ═════ 창에 붙이기 ═════ */
  function modalOf(inp){ return inp.closest('[id$="Modal"]') || inp.closest('[class*="modal"]') || document.body; }
  function saveBtns(m){
    return Array.prototype.filter.call(m.querySelectorAll('button'), function(b){ return /저장|등록/.test(b.textContent || '') && !/cph-/.test(b.className || ''); });
  }
  function setBusy(ui, on, msg){
    ui.btn.disabled = !!on; ui.btn2.disabled = !!on;
    ui.btn.querySelector('span').textContent = on ? (msg || '사진 올리는 중…') : '사진 올리기';
    saveBtns(ui.modal).forEach(function(b){ b.disabled = !!on; });
  }
  function showThumb(ui){
    if(!ui.thumb) return;
    var u = (ui.inp.value || '').trim();
    if(u){ ui.thumb.onerror = function(){ ui.thumb.style.display = 'none'; }; ui.thumb.src = u; ui.thumb.style.display = 'block'; }
    else { ui.thumb.removeAttribute('src'); ui.thumb.style.display = 'none'; }
  }
  function setHint(ui, text, withAdjust){
    ui.hint.innerHTML = esc(text) + (withAdjust ? '<a data-adj="1">위치 조정</a>' : '');
  }
  function apply(ui, r, msgDone){
    ui.inp.value = r.url;
    try{ ui.inp.dispatchEvent(new Event('input', { bubbles: true })); }catch(e){}
    showThumb(ui);
    var save = (ui.inp.id === 'em-image') ? '[저장]' : '[등록]';
    setHint(ui, (msgDone || '규격(16:9)으로 맞춤') + ' · ' + save + ' 을 눌러야 반영돼요', true);
    say(ui.inp.id === 'em-image' ? '사진 바뀜 — [저장] 을 누르면 앱에도 반영돼요' : '사진 준비 완료 — [등록] 을 누르세요');
  }
  function handle(file, ui){
    if(!file) return;
    var nm = file.name || '', ty = file.type || '';
    if(!/^image\//.test(ty) && !/\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(nm)){ say('사진 파일만 올릴 수 있어요'); return; }
    if(file.size > 40 * 1024 * 1024){ say('사진이 너무 커요 (40MB 넘음)'); return; }
    setBusy(ui, true, '규격에 맞추는 중…');
    readFile(file).then(function(img){
      var job = makeJob(toWork(img), /png|webp|gif/i.test(ty) || /\.(png|webp|gif)$/i.test(nm));
      var s = autoState(job);
      ui.last = { job: job, s: s };
      setBusy(ui, true, '사진 올리는 중…');
      return finish(job, s).then(function(r){
        setBusy(ui, false);
        apply(ui, r, job.box ? '차를 찾아 규격(16:9) 가운데로 맞춤' : '규격(16:9)으로 가운데 맞춤');
      });
    }).catch(function(e){
      setBusy(ui, false); console.error('[차량 사진]', e);
      say('이 사진은 읽지 못했어요 — JPG · PNG 사진으로 해 주세요');
    });
  }
  /* 지금 칸에 든 사진(다른 차에서 가져온 것 포함)을 위치 조정용으로 읽기 */
  function jobFromField(ui){
    if(ui.last) return Promise.resolve(ui.last);
    var u = (ui.inp.value || '').trim(); if(!u) return Promise.reject(new Error('empty'));
    return viaImg(u, !/^data:/i.test(u)).then(function(im){
      var job = makeJob(toWork(im), true);
      try{ job.src.getContext('2d').getImageData(0, 0, 1, 1); }catch(e){ throw new Error('tainted'); }
      return { job: job, s: autoState(job) };
    });
  }
  function adjust(ui){
    jobFromField(ui).then(function(L){
      openEditor(L.job, L.s, function(s){
        ui.last = { job: L.job, s: s };
        setBusy(ui, true, '사진 올리는 중…');
        finish(L.job, s).then(function(r){ setBusy(ui, false); apply(ui, r, '위치 맞춤 완료'); })
          .catch(function(e){ setBusy(ui, false); console.error(e); say('사진 저장 실패 — 다시 해 주세요'); });
      });
    }).catch(function(e){
      say(e && e.message === 'empty' ? '먼저 사진을 올려 주세요' : '이 사진은 여기서 맞출 수 없어요 — [사진 올리기] 로 다시 올려 주세요');
    });
  }

  /* ═════ 위치 조정 창 ═════ */
  var ED = null;
  function openEditor(job, s0, done){
    if(!ED){
      ED = document.createElement('div'); ED.className = 'cph-ed';
      ED.innerHTML = '<div class="cph-edbox">'
        + '<div class="cph-edhd">사진 위치 맞추기 · 규격 16:9<small>차를 끌어서 옮기고, 휠이나 막대로 크기를 맞추세요 · 점선 안에 차 · 바퀴는 노란 선에</small></div>'
        + '<div class="cph-stage"><canvas width="' + W + '" height="' + H + '"></canvas></div>'
        + '<div class="cph-edctl"><button type="button" data-z="-1">−</button><input type="range" min="-100" max="100" value="0" step="1"><button type="button" data-z="1">+</button></div>'
        + '<div class="cph-edft"><button type="button" data-a="auto">자동으로</button><button type="button" data-a="cancel">취소</button><button type="button" class="go" data-a="ok">이대로 쓰기</button></div>'
        + '</div>';
      document.body.appendChild(ED);
    }
    var canvas = ED.querySelector('canvas'), ctx = canvas.getContext('2d'), range = ED.querySelector('input[type=range]');
    var auto = autoState(job), s = { s: s0.s, x: s0.x, y: s0.y };
    var ZMIN = 0.3, ZMAX = 4;
    function zFromRange(v){ v = Number(v) / 100; return v < 0 ? Math.pow(ZMIN, -v) : Math.pow(ZMAX, v); }
    function render(){
      ctx.clearRect(0, 0, W, H); ctx.drawImage(compose(job, s), 0, 0);
      ctx.save(); ctx.setLineDash([14, 10]); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.85)';
      var mx = W * (1 - CAR_W) / 2, top = H * (BASE - CAR_H);
      ctx.strokeRect(mx, top, W * CAR_W, H * CAR_H);
      ctx.setLineDash([]); ctx.strokeStyle = 'rgba(240,200,0,.95)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(mx - 30, H * BASE); ctx.lineTo(W - mx + 30, H * BASE); ctx.stroke();
      ctx.font = 'bold 26px sans-serif'; ctx.fillStyle = 'rgba(240,200,0,.95)'; ctx.fillText('바퀴 바닥선', mx, H * BASE + 34);
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(W / 2, top); ctx.lineTo(W / 2, H * BASE); ctx.stroke();
      ctx.restore();
    }
    function zoomAt(f, px, py){
      var ns = Math.max(auto.s * ZMIN, Math.min(auto.s * ZMAX, s.s * f)); f = ns / s.s;
      s.x = px - (px - s.x) * f; s.y = py - (py - s.y) * f; s.s = ns; render(); syncRange();
    }
    function syncRange(){ var z = s.s / auto.s, v = z < 1 ? -100 * Math.log(z) / Math.log(ZMIN) : 100 * Math.log(z) / Math.log(ZMAX); range.value = String(Math.round(v)); }
    var drag = null;
    canvas.onpointerdown = function(e){ drag = { x: e.clientX, y: e.clientY }; canvas.classList.add('drag'); try{ canvas.setPointerCapture(e.pointerId); }catch(_){} };
    canvas.onpointermove = function(e){
      if(!drag) return; var k = W / canvas.clientWidth;
      s.x += (e.clientX - drag.x) * k; s.y += (e.clientY - drag.y) * k; drag = { x: e.clientX, y: e.clientY }; render();
    };
    canvas.onpointerup = canvas.onpointercancel = function(){ drag = null; canvas.classList.remove('drag'); };
    canvas.onwheel = function(e){
      e.preventDefault(); var r = canvas.getBoundingClientRect(), k = W / r.width;
      zoomAt(Math.pow(1.0015, -e.deltaY), (e.clientX - r.left) * k, (e.clientY - r.top) * k);
    };
    range.oninput = function(){ var target = auto.s * zFromRange(range.value); zoomAt(target / s.s, W / 2, H * 0.55); };
    Array.prototype.forEach.call(ED.querySelectorAll('[data-z]'), function(b){ b.onclick = function(){ zoomAt(b.getAttribute('data-z') === '1' ? 1.1 : 1 / 1.1, W / 2, H * 0.55); }; });
    ED.querySelector('[data-a=auto]').onclick = function(){ s = { s: auto.s, x: auto.x, y: auto.y }; render(); syncRange(); };
    ED.querySelector('[data-a=cancel]').onclick = function(){ ED.classList.remove('show'); };
    ED.querySelector('[data-a=ok]').onclick = function(){ ED.classList.remove('show'); done({ s: s.s, x: s.x, y: s.y }); };
    ED.classList.add('show'); render(); syncRange();
  }

  /* ═════ 같은 차종 사진 ═════ */
  var CACHE = null, CACHE_AT = 0, LOADING = null;
  function loadCars(force){
    if(!force && CACHE && Date.now() - CACHE_AT < 60000) return Promise.resolve(CACHE);
    if(LOADING) return LOADING;
    var db = window.FB_DB, FN = window.FB_FN;
    if(!db || !FN || typeof FN.getDocs !== 'function' || typeof FN.collection !== 'function') return Promise.resolve(CACHE || []);
    LOADING = Promise.all(['cars', 'bl_cars'].map(function(col){
      return FN.getDocs(FN.collection(db, col)).then(function(snap){
        var a = []; snap.forEach(function(doc){
          var r = doc.data() || {}, im = r.image || r.img || r.photo || r.imageUrl || r.imgUrl || r.thumbnail || '';
          if(im) a.push({ col: col, id: doc.id, name: String(r.name || ''), plate: String(r.plate || r.carNumber || r.number || ''), image: String(im) });
        }); return a;
      }).catch(function(e){ console.warn('[차량 사진] 차량 목록 읽기 실패', col, e && (e.code || e.message)); return []; });
    })).then(function(ls){ CACHE = [].concat.apply([], ls); CACHE_AT = Date.now(); LOADING = null; return CACHE; });
    return LOADING;
  }
  var STOP = ['디', '올', '뉴', '더', 'the', 'all', 'new', '올뉴', '디올뉴', '더뉴', '신형', '차량'];
  function norm(s){ return String(s || '').toLowerCase().replace(/[\s\-_·.,()\[\]\/]/g, ''); }
  function toks(s){ return String(s || '').toLowerCase().replace(/[()\[\],.·_\-\/]/g, ' ').split(/\s+/).filter(function(t){ return t && STOP.indexOf(t) < 0; }); }
  function score(a, b){
    var na = norm(a), nb = norm(b); if(!na || !nb) return 0; if(na === nb) return 100;
    var ta = toks(a), tb = toks(b), common = ta.filter(function(t){ return t.length >= 2 && tb.indexOf(t) >= 0; });
    if(common.length) return 50 + 10 * common.length;
    if(na.length >= 3 && nb.length >= 3 && (na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0)) return 45;
    return 0;
  }
  function keyOf(im){ return im.length + ':' + im.slice(0, 80) + ':' + im.slice(-60); }
  function candidates(ui, all){
    var name = (document.getElementById(NAME_OF[ui.inp.id]) || {}).value || '';
    var plate = norm((document.getElementById(PLATE_OF[ui.inp.id]) || {}).value || '');
    var cur = (ui.inp.value || '').trim(), seen = {}, out = [];
    CACHE && CACHE.forEach(function(c){
      if(plate && norm(c.plate) === plate) return;                  /* 지금 고치는 그 차 */
      if(cur && c.image === cur) return;
      var sc = all ? 1 : score(name, c.name); if(!sc || (!all && sc < 45)) return;
      var k = keyOf(c.image); if(seen[k]){ seen[k].n++; return; }
      var it = { c: c, sc: sc, n: 1 }; seen[k] = it; out.push(it);
    });
    out.sort(function(a, b){ return b.sc - a.sc; });
    return { name: name, list: out };
  }
  function renderPick(ui, all){
    var r = candidates(ui, all), P = ui.pick;
    var title = all ? '등록된 차량 사진 전체' : (r.name ? '같은 차종 사진 — "' + r.name + '"' : '같은 차종 사진 (차량명을 먼저 넣으세요)');
    var h = '<div class="cph-pkhd"><span>' + esc(title) + '</span><span class="sp"></span>'
          + '<a data-all="' + (all ? '0' : '1') + '">' + (all ? '같은 차종만' : '전체 보기') + '</a><button type="button" class="x" data-x="1">✕</button></div>';
    if(!r.list.length) h += '<div class="cph-empty">' + (all ? '사진이 있는 차량이 없어요' : '같은 차종으로 등록된 차량 사진이 없어요 — [전체 보기] 에서 골라도 돼요') + '</div>';
    else {
      h += '<div class="cph-grid">';
      r.list.forEach(function(it, i){
        h += '<button type="button" class="cph-item" data-i="' + i + '"><img alt="" src="' + esc(it.c.image) + '" onerror="this.parentNode.style.display=\'none\'">'
           + '<b>' + esc(it.c.name || '이름 없음') + '</b><span>' + esc(it.c.plate || '번호 없음') + (it.n > 1 ? ' 외 ' + (it.n - 1) + '대' : '') + (it.c.col === 'bl_cars' ? ' · 블랙' : '') + '</span></button>';
      });
      h += '</div>';
    }
    P.innerHTML = h; P._list = r.list;
    P.querySelector('[data-x]').onclick = function(){ P.classList.remove('show'); };
    P.querySelector('[data-all]').onclick = function(){ renderPick(ui, this.getAttribute('data-all') === '1'); };
    Array.prototype.forEach.call(P.querySelectorAll('.cph-item'), function(b){
      b.onclick = function(){
        var it = P._list[Number(b.getAttribute('data-i'))]; if(!it) return;
        ui.last = null;
        apply(ui, { url: it.c.image, how: 'reuse' }, '"' + (it.c.name || '') + '" 사진을 가져옴');
        P.classList.remove('show'); refreshBadge(ui);
      };
    });
    P.classList.add('show');
  }
  function refreshBadge(ui, autoOpen){
    var n = CACHE ? candidates(ui, false).list.length : 0;
    ui.badge.textContent = String(n); ui.badge.style.display = n ? 'inline-block' : 'none';
    if(autoOpen && n && !(ui.inp.value || '').trim() && !ui.pick.classList.contains('show') && !ui.autoShown){ ui.autoShown = true; renderPick(ui, false); }
  }
  function refreshSoon(ui, autoOpen, force){
    clearTimeout(ui._t); ui._t = setTimeout(function(){ loadCars(force).then(function(){ refreshBadge(ui, autoOpen); }); }, 350);
  }

  /* ═════ ★v110.95 예약 화면의 차 사진도 바로 바꾸기 ═════
     예약 문서는 예약할 때의 차 정보(car.img)를 따로 들고 있어서, 차 사진을 바꿔도 이용 중 · 예정 예약 화면에는 옛 사진이 남았다.
     차 사진을 저장하면 그 차의 끝나지 않은 예약(반납 · 취소 안 됨 · 끝난 지 하루 안)의 car.img 를 새 사진으로 바꾼다.
     서버와 같은 규칙 : 20만 자 넘는 사진(칸에 직접 넣은 큰 사진)은 예약에 넣지 않고 비운다 → 앱이 차 목록의 새 사진을 쓴다.
     고객 앱은 예약을 실시간으로 받으므로 바로 바뀐다. */
  window.caroCarPhotoSync = function(v, newImg){
    var db = window.FB_DB, FN = window.FB_FN;
    if(!v || !db || !FN || typeof FN.getDocs !== 'function' || typeof FN.query !== 'function' || typeof FN.where !== 'function') return Promise.resolve(0);
    var raw = v.raw || {}, ids = [];
    [raw.id, v.docId].forEach(function(x){ if(x != null && x !== '' && ids.indexOf(String(x)) < 0) ids.push(String(x)); });
    var img = (newImg && String(newImg).length < 200000) ? String(newImg) : '';
    var now = Date.now();
    function ms(x){ if(!x) return NaN; if(typeof x.toDate === 'function') return x.toDate().getTime(); return new Date(x).getTime(); }
    return Promise.all(ids.map(function(id){
      return FN.getDocs(FN.query(FN.collection(db, 'reservations'), FN.where('carId', '==', id))).catch(function(e){ console.warn('[차량 사진] 예약 읽기 실패', e && (e.code || e.message)); return null; });
    })).then(function(snaps){
      var jobs = [], seen = {};
      snaps.forEach(function(s){ if(!s) return; s.forEach(function(d){
        if(seen[d.id]) return; seen[d.id] = 1;
        var r = d.data() || {};
        if(r.col && v.col && r.col !== v.col) return;
        if(r.returned || r.cancelled || /cancel/i.test(String(r.status || ''))) return;
        var end = ms(r.end); if(!isNaN(end) && end < now - 24 * 3600e3) return;      /* 오래전에 끝난 예약은 기록 그대로 */
        if(((r.car && r.car.img) || '') === img) return;
        jobs.push(FN.setDoc(FN.doc(db, 'reservations', d.id), { car: { img: img } }, { merge: true })
          .then(function(){ return 1; }, function(e){ console.warn('[차량 사진] 예약 사진 바꾸기 실패', d.id, e && (e.code || e.message)); return 0; }));
      }); });
      return Promise.all(jobs).then(function(a){ return a.reduce(function(x, y){ return x + y; }, 0); });
    });
  };

  /* ═════ 붙이기 ═════ */
  function fileFromList(list){
    if(!list) return null;
    for(var i = 0; i < list.length; i++){ var f = list[i]; if(f && (/^image\//.test(f.type || '') || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name || ''))) return f; }
    return null;
  }
  function fileFromClipboard(e){
    var it = (e.clipboardData && e.clipboardData.items) || [];
    for(var i = 0; i < it.length; i++){ if(it[i].kind === 'file' && /^image\//.test(it[i].type)){ var f = it[i].getAsFile(); if(f) return f; } }
    return null;
  }
  function dropZone(el, ui){
    if(!el) return;
    el.addEventListener('dragover', function(e){ e.preventDefault(); el.classList.add('cph-drop'); });
    el.addEventListener('dragleave', function(){ el.classList.remove('cph-drop'); });
    el.addEventListener('drop', function(e){ e.preventDefault(); el.classList.remove('cph-drop'); var f = fileFromList(e.dataTransfer && e.dataTransfer.files); if(f) handle(f, ui); });
  }
  var UIS = [];
  function attach(inp){
    if(!inp || inp.__cph) return; inp.__cph = true;
    var row = document.createElement('div'); row.className = 'cph-row';
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'cph-btn'; btn.innerHTML = CAM + '<span>사진 올리기</span>';
    var btn2 = document.createElement('button'); btn2.type = 'button'; btn2.className = 'cph-btn2'; btn2.innerHTML = CARS + '<span>같은 차종 사진</span><i class="cph-badge" style="display:none">0</i>';
    var hint = document.createElement('div'); hint.className = 'cph-hint';
    var fileIn = document.createElement('input'); fileIn.type = 'file'; fileIn.accept = 'image/*'; fileIn.style.display = 'none';
    var pick = document.createElement('div'); pick.className = 'cph-pick';
    var isEdit = (inp.id === 'em-image'), thumb = null;
    if(!isEdit){ thumb = document.createElement('img'); thumb.className = 'cph-thumb'; thumb.alt = ''; row.appendChild(thumb); }
    row.appendChild(btn); row.appendChild(btn2); row.appendChild(fileIn); row.appendChild(hint);
    var ui = { inp: inp, btn: btn, btn2: btn2, badge: btn2.querySelector('.cph-badge'), hint: hint, thumb: thumb, pick: pick, modal: modalOf(inp), last: null };
    UIS.push(ui); setHint(ui, HINT0, false);
    var lab = inp.previousElementSibling;
    if(isEdit){
      var ph = ui.modal.querySelector('.ephoto');
      if(lab && lab.tagName === 'LABEL'){ lab.parentNode.insertBefore(row, lab); lab.textContent = '사진 주소 (자동으로 채워짐)'; }
      else inp.parentNode.insertBefore(row, inp);
      row.parentNode.insertBefore(pick, row.nextSibling);
      if(ph){ ph.classList.add('cph-click'); ph.addEventListener('click', function(){ if(!btn.disabled) fileIn.click(); }); dropZone(ph, ui); }
    } else {
      inp.parentNode.insertBefore(row, inp.nextSibling);
      row.parentNode.insertBefore(pick, row.nextSibling);
      if(lab && lab.tagName === 'LABEL') lab.textContent = '사진 (선택) — 올리기 · 같은 차종 사진 · 주소';
    }
    inp.placeholder = '사진 올리기 · 같은 차종 사진을 쓰거나 https://… 주소 붙여넣기';
    btn.addEventListener('click', function(){ fileIn.click(); });
    btn2.addEventListener('click', function(){
      if(pick.classList.contains('show')){ pick.classList.remove('show'); return; }
      pick.innerHTML = '<div class="cph-empty">차량 사진 불러오는 중…</div>'; pick.classList.add('show');
      loadCars(true).then(function(){ renderPick(ui, false); refreshBadge(ui); });
    });
    hint.addEventListener('click', function(e){ if(e.target && e.target.getAttribute('data-adj')) adjust(ui); });
    fileIn.addEventListener('change', function(){ var f = fileFromList(fileIn.files); fileIn.value = ''; if(f) handle(f, ui); });
    inp.addEventListener('paste', function(e){ var f = fileFromClipboard(e); if(f){ e.preventDefault(); handle(f, ui); } });
    inp.addEventListener('input', function(){ showThumb(ui); if(document.activeElement === inp) ui.last = null; });   /* 주소를 직접 고치면 예전 원본은 버림 */
    var nameEl = document.getElementById(NAME_OF[inp.id]);
    if(nameEl) nameEl.addEventListener('input', function(){ refreshSoon(ui, true); });
    dropZone(row, ui); dropZone(inp, ui);
    /* 창이 열리고 닫힐 때 */
    var wasOpen = false;
    try{
      new MutationObserver(function(){
        var open = ui.modal.classList.contains('show');
        if(open && !wasOpen){
          ui.last = null; ui.autoShown = false; pick.classList.remove('show');
          var has = !!(inp.value || '').trim();
          setHint(ui, HINT0, has);
          showThumb(ui); refreshSoon(ui, true, true);   /* 창을 열 때마다 차량 목록 새로 읽기 */
        }
        if(!open) pick.classList.remove('show');
        wasOpen = open;
      }).observe(ui.modal, { attributes: true, attributeFilter: ['class'] });
    }catch(e){}
    showThumb(ui);
  }
  /* 창이 열려 있을 때 어디서든 Ctrl+V 로 사진 붙여넣기 */
  document.addEventListener('paste', function(e){
    if(e.defaultPrevented) return;
    var t = e.target; if(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && IDS.indexOf(t.id) < 0) return;
    for(var i = 0; i < UIS.length; i++){
      var m = UIS[i].modal;
      if(m && m !== document.body && m.classList.contains('show')){ var f = fileFromClipboard(e); if(f){ e.preventDefault(); handle(f, UIS[i]); } return; }
    }
  });
  function scan(){ IDS.forEach(function(id){ var el = document.getElementById(id); if(el) attach(el); }); }
  scan();
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan);
  try{ new MutationObserver(scan).observe(document.body, { childList: true }); }catch(e){}
  var n = 0, t = setInterval(function(){ scan(); if(++n > 30) clearInterval(t); }, 1000);
  console.log('[차량 사진] ✅ 사진 올리기 v2 (규격 16:9 자동 맞춤 · 위치 조정 · 같은 차종 사진)');
})();
