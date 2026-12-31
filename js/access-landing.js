/**
 * 9Pay 비로그인 첫 화면(로그인 랜딩) (2026-11-11).
 * 비로그인 방문자가 한 브라우저 세션에서 처음 보는 화면 위에 사용자 지정 배경 사진과 함께 덮는다.
 * 상단 메뉴는 공개 4개 화면, [로그인]을 누르면 Google·네이버·카카오(블로그 관리자) 선택.
 * 기존 가로형 랜딩 크기에 버핏 헌정 패널을 표시한다. 인증·비회원 진입 계약은 유지한다.
 * 판정은 NineAccess가 한다: 로그인한 사용자·관리자에게는 보이지 않고, 이 파일은 표시만 맡는다.
 * 카카오는 사이트 회원 로그인이 아니라 기존 티스토리 관리자 로그인(.nav-manage-btn)으로 연결한다.
 */
(function (global) {
  'use strict';
  if (global.NineLanding) return;
  var doc = global.document;
  var SEEN_KEY = 'nine_landing_seen';
  var API = 'https://goodbyestar.cloud';
  var root = null;

  var CSS =
    'html.nine-landing-open,html.nine-landing-open body{overflow:hidden}' +
    '.nl{position:fixed;inset:0;z-index:2147000000;box-sizing:border-box;display:flex;overflow:auto;padding:clamp(16px,4vw,56px);background:#eee8dc;color:#24231f;font-family:var(--font-ui,"Pretendard Variable",system-ui,sans-serif)}' +
    '.nl-layout{box-sizing:border-box;display:grid;grid-template-columns:minmax(340px, .82fr) minmax(0, 1.9fr);width:min(1360px,100%);margin:auto;background:#f7f0e4;border:1px solid #fff8ed;border-radius:22px;padding:10px;box-shadow:0 18px 45px rgba(93,69,37,.19)}' +
    '.nl-login-panel{display:flex;flex-direction:column;justify-content:center;padding:clamp(22px,3vw,44px)}' +
    '.nl-logo{font-size:18px;font-weight:700;margin-bottom:32px;color:#292721}' +
    '.nl-title,.nl-sub{font-family:inherit;font-size:16px;font-weight:700;line-height:1.65}.nl-title{margin:0}' +
    '.nl-sub{margin:12px 0 26px;color:#554d40;word-break:keep-all}' +
    '.nl-actions{display:grid;gap:10px}' +
    '.nl-btn{box-sizing:border-box;width:100%;min-height:48px;border:1px solid #07535b;border-radius:12px;box-shadow:0 4px 10px rgba(93,69,37,.15),inset 0 1px rgba(255,255,255,.35);font:inherit;font-weight:700;cursor:pointer;padding:10px 14px}' +
    '.nl-btn.primary{background:#07535b;color:#fff}.nl-btn.primary:hover{background:#09616a}' +
    '.nl-btn.ghost{background:#f4ebdc;border-color:#ded1bb;color:#292721}.nl-btn.ghost:hover{background:#ebe0cd}' +
    '.nl-btn:focus-visible,.nl-x:focus-visible,.nl-pv:focus-visible{outline:2px solid #07535b;outline-offset:3px}' +
    '.nl-visual{position:relative;min-width:0;margin:0;align-self:stretch;overflow:hidden;border-radius:14px;background:#2f4466;aspect-ratio:16/9}' +
    '.nl-sketch{position:absolute;inset:0;width:100%;height:100%;display:block;object-fit:cover;object-position:50% 30%;opacity:0;transition:opacity .35s ease}.nl-sketch.is-ready{opacity:1}@media (prefers-reduced-motion:reduce){.nl-sketch{transition:none}}' +
    '.nl-modal{position:fixed;inset:0;color:#292721;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(25,29,28,.48)}' +
    '.nl-modal[hidden]{display:none}' +
    '.nl-card{position:relative;box-sizing:border-box;width:min(600px,100%);max-height:100%;overflow:auto;padding:clamp(24px,4vw,44px);border-radius:20px;background:#f7f0e4;border:1px solid #fff8ed;box-shadow:0 22px 60px rgba(36,25,16,.32)}' +
    '.nl-x{position:absolute;top:10px;right:10px;width:40px;height:40px;border:1px solid #ded1bb;border-radius:50%;background:#f4ebdc;color:#07535b;font-size:26px;line-height:1;cursor:pointer}' +
    '.nl-card:focus{outline:none}.nl-card h2{margin:0 44px 8px 0;font-size:clamp(22px,3.4vw,28px);font-weight:800}' +
    '.nl-card p{margin:0 0 20px;font-size:14.5px;line-height:1.6;color:#554d40}' +
    '.nl-pv{display:flex;align-items:center;gap:12px;width:100%;margin-top:10px;padding:14px 16px;border:1px solid #07535b;border-radius:12px;box-shadow:0 4px 10px rgba(93,69,37,.15);font:inherit;font-size:17px;font-weight:700;cursor:pointer;text-align:left;text-decoration:none;box-sizing:border-box}' +
    '.nl-pv i{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;font-style:normal;font-weight:800;font-size:14px;flex:none}' +
    '.nl-pv small{display:block;font-size:11.5px;font-weight:500;opacity:.7}' +
    '.nl-google,.nl-google:visited{background:#07535b;color:#fff}.nl-google:hover{background:#09616a;color:#fff}.nl-google i{background:#f1f3f4;color:#4285f4}' +
    '.nl-back{margin-top:14px;background:none;border:0;color:rgba(255,255,255,.85);font:inherit;font-size:13px;cursor:pointer;padding:4px 0}' +
    '.nl-card .nl-note{margin:14px 0 0;font-size:12px;line-height:1.5;color:#554d40}' +
    '.nl-card .nl-quote{margin:0 0 16px;padding:14px 16px;border-radius:12px;background:#f0e6d3;color:#3a3226;font-size:14px;line-height:1.7}' +
    '.nl-card ul.nl-points{margin:0 0 18px;padding:0 0 0 18px;font-size:14.5px;line-height:1.7;color:#554d40}.nl-card ul.nl-points li{margin:0 0 6px}' +
    '.nl-card .nl-two{display:grid;gap:10px;margin-top:6px}' +
    '@media (max-width:720px){.nl-layout{grid-template-columns:minmax(0,1fr);max-width:480px}.nl-visual{grid-row:1;align-self:start;aspect-ratio:auto;height:0;padding-top:56.25%}.nl-logo{margin-bottom:16px}.nl-login-panel{padding:22px 16px}.nl-sub{margin-bottom:18px}}' +
    // 모바일 한 열 배치는 위 미디어쿼리에서 padding-top 비율로 높이를 확보한다. iOS Safari(WebKit)는 그리드 stretch가
    // aspect-ratio보다 우선해 SVG(absolute)만 있는 칸이 높이 0이 됐다(2026-11-20 실기기 확인). 아래는 미지원 브라우저의 PC 보완.
    '@supports not (aspect-ratio:1/1){.nl-visual{height:0;padding-top:56.25%}}';

  CSS += "\n.nl{background:#171819;color:#f5f5f4}\n.nl-layout{grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);aspect-ratio:1360/548;padding:10px;background:#202123;border-color:#55575a;box-shadow:0 18px 45px rgba(0,0,0,.26)}\n.nl-login-panel{grid-column:2;grid-row:1;border-left:1px solid #414346;padding:clamp(22px,3vw,44px);background:#242628;border-radius:0 14px 14px 0}\n.nl-sub{color:#d0d0cd;font-weight:400}\n.nl-actions .nl-btn.primary{background:#eeeae1;color:#202123;border-color:#eeeae1}\n.nl-actions .nl-btn.primary:hover{background:#fffdf7}\n.nl-actions .nl-btn.ghost{background:transparent;border-color:#929493;color:#f5f5f4;box-shadow:none}\n.nl-actions .nl-btn.ghost:hover{background:#333537}\n.nl-actions .nl-btn:focus-visible{outline-color:#eeeae1}\n.nl-visual{grid-column:1;grid-row:1;aspect-ratio:auto;border-radius:14px 0 0 14px;background:#191a1b;display:grid;grid-template-columns:48% 52%;align-items:center}\n.nl-sketch{inset:0 auto 0 0;width:53%;object-fit:cover;object-position:50% 25%;filter:grayscale(1);mask-image:linear-gradient(to right,#000 65%,transparent),linear-gradient(to bottom,#000 75%,transparent);mask-composite:intersect;-webkit-mask-image:linear-gradient(to right,#000 65%,transparent)}\n.nl-tribute{position:relative;grid-column:2;padding:24px 24px 24px 0;z-index:1;word-break:keep-all}\n.nl-tribute-kicker{margin:0 0 12px;color:#bebfba;font-family:var(--font-serif,serif);font-size:clamp(12px,1.2vw,17px);font-weight:400}\n.nl-tribute-title{margin:0;color:#f5f5f4;font-family:var(--font-serif,serif);font-weight:700;font-size:clamp(26px,3vw,44px);line-height:1.5}\n.nl-tribute-name{margin:8px 0 30px;color:#b7b8b5;font-size:12px;letter-spacing:.04em}\n.nl-tribute-message{margin:0;color:#e0e0dc;font-size:clamp(13px,1.2vw,17px);font-weight:400;line-height:1.8}\n.nl-photo-credit{position:absolute;left:14px;bottom:10px;right:14px;z-index:2;font-size:9px;color:#c0c1bf;line-height:1.4}\n.nl-photo-credit a{color:inherit}\n.nl-login-panel>.nl-note{color:#f0c4bd}\n@media(max-width:720px){.nl-layout{aspect-ratio:auto;grid-template-columns:minmax(0,1fr)}.nl-visual{grid-column:1;grid-row:1;height:260px;padding-top:0;align-self:stretch;border-radius:14px 14px 0 0}.nl-login-panel{grid-column:1;grid-row:2;border-left:0;border-top:1px solid #414346;border-radius:0 0 14px 14px;padding:22px 16px}.nl-tribute{padding-right:14px}.nl-tribute-title{font-size:28px}.nl-tribute-name{margin-bottom:18px}.nl-tribute-message{font-size:13px}}\n@supports not (aspect-ratio:1/1){@media(min-width:721px){.nl-visual{height:auto;padding-top:0;min-height:420px}}}\n";

  CSS += "\n#nineLanding .nl-layout{isolation:isolate;padding:0;border:0;border-radius:14px;overflow:hidden;background:#191a1b;box-shadow:0 16px 40px rgba(0,0,0,.18)}\n#nineLanding .nl-visual{border:0;border-radius:0;background:#191a1b}\n#nineLanding .nl-login-panel{border:0;border-radius:0;background:#202123}\n#nineLanding .nl-sketch{border:0;border-radius:0;box-shadow:none;filter:grayscale(1);mask-image:linear-gradient(to right,#000 72%,transparent 100%);-webkit-mask-image:linear-gradient(to right,#000 72%,transparent 100%);mask-composite:add}\n#nineLanding .nl-tribute-dates{margin:8px 0 0;color:#c5c5c1;font:400 14px/1.6 var(--font-ui,\"Pretendard Variable\",sans-serif);letter-spacing:.04em}\n#nineLanding .nl-tribute-name{margin:5px 0 28px;font-size:11px;color:#929490}\n#nineLanding .nl-tribute-epithet{margin:0 0 12px;color:#d9d9d5;font-family:var(--font-serif,serif);font-size:clamp(17px,1.6vw,21px);font-weight:500;line-height:1.5}\n#nineLanding .nl-tribute-message{line-height:1.9}\n@media(max-width:720px){#nineLanding .nl-login-panel{border-top:0}#nineLanding .nl-tribute-name{margin-bottom:20px}#nineLanding .nl-tribute-dates{font-size:12px}#nineLanding .nl-tribute-epithet{font-size:17px;margin-bottom:8px}}\n";

  CSS += "#nineLanding .nl-modal{z-index:10}";

  CSS += "\n#nineLanding.nl{background:radial-gradient(ellipse at 16% 15%,rgba(160,119,49,.12),transparent 48%),radial-gradient(ellipse at 90% 88%,rgba(99,25,38,.15),transparent 48%),#091b16;color:#f8eedc}\n#nineLanding .nl-layout{background:#10281f;box-shadow:0 24px 72px rgba(0,0,0,.26)}\n#nineLanding .nl-visual{background:#10281f}\n#nineLanding .nl-login-panel{background:radial-gradient(ellipse at 100% 0,rgba(204,173,101,.08),transparent 65%),#142e25}\n#nineLanding .nl-sketch{filter:none!important;mask-image:linear-gradient(to right,#000 70%,transparent);-webkit-mask-image:linear-gradient(to right,#000 70%,transparent)}\n#nineLanding .nl-tribute-kicker{color:#c9b98e}\n#nineLanding .nl-tribute-title{color:#fff4de}\n#nineLanding .nl-tribute-dates{color:#e0c68f}\n#nineLanding .nl-tribute-name{color:#a9baa7}\n#nineLanding .nl-tribute-epithet{color:#e5ca94}\n#nineLanding .nl-tribute-message{color:#e5e9da}\n#nineLanding .nl-christmas-greeting{font-family:var(--font-ui,\"Pretendard Variable\",sans-serif);font-size:12px;font-weight:600;letter-spacing:.24em;line-height:1.6;color:#d6b978;margin:0 0 12px}\n#nineLanding .nl-sub{color:#d9e1d2;margin-top:0}\n#nineLanding .nl-actions .nl-btn.primary{background:#8c293b;border-color:#8c293b;color:#fff2df;box-shadow:0 6px 18px rgba(47,6,16,.18)}\n#nineLanding .nl-actions .nl-btn.primary:hover{background:#a33549;border-color:#a33549}\n#nineLanding .nl-actions .nl-btn.ghost{background:transparent;color:#eadbb7;border-color:#8e8059}\n#nineLanding .nl-actions .nl-btn.ghost:hover{background:rgba(216,187,120,.08)}\n#nineLanding .nl-btn:focus-visible,#nineLanding .nl-x:focus-visible,#nineLanding .nl-pv:focus-visible{outline-color:#e8c57a}\n#nineLanding .nl-modal{background:rgba(5,17,12,.72)}\n#nineLanding .nl-card{background:#f7f0df;border-color:#e1d1ac;box-shadow:0 24px 70px rgba(0,0,0,.35)}\n#nineLanding .nl-google,#nineLanding .nl-google:visited{background:#8c293b;border-color:#8c293b;color:#fff4e2}\n#nineLanding .nl-google:hover{background:#a33549}\n#nineLanding .nl-x{background:#efe5d0;color:#244d3c;border-color:#d9c7a0}\n#nineLanding .nl-card .nl-btn.primary{background:#8c293b;border-color:#8c293b;color:#fff4e2}\n#nineLanding .nl-card .nl-btn.ghost{background:#f2e8d3;border-color:#d2bd8c;color:#294336}\n@media(max-width:720px){#nineLanding .nl-christmas-greeting{font-size:11px;margin-bottom:9px;letter-spacing:.18em}}\n";

  CSS += "#nineLanding .nl-visual{display:block}#nineLanding .nl-sketch{filter:none!important;mask-image:none!important;-webkit-mask-image:none!important}#nineLanding .nl-login-panel{background:radial-gradient(ellipse at 100% 0,rgba(204,173,101,.08),transparent 65%),#142e25}";

  /* 흑백 드로잉 테마(2026-12-19): 흰 종이 같은 카드, 검정 잉크 글자·버튼. 모달 카드는 기존 색 유지. */
  CSS += "#nineLanding.nl{background:#e9e7e2;color:#111}#nineLanding .nl-layout{background:#fff;border:1px solid #d8d5cf;box-shadow:0 18px 50px rgba(0,0,0,.12)}#nineLanding .nl-visual{background:#fff}#nineLanding .nl-login-panel{background:#fff}#nineLanding .nl-christmas-greeting{color:#111}html body #nineLanding .nl-sub{color:#222;font-family:var(--font-serif,\"Noto Serif KR Site\",\"Noto Serif KR\",Georgia,serif)!important;font-weight:700;font-size:clamp(19px,1.9vw,25px);line-height:1.6;letter-spacing:-.02em}#nineLanding .nl-note{color:#b3261e}#nineLanding .nl-actions .nl-btn.primary{background:#111;border-color:#111;color:#fff;box-shadow:none}#nineLanding .nl-actions .nl-btn.primary:hover{background:#333;border-color:#333}#nineLanding .nl-actions .nl-btn.ghost{background:#fff;color:#111;border-color:#111}#nineLanding .nl-actions .nl-btn.ghost:hover{background:#f1f0ed}#nineLanding .nl-btn:focus-visible{outline-color:#111}#nineLanding .nl-card .nl-note{color:#554d40}#nineLanding .nl-modal{background:rgba(20,20,20,.55)}";

  /* 2026-12-19: 바깥 배경은 흰색, 대문 카드는 한 톤 낮은 회백색, 드로잉은 multiply로 카드색에 녹이고. */
  CSS += "#nineLanding.nl{background:#fff}#nineLanding .nl-layout{background:#fff;border:1px solid #cfcfcf;box-shadow:none}#nineLanding .nl-visual,#nineLanding .nl-login-panel{background:#fff}#nineLanding .nl-login-panel{border-left:1px solid #cfcfcf}@media(max-width:720px){#nineLanding .nl-login-panel{border-left:0;border-top:1px solid #cfcfcf}}#nineLanding .nl-sketch{mix-blend-mode:multiply}#nineLanding .nl-actions .nl-btn.ghost{background:transparent}#nineLanding .nl-actions .nl-btn.ghost:hover{background:#f3f3f3}" +
    "#nineLanding .nl-petals{position:fixed;inset:0;z-index:3;overflow:hidden;pointer-events:none}#nineLanding .nl-petal{position:absolute;top:0;animation:nlFall linear infinite;will-change:transform}#nineLanding .nl-petal i{display:block;width:100%;height:100%;border-radius:85% 12% 80% 30%;background:linear-gradient(135deg,#fffdf8 10%,#f8e9e2 60%,#e6c8c0);box-shadow:0 1px 2px rgba(92,62,58,.3);animation:nlFlutter ease-in-out infinite alternate}" +
    "@keyframes nlFall{0%{transform:translate3d(0,-8vh,0)}100%{transform:translate3d(var(--dx,60px),112vh,0)}}@keyframes nlFlutter{0%{transform:translateX(0) rotate(var(--r,0deg)) rotateY(10deg)}100%{transform:translateX(var(--sw,24px)) rotate(calc(var(--r,0deg) + 150deg)) rotateY(65deg)}}@media (prefers-reduced-motion:reduce){#nineLanding .nl-petal{animation:none;top:var(--ty,30%)}#nineLanding .nl-petal i{animation:none;transform:rotate(var(--r,0deg))}}";
  function petals() {
    /* 그림 속 메밀 꽃잎(2026-12-26, 눈 대체). 바람에 한쪽으로 흐르되 위치·크기·속도·뒤집힘은 매번 다르다. 좁은 화면은 절반만. */
    var out = '<div class="nl-petals" aria-hidden="true">', i, r = Math.random, sz, n = global.innerWidth > 720 ? 36 : 18;
    for (i = 0; i < n; i++) {
      sz = 8 + r() * 8;
      out += '<span class="nl-petal" style="left:' + (r() * 104 - 8).toFixed(1) + '%;width:' + sz.toFixed(1) + 'px;height:' + (sz * 0.72).toFixed(1) + 'px;opacity:' + (0.7 + r() * 0.3).toFixed(2) + ';--dx:' + Math.round(40 + r() * 140) + 'px;--ty:' + Math.round(r() * 90) + '%;animation-duration:' + (12 + r() * 12).toFixed(1) + 's;animation-delay:-' + (r() * 24).toFixed(1) + 's">' +
        '<i style="--r:' + Math.round(r() * 360) + 'deg;--sw:' + Math.round((r() < 0.5 ? -1 : 1) * (12 + r() * 28)) + 'px;animation-duration:' + (2.4 + r() * 3).toFixed(1) + 's;animation-delay:-' + (r() * 5).toFixed(1) + 's"></i></span>';
    }
    return out + '</div>';
  }

  /* 2026-12-19: 그림 칸을 3:2 비율로 크게. 카드 높이는 그림이 정하고 로그인 패널이 같은 높이로 맞춘다. */
  CSS += "#nineLanding .nl-layout{aspect-ratio:auto;grid-template-columns:minmax(0,1.7fr) minmax(320px,1fr)}#nineLanding .nl-visual{aspect-ratio:3/2;height:auto;padding-top:0;min-height:0}@media(max-width:720px){#nineLanding .nl-layout{grid-template-columns:minmax(0,1fr)}#nineLanding .nl-visual{height:auto;padding-top:0}}";

  /* 2026-12-19: 로그인·비회원 안내 창도 흰색+회색 테두리 테마로(와인색 [Google로 계속하기]·안내 창 주 버튼은 유지). */
  CSS += "#nineLanding .nl-card{background:#fff;border:1px solid #cfcfcf;color:#111;box-shadow:0 18px 50px rgba(0,0,0,.18)}#nineLanding .nl-card h2{color:#111}#nineLanding .nl-card p,#nineLanding .nl-card .nl-note,#nineLanding .nl-card ul.nl-points{color:#555}#nineLanding .nl-card .nl-quote{background:#f5f5f5;color:#333}#nineLanding .nl-x{background:#fff;color:#111;border-color:#cfcfcf}#nineLanding .nl-x:hover{background:#f3f3f3}#nineLanding .nl-card .nl-btn.ghost{background:#fff;border-color:#cfcfcf;color:#111}#nineLanding .nl-card .nl-btn.ghost:hover{background:#f3f3f3}";

  /* 2026-12-24: 실사 사진이라 드로잉용 multiply를 끄고, 출처 표시는 사진 왼쪽 아래에 작게 둔다. */
  CSS += "#nineLanding .nl-visual{background:#141a2b}#nineLanding .nl-sketch{mix-blend-mode:normal}#nineLanding .nl-photo-credit{left:10px;right:auto;bottom:10px;z-index:4;padding:3px 8px;border-radius:6px;background:rgba(17,24,32,.62);color:#fff;font-size:10px}#nineLanding .nl-photo-credit a{color:#fff;text-decoration:none}#nineLanding .nl-photo-credit a:hover{text-decoration:none}";

  /* 2026-12-26: 바깥 배경과 로그인 칸을 그림 속 밤하늘 색으로 잇는다. 로그인·비회원 안내 창은 흰색 그대로. */
  CSS += "#nineLanding.nl{background:linear-gradient(180deg,#121830 0%,#1b2140 55%,#2a2541 84%,#35293c 100%)}#nineLanding .nl-layout,#nineLanding .nl-login-panel{background:#171c33}#nineLanding .nl-layout{border-color:rgba(226,190,130,.28);box-shadow:0 24px 70px rgba(4,6,18,.5)}#nineLanding .nl-login-panel{border-color:rgba(226,190,130,.2)}#nineLanding .nl-login-panel .nl-christmas-greeting{color:#d9b877}html body #nineLanding .nl-login-panel .nl-sub{color:#f6ecd8}#nineLanding .nl-login-panel .nl-note{color:#ffb4a8}#nineLanding .nl-actions .nl-btn:focus-visible{outline-color:#f0cf8e}";

  /* 2026-12-26: 바깥 배경에 구름 낀 밤하늘을 깔고 아주 천천히 흐르게 한다. 로그인 칸은 비쳐 보이는 유리처럼. 그림이 늦으면 위 남색이 먼저 보인다. */
  CSS += "#nineLanding .nl-sky{position:fixed;inset:-5%;z-index:0;pointer-events:none;background-size:cover;background-position:50% 40%;animation:nlDrift 70s ease-in-out infinite alternate;will-change:transform}@keyframes nlDrift{0%{transform:translate3d(-2.2%,0,0) scale(1.02)}100%{transform:translate3d(2.2%,-1.2%,0) scale(1.08)}}#nineLanding .nl-layout{position:relative;z-index:1;background:transparent;box-shadow:0 26px 80px rgba(3,5,16,.62),0 0 90px rgba(226,178,98,.10)}#nineLanding .nl-login-panel{background:linear-gradient(160deg,rgba(30,36,66,.62),rgba(14,18,38,.80));backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px)}@media(max-width:720px){#nineLanding .nl-sky{background-position:90% 40%}}@media (prefers-reduced-motion:reduce){#nineLanding .nl-sky{animation:none}}";
  // 2026-12-27 안팎 톤 맞춤: 바깥 하늘 그림과 로그인 칸을 안쪽 그림의 청회색 밤하늘에 맞춘다(보라·금빛을 낮춤).
  CSS += "#nineLanding.nl{background:linear-gradient(180deg,#0f1722 0%,#19222f 55%,#252a39 84%,#2a2d3b 100%)}#nineLanding .nl-login-panel{background:linear-gradient(160deg,rgba(27,36,51,.66),rgba(13,20,31,.84))}";

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function markSeen() { try { global.sessionStorage.setItem(SEEN_KEY, '1'); } catch (e) { /* 저장소 차단 */ } }
  function seen() { try { return global.sessionStorage.getItem(SEEN_KEY) === '1'; } catch (e) { return false; } }

  function googleLoginUrl() {
    return global.NineAccess && global.NineAccess.googleLoginUrl
      ? global.NineAccess.googleLoginUrl()
      : API + '/auth/google/start?return_to=' + encodeURIComponent(global.location.href);
  }

  function close() {
    if (!root) return;
    doc.removeEventListener('keydown', onKey);
    root.remove(); root = null;
    doc.documentElement.classList.remove('nine-landing-open');
  }

  var lastFocus = null;
  function focusables(box) {
    return Array.prototype.slice.call(box.querySelectorAll('a[href],button:not([disabled])')).filter(function (n) { return n.offsetParent !== null || n === doc.activeElement; });
  }
  function closeModal() {
    if (!root) return;
    var modal = root.querySelector('.nl-modal:not([hidden])');
    if (!modal) return;
    modal.hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function openModal(which) {
    var modal = root.querySelector(which === 'guest' ? '.nl-modal[data-nl-guestmodal]' : '.nl-modal:not([data-nl-guestmodal])');
    lastFocus = doc.activeElement;
    modal.hidden = false;
    modal.querySelector('.nl-card').focus();
  }
  /* 비회원 입장: 인증 없이 공개 화면(비회원 홈)으로. 인증된 사용자가 아니다. */
  function enterGuest() {
    markSeen();
    if (global.NineAccess && global.NineAccess.enterGuest) global.NineAccess.enterGuest();
    else { try { global.sessionStorage.setItem('nine_guest', '1'); } catch (e) { /* 저장소 차단 */ } }
    // 다른 화면(예: /guestbook)에서는 이동이 끝날 때까지 랜딩을 유지한다.
    // 먼저 닫으면 네트워크가 느릴 때 이전 화면이 잠깐 드러난다.
    if (global.location.pathname !== '/' && global.location.pathname !== '') {
      global.location.assign('/');
      return;
    }
    // 홈에서는 페이지 이동 없이 기존 비회원 홈을 보여 준다.
    close();
  }

  function onKey(e) {
    if (!root) return;
    var modal = root.querySelector('.nl-modal:not([hidden])');
    if (!modal) return;
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
    if (e.key === 'Tab') { // 모달 안에서만 포커스 이동
      var items = focusables(modal);
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (doc.activeElement === first || doc.activeElement === modal.querySelector('.nl-card'))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  /* 달밤 메밀밭의 검(2026-12-26 사용자 선택). 직접 생성한 그림이라 출처 표시가 필요 없다. */
  var PHOTO_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'img/landing-moon-sword';
  var SKY = PHOTO_BASE.replace('landing-moon-sword', 'landing-night-sky.webp');
  var PHOTO = PHOTO_BASE + '.webp';
  var PHOTO_SET = PHOTO_BASE + '-960.webp 960w, ' + PHOTO + ' 1536w';

  function build(naverConfigured) {
    root.innerHTML = '<div class="nl-sky" aria-hidden="true" style="background-image:url(' + SKY + ')"></div><div class="nl-layout"><div class="nl-login-panel"><p class="nl-christmas-greeting">GOD BLESS YOU</p>' +
      '<p class="nl-sub" style="font-family:var(--font-serif,&quot;Noto Serif KR Site&quot;,serif) !important">너의 삶은<br>너의 선택만이 정답이다.</p>' +
      '<p class="nl-note" data-nl-error role="status" hidden></p>' +
      '<div class="nl-actions"><button type="button" class="nl-btn primary" data-nl-login="1">로그인</button>' +
      '<button type="button" class="nl-btn ghost" data-nl-guest="1">비회원으로 둘러보기</button></div></div>' +
      '<figure class="nl-visual" aria-label="달밤 풍경">' +
      '<img class="nl-sketch" style="width:100% !important;height:100% !important;object-fit:cover !important;object-position:50% 50% !important" sizes="(max-width:720px) 100vw, min(63vw, 860px)" srcset="' + PHOTO_SET + '" src="' + PHOTO + '" alt="보름달 아래 메밀밭 언덕에 꽂힌 검" decoding="async" fetchpriority="high">' +
      '</figure></div>' + petals() +
      '<div class="nl-modal" hidden><section class="nl-card" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="nlLoginTitle">' +
      '<button type="button" class="nl-x" data-nl-back="1" aria-label="닫기">×</button>' +
      '<h2 id="nlLoginTitle">로그인</h2><p>Google 계정으로 로그인하세요. 회원·관리자 권한은 등록된 계정에 따라 적용됩니다.</p>' +
      '<a class="nl-pv nl-google" href="' + esc(googleLoginUrl()) + '"><i>G</i><span>Google로 계속하기<small>관리자 계정이면 전체 서비스</small></span></a>' +
      '<p class="nl-note">티스토리 글·댓글 관리는 별도 블로그 관리에서 이용합니다.</p>' +
      '</section></div>' +
      '<div class="nl-modal" data-nl-guestmodal="1" hidden><section class="nl-card" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="nlGuestTitle">' +
      '<button type="button" class="nl-x" data-nl-back="1" aria-label="닫기">×</button>' +
      '<h2 id="nlGuestTitle">비회원 이용 안내</h2>' +
      '<p>로그인 없이 공개 콘텐츠를 둘러볼 수 있습니다.</p>' +
      '<div class="nl-quote"><b>이용약관</b><br>고객은 회사에서 제공하는 시세(국내주식, 해외주식, 국내선물/옵션 등)정보를 고객이 직접 개발한 프로그램 등 개인의 업무에 한하여 이용해야 하며, 제3자에게 제공해서는 아니 된다.</div>' +
      '<ul class="nl-points"><li>이 약관에 따라 <b>시세·호가·수급 등 시세 정보는 비회원에게 제공하지 않습니다.</b> 시장지표 화면만 하루에 한 번 5분 동안 맛보기로 볼 수 있습니다.</li>' +
      '<li>비회원은 뉴스, 시장 이야기, 이야기 시리즈, 캘린더 같은 공개 콘텐츠를 볼 수 있습니다.</li>' +
      '<li><b>회원 가입은 무료이며 별도 문의로 안내합니다.</b> 약관상 허용되는 범위를 알려 드립니다.</li></ul>' +
      '<div class="nl-two"><a class="nl-btn primary" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="mailto:goodbyestarwars@gmail.com?subject=%ED%9A%8C%EC%9B%90%20%EA%B0%80%EC%9E%85%20%EB%AC%B8%EC%9D%98">회원 가입 문의하기</a>' +
      '<button type="button" class="nl-btn ghost" data-nl-guestgo="1">확인하고 공개 콘텐츠 보기</button></div>' +
      '</section></div>';
    var photo = root.querySelector('.nl-sketch');
    if (photo) {
      var ready = function () { photo.classList.add('is-ready'); };
      if (photo.complete && photo.naturalWidth) ready(); else photo.addEventListener('load', ready);
    }
    root.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target : null;
      if (!t) return;
      if (t.closest('.nl-google') && global.NineAccess && global.NineAccess.prepareGoogleLogin) {
        e.preventDefault();
        global.NineAccess.prepareGoogleLogin().then(function (url) { global.location.assign(url); });
        return;
      }
      if (t.closest('[data-nl-guestgo]')) { closeModal(); enterGuest(); return; }
      if (t.closest('[data-nl-guest]')) { openModal('guest'); return; }
      if (t.closest('[data-nl-login]')) {
        root.querySelector('.nl-google').href = googleLoginUrl();
        openModal();
        return;
      }
      if (t.closest('[data-nl-back]') || t.classList.contains('nl-modal')) closeModal();
    });
    doc.addEventListener('keydown', onKey);
    showLoginError();
  }
  function showLoginError() {
    var note = root && root.querySelector('[data-nl-error]');
    if (note) {
      note.textContent = global.NineAccess && global.NineAccess.loginError ? global.NineAccess.loginError() : '';
      note.hidden = !note.textContent;
    }
  }

  function show(naverConfigured) {
    if (root) return;
    if (!doc.getElementById('nine-landing-css')) {
      var st = doc.createElement('style'); st.id = 'nine-landing-css'; st.textContent = CSS; (doc.head || doc.documentElement).appendChild(st);
    }
    root = doc.createElement('div');
    root.className = 'nl';
    root.id = 'nineLanding';
    doc.documentElement.classList.add('nine-landing-open');
    (doc.body || doc.documentElement).appendChild(root);
    build(!!naverConfigured);
  }

  function showLogin(naverConfigured) {
    if (!root) show(naverConfigured);
    openModal();
  }

  global.NineLanding = {
    seen: seen,
    show: show,
    showLogin: showLogin,
    close: close,
    isOpen: function () { return !!root; },
    /* 정책 판정 결과 반영: 로그인했으면 닫고, 비로그인이면 네이버 버튼 여부를 맞춘다. */
    settle: function (data) {
      if (data && data.authenticated) { close(); return; }
      if (!root) return;
      showLoginError();

    }
  };
})(window);
