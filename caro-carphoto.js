/* ═══════════════════════════════════════════════════════════════
   caro-carphoto.js — ★v110.94 차량 사진 올리기 (운영 관리)
   ───────────────────────────────────────────────────────────────
   예전 : '사진 URL' 칸에 이미지 주소(https://… 또는 data:image… 긴 글자)를 직접 붙여 넣어야 했다
   지금 : [사진 올리기] 단추 하나
          · 휴대폰 = 촬영 · 앨범 / PC = 파일 고르기 · 끌어다 놓기 · Ctrl+V 붙여넣기
          · 차량 수정 창은 위쪽 큰 사진을 눌러도 된다
          · 긴 쪽 1280px 로 줄이고 압축 (사진 = JPEG · 배경이 투명한 그림 = WebP/PNG)
          · Firebase Storage  cars/photos/  에 올리고, 받은 주소를 칸에 자동으로 넣는다 → [저장] / [등록]
          · Storage 가 거부하면(권한 · 연결) 줄인 사진을 칸에 직접 넣는다 (예전 data:image 방식 — 앱에는 똑같이 보임)
   붙는 곳 : 차량 수정(#em-image) · 차량 등록(#carImage) · 블랙 차량 등록(#blkImage)
   저장 방식(필드 image · img)은 그대로 — 각 창의 [저장] / [등록] 이 하던 대로 저장한다
   ═══════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  if(window.__caroCarPhoto) return; window.__caroCarPhoto = true;

  var IDS = ['em-image', 'carImage', 'blkImage'];
  var MAX = 1280;                 /* 긴 쪽 최대 px */
  var DOC_MAX = 650000;           /* 칸에 직접 넣을 때 최대 글자 수 (문서 1MB 제한 안쪽) */
  var CAM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5h3l1.6-2.5h6.8L17 8.5h3v10H4z"/><circle cx="12" cy="13.2" r="3.4"/></svg>';

  function say(m){ try{ if(typeof window.toast === 'function'){ window.toast(m); return; } }catch(e){} console.log('[차량 사진] ' + m); }

  /* ── 스타일 ── */
  var st = document.createElement('style');
  st.textContent =
    '.cph-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:10px 0 2px;}'
   +'.cph-btn{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--accent,#c8a96e);background:var(--accent,#c8a96e);color:var(--on-accent,#111);'
   +'border-radius:9px;padding:9px 14px;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;}'
   +'.cph-btn svg{width:17px;height:17px;}'
   +'.cph-btn[disabled]{opacity:.55;cursor:wait;}'
   +'.cph-hint{font-size:11.5px;color:var(--muted,#8b919c);line-height:1.4;}'
   +'.cph-thumb{display:none;width:64px;height:44px;object-fit:cover;border-radius:7px;border:1px solid var(--border2,#444);}'
   +'.cph-drop{outline:2px dashed var(--accent,#c8a96e)!important;outline-offset:2px;}'
   +'.ephoto.cph-click{cursor:pointer;position:relative;}'
   +'.ephoto.cph-click::after{content:"눌러서 사진 바꾸기";position:absolute;right:8px;bottom:8px;font-size:11px;font-weight:700;padding:4px 8px;border-radius:7px;'
   +'background:rgba(0,0,0,.55);color:#fff;pointer-events:none;}';
  document.head.appendChild(st);

  /* ── 사진 읽기 · 줄이기 · 압축 ── */
  function viaImg(file){
    return new Promise(function(res, rej){
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function(){ res(im); setTimeout(function(){ URL.revokeObjectURL(u); }, 2000); };
      im.onerror = function(){ URL.revokeObjectURL(u); rej(new Error('decode')); };
      im.src = u;
    });
  }
  function readImage(file){
    if(typeof window.createImageBitmap === 'function'){
      return createImageBitmap(file, { imageOrientation: 'from-image' })
        .catch(function(){ return createImageBitmap(file); })
        .catch(function(){ return viaImg(file); });
    }
    return viaImg(file);
  }
  function draw(img, maxSide){
    var w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight;
    var k = Math.min(1, maxSide / Math.max(w0, h0));
    var w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d'); try{ x.imageSmoothingQuality = 'high'; }catch(e){}
    x.drawImage(img, 0, 0, w, h);
    return c;
  }
  function hasAlpha(c){
    try{
      var w = c.width, h = c.height, dd = c.getContext('2d').getImageData(0, 0, w, h).data;
      var step = Math.max(1, Math.floor(Math.sqrt(w * h / 40000)));
      for(var y = 0; y < h; y += step){ for(var x = 0; x < w; x += step){ if(dd[(y * w + x) * 4 + 3] < 250) return true; } }
    }catch(e){}
    return false;
  }
  var WEBP = (function(){ try{ var c = document.createElement('canvas'); c.width = c.height = 2; return c.toDataURL('image/webp').indexOf('data:image/webp') === 0; }catch(e){ return false; } })();
  function encode(c, alpha, q){
    if(alpha) return WEBP ? { url: c.toDataURL('image/webp', Math.max(q, 0.8)), type: 'image/webp', ext: 'webp' }
                          : { url: c.toDataURL('image/png'), type: 'image/png', ext: 'png' };
    return { url: c.toDataURL('image/jpeg', q), type: 'image/jpeg', ext: 'jpg' };
  }

  /* ── Storage 에 올리기 (firebase-config.js 가 준비해 둔 FB_STORAGE · FN.storageRef · uploadString · getDownloadURL) ── */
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
  /* 칸에 직접 넣을 사진 : 글자 수가 DOC_MAX 안에 들 때까지 줄인다 */
  function forDoc(img, c, alpha){
    var tries = [[MAX, 0.82], [1000, 0.78], [800, 0.72], [640, 0.68]], out = null;
    for(var i = 0; i < tries.length; i++){
      var cc = (tries[i][0] === MAX) ? c : draw(img, tries[i][0]);
      out = encode(cc, alpha, tries[i][1]);
      if(out.url.length <= DOC_MAX) return out;
    }
    if(alpha) out = encode(draw(img, 800), false, 0.75);      /* 투명 그림이 그래도 크면 JPEG 로 */
    return out;
  }

  /* ── 창 하나에 붙이기 ── */
  function modalOf(inp){ return inp.closest('[id$="Modal"]') || inp.closest('[class*="modal"]') || document.body; }
  function saveBtns(m){
    return Array.prototype.filter.call(m.querySelectorAll('button'), function(b){ return /저장|등록/.test(b.textContent || '') && !b.classList.contains('cph-btn'); });
  }
  function setBusy(ui, on, msg){
    ui.btn.disabled = !!on;
    ui.btn.querySelector('span').textContent = on ? (msg || '사진 올리는 중…') : '사진 올리기';
    saveBtns(ui.modal).forEach(function(b){ b.disabled = !!on; });
  }
  function showThumb(ui){
    if(!ui.thumb) return;
    var u = (ui.inp.value || '').trim();
    if(u){ ui.thumb.onerror = function(){ ui.thumb.style.display = 'none'; }; ui.thumb.src = u; ui.thumb.style.display = 'block'; }
    else { ui.thumb.removeAttribute('src'); ui.thumb.style.display = 'none'; }
  }
  function handle(file, ui){
    if(!file) return;
    var nm = file.name || '', ty = file.type || '';
    if(!/^image\//.test(ty) && !/\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(nm)){ say('사진 파일만 올릴 수 있어요'); return; }
    if(file.size > 40 * 1024 * 1024){ say('사진이 너무 커요 (40MB 넘음)'); return; }
    setBusy(ui, true, '사진 줄이는 중…');
    readImage(file).then(function(img){
      var c = draw(img, MAX);
      var alpha = /png|webp|gif/i.test(ty) && hasAlpha(c);
      var enc = encode(c, alpha, 0.85);
      setBusy(ui, true, '사진 올리는 중…');
      return upload(enc).then(function(url){ return { url: url, how: 'storage' }; }, function(err){
        console.warn('[차량 사진] Storage 저장 실패 → 칸에 직접 넣음', err && (err.code || err.message));
        return { url: forDoc(img, c, alpha).url, how: 'doc' };
      });
    }).then(function(r){
      ui.inp.value = r.url;
      try{ ui.inp.dispatchEvent(new Event('input', { bubbles: true })); }catch(e){}
      setBusy(ui, false); showThumb(ui);
      ui.hint.textContent = (r.how === 'storage') ? '올림 완료 · [저장] 을 눌러야 반영돼요' : '사진 준비 완료 · [저장] 을 눌러야 반영돼요';
      say(ui.inp.id === 'em-image' ? '사진 바뀜 — [저장] 을 누르면 앱에도 반영돼요' : '사진 준비 완료 — [등록] 을 누르세요');
    }).catch(function(e){
      setBusy(ui, false); console.error('[차량 사진]', e);
      say('이 사진은 읽지 못했어요 — JPG · PNG 사진으로 해 주세요');
    });
  }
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
    el.addEventListener('drop', function(e){
      e.preventDefault(); el.classList.remove('cph-drop');
      var f = fileFromList(e.dataTransfer && e.dataTransfer.files); if(f) handle(f, ui);
    });
  }
  var UIS = [];
  function attach(inp){
    if(!inp || inp.__cph) return; inp.__cph = true;
    var row = document.createElement('div'); row.className = 'cph-row';
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'cph-btn'; btn.innerHTML = CAM + '<span>사진 올리기</span>';
    var hint = document.createElement('span'); hint.className = 'cph-hint'; hint.textContent = '휴대폰 : 촬영 · 앨범 / PC : 파일 · 끌어다 놓기 · Ctrl+V';
    var fileIn = document.createElement('input'); fileIn.type = 'file'; fileIn.accept = 'image/*'; fileIn.style.display = 'none';
    var isEdit = (inp.id === 'em-image');
    var thumb = null;
    if(!isEdit){ thumb = document.createElement('img'); thumb.className = 'cph-thumb'; thumb.alt = ''; row.appendChild(thumb); }
    row.appendChild(btn); row.appendChild(hint); row.appendChild(fileIn);
    var ui = { inp: inp, btn: btn, hint: hint, thumb: thumb, modal: modalOf(inp) };
    UIS.push(ui);
    var lab = inp.previousElementSibling;
    if(isEdit){
      /* 차량 수정 : 큰 사진 바로 아래에 단추 · 큰 사진도 누르면 고르기 */
      var ph = ui.modal.querySelector('.ephoto');
      if(lab && lab.tagName === 'LABEL'){ lab.parentNode.insertBefore(row, lab); lab.textContent = '사진 주소 (사진 올리기를 누르면 자동으로 채워짐)'; }
      else inp.parentNode.insertBefore(row, inp);
      if(ph){ ph.classList.add('cph-click'); ph.addEventListener('click', function(){ if(!btn.disabled) fileIn.click(); }); dropZone(ph, ui); }
    } else {
      inp.parentNode.insertBefore(row, inp.nextSibling);
      if(lab && lab.tagName === 'LABEL') lab.textContent = '사진 (선택) — 사진 올리기 또는 주소 붙여넣기';
    }
    inp.placeholder = '사진 올리기를 누르거나 https://… 주소 붙여넣기';
    btn.addEventListener('click', function(){ fileIn.click(); });
    fileIn.addEventListener('change', function(){ var f = fileFromList(fileIn.files); fileIn.value = ''; if(f) handle(f, ui); });
    inp.addEventListener('paste', function(e){ var f = fileFromClipboard(e); if(f){ e.preventDefault(); handle(f, ui); } });
    inp.addEventListener('input', function(){ showThumb(ui); });
    dropZone(row, ui); dropZone(inp, ui);
    /* 창이 열리고 닫힐 때마다 작은 사진 · 안내 글 새로 */
    try{
      new MutationObserver(function(){
        if(!ui.btn.disabled) ui.hint.textContent = '휴대폰 : 촬영 · 앨범 / PC : 파일 · 끌어다 놓기 · Ctrl+V';
        showThumb(ui);
      }).observe(ui.modal, { attributes: true, attributeFilter: ['class'] });
    }catch(e){}
    showThumb(ui);
  }
  /* 창이 열려 있을 때 어디서든 Ctrl+V 로 사진 붙여넣기 */
  document.addEventListener('paste', function(e){
    if(e.defaultPrevented) return;
    var t = e.target; if(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && IDS.indexOf(t.id) < 0) return;   /* 다른 칸에 글자 붙여넣기는 그대로 */
    for(var i = 0; i < UIS.length; i++){
      var m = UIS[i].modal;
      if(m && m !== document.body && m.classList.contains('show')){
        var f = fileFromClipboard(e); if(f){ e.preventDefault(); handle(f, UIS[i]); }
        return;
      }
    }
  });

  function scan(){ IDS.forEach(function(id){ var el = document.getElementById(id); if(el) attach(el); }); }
  scan();
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan);
  try{ new MutationObserver(scan).observe(document.body, { childList: true }); }catch(e){}
  var n = 0, t = setInterval(function(){ scan(); if(++n > 30) clearInterval(t); }, 1000);
  console.log('[차량 사진] ✅ 사진 올리기 v1 (Storage cars/photos · 실패 시 칸에 직접)');
})();
