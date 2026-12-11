/* ═══════════════════════════════════════════════════════════
   caro-biz.js — CARO 비즈 (v110.97, 2026-12-06)
   · 월회비 0원 · 대여료 5% · 지난달 회사 업무용 이용 50만원 이상이면 이번 달 평일 09~18시에 시작하는 대여 10%
     (할인은 대여료에만 · 쿠폰·첫 1시간 무료와 겹치지 않음 · 할인율은 서버가 정한다 — 화면은 미리보기)
   · 화면 : 소개 → 가입 신청(사업자등록증 사진) → 신청 상태 → 내 비즈(관리자/임직원) → 임직원 관리 · 초대 코드 합류
   · 결제 화면 : 비즈 회원이면 '업무용 / 개인' 선택 → 업무용이면 createOrder 에 biz:true (caro-secure.js)
   · 서버 : bizMyStatus · bizApply · bizJoin · bizSummary · bizMember · bizLeave (CARO 서버 v108.8)
   · 색상 원칙 : 골드·블랙은 CARO THE BLACK 전용 — 비즈는 홈페이지 색(네이비 #191d24 · 실버 #c3cbd6 · 아이보리 #f3f4f6)
   ═══════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  if(window.__caroBizLoaded) return; window.__caroBizLoaded=true;

  var B = window.CARO_BIZ = window.CARO_BIZ || {};
  B.active=false; B.rules={pct:0.05, plusPct:0.10, plusMin:500000, maxMembers:20};
  var PLUS_MIN=500000;
  function $(id){ return document.getElementById(id); }
  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function won(n){ return (Math.round(Number(n)||0)).toLocaleString('ko-KR')+'원'; }
  function toast(m){ try{ if(window.showToast) showToast(m); }catch(e){} }
  function call(name, data){ if(typeof window.FB_CALL!=='function') return Promise.reject(new Error('서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.')); return window.FB_CALL(name, data||{}); }
  /* ★[v110.109] 서버가 한글로 보낸 안내만 그대로 보이고, 'INTERNAL' 같은 영어 한 단어는 고객에게 보이지 않게 한다 */
  function errMsg(e, d){ var m=(e&&e.message)||''; m=m.replace(/^.*?requires-recent-login:\s*/,''); if(!/[가-힣]/.test(m)) m=''; return m||d||'잠시 후 다시 시도해 주세요.'; }
  function loggedIn(){ try{ return !!(window.FB_AUTH&&window.FB_AUTH.currentUser); }catch(e){ return false; } }
  function myName(){ try{ return (window.userInfo&&userInfo.name)||''; }catch(e){ return ''; } }

  /* ── 색 · 모양 ── */
  var css=document.createElement('style'); css.id='caro-biz-css';
  css.textContent=[
    '.bz-scr{background:#f3f4f6!important;display:block!important;overflow-y:auto;-webkit-overflow-scrolling:touch;}',
    '.bz-scr:not(.active){display:none!important;}',
    '.bz-top{position:sticky;top:0;z-index:6;display:flex;align-items:center;justify-content:space-between;height:56px;padding:calc(var(--sat,0px)) 12px 0;background:rgba(243,244,246,.94);border-bottom:1px solid #e0e3e8;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);}',
    '.bz-top .bk{width:44px;height:44px;border:none;background:none;font-size:26px;color:#272d37;cursor:pointer;font-family:inherit;}',
    '.bz-top .ti{font-weight:800;font-size:1.02rem;color:#12151a;} .bz-top .rt{width:44px;text-align:right;font-size:.8rem;font-weight:700;color:#4f5661;}',
    '.bz-body{padding:6px 0 calc(28px + var(--sab,0px));max-width:560px;margin:0 auto;color:#12151a;}',
    '.bz-hero{margin:14px 16px 0;border-radius:22px;padding:24px 20px 20px;background:linear-gradient(160deg,#272d37,#191d24);color:#f3f4f6;position:relative;overflow:hidden;}',
    '.bz-hero::after{content:"";position:absolute;right:-60px;top:-70px;width:220px;height:220px;border-radius:50%;background:radial-gradient(circle,rgba(195,203,214,.22),transparent 68%);}',
    '.bz-kick{font-family:"Oswald",var(--font);font-weight:600;font-size:.78rem;letter-spacing:.28em;color:#c3cbd6;position:relative;}',
    '.bz-hero h2{font-size:1.55rem;font-weight:800;line-height:1.3;margin:10px 0 0;color:#fff;position:relative;letter-spacing:-.02em;}',
    '.bz-hero p{font-size:.86rem;color:rgba(243,244,246,.74);margin-top:8px;line-height:1.55;position:relative;}',
    '.bz-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px;position:relative;} .bz-chips span{font-size:.72rem;font-weight:700;padding:6px 10px;border-radius:999px;border:1px solid rgba(195,203,214,.45);color:#e3e7ec;}',
    '.bz-sh{display:flex;justify-content:space-between;align-items:baseline;margin:22px 18px 10px;} .bz-sh h3{font-size:1rem;font-weight:800;} .bz-sh a{font-size:.8rem;font-weight:700;color:#4f5661;cursor:pointer;}',
    '.bz-card{background:#fff;border:1px solid #e0e3e8;border-radius:18px;box-shadow:0 2px 6px rgba(21,24,30,.04),0 10px 26px rgba(21,24,30,.05);}',
    '.bz-tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 16px;} .bz-tile{padding:15px 14px;} .bz-tile .ic{width:38px;height:38px;border-radius:11px;background:#f3f4f6;display:flex;align-items:center;justify-content:center;color:#272d37;margin-bottom:9px;} .bz-tile svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;} .bz-tile h4{font-size:.92rem;font-weight:800;} .bz-tile p{font-size:.76rem;color:#4f5661;margin-top:3px;line-height:1.45;}',
    '.bz-tbl{margin:0 16px;overflow:hidden;} .bz-tbl table{width:100%;border-collapse:collapse;font-size:.84rem;} .bz-tbl th{background:#f6f7f9;color:#4f5661;font-weight:700;padding:10px 8px;font-size:.76rem;text-align:center;} .bz-tbl td{padding:12px 8px;border-top:1px solid #eceef2;text-align:center;} .bz-tbl td:first-child,.bz-tbl th:first-child{text-align:left;padding-left:14px;font-weight:700;} .bz-tbl .hl{color:#2f8f6b;font-weight:800;}',
    '.bz-note{font-size:.74rem;color:#828a95;line-height:1.6;text-align:center;padding:12px 22px 0;}',
    '.bz-ex{margin:10px 16px 0;padding:13px 14px;font-size:.8rem;color:#4f5661;line-height:1.6;} .bz-ex b{color:#12151a;}',
    '.bz-steps{margin:0 16px;padding:4px 14px;} .bz-step{display:flex;gap:12px;padding:12px 0;align-items:flex-start;} .bz-step+.bz-step{border-top:1px solid #eceef2;} .bz-step i{width:24px;height:24px;border-radius:50%;background:#191d24;color:#fff;font-style:normal;font-size:.74rem;font-weight:800;display:flex;align-items:center;justify-content:center;flex:none;} .bz-step b{font-size:.9rem;} .bz-step small{display:block;font-size:.76rem;color:#828a95;margin-top:2px;}',
    '.bz-faq{margin:0 16px;} .bz-faq div{padding:13px 15px;} .bz-faq div+div{border-top:1px solid #eceef2;} .bz-faq b{font-size:.86rem;} .bz-faq p{font-size:.78rem;color:#4f5661;margin-top:3px;line-height:1.5;}',
    '.bz-btn{display:block;width:calc(100% - 32px);margin:18px 16px 0;border:none;border-radius:14px;padding:16px;font-family:inherit;font-size:.95rem;font-weight:800;cursor:pointer;text-align:center;}',
    '.bz-btn.pri{background:#191d24;color:#fff;} .bz-btn.sec{background:#fff;color:#191d24;border:1px solid #d5dae1;} .bz-btn[disabled]{opacity:.45;cursor:not-allowed;}',
    '.bz-link{display:block;text-align:center;margin-top:12px;font-size:.82rem;font-weight:700;color:#4f5661;cursor:pointer;}',
    '.bz-form{margin:12px 16px 0;padding:4px 15px 16px;} .bz-fg{padding-top:13px;} .bz-fg label{display:block;font-size:.76rem;font-weight:700;color:#4f5661;margin-bottom:6px;} .bz-fg label em{font-style:normal;color:#828a95;font-weight:600;}',
    '.bz-in{width:100%;height:48px;border:1px solid #d5dae1;border-radius:12px;padding:0 13px;font-family:inherit;font-size:.95rem;font-weight:600;color:#12151a;background:#fff;box-sizing:border-box;-webkit-user-select:text;user-select:text;} .bz-in:focus{outline:none;border-color:#191d24;box-shadow:0 0 0 1px #191d24;} .bz-in.bad{border-color:#b4532a;} .bz-in.good{border-color:#8fbca8;}',
    '.bz-hint{font-size:.72rem;margin-top:5px;color:#828a95;} .bz-hint.bad{color:#b4532a;} .bz-hint.good{color:#2f8f6b;}',
    '.bz-up{display:flex!important;flex-direction:row!important;align-items:center;gap:12px;border:1.5px dashed #c8cfd8;border-radius:12px;padding:10px 12px;background:#fafbfc;cursor:pointer;} .bz-up .th{width:56px;height:56px;border-radius:9px;background:#eceef2 center/cover no-repeat;display:flex;align-items:center;justify-content:center;color:#828a95;flex:none;} .bz-up .th svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;} .bz-up b{font-size:.88rem;} .bz-up small{display:block;font-size:.74rem;color:#828a95;margin-top:2px;}',
    '.bz-opt{display:flex;gap:8px;} .bz-opt button{flex:1;border:1px solid #d5dae1;border-radius:12px;padding:12px 0;font-family:inherit;font-size:.86rem;font-weight:700;color:#4f5661;background:#fff;cursor:pointer;} .bz-opt button.on{border-color:#191d24;color:#191d24;box-shadow:inset 0 0 0 1px #191d24;}',
    '.bz-pay{display:flex;flex-direction:column;gap:8px;} .bz-po{border:1px solid #d5dae1;border-radius:14px;padding:12px 13px;display:flex;gap:11px;align-items:center;background:#fff;} .bz-po.on{border-color:#191d24;box-shadow:inset 0 0 0 1px #191d24;} .bz-po.off{opacity:.55;} .bz-rd{width:20px;height:20px;border-radius:50%;border:2px solid #c3c9d1;flex:none;box-sizing:border-box;} .bz-po.on .bz-rd{border:6px solid #191d24;} .bz-po b{font-size:.88rem;} .bz-po small{display:block;font-size:.72rem;color:#828a95;margin-top:2px;}',
    '.bz-agree{margin-top:14px;display:flex;flex-direction:column;gap:10px;} .bz-agree label{display:flex!important;flex-direction:row!important;gap:10px;align-items:flex-start;font-size:.8rem;color:#4f5661;cursor:pointer;line-height:1.45;position:relative;} .bz-agree input{position:absolute!important;opacity:0!important;width:1px!important;height:1px!important;pointer-events:none;} .bz-agree .bx{width:20px;height:20px;border-radius:6px;border:2px solid #c3c9d1;background:#fff;flex:none;display:flex;align-items:center;justify-content:center;box-sizing:border-box;margin-top:0;} .bz-agree .bx svg{width:12px;height:12px;fill:none;stroke:#fff;stroke-width:3.2;stroke-linecap:round;stroke-linejoin:round;opacity:0;} .bz-agree input:checked+.bx{background:#191d24;border-color:#191d24;} .bz-agree input:checked+.bx svg{opacity:1;} .bz-agree .tx{display:block;}',
    '.bz-done{text-align:center;padding:30px 22px 4px;} .bz-done .big{width:70px;height:70px;border-radius:50%;background:#191d24;margin:0 auto;display:flex;align-items:center;justify-content:center;} .bz-done .big svg{width:34px;height:34px;fill:none;stroke:#c3cbd6;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round;} .bz-done h2{font-size:1.3rem;font-weight:800;margin-top:16px;} .bz-done p{font-size:.86rem;color:#4f5661;margin-top:7px;line-height:1.55;}',
    '.bz-tl{margin:18px 16px 0;padding:6px 16px;} .bz-tli{display:flex;gap:13px;position:relative;padding:11px 0;} .bz-tli .dt{width:20px;height:20px;border-radius:50%;border:2px solid #c9cfd7;background:#fff;flex:none;z-index:1;box-sizing:border-box;} .bz-tli.ok .dt{background:#191d24;border-color:#191d24;} .bz-tli.now .dt{border:6px solid #2f8f6b;} .bz-tli.no .dt{border:6px solid #b4532a;} .bz-tli:not(:last-child)::after{content:"";position:absolute;left:9px;top:33px;bottom:-11px;width:2px;background:#e0e3e8;} .bz-tli b{font-size:.88rem;} .bz-tli small{display:block;font-size:.74rem;color:#828a95;margin-top:2px;} .bz-tli.wait b{color:#aeb5bf;}',
    '.bz-sum{margin:12px 16px 0;padding:4px 15px;} .bz-sum div{display:flex;justify-content:space-between;gap:10px;padding:10px 0;font-size:.84rem;} .bz-sum div+div{border-top:1px solid #eceef2;} .bz-sum span{color:#828a95;} .bz-sum b{font-weight:700;text-align:right;}',
    '.bz-co{display:flex;align-items:center;justify-content:space-between;margin:16px 18px 0;gap:10px;} .bz-co h2{font-size:1.15rem;font-weight:800;} .bz-co p{font-size:.76rem;color:#828a95;margin-top:2px;}',
    '.bz-badge{font-size:.7rem;font-weight:800;padding:5px 10px;border-radius:999px;background:#191d24;color:#c3cbd6;white-space:nowrap;} .bz-badge.lt{background:#eceef2;color:#4f5661;}',
    '.bz-mon{margin:12px 16px 0;padding:18px;border-radius:20px;background:linear-gradient(160deg,#272d37,#191d24);color:#fff;position:relative;overflow:hidden;} .bz-mon .l{font-size:.78rem;color:rgba(243,244,246,.7);} .bz-mon .v{font-size:1.7rem;font-weight:800;margin-top:3px;} .bz-mon .g{display:flex;gap:8px;margin-top:12px;} .bz-mon .g div{flex:1;background:rgba(255,255,255,.07);border-radius:12px;padding:9px 11px;font-size:.72rem;color:rgba(243,244,246,.72);} .bz-mon .g b{display:block;font-size:.92rem;color:#fff;margin-top:2px;}',
    '.bz-gauge{margin:10px 16px 0;padding:14px 15px;} .bz-gauge .t{display:flex;justify-content:space-between;gap:8px;font-size:.82rem;font-weight:700;} .bz-gauge .t span{color:#2f8f6b;white-space:nowrap;} .bz-bar{height:8px;border-radius:8px;background:#eceef2;margin-top:9px;overflow:hidden;} .bz-bar i{display:block;height:100%;border-radius:8px;background:#2f8f6b;} .bz-gauge p{font-size:.74rem;color:#828a95;margin-top:7px;line-height:1.5;}',
    '.bz-qa{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:10px 16px 0;} .bz-qa button{background:#fff;border:1px solid #e0e3e8;border-radius:15px;padding:12px 4px 10px;font-family:inherit;font-size:.76rem;font-weight:700;color:#4f5661;cursor:pointer;} .bz-qa svg{display:block;margin:0 auto 5px;width:22px;height:22px;fill:none;stroke:#272d37;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;}',
    '.bz-list{margin:0 16px;padding:2px 15px;} .bz-li{display:flex;align-items:center;gap:11px;padding:12px 0;} .bz-li+.bz-li{border-top:1px solid #eceef2;} .bz-av{width:36px;height:36px;border-radius:50%;background:#eceef2;display:flex;align-items:center;justify-content:center;font-size:.84rem;font-weight:800;color:#4f5661;flex:none;} .bz-li .m{flex:1;min-width:0;} .bz-li b{font-size:.86rem;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;} .bz-li small{display:block;font-size:.72rem;color:#828a95;margin-top:2px;} .bz-li .a{text-align:right;font-size:.86rem;font-weight:800;white-space:nowrap;} .bz-li .a small{color:#2f8f6b;font-weight:700;}',
    '.bz-empty{padding:18px 4px;text-align:center;font-size:.8rem;color:#828a95;}',
    '.bz-tg{display:inline-block;font-size:.66rem;font-weight:800;padding:2px 7px;border-radius:6px;margin-left:4px;vertical-align:middle;} .bz-tg.ok{background:#e8f4ef;color:#2f8f6b;} .bz-tg.wt{background:#fff4e0;color:#9a6a12;} .bz-tg.ad{background:#191d24;color:#c3cbd6;}',
    '.bz-mini{border:1px solid #d5dae1;background:#fff;border-radius:9px;padding:6px 10px;font-family:inherit;font-size:.74rem;font-weight:800;color:#191d24;cursor:pointer;margin-left:4px;} .bz-mini.pri{background:#191d24;color:#fff;border-color:#191d24;} .bz-mini.warn{color:#b4532a;}',
    '.bz-inv{margin:12px 16px 0;padding:18px;border-radius:20px;background:linear-gradient(160deg,#272d37,#191d24);color:#fff;} .bz-inv .l{font-size:.76rem;color:rgba(243,244,246,.7);} .bz-inv .code{font-family:"Oswald",var(--font);font-weight:600;font-size:1.9rem;letter-spacing:.14em;color:#e3e7ec;margin-top:6px;} .bz-inv .row{display:flex;gap:8px;margin-top:12px;} .bz-inv .row button{flex:1;border:none;border-radius:12px;padding:12px 0;font-family:inherit;font-size:.84rem;font-weight:800;cursor:pointer;} .bz-inv .row .w{background:#fff;color:#191d24;} .bz-inv .row .d{background:rgba(255,255,255,.12);color:#fff;}',
    '.bz-msel{display:flex;gap:6px;margin:0 16px 10px;} .bz-msel button{flex:1;border:1px solid #d5dae1;background:#fff;border-radius:10px;padding:9px 0;font-family:inherit;font-size:.78rem;font-weight:700;color:#4f5661;cursor:pointer;} .bz-msel button.on{background:#191d24;color:#fff;border-color:#191d24;}',
    '.bz-kpi{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 16px;} .bz-kpi div{padding:12px 13px;} .bz-kpi small{font-size:.72rem;color:#828a95;font-weight:700;} .bz-kpi b{display:block;font-size:1.05rem;font-weight:800;margin-top:3px;} .bz-kpi b.pos{color:#2f8f6b;}',
    '.bz-sheet-ov{position:fixed;inset:0;z-index:1400;background:rgba(18,21,26,.45);display:flex;align-items:flex-end;justify-content:center;} .bz-sheet{width:100%;max-width:520px;background:#fff;border-radius:22px 22px 0 0;padding:16px 18px calc(22px + var(--sab,0px));box-sizing:border-box;} .bz-sheet h4{font-size:1.02rem;font-weight:800;margin-bottom:4px;} .bz-sheet p{font-size:.8rem;color:#828a95;margin-bottom:12px;line-height:1.5;} .bz-sheet .row2{display:flex;gap:8px;margin-top:14px;} .bz-sheet .row2 button{flex:1;margin:0;width:auto;}',
    /* 결제 화면 — 업무용 / 개인 */
    '#bz-pay{margin:0 0 14px;padding:13px 14px;background:#fff;border:1px solid #e0e3e8;border-radius:16px;} #bz-pay .lb{font-size:.82rem;font-weight:800;color:#12151a;margin-bottom:9px;display:flex;justify-content:space-between;} #bz-pay .lb span{font-size:.72rem;font-weight:700;color:#828a95;}',
    '#bz-pay .sg{display:flex;gap:6px;background:#f3f4f6;border-radius:12px;padding:4px;} #bz-pay .sg button{flex:1;border:none;background:none;border-radius:9px;padding:10px 0;font-family:inherit;font-size:.86rem;font-weight:800;color:#828a95;cursor:pointer;} #bz-pay .sg button.on{background:#191d24;color:#fff;}',
    '#bz-pay .ds{font-size:.74rem;color:#4f5661;margin-top:8px;line-height:1.5;} #bz-pay .ds b{color:#2f8f6b;}'
  ].join('\n');
  (document.head||document.documentElement).appendChild(css);

  var IC={
    tag:'<svg viewBox="0 0 24 24"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.3"/></svg>',
    card:'<svg viewBox="0 0 24 24"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><line x1="2.5" y1="10" x2="21.5" y2="10"/><line x1="6" y1="15" x2="10" y2="15"/></svg>',
    team:'<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2c2.9.3 5 2.6 5 5.8"/></svg>',
    doc:'<svg viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>',
    chart:'<svg viewBox="0 0 24 24"><line x1="4" y1="20" x2="20" y2="20"/><rect x="5.5" y="11" width="3" height="7" rx="1"/><rect x="10.5" y="6" width="3" height="12" rx="1"/><rect x="15.5" y="13" width="3" height="5" rx="1"/></svg>',
    key:'<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/></svg>',
    cam:'<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    ck:'<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>'
  };

  /* ── 상태 불러오기 ── */
  var _loading=null, _at=0;
  function applyStatus(r){
    r=r||{};
    var a=r.application||null, m=r.member||null, c=r.company||null;
    B.appStatus=a?a.status:''; B.appNo=a?a.no:''; B.appCompany=a?a.company:''; B.appNote=a?a.note:''; B.appAt=a?a.createdAtMs:0;
    B.memberStatus=m?m.status:''; B.role=m?m.role:''; B.limit=m?m.limit:0;
    B.companyName=c?c.name:''; B.companyStatus=c?c.status:''; B.plus=!!(c&&c.plus); B.code=c?c.code:'';
    if(r.rules) B.rules=r.rules;
    B.active=(B.memberStatus==='active' && B.companyStatus==='active');
    B.loaded=true;
    try{ refreshMembershipBtn(); }catch(e){}
  }
  function fetchStatus(force){
    if(!loggedIn()){ applyStatus({}); B.loaded=false; return Promise.resolve(B); }
    if(!force && _loading) return _loading;
    if(!force && B.loaded && Date.now()-_at<30000) return Promise.resolve(B);
    _at=Date.now();
    _loading=call('bizMyStatus',{}).then(function(r){ applyStatus(r); _loading=null; return B; })
      .catch(function(e){ _loading=null; console.warn('[비즈] 상태', e&&e.message); return B; });
    return _loading;
  }
  window.caroBizRefresh=function(){ return fetchStatus(true); };
  /* ★[v110.109] 로그아웃하거나 다른 계정으로 바뀌면, 앞 계정이 열어 본 회사·직원 정보가 비즈 화면 틀·변수·뒤로가기 목록·열려 있는 창에 남지 않게 지운다
     (앱은 로그아웃해도 페이지를 다시 읽지 않아서, 예전엔 새 계정이 앞 계정의 직원 이름·이용 금액이 담긴 화면으로 돌아갈 수 있었고, 앞 계정이 고른 달로 첫 조회를 했다) */
  var _bizUid='';
  function resetBizUi(){
    try{ stack=[]; SUM=null; SEL_YM=''; F={ staff:'1-5', cert:'' }; _sending=false; }catch(e){}
    try{ SCREENS.forEach(function(id){ var s=$(id); var b=s&&s.querySelector('.bz-body'); if(b) b.innerHTML=''; }); }catch(e){}
    try{ Array.prototype.forEach.call(document.querySelectorAll('.bz-sheet-ov'), function(o){ o.remove(); }); }catch(e){}
  }
  try{ if(typeof window.caroOnAuth==='function') window.caroOnAuth(function(u){ var uid=(u&&u.uid)||''; if(uid!==_bizUid){ _bizUid=uid; resetBizUi(); } if(u) fetchStatus(true); else { applyStatus({}); B.loaded=false; window.__caroPayBiz=false; } }); }catch(e){}

  /* ★[v110.109] 멤버십 화면 비즈 단추 글자 — 이 파일과 멤버십 화면(customer-redesign.js applyCaps)이 같은 글자를 쓴다.
     예전엔 멤버십 화면을 열 때마다 applyCaps 가 '비즈 가입 신청'으로 덮어써서, 신청 중·합류 대기 중인 사람에게도 '가입 신청'으로 보였다 */
  function bizBtnLabel(){ return B.memberStatus==='active' ? '내 비즈 보기' : (B.memberStatus==='pending'||B.appStatus==='pending') ? '신청 상태 보기' : '비즈 가입 신청'; }
  window.caroBizBtnLabel=bizBtnLabel;
  function refreshMembershipBtn(){
    var btn=document.querySelector('#membership-screen .pc-join[data-plan="BIZ"]'); if(!btn || btn.disabled) return;
    btn.textContent = bizBtnLabel();
  }

  /* ── 화면 틀 ── */
  var SCREENS=['biz-intro-screen','biz-apply-screen','biz-status-screen','biz-home-screen','biz-staff-screen','biz-join-screen'];
  var TITLES={'biz-intro-screen':'CARO 비즈','biz-apply-screen':'비즈 가입 신청','biz-status-screen':'신청 상태','biz-home-screen':'내 비즈','biz-staff-screen':'임직원 관리','biz-join-screen':'초대 코드로 합류'};
  function ensureScreens(){
    var ref=$('my-membership-screen')||$('membership-screen'); var parent=ref?ref.parentNode:document.body;
    SCREENS.forEach(function(id){
      if($(id)) return;
      var d=document.createElement('div'); d.id=id; d.className='screen bz-scr';
      d.innerHTML='<div class="bz-top"><button class="bk" type="button" aria-label="뒤로">‹</button><span class="ti">'+TITLES[id]+'</span><span class="rt"></span></div><div class="bz-body"></div>';
      d.querySelector('.bk').onclick=function(){ back(); };
      parent.appendChild(d);
    });
  }
  var stack=[];
  function show(id, noPush){
    ensureScreens();
    var cur=document.querySelector('.screen.active');
    if(!noPush && cur && cur.id!==id) stack.push(cur.id);
    if(stack.length>12) stack=stack.slice(-12);
    if(window.goTo) goTo(id);
  }
  function back(){
    var prev=stack.pop();
    while(prev && !$(prev)) prev=stack.pop();
    var id=prev||'membership-screen';
    /* ★[v110.109] 돌아가는 곳이 비즈 화면이면 다시 그린다 — 임직원 관리에서 승인·내보내기를 하고 돌아오면 홈이 옛 내용이던 것, 신청한 뒤 돌아온 소개 화면에 '가입 신청하기'가 남던 것을 막는다 */
    try{ if(id==='biz-intro-screen') renderIntro(); else if(id==='biz-status-screen') renderStatus(); else if(id==='biz-home-screen') renderHome(); else if(id==='biz-staff-screen') renderStaff(); }catch(e){}
    if(window.goTo) goTo(id);
  }
  function body(id){ ensureScreens(); return $(id).querySelector('.bz-body'); }
  /* 하드웨어 뒤로가기 — 비즈 화면에서는 이전 화면으로 */
  (function(){ var tries=0, iv=setInterval(function(){
    if(typeof window.caroBack==='function' && !window.caroBack.__biz){
      var orig=window.caroBack;
      window.caroBack=function(){ try{ var a=window._goToPend||document.querySelector('.screen.active:not(.exit)')||document.querySelector('.screen.active'); var ov=document.querySelector('.bz-sheet-ov'); if(ov){ ov.remove(); return true; } if(a && /^biz-/.test(a.id)){ back(); return true; } }catch(e){} return orig.apply(this,arguments); };
      window.caroBack.__biz=true; clearInterval(iv);
    } else if(++tries>40) clearInterval(iv);
  },250); })();

  /* ── 열기 : 상태에 맞는 화면으로 ── */
  window.caroBizOpen=function(where){
    ensureScreens();
    if(where==='intro'){ renderIntro(); show('biz-intro-screen'); fetchStatus().then(function(){ renderIntro(); }); return; }
    if(!loggedIn()){ renderIntro(); show('biz-intro-screen'); return; }
    fetchStatus().then(function(){
      if(B.memberStatus==='active'){ renderHome(); show('biz-home-screen'); }
      else if(B.memberStatus==='pending' || B.appStatus==='pending' || B.appStatus==='rejected'){ renderStatus(); show('biz-status-screen'); }
      else { renderIntro(); show('biz-intro-screen'); }
    });
  };

  /* ── ① 소개 ── */
  function renderIntro(){
    var el=body('biz-intro-screen'); var r=B.rules||{};
    var pct=Math.round((r.pct||0.05)*100), pp=Math.round((r.plusPct||0.1)*100), pm=Math.round((r.plusMin||PLUS_MIN)/10000);
    var cta, sub='';
    if(!loggedIn()) cta='<button class="bz-btn pri" data-go="login">로그인하고 신청하기</button>';
    else if(B.memberStatus==='active') cta='<button class="bz-btn pri" data-go="home">내 비즈 열기</button>';
    else if(B.memberStatus==='pending'||B.appStatus==='pending') cta='<button class="bz-btn pri" data-go="status">신청 상태 보기</button>';
    else { cta='<button class="bz-btn pri" data-go="apply">'+(B.appStatus==='rejected'?'다시 신청하기':'비즈 가입 신청하기')+'</button>'; sub='<span class="bz-link" data-go="join">회사에서 초대 코드를 받았어요 ›</span>'; }
    el.innerHTML=
      '<div class="bz-hero"><div class="bz-kick">CARO BIZ</div><h2>업무용 차,<br>필요할 때만 쓰세요</h2><p>차를 사고 유지하는 비용 없이, 쓴 만큼만.<br>회사 카드로 결제하면 카드 영수증이 그대로 비용 증빙이에요.</p>'+
        '<div class="bz-chips"><span>월회비 0원</span><span>대여료 '+pct+'~'+pp+'% 할인</span><span>임직원 '+(r.maxMembers||20)+'명</span></div></div>'+
      '<div class="bz-sh"><h3>비즈 혜택</h3></div>'+
      '<div class="bz-tiles">'+
        tile(IC.tag,'대여료 할인','모든 대여 '+pct+'%<br>많이 쓰면 평일 낮 '+pp+'%')+
        tile(IC.card,'회사 카드 결제','결제할 때 업무용 선택<br>카드 영수증으로 비용 처리')+
        tile(IC.team,'임직원 관리','초대 코드로 합류<br>1인 월 한도 설정')+
        tile(IC.chart,'이용 리포트','월별 · 임직원별 이용<br>할인 받은 금액 확인')+
      '</div>'+
      '<div class="bz-sh"><h3>할인율</h3></div>'+
      '<div class="bz-card bz-tbl"><table><tr><th>대여 시작</th><th>비즈 기본</th><th>비즈 플러스<br><span style="font-weight:600;font-size:.66rem">지난달 '+pm+'만원↑</span></th></tr>'+
        '<tr><td>평일 9~18시</td><td>'+pct+'%</td><td class="hl">'+pp+'%</td></tr><tr><td>그 외 시간 · 주말 · 공휴일</td><td>'+pct+'%</td><td>'+pct+'%</td></tr></table></div>'+
      '<div class="bz-card bz-ex"><b>예시</b> · 평일 오후 4시간 대여료 30,000원이면<br>→ 비즈 기본 <b>28,500원</b> · 비즈 플러스 <b>27,000원</b> <small style="color:#828a95">(보험료·주행요금 별도)</small></div>'+
      '<div class="bz-sh"><h3>이렇게 시작해요</h3></div>'+
      '<div class="bz-card bz-steps">'+
        '<div class="bz-step"><i>1</i><div><b>가입 신청</b><small>회사 정보와 사업자등록증 사진</small></div></div>'+
        '<div class="bz-step"><i>2</i><div><b>승인 (영업일 1~2일)</b><small>사업자 확인 후 알림으로 알려 드려요</small></div></div>'+
        '<div class="bz-step"><i>3</i><div><b>임직원 초대 · 업무용 결제</b><small>초대 코드로 합류 → 결제할 때 \'업무용\'을 고르면 할인</small></div></div></div>'+
      '<div class="bz-sh"><h3>자주 묻는 질문</h3></div>'+
      '<div class="bz-card bz-faq">'+
        '<div><b>개인사업자도 되나요?</b><p>네. 사업자등록증이 있으면 법인·개인사업자 모두 가입할 수 있어요.</p></div>'+
        '<div><b>세금계산서는요?</b><p>회사 카드로 결제하면 카드 영수증이 비용 증빙이라 세금계산서는 따로 나가지 않아요. 월말 일괄 청구(후불)는 상담 후 준비 중이에요.</p></div>'+
        '<div><b>쿠폰이랑 같이 쓸 수 있나요?</b><p>함께 쓰지 않아요. 업무용으로 결제하면 비즈 할인만 적용돼요.</p></div>'+
        '<div><b>보험료·주행요금도 할인되나요?</b><p>할인은 대여료(시간요금)에만 적용돼요. CARO THE BLACK 차량은 제외예요.</p></div></div>'+
      cta+sub+'<div style="height:10px"></div>';
    bindGo(el);
  }
  function tile(ic,t,d){ return '<div class="bz-card bz-tile"><div class="ic">'+ic+'</div><h4>'+t+'</h4><p>'+d+'</p></div>'; }
  function bindGo(el){
    Array.prototype.forEach.call(el.querySelectorAll('[data-go]'), function(b){
      b.onclick=function(){
        var g=b.getAttribute('data-go');
        if(g==='login'){ toast('로그인 후 신청할 수 있어요.'); if(window.goTo) goTo(window._caroLoggedIn?'home-screen':'login-screen'); return; }
        if(g==='apply'){ renderApply(); show('biz-apply-screen'); }
        else if(g==='status'){ renderStatus(); show('biz-status-screen'); }
        else if(g==='home'){ renderHome(); show('biz-home-screen'); }
        else if(g==='join'){ renderJoin(); show('biz-join-screen'); }
        else if(g==='intro'){ renderIntro(); show('biz-intro-screen'); }
        else if(g==='staff'){ renderStaff(); show('biz-staff-screen'); }
        else if(g==='memhome'){ if(window.goTo) goTo('home-screen'); stack=[]; }
      };
    });
  }

  /* ── ② 가입 신청 ── */
  function bizNoOk(s){ var d=String(s||'').replace(/\D/g,''); if(d.length!==10) return false; var w=[1,3,7,1,3,7,1,3,5], sum=0; for(var i=0;i<9;i++) sum+=(+d[i])*w[i]; sum+=Math.floor((+d[8])*5/10); return (10-(sum%10))%10===(+d[9]); }
  function fmtBizNo(v){ var d=String(v||'').replace(/\D/g,'').slice(0,10); return d.length>5?d.slice(0,3)+'-'+d.slice(3,5)+'-'+d.slice(5):d.length>3?d.slice(0,3)+'-'+d.slice(3):d; }
  function fmtPhone(v){ var d=String(v||'').replace(/\D/g,'').slice(0,11); return d.length>7?d.slice(0,3)+'-'+d.slice(3,d.length-4)+'-'+d.slice(-4):d.length>3?d.slice(0,3)+'-'+d.slice(3):d; }
  var F={ staff:'1-5', cert:'' };
  function compress(file){
    return new Promise(function(res, rej){
      var fr=new FileReader();
      fr.onload=function(){ var im=new Image(); im.onload=function(){
        var s=Math.min(1, 1400/Math.max(im.width, im.height)), c=document.createElement('canvas');
        c.width=Math.round(im.width*s); c.height=Math.round(im.height*s); c.getContext('2d').drawImage(im,0,0,c.width,c.height);
        var q=0.82, out=c.toDataURL('image/jpeg', q); while(out.length>850000 && q>0.42){ q-=0.1; out=c.toDataURL('image/jpeg', q); }
        if(out.length>880000) rej(new Error('사진이 너무 커요. 다시 찍어 주세요.')); else res(out);
      }; im.onerror=function(){ rej(new Error('사진을 읽을 수 없어요.')); }; im.src=fr.result; };
      fr.onerror=function(){ rej(new Error('사진을 읽을 수 없어요.')); }; fr.readAsDataURL(file);
    });
  }
  function renderApply(){
    var el=body('biz-apply-screen'); var u=window.userInfo||{};
    F={ staff:'1-5', cert:'' };
    el.innerHTML=
      '<div class="bz-card bz-form">'+
        fg('회사 이름 (상호)','<input class="bz-in" id="bzCo" maxlength="60" placeholder="예) 주식회사 카로상사">')+
        fg('사업자등록번호','<input class="bz-in" id="bzNo" inputmode="numeric" maxlength="12" placeholder="000-00-00000"><div class="bz-hint" id="bzNoH">숫자 10자리</div>')+
        fg('대표자 이름 <em>(선택)</em>','<input class="bz-in" id="bzCeo" maxlength="30">')+
        fg('사업자등록증 사진','<label class="bz-up" for="bzFile"><span class="th" id="bzTh">'+IC.cam+'</span><span style="display:block;flex:1;min-width:0"><b id="bzUpT" style="display:block">사진 찍기 / 앨범에서 선택</b><small>글자가 잘 보이게 찍어 주세요</small></span></label><input type="file" id="bzFile" accept="image/*" style="display:none">')+
        fg('담당자 이름','<input class="bz-in" id="bzNm" maxlength="30" value="'+esc(u.name||'')+'">')+
        fg('담당자 휴대폰','<input class="bz-in" id="bzPh" inputmode="tel" maxlength="13" value="'+esc(fmtPhone(u.phone||''))+'" placeholder="010-0000-0000">')+
        fg('담당자 이메일','<input class="bz-in" id="bzEm" inputmode="email" maxlength="80" value="'+esc(u.email||'')+'" placeholder="name@company.co.kr">')+
        fg('이용할 임직원 수','<div class="bz-opt" id="bzStaff"><button type="button" data-v="1-5" class="on">1~5명</button><button type="button" data-v="6-10">6~10명</button><button type="button" data-v="11-20">11~20명</button></div>')+
        fg('결제 방식','<div class="bz-pay"><div class="bz-po on"><span class="bz-rd"></span><span><b>회사 카드(법인카드) 결제</b><small>결제할 때 업무용 선택 · 카드 영수증으로 비용 처리</small></span></div><div class="bz-po off"><span class="bz-rd"></span><span><b>월말 일괄 청구 (후불)</b><small>상담 후 준비 중 · 지금은 선택할 수 없어요</small></span></div></div>')+
        '<div class="bz-agree"><label><input type="checkbox" id="bzA1"><span class="bx">'+IC.ck+'</span><span class="tx">CARO 비즈 이용 조건에 동의합니다 (필수)<br><small style="color:#828a95">할인은 대여료에만 · 회사 관리자는 임직원의 업무용 이용 내역(차량·시간·금액)을 볼 수 있어요</small></span></label>'+
          '<label><input type="checkbox" id="bzA2"><span class="bx">'+IC.ck+'</span><span class="tx">사업자·담당자 정보 수집·이용 동의 (필수)<br><small style="color:#828a95">회사명·사업자번호·담당자 연락처·사업자등록증 — 비즈 심사·운영 목적, 해지 후 1년 보관</small></span></label></div>'+
      '</div>'+
      '<button class="bz-btn pri" id="bzSend">신청하기</button>'+
      '<div class="bz-note">신청서는 운영팀이 확인 후 영업일 1~2일 안에 승인해요.</div>';
    var no=$('bzNo'), h=$('bzNoH');
    no.oninput=function(){ var v=fmtBizNo(no.value); if(v!==no.value) no.value=v; var d=v.replace(/\D/g,''); if(d.length<10){ no.className='bz-in'; h.className='bz-hint'; h.textContent='숫자 10자리'; } else if(bizNoOk(d)){ no.className='bz-in good'; h.className='bz-hint good'; h.textContent='✓ 올바른 번호예요'; } else { no.className='bz-in bad'; h.className='bz-hint bad'; h.textContent='번호를 다시 확인해 주세요'; } };
    var ph=$('bzPh'); ph.oninput=function(){ var v=fmtPhone(ph.value); if(v!==ph.value) ph.value=v; };
    Array.prototype.forEach.call($('bzStaff').children, function(b){ b.onclick=function(){ F.staff=b.getAttribute('data-v'); Array.prototype.forEach.call($('bzStaff').children,function(x){ x.classList.toggle('on', x===b); }); }; });
    $('bzFile').onchange=function(){ var f=this.files&&this.files[0]; if(!f) return; $('bzUpT').textContent='사진 줄이는 중…';
      compress(f).then(function(d){ F.cert=d; $('bzTh').style.backgroundImage='url('+d+')'; $('bzTh').innerHTML=''; $('bzUpT').textContent='사진 올림 · 다시 찍으려면 누르세요'; })
        .catch(function(e){ F.cert=''; $('bzUpT').textContent='사진 찍기 / 앨범에서 선택'; toast(e.message); }); };
    $('bzSend').onclick=submitApply;
  }
  function fg(l, inner){ return '<div class="bz-fg"><label>'+l+'</label>'+inner+'</div>'; }
  var _sending=false;
  function submitApply(){
    if(_sending) return;
    var d={ company:$('bzCo').value.trim(), bizNo:$('bzNo').value.replace(/\D/g,''), ceo:$('bzCeo').value.trim(), contactName:$('bzNm').value.trim(),
      contactPhone:$('bzPh').value.replace(/\D/g,''), contactEmail:$('bzEm').value.trim(), staff:F.staff, cert:F.cert, agree:!!($('bzA1').checked&&$('bzA2').checked) };
    var bad = d.company.length<2?'회사 이름을 입력해 주세요.' : !bizNoOk(d.bizNo)?'사업자등록번호를 다시 확인해 주세요.' : !d.cert?'사업자등록증 사진을 올려 주세요.'
      : d.contactName.length<2?'담당자 이름을 입력해 주세요.' : !/^01\d{8,9}$/.test(d.contactPhone)?'담당자 휴대폰 번호를 확인해 주세요.' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.contactEmail)?'담당자 이메일을 확인해 주세요.'
      : !d.agree?'필수 동의 두 가지에 체크해 주세요.' : '';
    if(bad){ toast(bad); return; }
    _sending=true; var b=$('bzSend'); b.disabled=true; b.textContent='보내는 중…';
    call('bizApply', d).then(function(r){ _sending=false; B.appStatus='pending'; B.appNo=r&&r.no||''; B.appCompany=d.company; B.appAt=Date.now(); B.appStaff=d.staff;
      return fetchStatus(true).then(function(){ renderStatus(true); stack=stack.filter(function(x){ return x!=='biz-apply-screen' && x!=='biz-status-screen'; }); show('biz-status-screen', true); });
    }).catch(function(e){ _sending=false; b.disabled=false; b.textContent='신청하기'; toast(errMsg(e,'신청을 보내지 못했어요.')); });
  }

  /* ── ③ 신청 상태 ── */
  function fmtD(ms){ if(!ms) return ''; var d=new Date(ms), w='일월화수목금토'[d.getDay()], p=function(n){return n<10?'0'+n:n;}; return (d.getMonth()+1)+'월 '+d.getDate()+'일 ('+w+') '+p(d.getHours())+':'+p(d.getMinutes()); }
  function renderStatus(justSent){
    var el=body('biz-status-screen');
    var memPending=B.memberStatus==='pending', rej=B.appStatus==='rejected';
    var head = memPending ? ['회사 관리자 승인 대기 중', esc(B.companyName||'회사')+' 관리자가 승인하면 업무용 결제를 쓸 수 있어요.']
      : rej ? ['신청이 승인되지 않았어요', (B.appNote?'사유 : '+esc(B.appNote)+'<br>':'')+'내용을 고쳐 다시 신청하거나 고객센터로 문의해 주세요.']
      : [justSent?'신청이 접수됐어요':'신청 확인 중이에요', '영업일 1~2일 안에 사업자 확인 후<br>앱 알림으로 알려 드려요.'];
    var tl = memPending
      ? tli('ok','합류 요청','초대 코드 입력')+tli('now','관리자 승인 대기','회사 관리자에게 알림을 보냈어요')+tli('wait','업무용 결제 시작','')
      : rej ? tli('ok','신청 접수',fmtD(B.appAt))+tli('no','승인되지 않음','')+tli('wait','다시 신청','')
      : tli('ok','신청 접수',fmtD(B.appAt))+tli('now','사업자 확인 중','보통 영업일 1~2일')+tli('wait','승인 · 비즈 계정 개설','승인되면 초대 코드가 생겨요')+tli('wait','임직원 초대 · 이용 시작','');
    el.innerHTML='<div class="bz-done"><div class="big">'+(rej?'<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>':IC.ck)+'</div><h2>'+head[0]+'</h2><p>'+head[1]+'</p></div>'+
      '<div class="bz-card bz-tl">'+tl+'</div>'+
      (memPending?'':'<div class="bz-card bz-sum"><div><span>신청 번호</span><b>'+esc(B.appNo||'-')+'</b></div><div><span>회사</span><b>'+esc(B.appCompany||'-')+'</b></div><div><span>결제 방식</span><b>회사 카드(법인카드)</b></div></div>')+
      (rej?'<button class="bz-btn pri" data-go="apply">다시 신청하기</button>':'')+
      (memPending?'<button class="bz-btn sec" id="bzLeave">합류 요청 취소</button>':'')+
      '<button class="bz-btn '+(rej||memPending?'sec':'pri')+'" data-go="memhome">홈으로</button>';
    bindGo(el);
    var lv=$('bzLeave'); if(lv) lv.onclick=function(){ call('bizLeave',{}).then(function(){ toast('합류 요청을 취소했어요.'); return fetchStatus(true); }).then(function(){ renderIntro(); show('biz-intro-screen', true); }).catch(function(e){ toast(errMsg(e)); }); };
  }
  function tli(c,t,s){ return '<div class="bz-tli '+c+'"><span class="dt"></span><div><b>'+t+'</b>'+(s?'<small>'+s+'</small>':'')+'</div></div>'; }

  /* ── ④ 내 비즈 ── */
  var SUM=null, SEL_YM='';
  function ymLabel(ym){ return String(ym).slice(0,4)+'년 '+(+String(ym).slice(4,6))+'월'; }
  function ymOfDate(d){ var p=function(n){return n<10?'0'+n:''+n;}; return d.getFullYear()+p(d.getMonth()+1); }
  function rideYm(r){ var d=new Date(r.start); return isNaN(d.getTime())?'':ymOfDate(d); }
  function fmtRide(r){ var s=new Date(r.start), e=new Date(r.end), p=function(n){return n<10?'0'+n:n;}; if(isNaN(s.getTime())) return ''; return (s.getMonth()+1)+'/'+s.getDate()+' ('+'일월화수목금토'[s.getDay()]+') '+p(s.getHours())+':'+p(s.getMinutes())+(isNaN(e.getTime())?'':'~'+p(e.getHours())+':'+p(e.getMinutes())); }
  function renderHome(){
    var el=body('biz-home-screen');
    el.innerHTML='<div class="bz-empty" style="padding-top:60px">불러오는 중…</div>';
    call('bizSummary', SEL_YM?{ym:SEL_YM}:{}).then(function(r){ SUM=r; SEL_YM=r.ym; paintHome(); }).catch(function(e){
      el.innerHTML='<div class="bz-empty" style="padding-top:60px">'+esc(errMsg(e,'내 비즈를 불러오지 못했어요.'))+'</div><button class="bz-btn sec" data-go="intro">비즈 안내 보기</button>'; bindGo(el); });
  }
  function paintHome(){
    var el=body('biz-home-screen'), r=SUM||{}, c=r.company||{}, me=r.me||{}, admin=me.role==='admin';
    var thisYm=ymOfDate(new Date()), rides=(r.rides||[]).filter(function(x){ return !x.cancelled; });
    var mRides=rides.filter(function(x){ return rideYm(x)===thisYm; }), saved=mRides.reduce(function(a,x){ return a+(x.bizAmt||0); },0);
    var tm=(r.thisMonth&&r.thisMonth.amount)||0, left=Math.max(0, PLUS_MIN-tm), pctBar=Math.min(100, Math.round(tm/PLUS_MIN*100));
    var h='<div class="bz-co"><div><h2>'+esc(c.name||'회사')+'</h2><p>'+(admin?'관리자':'임직원')+' · '+esc(myName()||'')+'</p></div><span class="bz-badge'+(c.plus?'':' lt')+'">'+(c.plus?'비즈 플러스':'비즈 기본')+'</span></div>';
    if(admin){
      h+='<div class="bz-mon"><div class="l">'+(+thisYm.slice(4))+'월 회사 업무용 이용</div><div class="v">'+won(tm)+'</div><div class="g"><div>할인 받은 금액<b>'+(saved?'−'+won(saved):'0원')+'</b></div><div>이용 횟수<b>'+((r.thisMonth&&r.thisMonth.count)||0)+'건</b></div></div></div>'+
        '<div class="bz-card bz-gauge"><div class="t">'+(left?'다음 달 플러스 할인까지':'다음 달도 플러스 할인 확정')+'<span>'+(left?won(left)+' 더':'✓')+'</span></div><div class="bz-bar"><i style="width:'+pctBar+'%"></i></div><p>이번 달 업무용 이용이 '+Math.round(PLUS_MIN/10000)+'만원 이상이면 다음 달 평일 9~18시에 시작하는 대여가 '+Math.round(((r.rules&&r.rules.plusPct)||0.1)*100)+'% 할인돼요.</p></div>'+
        '<div class="bz-qa"><button data-go="staff">'+IC.team+'임직원'+((r.members||[]).some(function(m){return m.status==='pending';})?' <span class="bz-tg wt">승인</span>':'')+'</button><button data-go="staff">'+IC.key+'초대 코드</button><button id="bzToRep">'+IC.chart+'월별 리포트</button></div>';
    } else {
      var lim=me.limit||0, used=(me.usage&&me.usage.amount)||0;
      h+='<div class="bz-mon"><div class="l">이번 달 내 업무용 이용</div><div class="v">'+won(used)+'</div><div class="g"><div>1인 월 한도<b>'+(lim?won(lim):'없음')+'</b></div><div>지금 할인<b>'+(c.plus?'평일 낮 '+Math.round(((r.rules&&r.rules.plusPct)||0.1)*100)+'%':Math.round(((r.rules&&r.rules.pct)||0.05)*100)+'%')+'</b></div></div></div>';
    }
    h+='<div class="bz-card bz-ex">결제할 때 <b>\'업무용\'</b>을 고르면 비즈 할인이 적용되고, 토스 결제창에서 회사 카드(법인카드)로 결제하면 카드 영수증이 비용 증빙이에요.</div>';
    h+='<div class="bz-sh" id="bzRep"><h3>월별 이용</h3></div><div class="bz-msel" id="bzMsel">'+(r.months||[]).map(function(m){ return '<button data-ym="'+m.ym+'" class="'+(m.ym===SEL_YM?'on':'')+'">'+(+String(m.ym).slice(4))+'월</button>'; }).join('')+'</div>';
    var sm=(r.months||[]).filter(function(m){ return m.ym===SEL_YM; })[0]||{amount:0,count:0};
    var selRides=rides.filter(function(x){ return rideYm(x)===SEL_YM; });
    h+='<div class="bz-kpi"><div class="bz-card"><small>'+ymLabel(SEL_YM)+' 이용 금액</small><b>'+won(admin?sm.amount:selRides.reduce(function(a,x){return a+x.total;},0))+'</b></div><div class="bz-card"><small>할인 받은 금액</small><b class="pos">−'+won(selRides.reduce(function(a,x){return a+(x.bizAmt||0);},0))+'</b></div></div>';
    if(admin && (r.members||[]).length){
      var mem=(r.members||[]).filter(function(m){return m.status==='active';}).sort(function(a,b){return (b.usage||0)-(a.usage||0);});
      h+='<div class="bz-sh"><h3>임직원별</h3></div><div class="bz-card bz-list">'+(mem.length?mem.map(function(m){ return '<div class="bz-li"><span class="bz-av">'+esc((m.name||'?').slice(0,1))+'</span><div class="m"><b>'+esc(m.name||m.email||'임직원')+(m.role==='admin'?'<span class="bz-tg ad">관리자</span>':'')+'</b><small>'+(m.limit?'한도 '+won(m.limit):'한도 없음')+'</small></div><div class="a">'+won(m.usage||0)+'</div></div>'; }).join(''):'<div class="bz-empty">아직 임직원이 없어요</div>')+'</div>';
    }
    h+='<div class="bz-sh"><h3>'+(admin?'업무용 이용 내역':'내 업무용 이용 내역')+'</h3></div><div class="bz-card bz-list">'+(selRides.length?selRides.slice(0,30).map(function(x){
      return '<div class="bz-li"><span class="bz-av">'+esc((x.name||'?').slice(0,1))+'</span><div class="m"><b>'+(admin?esc(x.name||'임직원')+' · ':'')+esc(x.car||'차량')+'</b><small>'+fmtRide(x)+'</small></div><div class="a">'+won(x.total)+(x.bizAmt?'<small>−'+won(x.bizAmt)+'</small>':'')+'</div></div>'; }).join(''):'<div class="bz-empty">이 달의 업무용 이용이 없어요</div>')+'</div>';
    if(!admin) h+='<button class="bz-btn sec" id="bzLeave2">회사 비즈에서 나가기</button>';
    h+='<div class="bz-note">할인은 대여료에만 적용 · 취소·환불되면 이용 금액에서 빠져요.</div>';
    el.innerHTML=h; bindGo(el);
    Array.prototype.forEach.call(el.querySelectorAll('#bzMsel button'), function(b){ b.onclick=function(){ SEL_YM=b.getAttribute('data-ym'); renderHome(); }; });
    var rp=$('bzToRep'); if(rp) rp.onclick=function(){ var t=$('bzRep'); if(t) t.scrollIntoView({behavior:'smooth', block:'start'}); };
    var lv=$('bzLeave2'); if(lv) lv.onclick=function(){ confirmSheet('회사 비즈에서 나갈까요?', '나가면 업무용 결제와 비즈 할인을 쓸 수 없어요. 다시 합류하려면 초대 코드가 필요해요.', '나가기', function(){
      call('bizLeave',{}).then(function(){ toast('회사 비즈에서 나왔어요.'); return fetchStatus(true); }).then(function(){ renderIntro(); stack=[]; show('biz-intro-screen', true); }).catch(function(e){ toast(errMsg(e)); }); }); };
  }

  /* ── ⑤ 임직원 관리 (관리자) ── */
  function copyText(t){
    var done=function(){ toast('복사했어요 : '+t); };
    try{ if(navigator.clipboard && navigator.clipboard.writeText){ navigator.clipboard.writeText(t).then(done, fb); return; } }catch(e){}
    fb();
    function fb(){ try{ var ta=document.createElement('textarea'); ta.value=t; ta.style.cssText='position:fixed;left:-9999px;top:0;'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); }catch(e){ toast('초대 코드 : '+t); } }
  }
  function renderStaff(){
    var el=body('biz-staff-screen');
    el.innerHTML='<div class="bz-empty" style="padding-top:60px">불러오는 중…</div>';
    call('bizSummary',{}).then(function(r){ SUM=r; paintStaff(); }).catch(function(e){ el.innerHTML='<div class="bz-empty" style="padding-top:60px">'+esc(errMsg(e))+'</div>'; });
  }
  function paintStaff(){
    var el=body('biz-staff-screen'), r=SUM||{}, c=r.company||{}, mem=(r.members||[]);
    var max=(r.rules&&r.rules.maxMembers)||20, cnt=mem.filter(function(m){return m.status==='active'||m.status==='pending';}).length;
    var rt=$('biz-staff-screen').querySelector('.bz-top .rt'); if(rt) rt.textContent=cnt+'/'+max;
    var msg='CARO 비즈 초대 코드 : '+(c.code||'')+'\nCARO 앱 → 멤버십 → 법인(비즈) → "회사에서 초대 코드를 받았어요"에 입력해 주세요.';
    var h='<div class="bz-inv"><div class="l">초대 코드 — 직원이 앱에서 입력하면 합류 요청이 와요</div><div class="code">'+esc(c.code||'-')+'</div><div class="row"><button class="w" id="bzShare">공유하기</button><button class="d" id="bzCopy">코드 복사</button></div></div>';
    var pend=mem.filter(function(m){return m.status==='pending';}), act=mem.filter(function(m){return m.status==='active';});
    if(pend.length) h+='<div class="bz-sh"><h3>승인 대기 '+pend.length+'명</h3></div><div class="bz-card bz-list">'+pend.map(function(m){ return '<div class="bz-li"><span class="bz-av">'+esc((m.name||'?').slice(0,1))+'</span><div class="m"><b>'+esc(m.name||'이름 없음')+'</b><small>'+esc(m.email||'')+'</small></div><button class="bz-mini pri" data-ap="'+esc(m.uid)+'">승인</button><button class="bz-mini warn" data-rm="'+esc(m.uid)+'">거절</button></div>'; }).join('')+'</div>';
    h+='<div class="bz-sh"><h3>임직원 '+act.length+'명</h3></div><div class="bz-card bz-list">'+act.map(function(m){ var adm=m.role==='admin';
      return '<div class="bz-li"><span class="bz-av">'+esc((m.name||'?').slice(0,1))+'</span><div class="m"><b>'+esc(m.name||m.email||'임직원')+(adm?'<span class="bz-tg ad">관리자</span>':'')+'</b><small>이번 달 '+won(m.usage||0)+(m.limit?' / 한도 '+won(m.limit):' · 한도 없음')+'</small></div>'+(adm?'':'<button class="bz-mini" data-lim="'+esc(m.uid)+'" data-cur="'+(m.limit||0)+'" data-nm="'+esc(m.name||'')+'">한도</button><button class="bz-mini warn" data-rm="'+esc(m.uid)+'">내보내기</button>')+'</div>'; }).join('')+'</div>';
    h+='<div class="bz-note">한도를 넘으면 그 직원은 업무용으로 결제할 수 없어요 (개인 결제는 가능).<br>내보낸 직원은 다시 합류하려면 초대 코드가 필요해요.</div>';
    el.innerHTML=h;
    $('bzCopy').onclick=function(){ copyText(c.code||''); };
    $('bzShare').onclick=function(){ try{ if(navigator.share){ navigator.share({ title:'CARO 비즈 초대', text:msg }).catch(function(){}); return; } }catch(e){} copyText(msg); };
    Array.prototype.forEach.call(el.querySelectorAll('[data-ap]'), function(b){ b.onclick=function(){ member(b.getAttribute('data-ap'),'approve'); }; });
    Array.prototype.forEach.call(el.querySelectorAll('[data-rm]'), function(b){ b.onclick=function(){ var id=b.getAttribute('data-rm'); confirmSheet('정말 내보낼까요?','이 직원은 업무용 결제를 더 이상 쓸 수 없어요.','내보내기', function(){ member(id,'remove'); }); }; });
    Array.prototype.forEach.call(el.querySelectorAll('[data-lim]'), function(b){ b.onclick=function(){ limitSheet(b.getAttribute('data-lim'), +b.getAttribute('data-cur')||0, b.getAttribute('data-nm')); }; });
  }
  function member(uid, action, limit){
    return call('bizMember', { uid:uid, action:action, limit:limit }).then(function(){ toast(action==='approve'?'승인했어요.':action==='remove'?'내보냈어요.':'한도를 바꿨어요.'); renderStaff(); }).catch(function(e){ toast(errMsg(e)); });
  }
  function sheet(html){ var ov=document.createElement('div'); ov.className='bz-sheet-ov'; ov.innerHTML='<div class="bz-sheet">'+html+'</div>'; ov.addEventListener('click', function(e){ if(e.target===ov) ov.remove(); }); document.body.appendChild(ov); return ov; }
  function confirmSheet(t, p, ok, fn){ var ov=sheet('<h4>'+esc(t)+'</h4><p>'+esc(p)+'</p><div class="row2"><button class="bz-btn sec" data-x>취소</button><button class="bz-btn pri" data-ok>'+esc(ok)+'</button></div>');
    ov.querySelector('[data-x]').onclick=function(){ ov.remove(); }; ov.querySelector('[data-ok]').onclick=function(){ ov.remove(); fn(); }; }
  function limitSheet(uid, cur, nm){
    var ov=sheet('<h4>'+esc(nm||'임직원')+' 월 한도</h4><p>한 달 업무용 결제 금액의 한도예요. 0이면 한도 없음.</p><input class="bz-in" id="bzLimIn" inputmode="numeric" value="'+(cur?cur.toLocaleString('ko-KR'):'0')+'"><div class="bz-opt" style="margin-top:10px"><button type="button" data-v="0">없음</button><button type="button" data-v="300000">30만</button><button type="button" data-v="500000">50만</button><button type="button" data-v="1000000">100만</button></div><div class="row2"><button class="bz-btn sec" data-x>취소</button><button class="bz-btn pri" data-ok>저장</button></div>');
    var inp=ov.querySelector('#bzLimIn'); inp.oninput=function(){ var d=inp.value.replace(/\D/g,''); inp.value=d?(+d).toLocaleString('ko-KR'):''; };
    Array.prototype.forEach.call(ov.querySelectorAll('[data-v]'), function(b){ b.onclick=function(){ inp.value=(+b.getAttribute('data-v')).toLocaleString('ko-KR'); }; });
    ov.querySelector('[data-x]').onclick=function(){ ov.remove(); };
    ov.querySelector('[data-ok]').onclick=function(){ var v=+inp.value.replace(/\D/g,'')||0; ov.remove(); member(uid,'limit',v); };
  }

  /* ── ⑥ 초대 코드로 합류 ── */
  function renderJoin(){
    var el=body('biz-join-screen');
    el.innerHTML='<div class="bz-done"><div class="big">'+IC.key+'</div><h2>초대 코드 입력</h2><p>회사 관리자에게 받은 8자리 코드를 넣어 주세요.<br>관리자가 승인하면 업무용 결제를 쓸 수 있어요.</p></div>'+
      '<div class="bz-card bz-form"><div class="bz-fg"><label>초대 코드</label><input class="bz-in" id="bzCode" placeholder="XXXX-XXXX" autocapitalize="characters" style="font-size:1.3rem;letter-spacing:.14em;text-align:center;"></div></div>'+
      '<button class="bz-btn pri" id="bzJoinGo">합류 요청</button>';
    var ci=$('bzCode'); ci.oninput=function(){
      /* ★[v110.109] '공유하기'로 받은 문구(CARO 비즈 초대 코드 : ABCD-EFGH …)를 통째로 붙여넣어도 코드만 넣는다 — 예전엔 칸이 9글자에서 잘려 'CARO' 만 들어갔다 */
      var raw=ci.value, m=raw.match(/(?:^|[^A-Za-z0-9])([A-Za-z0-9]{4})-([A-Za-z0-9]{4})(?![A-Za-z0-9])/);
      var d=(m?(m[1]+m[2]):raw.replace(/[^A-Za-z0-9]/g,'')).toUpperCase().slice(0,8); var v=d.length>4?d.slice(0,4)+'-'+d.slice(4):d; if(v!==ci.value) ci.value=v; };
    $('bzJoinGo').onclick=function(){
      var code=ci.value.replace(/[^A-Z0-9]/gi,''); if(code.length!==8){ toast('초대 코드 8자리를 확인해 주세요.'); return; }
      if(!loggedIn()){ toast('로그인 후 합류할 수 있어요.'); return; }
      var b=this; b.disabled=true;
      call('bizJoin',{code:code}).then(function(r){ toast((r&&r.company?r.company+' — ':'')+'합류 요청을 보냈어요.'); return fetchStatus(true); })
        .then(function(){ renderStatus(); stack=stack.filter(function(x){ return x!=='biz-join-screen' && x!=='biz-status-screen'; }); show('biz-status-screen', true); })
        .catch(function(e){ b.disabled=false; toast(errMsg(e)); });
    };
  }

  /* ── 결제 화면 : 업무용 / 개인 ── */
  function pctFor(start){
    var r=B.rules||{}, d=(start instanceof Date)?start:new Date(start);
    if(isNaN(d.getTime())) return r.pct||0.05;
    var hol=false; try{ hol=typeof window.caroIsHoliday==='function'?!!window.caroIsHoliday(d):false; }catch(e){}
    var kk=new Date(d.getTime()+9*3600*1000), day=kk.getUTCDay(), h=kk.getUTCHours();   /* ★[v110.109] 서버(bizDayHour)처럼 한국 시간 기준 — 폰의 시간대와 상관없이 같은 할인율 */
    return (B.plus && day>=1 && day<=5 && !hol && h>=9 && h<18) ? (r.plusPct||0.10) : (r.pct||0.05);
  }
  window.caroBizPct=pctFor;
  window.caroBizDiscount=function(carCost, start){
    try{
      if(!(window.__caroPayBiz && B.active)) return 0;
      if(window.selectedCar && window.selectedCar.isBlackLabel) return 0;
      return Math.round((Number(carCost)||0)*pctFor(start));
    }catch(e){ return 0; }
  };
  function repaintTotal(){
    var pd=window._payData; if(!pd || pd.carCost==null) return;
    var bizAmt=window.caroBizDiscount(pd.carCost, pd.start);
    var free=bizAmt?0:((typeof window.caroFirstFreeAmt==='function')?(Number(window.caroFirstFreeAmt(pd.car, pd.hrs))||0):0);
    var total=Math.max(0,(pd.carCost||0)+(pd.insCost||0)-free-bizAmt);
    pd.biz=bizAmt; pd.free=free; pd.total=total;
    var ptr=$('pay-total-row');
    if(ptr) ptr.textContent='총 결제 금액: '+total.toLocaleString()+'원'+(bizAmt>0?' (비즈 할인 '+bizAmt.toLocaleString()+'원 적용)':(free>0?' (첫 1시간 무료 적용 · 보험료 별도)':''))+((pd.bh!=null&&pd.bh<pd.hrs)?' · 하루 최대 10시간 요금':'');
  }
  window.caroBizPayPaint=function(){
    var ps=$('payment-screen'); if(!ps) return;
    var box=$('bz-pay');
    var ok=B.active && !(window.selectedCar && window.selectedCar.isBlackLabel);
    if(!ok){ if(box) box.remove(); window.__caroPayBiz=false; return; }
    if(!box){
      var anchor=$('pay-total-row'); if(!anchor) return;
      box=document.createElement('div'); box.id='bz-pay';
      anchor.parentNode.insertBefore(box, anchor.nextSibling);
    }
    if(window.__caroPayBiz==null){ try{ window.__caroPayBiz=localStorage.getItem('caro_biz_pay')==='1'; }catch(e){ window.__caroPayBiz=false; } }
    var pd=window._payData||{}, pc=Math.round(pctFor(pd.start)*100);
    box.innerHTML='<div class="lb">이번 대여는<span>'+esc(B.companyName||'CARO 비즈')+'</span></div>'+
      '<div class="sg"><button type="button" data-b="1" class="'+(window.__caroPayBiz?'on':'')+'">업무용 (비즈)</button><button type="button" data-b="0" class="'+(window.__caroPayBiz?'':'on')+'">개인</button></div>'+
      '<div class="ds">'+(window.__caroPayBiz?'대여료 <b>'+pc+'% 할인</b> · 토스 결제창에서 <b>회사 카드</b>로 결제하세요 (카드 영수증 = 비용 증빙)':'일반 요금 · 내 카드로 결제 (첫 1시간 무료 대상이면 그대로 적용)')+'</div>';
    Array.prototype.forEach.call(box.querySelectorAll('[data-b]'), function(b){ b.onclick=function(){ window.__caroPayBiz=b.getAttribute('data-b')==='1'; try{ localStorage.setItem('caro_biz_pay', window.__caroPayBiz?'1':'0'); }catch(e){} window.caroBizPayPaint(); }; });
    try{ var lb=$('pay-selected-label'); if(lb && /\/\s*(개인|업무용)\s*$/.test(lb.textContent)) lb.textContent=lb.textContent.replace(/\/\s*(개인|업무용)\s*$/, '/ '+(window.__caroPayBiz?'업무용':'개인')); }catch(e){}
    repaintTotal();
  };
  /* '내 멤버십' — 비즈 회원·신청 중이면 내 비즈로 안내 (상태가 늦게 와도 다시 그림) */
  function paintMy(){
    var bd=$('myMbsBody'); if(!bd) return;
    if(!(B.memberStatus==='active'||B.memberStatus==='pending'||B.appStatus==='pending')) return;
    bd.innerHTML='<div class="mm-empty"><div class="ic">🏢</div><div class="msg">'+(B.memberStatus==='active'?(esc(B.companyName||'회사')+' · CARO 비즈 이용 중'):'CARO 비즈 '+(B.memberStatus==='pending'?'관리자 승인 대기 중':'신청 확인 중'))+'</div>'+
      '<button class="gob" type="button" id="bzMyGo">내 비즈 보기</button></div>';
    var g=$('bzMyGo'); if(g) g.onclick=function(){ window.caroBizOpen(); };
  }
  /* 결제 화면에 들어올 때마다 (상태가 늦게 와도) 다시 그린다 */
  if(typeof window.goTo==='function' && !window.goTo.__caroBiz){
    var _g=window.goTo;
    window.goTo=function(id){ var r=_g.apply(this, arguments);
      try{
        if(id==='payment-screen'){ fetchStatus().then(function(){ window.caroBizPayPaint(); }); }
        if(id==='membership-screen' || id==='my-membership-screen'){ fetchStatus().then(function(){ refreshMembershipBtn(); if(id==='my-membership-screen') paintMy(); }); }
      }catch(e){}
      return r; };
    window.goTo.__caroBiz=true;
  }
  console.log('[비즈] ✅ CARO 비즈 v1 (신청 · 내 비즈 · 임직원 · 업무용 결제)');
})();
