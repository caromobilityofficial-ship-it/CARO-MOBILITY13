/* ═══════════════════════════════════════════════════════════
   admin-biz.js — 운영관리 '비즈' 탭 (v110.97, 2026-12-06)
   · CARO 비즈 신청 목록 → 사업자등록증 보기 → 승인 / 거절(사유)
   · 비즈 회사 목록 : 임직원 수 · 승인 대기 · 이번 달 업무용 이용 · 플러스 여부 · 초대 코드 · 이용 중지/재개
   · 서버 : bizAdminList · bizAdminGet · bizDecide · bizAdminCompany (CARO 서버 v108.8, 직원 '예약·회원' 권한)
   ═══════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  if(window.__caroAdminBiz) return; window.__caroAdminBiz=true;
  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function won(n){ return (Math.round(Number(n)||0)).toLocaleString('ko-KR')+'원'; }
  function t(m){ try{ window.toast(m); }catch(e){} }
  function call(n,d){ if(typeof window.FB_CALL!=='function') return Promise.reject(new Error('서버 연결 대기')); return window.FB_CALL(n,d||{}); }
  function fmtD(ms){ if(!ms) return '-'; var d=new Date(ms), p=function(x){return x<10?'0'+x:x;}; return (d.getMonth()+1)+'/'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes()); }
  function fmtNo(s){ var d=String(s||'').replace(/\D/g,''); return d.length===10?d.slice(0,3)+'-'+d.slice(3,5)+'-'+d.slice(5):s; }
  function fmtPh(s){ var d=String(s||'').replace(/\D/g,''); return d.length>=10?d.slice(0,3)+'-'+d.slice(3,d.length-4)+'-'+d.slice(-4):s; }

  var st=document.createElement('style'); st.id='admin-biz-css';
  st.textContent=
    '.abz-pill{display:inline-block;font-size:11px;font-weight:800;padding:3px 8px;border-radius:7px;}'
   +'.abz-pill.p{background:rgba(230,170,60,.16);color:#e6aa3c;} .abz-pill.a{background:rgba(70,180,120,.16);color:#5fc48f;} .abz-pill.r{background:rgba(220,90,80,.16);color:#e2766c;} .abz-pill.s{background:rgba(150,160,175,.16);color:#aab2bd;}'
   +'.abz-flt{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px;} .abz-flt button{border:1px solid var(--border,#333);background:transparent;color:var(--txt,#ddd);border-radius:9px;padding:7px 12px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit;} .abz-flt button.on{background:#e9edf2;color:#16181d;border-color:#e9edf2;}'
   +'.abz-sub{font-size:11.5px;color:#9aa0aa;margin-top:2px;}'
   +'.abz-act button{margin:2px 0 2px 4px;}'
   +'#abz-ov{position:fixed;inset:0;z-index:10050;background:rgba(6,8,11,.7);display:flex;align-items:center;justify-content:center;padding:20px;}'
   +'#abz-box{background:#16181d;border:1px solid #2a2d34;border-radius:16px;max-width:760px;width:100%;max-height:90vh;overflow:auto;padding:16px;color:#e9eaed;}'
   +'#abz-box img{width:100%;border-radius:10px;background:#fff;display:block;margin:10px 0;}'
   +'#abz-box textarea{width:100%;box-sizing:border-box;background:#1f2228;border:1px solid #33373f;border-radius:10px;color:#e9eaed;font-family:inherit;font-size:13px;padding:10px;min-height:70px;margin-top:8px;}'
   +'#abz-box .row{display:flex;gap:8px;justify-content:flex-end;margin-top:12px;}'
   +'#abz-box .row button{padding:10px 16px!important;border-radius:10px!important;font-weight:800!important;font-size:13px!important;cursor:pointer;}'
   +'#abz-box .row button[data-yes]{background:#2f8f6b!important;color:#fff!important;border:none!important;} #abz-box .row button[data-no]{background:#fff!important;color:#b4532a!important;border:1px solid #e0b4a6!important;}';
  (document.head||document.documentElement).appendChild(st);

  var FLT='pending', DATA={apps:[],companies:[]};
  function root(){ return document.getElementById('bizRoot'); }
  function render(){
    var el=root(); if(!el) return;
    var apps=DATA.apps.filter(function(a){ return !FLT || a.status===FLT; });
    var nP=DATA.apps.filter(function(a){return a.status==='pending';}).length;
    var h='<div class="card"><div class="card-hd"><div><h3>CARO 비즈 신청</h3><div class="abz-sub">월회비 0원 · 대여료 5% · 지난달 회사 이용 50만원 이상이면 평일 9~18시 시작 대여 10% — 할인은 서버가 계산</div></div><button class="btn sm" id="abzReload">새로고침</button></div>'
      +'<div class="abz-flt">'+[['pending','승인 대기 '+nP],['approved','승인'],['rejected','거절'],['','전체']].map(function(x){ return '<button data-f="'+x[0]+'" class="'+(FLT===x[0]?'on':'')+'">'+x[1]+'</button>'; }).join('')+'</div>'
      +'<div class="tbl-scroll"><table><thead><tr><th>신청</th><th>회사</th><th>사업자번호</th><th>담당자</th><th>인원</th><th>상태</th><th>동작</th></tr></thead><tbody>'
      +(apps.length?apps.map(function(a){
        var pill=a.status==='pending'?'<span class="abz-pill p">대기</span>':a.status==='approved'?'<span class="abz-pill a">승인</span>':'<span class="abz-pill r">거절</span>';
        return '<tr><td>'+esc(a.no)+'<div class="abz-sub">'+fmtD(a.createdAtMs)+'</div></td><td><b>'+esc(a.company)+'</b>'+(a.ceo?'<div class="abz-sub">대표 '+esc(a.ceo)+'</div>':'')+'</td><td>'+esc(fmtNo(a.bizNo))+'</td>'
          +'<td>'+esc(a.contactName)+'<div class="abz-sub">'+esc(fmtPh(a.contactPhone))+' · '+esc(a.contactEmail)+'</div></td><td>'+esc(a.staff)+'명</td><td>'+pill+(a.note?'<div class="abz-sub">'+esc(a.note)+'</div>':'')+'</td>'
          +'<td class="abz-act"><button class="btn sm" data-view="'+esc(a.uid)+'">'+(a.status==='pending'?'검토':'보기')+'</button></td></tr>';
      }).join(''):'<tr><td colspan="7" style="text-align:center;color:#9aa0aa;padding:18px">해당하는 신청이 없습니다</td></tr>')
      +'</tbody></table></div></div>';
    h+='<div class="card" style="margin-top:14px"><div class="card-hd"><h3>비즈 회사 '+DATA.companies.length+'곳</h3></div><div class="tbl-scroll"><table><thead><tr><th>회사</th><th>초대 코드</th><th>임직원</th><th>이번 달 업무용</th><th>등급</th><th>상태</th><th>동작</th></tr></thead><tbody>'
      +(DATA.companies.length?DATA.companies.map(function(c){
        return '<tr><td><b>'+esc(c.name)+'</b><div class="abz-sub">'+esc(fmtNo(c.bizNo))+' · '+fmtD(c.createdAtMs)+'</div></td><td style="font-family:monospace;letter-spacing:.08em">'+esc(c.code)+'</td><td>'+c.members+'명'+(c.pending?' <span class="abz-pill p">대기 '+c.pending+'</span>':'')+'</td>'
          +'<td>'+won(c.month)+'</td><td>'+(c.plus?'<span class="abz-pill a">플러스</span>':'<span class="abz-pill s">기본</span>')+'</td><td>'+(c.status==='active'?'<span class="abz-pill a">이용 중</span>':'<span class="abz-pill r">중지</span>')+'</td>'
          +'<td class="abz-act"><button class="btn sm" data-co="'+esc(c.id)+'" data-st="'+(c.status==='active'?'suspended':'active')+'">'+(c.status==='active'?'이용 중지':'다시 열기')+'</button></td></tr>';
      }).join(''):'<tr><td colspan="7" style="text-align:center;color:#9aa0aa;padding:18px">아직 비즈 회사가 없습니다</td></tr>')
      +'</tbody></table></div></div>';
    el.innerHTML=h;
    el.querySelector('#abzReload').onclick=load;
    Array.prototype.forEach.call(el.querySelectorAll('[data-f]'), function(b){ b.onclick=function(){ FLT=b.getAttribute('data-f'); render(); }; });
    Array.prototype.forEach.call(el.querySelectorAll('[data-view]'), function(b){ b.onclick=function(){ openApp(b.getAttribute('data-view')); }; });
    Array.prototype.forEach.call(el.querySelectorAll('[data-co]'), function(b){ b.onclick=function(){
      var id=b.getAttribute('data-co'), s=b.getAttribute('data-st');
      if(!confirm(s==='suspended'?'이 회사의 업무용 결제를 중지할까요? (임직원 개인 결제는 그대로)':'이 회사의 비즈 이용을 다시 열까요?')) return;
      call('bizAdminCompany',{bizId:id,status:s}).then(function(){ t(s==='suspended'?'이용을 중지했습니다':'다시 열었습니다'); load(); }).catch(function(e){ t((e&&e.message)||'실패'); });
    }; });
  }
  function load(){
    var el=root(); if(!el) return;
    if(!DATA.apps.length && !DATA.companies.length) el.innerHTML='<div class="card"><div style="padding:20px;color:#9aa0aa">불러오는 중…</div></div>';
    call('bizAdminList',{}).then(function(r){ DATA={apps:(r&&r.apps)||[],companies:(r&&r.companies)||[]}; render(); updBadge(); })
      .catch(function(e){ el.innerHTML='<div class="card"><div style="padding:20px;color:#e2766c">불러오지 못했습니다 — '+esc((e&&e.message)||'')+'</div></div>'; });
  }
  function updBadge(){ var tb=document.querySelector('.tabs .tab[data-tab="biz"]'); if(!tb) return; var n=DATA.apps.filter(function(a){return a.status==='pending';}).length; tb.textContent='비즈'+(n?' ('+n+')':''); }
  function openApp(uid){
    var a=DATA.apps.filter(function(x){ return x.uid===uid; })[0]; if(!a) return;
    var ov=document.createElement('div'); ov.id='abz-ov';
    ov.innerHTML='<div id="abz-box"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:15px">'+esc(a.company)+' — '+esc(a.no)+'</b><button class="btn sm" data-x>닫기</button></div>'
      +'<div class="abz-sub" style="margin-top:6px">사업자번호 <b style="color:#e9eaed">'+esc(fmtNo(a.bizNo))+'</b> · 대표 '+esc(a.ceo||'-')+' · 담당 '+esc(a.contactName)+' '+esc(fmtPh(a.contactPhone))+' · '+esc(a.contactEmail)+' · '+esc(a.staff)+'명</div>'
      +'<div id="abzImg" class="abz-sub" style="padding:20px 0">사업자등록증 불러오는 중…</div>'
      +'<div class="abz-sub">확인할 것 : 등록증의 상호 · 등록번호가 신청서와 같은지, 휴업·폐업이 아닌지(국세청 홈택스 사업자 상태 조회)</div>'
      +(a.status==='pending'?'<textarea id="abzNote" placeholder="거절할 때 사유 (고객에게 알림으로 보내짐)"></textarea><div class="row"><button class="btn sm" data-no>거절</button><button class="btn sm gold" data-yes>승인 — 비즈 계정 열기</button></div>':'<div class="row"><span class="abz-sub">처리됨 : '+esc(a.status)+(a.note?' · '+esc(a.note):'')+'</span></div>')
      +'</div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', function(e){ if(e.target===ov) ov.remove(); });
    ov.querySelector('[data-x]').onclick=function(){ ov.remove(); };
    call('bizAdminGet',{uid:uid}).then(function(r){ var box=ov.querySelector('#abzImg'); if(!box) return; box.outerHTML=r&&r.cert?'<img alt="사업자등록증" src="'+esc(r.cert)+'">':'<div class="abz-sub">사진이 없습니다</div>'; })
      .catch(function(e){ var box=ov.querySelector('#abzImg'); if(box) box.textContent='사진을 불러오지 못했습니다 — '+((e&&e.message)||''); });
    var y=ov.querySelector('[data-yes]'), n=ov.querySelector('[data-no]');
    if(y) y.onclick=function(){ y.disabled=true; call('bizDecide',{uid:uid,approve:true}).then(function(r){ t('승인했습니다 · 초대 코드 '+(r&&r.code||'')); ov.remove(); load(); }).catch(function(e){ y.disabled=false; t((e&&e.message)||'승인 실패'); }); };
    if(n) n.onclick=function(){ var note=(ov.querySelector('#abzNote')||{}).value||''; if(!note.trim()){ t('거절 사유를 적어 주세요'); return; } n.disabled=true;
      call('bizDecide',{uid:uid,approve:false,note:note.trim()}).then(function(){ t('거절했습니다'); ov.remove(); load(); }).catch(function(e){ n.disabled=false; t((e&&e.message)||'거절 실패'); }); };
  }
  /* 탭이 열리면 불러오기 · 처음에 대기 건수 표시 */
  document.addEventListener('click', function(e){ var tb=e.target.closest&&e.target.closest('.tabs .tab[data-tab="biz"]'); if(tb) setTimeout(load, 30); });
  window.renderBizAdmin=load;
  var tries=0, iv=setInterval(function(){ if(typeof window.FB_CALL==='function' && window.caroPerms && window.caroPerms.ready){ clearInterval(iv); if(window.caroCanAny && window.caroCanAny(['resv'])) call('bizAdminList',{}).then(function(r){ DATA={apps:(r&&r.apps)||[],companies:(r&&r.companies)||[]}; updBadge(); }).catch(function(){}); } else if(++tries>60) clearInterval(iv); }, 1000);
})();
