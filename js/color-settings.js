/**
 * 관리자 색상 설정(2026-12-27 사용자 요청): /page/admin?view=colors
 * - 붓 자국을 누르면 그 색이 쓰이는 실제 화면이 모달로 열리고, 그 자리를 보면서 색을 바꾼다. 색 이름·기본값·적용은 공통 NineColors(js/skin-shell.js)가 소유한다.
 * - 스타일 카드를 누르면 같은 모달이 미리보기로 열린다. 그 안에서만 색이 바뀌고, [이 스타일 쓰기]를 눌러야 고른 색이 된다.
 * - 바꾼 색은 저장 전까지 이 브라우저에서만 보인다(NineColors.draft). 저장은 VM /site-colors, 관리자 세션만 가능하다.
 */
(function (global) {
  'use strict';
  var d = global.document, C = global.NineColors, root = d.getElementById('color-settings');
  if (!root) return;
  if (!C || !global.NineHttp) { root.textContent = '공통 색 기능을 불러오지 못했습니다. 새로고침하세요.'; return; }

  var GROUPS = [['배경과 박스', 'page card inner panel line'], ['글자', 'strong ink sub mute'], ['강조와 선택', 'accent select hover'],
    ['상승과 하락', 'up down barUp barDown candleUp candleDown'], ['상태와 링크', 'link ok warn bad'], ['분류', 'violet teal pink'],
    ['옅은 바탕', 'infoBg okBg warnBg badBg violetBg']];
  // 색마다 어디에 쓰이는지 한 줄 설명
  var ABOUT = {
    page: '화면의 맨 뒤 바탕. 맨 위 메뉴 줄은 이 색의 가장 밝은 톤', card: '내용을 담은 상자의 바탕', inner: '상자 안에 다시 들어간 작은 상자', panel: '표의 머리 줄, 묶음 칸',
    line: '상자 테두리, 표의 줄, 구분선', strong: '화면 제목, 굵게 강조한 글자', ink: '본문과 표의 일반 글자', sub: '설명, 날짜, 단위', mute: '덜 중요한 안내, 빈 값',
    accent: '주요 버튼, 강조 표시', select: '선택한 탭이나 버튼의 바탕', hover: '마우스를 올린 줄과 버튼의 바탕',
    up: '오른 가격과 등락률, 그래프의 오른 선과 봉 테두리', down: '내린 가격과 등락률, 그래프의 내린 선과 봉 테두리', barUp: '오른 쪽 막대그래프', barDown: '내린 쪽 막대그래프',
    candleUp: '차트에서 오른 날의 봉', candleDown: '차트에서 내린 날의 봉', link: '누를 수 있는 글자, 파란 강조', ok: '정상, 완료 표시', warn: '주의, 지연 표시', bad: '오류, 위험 표시',
    violet: '보라색 분류 표시', teal: '청록색 분류 표시', pink: '분홍색 분류 표시', infoBg: '파란 안내와 분류의 옅은 바탕', okBg: '정상 표시의 옅은 바탕',
    warnBg: '주의 표시의 옅은 바탕', badBg: '오류와 상승 표시의 옅은 바탕', violetBg: '보라색 분류의 옅은 바탕'
  };
  // 쓰이는 곳을 보여 줄 화면. 주문 버튼이 있는 자동매매 화면은 넣지 않는다. 시장 이야기, 경제 이야기, 대화방은 색이 고정이라 넣지 않는다.
  // sample은 늘 나오지는 않는 색(주의, 분류, 차트 봉)을 한눈에 보여 주는 예시 그림이다.
  var PAGES = [['홈', '/'], ['시장지표', '/page/market?view=index'], ['증시온도', '/page/market?view=temp'], ['대동여지도', '/page/market?view=map'], ['주요 뉴스', '/page/market?view=news'],
    ['주요종목', '/page/stock?view=top'], ['종목분석', '/page/stock?view=analysis&code=005930'], ['실시간 시세', '/page/stock?view=quote&code=005930'], ['검색기', '/page/stock?view=scanner'],
    ['주요 일정', '/page/stock-calendar'], ['독립 차트', '/page/tools?view=chart&code=005930'], ['예시', 'sample:']];
  // 색마다 많이 쓰이는 화면 순서(PAGES 번호). 여기에 없는 화면은 뒤에 붙는다.
  var FIRST = { page: [7, 10, 8, 9, 6], card: [1, 7, 0, 3, 4, 10], inner: [0, 1, 9, 3, 4, 8], panel: [1, 0, 9, 8, 7], line: [1, 0, 7, 9, 10], strong: [1, 0, 7, 10, 9, 3], ink: [1, 3, 9, 4, 7, 0], sub: [1, 0, 3, 8, 9, 4], mute: [1, 9, 7, 10, 0, 6], accent: [3, 10, 8, 7, 0], select: [7, 1, 10, 9, 4, 3], hover: [1, 4, 9],
    up: [1, 7, 0, 9, 8], down: [1, 0, 7, 9, 8], barUp: [11], barDown: [11], candleUp: [11, 10, 7], candleDown: [11, 10, 7], link: [9, 4], ok: [11], warn:
    [4], bad: [6, 10, 7], violet: [11], teal: [11], pink: [11], infoBg: [11], okBg: [0], warnBg: [11], badBg: [11], violetBg: [11] };
  var MODES = [['light', '라이트 모드'], ['dark', '다크 모드']];
  function pack(light, dark) {
    var out = C.defaults(), li = light.split(' '), da = dark.split(' ');
    C.slots.forEach(function (s) { out.light[s[0]] = '#' + li.shift(); if (s[3]) out.dark[s[0]] = '#' + da.shift(); });
    return out;
  }
  // 스타일 카드. 첫 칸 '내 스타일'은 서버에 따로 저장한 색(없으면 지금 쓰는 기본 색)이고, 나머지는 고른 뒤 고쳐 쓰는 샘플이다.
  // 칸: 이름, 설명, 색, 묶음 이름, (아이폰만) 기기 색. 같은 묶음은 이어서 적는다. 화면은 적은 순서대로 묶어 보여 준다.
  // 색 순서는 NineColors.slots와 같다(다크는 막대 두 칸이 없다). 이름난 색상표의 바탕과 색조를 쓰되 글자와 등락 숫자는 읽히는 밝기로 맞췄다.
  var PRESETS = [
    ['내 스타일', '지금까지 쓰던 청록과 흰 종이색', C.defaults(), '기본'],
    ['맑은 회색', '노란 기운을 뺀 회색과 남색', pack(
      'F5F6F7 FFFFFF F8F9FA F1F3F5 E1E5E9 16191D 2B3138 5C6570 868E96 1F4E79 E7EEF5 F1F3F5 C8372D 1261C4 E8A39E 86AEE1 E88D86 79A7DE 1D5FD1 1F7A4D A65A00 B8372B 6750B5 17707A A8407A E8F0FB E5F3EB FCF1D9 FBE8E6 EDEBF8',
      '101214 1A1D21 23272C 1F2327 30353B F4F6F8 E8EBEE BCC3CA 959DA6 2C5480 38404A 2A2F35 F0A09A 8DB6EC E88D86 79A7DE 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 1D2C42 1E342A 37301D 3D2422 2B2741'), '기본'],
    ['노르드', 'Nord. 북극의 얼음과 눈, 차분한 푸른 회색', pack(
      'ECEFF4 FCFDFE F4F6F9 E9EDF3 D8DEE9 2E3440 3B4252 4C566A 76849E 4F719A D8E1EC EEF2F7 B34853 456D9C D79DA3 90ABCC CF888F 799AC1 4D6D95 51753E 9E5A32 B34853 895D83 407372 9F507E EBEFF5 ECF2EB F6EDE9 F5ECEE F1EDF2',
      '2E3440 3B4252 434C5E 414A5C 4C566A ECEFF4 E5E9F0 C5CDDA A3AEC2 4F6F98 4C566A 465064 EBBABE B1CEE6 E0949B 88B4D8 A8D1DD BDD0AD EBCC8D EBBABE DAC1D6 B0D0CF E6BBD3 485767 4D575C 59595C 57505E 535365'), '유명한 톤'],
    ['솔라라이즈드', 'Solarized. 눈이 편한 크림색과 깊은 청록', pack(
      'FDF6E3 FFFDF7 FAF3E0 F3ECD8 E6DEC8 073642 3F5A63 596D75 758686 1F7390 EEE8D5 F6EFDC CC2522 1E70A9 E9807E 78B7E3 E56563 5CA8DD 1E70A9 637200 866500 CC2522 5C62BE 1F7770 C22A74 E7F0F3 F2F2DC F7F0DC FBE7E1 EFEEF1',
      '002B36 073642 0E4250 0B3D4A 1E5260 FDF6E3 EEE8D5 A9B7B7 839496 1C6A86 1A4F5D 114755 F2908C 78BBEA F0807C 6DB6E8 78BBEA B3C42E DDB23A F2908C ABAFE8 52C5BC EE8DB9 184C5E 244E3F 2B4B41 2F434C 224A5E'), '유명한 톤'],
    ['카푸친', 'Catppuccin. 부드러운 파스텔, 연보라와 하늘', pack(
      'EFF1F5 FDFDFE F5F6F9 E9ECF2 DCE0E8 3B3E57 4C4F69 66687D 7F8296 7A48D0 E4DDF7 EFECF8 D00F38 125EF4 E36A84 74A0F9 DD4B6A 568CF8 125EF4 317921 955F13 D00F38 8839EF 12757B BC2A83 E4ECFD E8F3E7 FAF1E5 F8E3E8 F0E7FC',
      '181825 1E1E2E 2A2B3C 262738 3B3D52 F1F3FC CDD6F4 A6ADC8 8E94AE 6C4AA8 45475A 313244 F38BA8 89B4FA F38BA8 89B4FA 89B4FA A6E3A1 F9E2AF F38BA8 CBA6F7 94E2D5 F5C2E7 303851 353F42 433F44 423143 3B3550'), '유명한 톤'],
    ['로제 파인', 'Rosé Pine. 장미빛과 소나무색, 은은한 저녁 톤', pack(
      'FAF4ED FFFCF8 F9F2EB F4ECE4 E6DDD5 3F3B5C 575279 6B6784 878196 286983 F0E3DE F6EEE8 A65069 286983 D09EAD 7AA2B2 C78A9B 5E8EA2 286983 4E7542 975E14 A65069 7A6197 3C747E B34661 E7ECEB EDEFE5 F8EEE0 F7EBEA F3EEEF',
      '191724 1F1D2E 2A273D 26233A 3A3650 F2F0FA E0DEF4 AAA6C4 8D88A6 31617A 403D52 2D2A41 EC7496 8CC4DC EB6F92 8CC4DC 9CCFD8 9CCFA8 F6C177 EC7496 C4A7E7 7FC8C4 EBBCBA 343B4B 343B43 44393A 422B3F 3B344D'), '유명한 톤'],
    ['모카 무스', '팬톤 2025년 올해의 색, 커피와 크림', pack(
      'F8F3EE FFFDFB FAF6F2 F2EAE3 E5D9CF 33241C 48372E 75635A 927F74 8A5F4C EBDDD2 F5ECE5 C0392F 2F65A3 D8847E 7EA0C6 D06A63 638CBA 396DA3 487545 975D18 B0382C 7B589B 36736F A84A70 E9EDF2 ECEFE8 F6EDE2 F6E7E4 F0EBF0',
      '171210 221B17 2E2520 2A211C 3F332C F7F0EA EADFD6 C2B1A5 9C8A7E 7E5746 47382F 342A24 EBA091 96B6DD EBA091 96B6DD 9CBCE0 95C48E E0B06A E88B7B C0A8DD 80BFB7 E09EB9 373639 36382B 423425 442E28 3D3339'), '유명한 톤'],
    // 전통 색(2026-12-27 사용자 요청 "단청색"): 단청의 뇌록·석간주·장단·군청 같은 옛 물감의 색조를 화면에서 읽히는 밝기로 옮겼다.
    ['먹과 한지', '누런 종이색과 짙은 녹색', pack(
      'F7F3EA FFFDF8 FBF7EE F2ECDF E0D7C6 1E1B16 35302A 6B6358 918878 2E4A3F E6EBDF F2ECDF B93A2B 2A5C9A DFA196 93AFD0 DB8D7E 82A3CB 2F5F9E 3F7350 9A5B14 A93A2A 6A4F92 2F6B66 9C4470 E8EDF2 E8EFE0 F7EBCB F6E3DA ECE6F0',
      '14120F 1F1C18 29251F 25211C 38332B F4EFE4 E9E3D6 BDB5A5 968D7E 3F6152 3E382E 2E2A23 E8A08F 93B4DE DB8D7E 82A3CB 9DBCE2 8CBF93 DDAE66 E58773 BBA7D8 7FBDB4 DB9BB8 252C36 27321F 3A301B 40261D 302839'), '전통 색'],
    ['단청', '조선 궁궐과 절의 채색, 뇌록 바탕에 석간주와 군청', pack(
      'F1F6F1 FEFFFC F6FAF5 E4EFE6 CBDDD0 17302A 27423A 566C62 73877D 2C6E5A F8DDC6 EBF3EA C0391E 22509F EC9A72 7FA6D6 E07B4F 5C8CC9 22509F 2D7750 965E00 A83226 6A4A98 1C7672 A8456B E6ECF2 E7F1EA F4EEE0 F5E8E4 EEEBF1',
      '0E1B18 152622 1E342E 1A2E29 2E4A41 F6F4E6 E6EADB B2C3B6 8AA093 2F715D 5A3A2A 243D36 F0936C 86B4EA F0936C 86B4EA 8DBBEE 74CBA0 EDB752 F0876C BFA6E4 62CBC0 EC9DB4 2D444B 28473B 40432C 413930 374049'), '전통 색'],
    ['오방색', '동서남북과 가운데를 뜻하는 청, 백, 적, 흑, 황', pack(
      'FAFAF7 FFFFFF FAFAF8 F3F2EC DEDCD2 141414 272727 5E5E5A 878780 1C3F7C FBE7A6 FBF5DF CC2229 1650A8 EE8F8C 7FA5DD E2605F 4F83CC 1650A8 23774A 926200 B4232A 634A9E 17706F AF3D6E E5ECF5 E7F0EB F4EEE3 F7E7E8 EEEBF4',
      '101010 1A1A1A 252524 20201F 393834 FAF8F0 EBE9E0 BFBDB3 97958B 28508F 584715 2E2C24 F58A85 86B3F2 F58A85 86B3F2 8FB9F3 6CCB97 F2C443 F17F79 B9A8EE 62C6C1 EE9ABD 313A45 2A3D33 453C22 452E2D 3A3644'), '전통 색'],
    ['고려청자', '비색 유약과 상감의 흰 학', pack(
      'F0F5F2 FCFEFC F5F9F6 E3EDE8 CBDAD3 1F332E 304640 586D66 72867F 4B7A6E D3E5DE E9F1ED B04639 2F628F D8A094 8DB2C9 C97D6E 6797B6 2C658C 377653 88631F A5403A 6A5C93 2B7470 995070 E5EDF0 E7EFEA F0EDE4 F2E9E7 ECECF0',
      '121B19 1A2724 243531 1F2E2A 354A44 F1F6F2 DFE8E3 B0C1BA 8B9E96 44756A 35524A 29403A E8A092 94BFDD E8A092 94BFDD 9BC4DF 88CBA6 DEBB78 E89185 BDB1E0 7ECBC2 DDA3B8 344649 30483E 414535 433C37 3B434A'), '전통 색'],
    ['색동', '아이 한복 소매의 다홍, 노랑, 초록, 자주', pack(
      'FFFAF5 FFFFFF FFFBF7 FCF0E8 F0DDD0 351A30 47293F 745769 9A8090 93306A FFE59A FFF4DC CF2939 1F5FBF F59AA0 85B4EC EC6A76 4F93DE 1F5FBF 1E7A4A 9E5C00 BC2C3A 7A45AE 12777A B82D77 E6EDF8 E6F1EB F5EEE3 F8E8E9 F0EBF6',
      '1C1220 281B2D 35253B 2F2034 4A3551 FFF6EE F3E5EA CDB6C6 A48C9F 9A3A72 5E4A1E 402E46 FF909A 8CBEFA FF909A 8CBEFA 95C3FB 7AD39D F7CB5C FA8B8D CFABF4 68D0CB F79DC6 3E3D56 384043 513E36 523140 493855'), '전통 색'],
    ['나전칠기', '검붉은 옻칠 위에 박은 자개빛', pack(
      'F6F3F2 FFFEFD F9F7F6 EEE9E7 DBD3D0 2A1614 3C2624 6C5653 8F7E7A 5E2B28 DCEAE8 F0F1EF B93A3F 2C61A0 D99AA0 8AB1CF CB7079 5D93BF 2A6594 2E765E 8F601C A8383A 725096 1E7478 A1457A E8EDF1 E8EFEC F3EDE4 F5E8E8 EFEBF2',
      '130C0C 1F1515 2B1F1E 251A19 41302E F5F3F0 E8E0DD C2B2AE 9A8985 7A3A35 2C4848 352726 F0989C 93C2E8 F0989C 93C2E8 9ACAE6 86D0B5 E3B878 EC8A88 CDB0E8 7FD6D3 EDA3CC 38393F 343A35 463629 482C2C 42343F'), '전통 색'],
    // 2026-12-30 사용자 요청("궁궐색, 백제, 조선백자"): 유물과 건물의 대표 색 둘(강조·선택)을 정하고 나머지는 그 색조로 대비를 맞췄다.
    ['근정전', '경복궁 근정전의 붉은 기둥과 회색 박석 마당, 처마의 뇌록', pack(
      'EDEEEB FBFCFB F5F6F4 E3E4E1 CCCDCB 1E2022 343638 5E5F61 7E8080 963A2B C6DDCF DBE6DE B6362B 2B5C96 D89993 93ACC8 C96D65 6589B2 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E5ECF7 E5EFEA F7F1E2 F6E8E6 ECEBF4',
      '151617 212223 2E2F2F 292A2A 414242 F1F1EC E2E2DD B6B6B2 8C8C8A A34636 33493F 303835 EF9689 8FB4E0 EF9689 8FB4E0 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 363E49 2D4038 453C2E 463332 3C3A47'), '궁궐'],
    ['일월오봉도', '임금 뒤에 펼친 병풍, 청록 산과 붉은 해와 흰 달', pack(
      'E8F4F2 FAFDFC F2F9F8 DDEAE8 C5D4D3 0E2A33 263F47 4E646A 73848A 0E5F70 F8CBB9 EFE2D8 B93A1F 1B5FA0 DA9C8E 8AAECE CB715D 598BBA 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E4EDF8 E4F0EA F6F2E3 F5E9E7 EBECF5',
      '091C23 15282E 23353B 1D3036 36474C EAF5F2 DAE6E4 ADBABA 829193 1B6F80 5C3529 373535 F59B7D 83BDEB F59B7D 83BDEB 94BDF5 66C795 E8B062 ED857D B5A6EC 62C0C4 E09AC0 2C4352 244541 3B4037 3C383B 323F50'), '궁궐'],
    ['곤룡포', '임금의 다홍 비단과 금실로 수놓은 용', pack(
      'FFF4EB FFFDFB FFF9F4 F5E9E0 DFD0C8 34130F 482A27 755E5B 92807D A81E22 F4D582 FAE6BC C4222A 2A5A9E E29092 94ACCC D55F65 6688B8 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E8EDF7 E9F0EA FAF2E2 FAE9E6 F0ECF4',
      '240B0D 301819 3D2525 372020 4F3937 FBEFDF ECDFD0 C1B1A6 98867E B5282C 644A18 4B3220 FF9A8C 9DBBE8 FF9A8C 9DBBE8 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 423641 3A382F 513326 522B2A 48323F'), '궁궐'],
    ['창덕궁 후원', '부용지 연못가의 이끼와 단풍', pack(
      'F1F4E2 FCFDF9 F7F9EF E7EAD7 D0D4C0 23290F 393E26 5F6450 808474 4C5C1C F3C79C F2E0C2 B64017 2C6480 D99E88 94B0BC CA7556 668FA2 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E6EDF5 E6F0E8 F8F2E0 F7E9E5 EDECF2',
      '13170A 1F2316 2D3023 272B1D 404335 F2F4E2 E2E5D3 B6B8A8 8B8E7F 5D6E27 5B3E1F 3D3522 F2A07A 8FC0D8 F2A07A 8FC0D8 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 343F3E 2C412D 433C24 443428 3A3B3D'), '궁궐'],
    ['금동대향로', '백제 향로의 금빛과 오래된 청동 녹', pack(
      'EAF1EC FBFCFB F3F7F5 E0E7E2 C9D1CC 1D2A22 333F38 59625C 7A827D 6B5710 DDC987 E4DFBF A94825 2C6782 D2A290 94B2BE C07A61 6691A4 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E5ECF7 E5EFEA F7F1E2 F6E8E6 ECEBF4',
      '0F1814 1B2420 29312D 232C27 3B443F EDF3EA DDE4DB B1B8B0 878E88 7D6718 4E4823 36392A EBA27E 8EC2D6 EBA27E 8EC2D6 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 314046 284135 403D2C 413530 373B45'), '백제'],
    ['무령왕릉', '검은 관과 불꽃 모양 금 관장식', pack(
      'F4F1E9 FDFCFB F9F7F3 E9E6DE D0CDC5 15110A 2C2822 63605B 84817D 2A241A F2CE60 F3E1AB B63A25 2F5B8C DA9B90 96ACC4 CA7061 6988AB 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E7ECF7 E7EFEA F8F1E2 F8E8E6 EEEBF4',
      '0B0A08 181714 262520 201F1B 3A3833 F8F1DD E7E1CE B8B3A3 8B877B 7A5C14 66501A 3C341E F09C80 96B6DC F09C80 96B6DC 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 2E353C 26372B 3D3322 3E2A26 34313B'), '백제'],
    ['산수무늬 벽돌', '산과 구름을 새긴 부여 벽돌의 잿빛 흙색', pack(
      'EAE8E5 FBFAFA F3F2F1 E0DEDC CAC9C7 24272C 3A3C41 595C5F 7B7C7F 555D69 DCC9B4 E4DACF A0452E 3F6488 CEA094 9DAFC1 B97867 748EA8 1D5FD1 1E764B 9E5500 B8372B 6750B5 17707A A8407A E5EAF6 E5EDE9 F7EFE1 F6E6E6 ECE9F3',
      '16181B 222426 2F3033 292B2E 414344 EEEDEA DFDEDC B4B3B2 8B8B8B 5D6775 4A4038 383635 E3A48F 9DBAD6 E3A48F 9DBAD6 94BDF5 66C795 E8B062 EC8179 B5A6EC 62C0C4 E09AC0 37404B 2E413A 463D31 463535 3C3B4A'), '백제'],
    ['연꽃 수막새', '연꽃무늬 기와의 회색과 연꽃의 분홍', pack(
      'F8EFF3 FEFCFD FBF6F8 EEE5E9 D8CED3 30202A 45363F 695D65 887F84 8B466C D8D6D0 EAE4E3 B73954 3D5F9A DA9AA8 9EAECC CB7083 738BB6 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E8ECF9 E8EFEB F9F1E4 F9E8E8 EFEBF6',
      '1A1217 261E23 332B30 2E262B 463E43 F6ECF1 E7DDE2 BBB1B6 91888D 96507A 43414A 393339 F09AAE A0B7E6 F09AAE A0B7E6 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 3A3B49 323C38 49382E 4A3032 403647'), '백제'],
    ['달항아리', '우윳빛 흰 항아리, 거의 색이 없는 따뜻한 흰색', pack(
      'FAF9F4 FEFEFD FCFCF9 F0EFEA D9D8D3 2B2923 403E39 676561 888783 6B6455 EBE5D3 F3F0E5 A84A3C 47678A D3A49C A2B2C4 C07C72 7A91AA 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E8EEF9 E8F1EB F9F2E4 F9EAE8 EFEDF6',
      '171613 23221F 302F2C 2B2A26 43423E F4F2EA E5E3DB B8B7B0 8E8D87 726A5A 403C31 36342E E3A598 A5BAD2 E3A598 A5BAD2 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 373E46 2F4034 463C2B 47332F 3D3A44'), '조선 백자'],
    ['청화백자', '흰 백자에 코발트로 그린 푸른 그림', pack(
      'F4F7F9 FEFFFF F7FAFB EAF0F4 D3DEE6 14264A 26375A 56657F 77869D 27468C D9E3F4 EDF2F8 BC3B38 2A56A6 DE9A95 8AA9D8 D0736D 5F87C6 2A56A6 2E7760 956119 AC3634 5D4FA0 23727E A44574 E7ECF5 E7F0EE F3EEE6 F5E9E9 ECECF5',
      '0D1424 141E33 1D2A45 19243C 2D3D5E F3F7FC E1E9F4 AFBDD4 8797B3 34569F 2C4478 223152 EE9A94 8EB6F2 EE9A94 8EB6F2 97BCF4 78C9AC E3B56C EC8780 B6AAF0 6CC6D0 E39CC0 2E3E5A 28404B 3D3C3E 3F3342 343A59'), '조선 백자'],
    ['철화백자', '흰 백자에 쇳물로 그린 짙은 갈색 용과 포도', pack(
      'F9F4EC FEFDFB FCF9F5 EFE9E1 D9D1C8 2E1A0E 433126 6E6058 8C8179 8A3D10 EBC9A5 F3E1CC B4381E 35618C D99A8C 9AAFC4 C96F5C 6D8DAB 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E8EDF7 E8F0EA F9F2E2 F9E9E6 EFECF4',
      '1A110B 261D17 332A24 2E251E 463D36 F6EDE2 E7DED3 BBB2A8 91887F 96481A 57381F 402F22 F0A083 99B9D8 F0A083 99B9D8 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 3A3A3F 323C2E 493724 4A2F28 40363D'), '조선 백자'],
    ['진사백자', '푸른 기운이 도는 흰 백자에 구리로 피운 붉은 꽃', pack(
      'F0F5F6 FCFDFD F7FAFA E6EBEC CFD4D5 22262A 383C3F 616367 808486 A43549 CFDFE5 E1EBEE B8304A 2E6390 DA96A4 95B0C6 CB697C 688EAF 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E6EDF9 E6F0EB F8F2E4 F7E9E8 EDECF6',
      '12171A 1E2326 2B3033 262B2E 3E4346 EEF3F4 DFE4E5 B3B8B9 898E90 AD4257 2F434B 2C373B F295A2 93BBDC F295A2 93BBDC 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 333F4B 2B413A 423C31 433435 393B4A'), '조선 백자'],
    // 아이폰 기기 색(2026-12-27 사용자 요청). 끝 칸이 기기 색이고, 바탕·강조·선택은 그 색조로 맞췄다. 기기 색이 밝으면 주요 버튼은 흰 글자가 읽히게 짙게 했다.
    ['버건디', '2026년 아이폰 18 프로, 와인처럼 짙은 붉은색', pack(
      'FDF3F4 FFFDFD FDF8F8 F7EBEC E8D7D8 311E20 433133 756264 958385 4D1821 F7D6D9 FEEAEB C5342A 1261C4 DF8F8A 7DA8DF D56D66 548DD5 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E8EDF9 E9F0EB F6ECE4 F8E9E8 F0ECF6',
      '1A0D0E 281719 372224 2F1C1E 4D3335 F9F1F2 E9E0E1 C1B3B4 948586 994450 5B393C 432B2D F0A09A 8DB6EC F0A09A 8DB6EC 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 3A333E 33352E 493125 492929 402F3D'), '아이폰', '#4D1821'],
    ['레드', '프로덕트 레드, 선명한 빨강', pack(
      'FBF4F3 FFFDFD FDF8F8 F5ECEB E6D8D6 2F201E 413331 736462 938583 BF0013 FFD4CE FCEBE9 C5342A 1261C4 DF8F8A 7DA8DF D56D66 548DD5 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E8EDF9 E9F0EB F6ECE4 F8E9E8 F0ECF6',
      '1A0D0C 281715 372220 2F1C1A 4D3330 F8F2F1 E8E1E0 BFB4B3 928684 C8161C 66322D 432B28 F0A09A 8DB6EC F0A09A 8DB6EC 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 3A333B 33352B 493122 492926 402F3A'), '아이폰', '#BF0013'],
    ['코스믹 오렌지', '2025년 아이폰 17 프로, 눈에 띄는 주황', pack(
      'FEF4EF FEFEFD FEF8F5 F9ECE5 EAD7CE 331E12 453227 786459 98847A BB5705 FAC3A6 FEEBE1 C5342A 1261C4 DF8F8A 7DA8DF D56D66 548DD5 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E8EEF9 E8F1EB F5EDE4 F7EAE8 EFEDF6',
      '190E08 271910 35241A 2E1E15 4B3529 FAF2ED EBE1DB C3B4AC 96857D 9C4701 63361C 422D22 F0A09A 8DB6EC F0A09A 8DB6EC 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 3A3537 323727 48331E 482B22 3F3135'), '아이폰', '#F77E2D'],
    ['골드', '2022년 아이폰 14 프로, 노란빛이 도는 샴페인 금색', pack(
      'FCF6E7 FFFEFB FDF9F1 F6EEDB E7DBC0 2F2203 41351A 72674D 928771 81641B E8DFCA FBEED3 C5342A 1261C4 DF8F8A 7DA8DF D56D66 548DD5 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E8EEF7 E9F1EA F6EDE2 F8EAE6 F0EDF4',
      '161005 231B0B 302714 29210F 443A22 F8F3E8 E9E2D4 C0B6A1 938871 7B5F12 51411D 3B311A F0A09A 8DB6EC F0A09A 8DB6EC 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 363733 2E3822 44341A 452C1E 3C3331'), '아이폰', '#F4E8CE'],
    ['로즈 골드', '2015년 아이폰 6s, 분홍빛 금색', pack(
      'FFF3F1 FEFEFE FFF8F7 FAEAE8 ECD6D3 351C1A 47302D 7A625F 99827F 99514A ECC6C1 FFEAE7 C5342A 1261C4 DF8F8A 7DA8DF D56D66 548DD5 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E8EEFA E8F1EC F5EDE5 F7EAE9 EFEDF7',
      '180F0D 251918 332422 2C1E1D 483634 FAF1F0 ECE0DE C4B3B0 978482 924C45 5F3733 3E2E2B F0A09A 8DB6EC F0A09A 8DB6EC 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 38353E 30372D 463325 472B28 3D313C'), '아이폰', '#ECC6C1'],
    ['세이지', '2025년 아이폰 17, 잿빛 도는 연두', pack(
      'F4F8ED FDFEFC F8FAF4 ECF1E3 D9DFCB 21270F 343A24 656B56 848B76 636F40 DCE3CD ECF3DE C5342A 1261C4 DF8F8A 7DA8DF D56D66 548DD5 1D5FD1 1F7A4D A45903 B8372B 6750B5 17707A A8407A E7EEF8 E7F1EB F4EEE3 F6EAE7 EEEDF5',
      '10120A 1B1E12 262A1C 202417 393E2C F2F5EC E1E4DA B5BAAA 878C7B 5D693B 40472E 303524 F0A09A 8DB6EC F0A09A 8DB6EC 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 303939 283B28 3E3720 3F2F23 353537'), '아이폰', '#A9B689'],
    ['글레이셔', '2026년 아이폰 18 프로, 빙하의 옅은 하늘색', pack(
      'F1F7FE FEFEFE F6FAFE E8EFF9 D2DDEB 182535 2C3847 5D6978 7D8897 3D6AA3 D3E1F4 E6F1FE C5342A 1261C4 DF8F8A 7DA8DF D56D66 548DD5 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E8EEFA E8F1EC F5EDE5 F7EAE9 EFEDF7',
      '0D1217 171D25 222933 1C232C 333C48 EFF4FA DEE3EB AFB8C4 818A96 39659B 2C4564 2A333E F0A09A 8DB6EC F0A09A 8DB6EC 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 2C3848 243A38 3B362F 3B2E33 323447'), '아이폰', '#E8F2FF'],
    ['딥 블루', '2025년 아이폰 17 프로, 밤바다 같은 남색', pack(
      'F4F6FB FDFEFF F8F9FC ECEEF5 D9DBE5 21232E 333640 646772 858892 2F3653 D9DFF4 EBEFFB C5342A 1261C4 DF8F8A 7DA8DF D56D66 548DD5 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E7EEFA E7F1ED F4EDE6 F6EAEA EEEDF8',
      '101115 1A1C22 26282F 202229 383B44 F2F3F7 E1E3E8 B5B7BF 868991 596281 3E4354 30323A F0A09A 8DB6EC F0A09A 8DB6EC 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 2F3746 273936 3D352D 3E2D31 343344'), '아이폰', '#32374A'],
    ['라벤더', '2025년 아이폰 17, 연한 보라', pack(
      'F9F4FD FEFDFF FBF8FE F3EBF8 E2D7E9 2B1E33 3D3144 6E6276 8F8396 81519D DFCEEA F6EAFE C5342A 1261C4 DF8F8A 7DA8DF D56D66 548DD5 1D5FD1 1F7A4D A35800 B8372B 6750B5 17707A A8407A E8EDFA E8F0ED F5ECE6 F7E9EA EFECF8',
      '140F17 201A24 2C2531 261F2A 403746 F6F1F9 E6E0EA BCB4C2 8E8594 7B4B96 513760 372E3D F0A09A 8DB6EC F0A09A 8DB6EC 94BDF5 66C795 E8B062 EC8078 B5A6EC 62C0C4 E09AC0 343648 2C3737 42342F 432B32 393246'), '아이폰', '#DFCEEA']
  ];

  var saved = null, mine = null, revision = null, colors = clone(C.current() || C.defaults()), base = clone(colors), pick = null, busy = false;
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function same(a, b) { return JSON.stringify(a).toUpperCase() === JSON.stringify(b).toUpperCase(); }
  function slot(key) { return C.slots.filter(function (s) { return s[0] === key; })[0]; }
  function $(q) { return root.querySelector(q); }
  function all(q) { return Array.prototype.slice.call(root.querySelectorAll(q)); }

  /* ── 붓 ── */
  function random(s) { return function () { s = Math.imul(s ^ s >>> 15, 1 | s) + 0x6D2B79F5 | 0; return ((s ^ s >>> 14) >>> 0) / 4294967296; }; }
  // 가운데는 정확한 색 그대로 두고, 가장자리와 끝에만 붓결을 준다. seed가 같으면 색을 바꿔도 붓결은 그대로다.
  function paint(g, x0, y, x1, w, color, seed) {
    var r = random(seed * 7919 + 13), n = Math.max(8, Math.round(w * 1.1)), L = x1 - x0, phase = r() * 6, amp = w * .05, tilt = (r() - .5) * w * .16, i, k;
    g.strokeStyle = color; g.lineCap = 'round';
    for (i = 0; i < n; i++) {
      var t = i / (n - 1) - .5, e = Math.abs(t) * 2, a = x0 + (r() * .05 + e * e * .035) * L, b = x1 - (r() * r() * .2 + e * e * .07) * L, yy = y + t * w;
      if (e > .86 && r() < .35) continue;
      g.lineWidth = w / n * (e > .8 ? 1.1 : 2.1); g.beginPath();
      var gap = e > .7 ? r() * .5 + .4 : 2;
      for (k = 0; k <= 22; k++) {
        var u = k / 22, x = a + (b - a) * u, v = yy + Math.sin(u * 3 + phase) * amp + tilt * (u - .5);
        if (!k || (u > gap && u < gap + .12)) g.moveTo(x, v); else g.lineTo(x, v);
      }
      g.stroke();
      if (e > .58 && r() < .5) { g.save(); g.globalAlpha = .13; g.strokeStyle = r() < .5 ? '#000' : '#fff'; g.lineWidth = 1; g.stroke(); g.restore(); }
    }
    for (i = 0; i < w / 9; i++) { g.beginPath(); g.arc(x1 - r() * L * .06, y + (r() - .5) * w * 1.05, r() * 1.6 + .4, 0, 7); g.fillStyle = color; g.fill(); }
  }
  function fit(canvas) {
    var q = Math.min(global.devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight, g;
    canvas.width = w * q; canvas.height = h * q; g = canvas.getContext('2d'); g.scale(q, q);
    return { g: g, w: w, h: h };
  }
  function stroke(canvas) {
    var f = fit(canvas), b = canvas.parentNode, key = b.getAttribute('data-key');
    paint(f.g, 2, f.h / 2, f.w - 2, f.h * .74, colors[b.getAttribute('data-mode')][key], 1 + C.slots.indexOf(slot(key)));
  }
  // 화면 구조 그림: [왼쪽, 세로 가운데, 오른쪽, 굵기, 색 이름]
  var SCENE = [[0, .5, 1, .94, 'page'], [.07, .13, .46, .075, 'strong'], [.62, .13, .9, .1, 'accent'], [.05, .4, .94, .37, 'line'], [.065, .4, .915, .33, 'card'],
    [.12, .3, .44, .05, 'ink'], [.12, .39, .52, .034, 'sub'], [.12, .47, .38, .034, 'mute'], [.6, .32, .84, .065, 'up'], [.6, .46, .8, .065, 'down'],
    [.05, .78, .94, .24, 'line'], [.065, .78, .915, .2, 'panel'], [.11, .78, .3, .09, 'candleUp'], [.33, .78, .49, .09, 'candleDown'], [.54, .78, .84, .11, 'select']];
  function scene(canvas) {
    var f = fit(canvas), set = colors[canvas.getAttribute('data-scene')];
    SCENE.forEach(function (s, i) { paint(f.g, f.w * s[0], f.h * s[1], f.w * s[2], f.h * s[3], set[s[4]], 11 + i); });
  }

  /* ── 읽기 쉬운지 확인 ── */
  function light(hex) {
    return [1, 3, 5].reduce(function (sum, at, i) {
      var c = parseInt(hex.substr(at, 2), 16) / 255;
      return sum + [.2126, .7152, .0722][i] * (c <= .03928 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4));
    }, 0);
  }
  function contrast(a, b) { var x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
  var NEED = { strong: 4.5, ink: 4.5, sub: 4.5, mute: 3, up: 4, down: 4, link: 4, ok: 4, warn: 4, bad: 4, violet: 4, teal: 4, pink: 4 };
  function faint(mode, key) { return NEED[key] && contrast(colors[mode][key], colors[mode].card) < NEED[key]; }

  /* ── 화면 ── */
  function swatch(mode, key) {
    var s = slot(key);
    if (!colors[mode][key]) return '<div class="cs-none"><b>' + s[1] + '</b><span>다크는 ' + (key === 'barUp' ? '상승' : '하락') + ' 숫자 색을 씁니다</span></div>';
    return '<button type="button" class="cs-swatch" data-mode="' + mode + '" data-key="' + key + '" aria-haspopup="dialog"><canvas></canvas><b>' + s[1] + '</b><span class="cs-hex"></span><em></em></button>';
  }
  function dots(c) {
    return ['light', 'dark'].map(function (m) {
      return ['page', 'panel', 'select', 'accent', 'up', 'down'].map(function (k) { return '<i style="background:' + c[m][k] + '"></i>'; }).join('');
    }).join('');
  }
  root.innerHTML =
    '<section class="cs-start" aria-labelledby="cs-start-title"><h2 id="cs-start-title">스타일 고르기</h2><p class="cs-hint">누르면 실제 화면에 입혀서 먼저 보여 줍니다.</p>' + PRESETS.map(function (p, i) {
      var first = !i || PRESETS[i - 1][3] !== p[3], last = !PRESETS[i + 1] || PRESETS[i + 1][3] !== p[3];
      return (first ? '<div class="cs-kind" role="group" aria-label="' + p[3] + '"><h3>' + p[3] + '</h3><div class="cs-presets">' : '')
        + '<button type="button" class="cs-preset" data-preset="' + i + '" aria-pressed="false" aria-haspopup="dialog" title="' + p[1] + '"><span class="cs-dots">' + dots(p[2]) + '</span>'
        + (p[4] ? '<i class="cs-device" style="background:' + p[4] + '"></i>' : '') + '<b>' + p[0] + '</b><em></em></button>' + (last ? '</div></div>' : '');
    }).join('') + '</section>'
    + '<div class="cs-modes">' + MODES.map(function (m) {
      return '<section class="cs-mode is-' + m[0] + '" aria-label="' + m[1] + '"><h2>' + m[1] + '</h2><canvas class="cs-scene" data-scene="' + m[0] + '" role="img" aria-label="' + m[1] + ' 색으로 칠한 화면 그림"></canvas>'
        + GROUPS.map(function (g) { return '<h3>' + g[0] + '</h3><div class="cs-grid">' + g[1].split(' ').map(function (k) { return swatch(m[0], k); }).join('') + '</div>'; }).join('') + '</section>';
    }).join('') + '</div>'
    + '<div class="cs-bar"><div class="cs-actions"><span class="cs-status" role="status">저장된 색을 확인하는 중입니다.</span><button type="button" data-cancel disabled>변경 취소</button><button type="button" data-original disabled>기본 색으로</button><button type="button" data-mine disabled>내 스타일로 저장</button><button type="button" class="cs-save" data-save disabled>전체 적용</button></div></div>'
    + '<dialog class="cs-where" aria-labelledby="cs-where-title"><header><div><h2 id="cs-where-title"></h2><p class="cs-about"></p></div><button type="button" data-close>닫기</button></header>'
    + '<div class="cs-pages" role="group" aria-label="화면 고르기"></div>'
    + '<div class="cs-stage"><p class="cs-wait"></p><i class="cs-ring" hidden></i></div>'
    + '<div class="cs-try" hidden><button type="button" data-turn="-1">이전 스타일</button><button type="button" data-turn="1">다음 스타일</button><span class="cs-tone" role="group" aria-label="화면 밝기">'
      + MODES.map(function (m) { return '<button type="button" data-tone="' + m[0] + '" aria-pressed="false">' + m[1].split(' ')[0] + '</button>'; }).join('') + '</span><button type="button" class="cs-save" data-choose>이 스타일 쓰기</button></div>'
    + '<div class="cs-spots"><button type="button" data-spot="-1" disabled>이전</button><span role="status"></span><button type="button" data-spot="1" disabled>다음</button></div>'
    + '<form class="cs-edit"><input type="color" aria-label="색 고르기"><input type="text" maxlength="7" spellcheck="false" autocomplete="off" aria-label="색 번호">'
    + '<button type="button" data-step="8">밝게</button><button type="button" data-step="-8">어둡게</button><button type="button" data-undo>되돌리기</button></form></dialog>';

  function label(button) {
    var mode = button.getAttribute('data-mode'), key = button.getAttribute('data-key');
    button.querySelector('.cs-hex').textContent = colors[mode][key].toUpperCase();
    button.querySelector('em').textContent = faint(mode, key) ? '카드 위에서 흐림' : '';
  }
  function draw() { all('.cs-swatch').forEach(function (b) { stroke(b.querySelector('canvas')); label(b); }); all('.cs-scene').forEach(scene); }
  function status(text) { $('.cs-status').textContent = text; }
  function dirty() { return saved ? !same(colors, saved) : C.isDraft(); }
  function controls() {
    $('[data-save]').disabled = busy || revision === null || !dirty();
    $('[data-cancel]').disabled = busy || !dirty();
    $('[data-original]').disabled = busy || revision === null || !saved;
    $('[data-mine]').disabled = busy || revision === null || same(colors, PRESETS[0][2]);
    all('.cs-preset').forEach(function (b, i) {
      b.setAttribute('aria-pressed', String(same(colors, PRESETS[i][2])));
      b.querySelector('em').textContent = revision !== null && same(saved || C.defaults(), PRESETS[i][2]) ? '적용 중' : '';
    });
  }
  function idle() {
    status(revision === null ? '저장된 색을 확인하지 못했습니다. 새로고침하세요.' : dirty() ? '이 브라우저에서만 보입니다. 다른 화면도 둘러보세요.'
      : saved ? '모든 방문자에게 적용된 색입니다.' : '아직 저장한 색이 없어 기본 색을 씁니다. 붓 자국을 누르면 쓰이는 곳이 보입니다.');
    controls();
  }
  function changed() {
    if (same(colors, saved || C.defaults())) C.draft(null);
    else if (!C.draft(colors)) { C.apply(colors); }
    idle();
  }
  function editor() {
    var form = $('.cs-edit');
    if (!pick || !pick.key) return;
    $('#cs-where-title').textContent = (pick.mode === 'light' ? '라이트 ' : '다크 ') + slot(pick.key)[1];
    $('.cs-about').textContent = ABOUT[pick.key] + (faint(pick.mode, pick.key) ? '. 지금 색은 카드 위에서 흐리게 보입니다.' : '');
    form.querySelector('[type=color]').value = colors[pick.mode][pick.key].toLowerCase();
    form.querySelector('[type=text]').value = colors[pick.mode][pick.key].toUpperCase();
  }
  function set(hex, typing) {
    colors[pick.mode][pick.key] = hex.toUpperCase();
    all('.cs-swatch[data-mode="' + pick.mode + '"]').forEach(function (b) { if (b.getAttribute('data-key') === pick.key) stroke(b.querySelector('canvas')); label(b); });
    scene($('.cs-scene[data-scene="' + pick.mode + '"]'));
    var form = $('.cs-edit');
    form.querySelector('[type=color]').value = hex.toLowerCase();
    if (!typing) form.querySelector('[type=text]').value = hex.toUpperCase();
    $('.cs-about').textContent = ABOUT[pick.key] + (faint(pick.mode, pick.key) ? '. 지금 색은 카드 위에서 흐리게 보입니다.' : '');
    changed();
    if (view) dress(view.contentWindow, shown());
  }
  // base: 마지막으로 고른 시작 색 또는 저장된 색. '되돌리기'가 돌아갈 자리다.

  /* ── 쓰이는 곳 모달 ── */
  var view = null, spots = [], at = 0, timer2 = 0, visit = 0;
  function trying() { return pick && !pick.key; }   // 스타일 미리보기로 연 상태
  function shown() { return trying() ? PRESETS[pick.style][2] : saved || dirty() ? colors : null; }
  // 화면 안에 색을 입힌다. null이면 그 화면의 원래 색이다.
  function dress(win, next) {
    if (win.NineColors) { win.NineColors.apply(next); return; }
    [['light', '--nc-'], ['dark', '--nd-']].forEach(function (m) {
      C.slots.forEach(function (s) {
        var value = next && next[m[0]][s[0]], style = win.document.documentElement.style;
        if (value) style.setProperty(m[1] + s[0], value); else style.removeProperty(m[1] + s[0]);
      });
    });
  }
  /* scan:start - 이 색 자리에만 표식 색을 잠깐 넣고, 실제로 그 색이 된 곳을 찾는다. 화면이 바뀌어도 목록을 따로 고칠 필요가 없다. */
  function scan(win, mode, key, now, all, dress) {
    var doc = win.document, probe = JSON.parse(JSON.stringify(now || all)), still = doc.createElement('style'), found = [], seen = {};
    probe[mode][key] = '#01FE02';
    var mark = /rgba?\(1, (?:254|203), 2\b/;
    still.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
    doc.head.appendChild(still);
    dress(win, probe);
    Array.prototype.forEach.call(doc.body.querySelectorAll('*'), function (el) {
      if (/^(SCRIPT|STYLE|IFRAME|INS|OPTION)$/.test(el.tagName) || el.closest('ins, #nine-color-draft, .navbar, .sidebar-left, .mtab-bar, .global-watchlist-drawer')) return;   // 어느 화면에나 있는 메뉴 대신 본문을 가리킨다
      if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
      var box = el.getBoundingClientRect(), css = win.getComputedStyle(el), kind = '';
      if (box.width < 3 && box.height < 3) return;
      var svg = el.namespaceURI === 'http://www.w3.org/2000/svg';
      var text = Array.prototype.some.call(el.childNodes, function (n) { return n.nodeType === 3 && n.textContent.trim(); }) || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
      if (text && mark.test(svg ? css.fill : css.color)) kind = '글자';
      else if (svg) { if (!/^(svg|g|defs)$/.test(el.tagName) && (mark.test(css.fill) || mark.test(css.stroke))) kind = '그림'; }
      else if (mark.test(css.backgroundColor) || mark.test(css.backgroundImage)) kind = '바탕';
      else if (['Top', 'Right', 'Bottom', 'Left'].some(function (side) { return parseFloat(css['border' + side + 'Width']) && css['border' + side + 'Style'] !== 'none' && mark.test(css['border' + side + 'Color']); })) kind = '테두리';
      if (!kind) return;
      // 표의 줄처럼 같은 모양이 되풀이되면 한 곳만 보여 준다.
      var name = kind + el.tagName + (el.getAttribute('class') || '') + '<' + ((el.parentNode.getAttribute && el.parentNode.getAttribute('class')) || '');
      if (seen[name]) { seen[name].count++; return; }
      found.push(seen[name] = { el: el, kind: kind, name: name, count: 1 });
    });
    dress(win, now);
    still.remove();
    return found;
  }
  /* scan:end */
  function ring() {
    var el = $('.cs-ring'), spot = spots[at], stage = $('.cs-stage');
    if (!view || !spot) { el.hidden = true; return; }
    if (!spot.el.isConnected) { el.hidden = true; clearTimeout(timer2); timer2 = setTimeout(look, 300, visit, 9, spots.length); return; }   // 시세가 바뀌며 다시 그려진 자리
    // 사이트는 PC에서 화면 배율(zoom)을 쓰므로 실제로 보이는 크기의 비율로 맞춘다.
    var box = spot.el.getBoundingClientRect(), frame = view.getBoundingClientRect(), outer = stage.getBoundingClientRect();
    var inner = frame.width / view.contentWindow.innerWidth, zoom = outer.width / stage.offsetWidth, pad = 5;
    el.hidden = false;
    el.style.left = ((frame.left - outer.left + box.left * inner) / zoom - pad) + 'px';
    el.style.top = ((frame.top - outer.top + box.top * inner) / zoom - pad) + 'px';
    el.style.width = (box.width * inner / zoom + pad * 2) + 'px';
    el.style.height = (box.height * inner / zoom + pad * 2) + 'px';
  }
  // 가까운 제목을 찾아 화면의 어느 부분인지 알려 준다.
  function near(el, own) {
    for (var p = el.parentNode, i = 0; p && p.querySelector && i < 9; p = p.parentNode, i++) {
      var h = p.querySelector('h1, h2, h3, h4, [class*="title"]'), t = h && h.textContent.replace(/\s+/g, ' ').trim();
      if (t && t !== own && t.length < 30) return t.replace(/[▾▼▸]$/, '') + ' - ';
    }
    return '';
  }
  function show(move) {
    var spot = spots[at], out = $('.cs-spots span');
    all('[data-spot]').forEach(function (b) { b.disabled = spots.length < 2; });
    if (!spot) { ring(); return; }
    var words = (spot.el.textContent || '').replace(/\s+/g, ' ').trim();
    out.textContent = (at + 1) + ' / ' + spots.length + '곳. ' + (near(spot.el, words) || '') + spot.kind + (words && words.length < 40 ? ' "' + words.slice(0, 24) + '"' : '') + (spot.count > 1 ? ' 외 같은 모양 ' + (spot.count - 1) + '개' : '');
    if (move) spot.el.scrollIntoView({ block: 'center', inline: 'nearest' });
    ring();
  }
  function look(turn, tries, last) {
    if (turn !== visit || !view) return;
    var win = view.contentWindow, keep = spots[at] && spots[at].name;
    win.document.documentElement.classList.toggle('dark', pick.mode === 'dark');
    if (trying()) {   // 화면이 늦게 밝기를 정하는 경우가 있어 몇 번 더 맞춘다
      dress(win, shown()); $('.cs-wait').hidden = true;
      if (tries < 4) timer2 = setTimeout(look, 1000, turn, tries + 1, -1);
      return;
    }
    spots = scan(win, pick.mode, pick.key, shown(), colors, dress);
    // 차트 봉은 캔버스에 그려져 색을 읽을 수 없으므로 차트 자체를 가리킨다.
    if (/^candle/.test(pick.key)) win.document.querySelectorAll('canvas').forEach(function (c) { if (!spots.length && c.getBoundingClientRect().height > 180) spots.push({ el: c, kind: '차트 봉', name: 'canvas', count: 1 }); });
    var index = spots.findIndex(function (s) { return s.name === keep; });
    at = Math.max(0, index);
    $('.cs-wait').hidden = true;
    if (spots.length) show(index < 0 || tries < 2);
    else { ring(); all('[data-spot]').forEach(function (b) { b.disabled = true; }); $('.cs-spots span').textContent = tries < 6 ? '이 화면에서 찾는 중입니다.' : '이 화면에는 지금 이 색이 보이지 않습니다. 다른 화면을 골라 보세요.'; }
    // 시세와 표가 늦게 붙으므로 개수가 멈출 때까지 다시 찾는다.
    if (tries < 6 || (tries < 10 && spots.length !== last)) timer2 = setTimeout(function () { look(turn, tries + 1, spots.length); }, 1500);
  }
  function sample(mode) {
    var p = mode === 'light' ? '--nc-' : '--nd-', set = C.defaults()[mode];
    function v(key) { return 'var(' + p + (set[key] ? key : key === 'barUp' ? 'up' : 'down') + ',' + (set[key] || set[key === 'barUp' ? 'up' : 'down']) + ')'; }
    function tag(text, ink, bg) { return '<span style="color:' + v(ink) + ';background:' + v(bg) + '">' + text + '</span>'; }
    function candle(key, x, y, h) { return '<path d="M' + x + ' ' + (y - 16) + 'v' + (h + 32) + '" stroke="' + v(key) + '" stroke-width="3"/><rect x="' + (x - 12) + '" y="' + y + '" width="24" height="' + h + '" style="fill:' + v(key) + '"/>'; }
    var font = global.getComputedStyle(d.documentElement);   // 예시 그림도 사이트 글꼴 두 가지를 쓴다
    return '<!DOCTYPE html><html lang="ko"><link rel="stylesheet" href="' + global.NineAsset.url('css/fonts.css') + '"><style>body{margin:0;padding:28px;background:' + v('page') + ';color:' + v('ink') + ';font:18px/1.6 ' + font.getPropertyValue('--font-ui') + '}section{padding:20px 24px;margin-bottom:20px;border:1px solid ' + v('line')
      + ';border-radius:16px;background:' + v('card') + '}h2{margin:0 0 12px;font:700 20px/1.4 ' + font.getPropertyValue('--font-serif') + ';color:' + v('strong') + '}span{display:inline-block;margin:4px 8px 4px 0;padding:4px 12px;border-radius:8px}i{display:block;height:22px;margin:8px 0;border-radius:4px}</style><body>'
      + '<section><h2>상태와 링크</h2>' + tag('정상 수신', 'ok', 'okBg') + tag('20분 지연', 'warn', 'warnBg') + tag('연결 오류', 'bad', 'badBg') + tag('자세히 보기', 'link', 'infoBg') + '</section>'
      + '<section><h2>분류</h2>' + tag('공시', 'violet', 'violetBg') + tag('리포트', 'teal', 'okBg') + tag('이벤트', 'pink', 'badBg') + '</section>'
      + '<section><h2>막대그래프</h2><i style="width:62%;background:' + v('barUp') + '"></i><i style="width:38%;background:' + v('barDown') + '"></i></section>'
      + '<section><h2>차트 봉</h2><svg width="320" height="170" role="img" aria-label="오른 봉과 내린 봉">' + candle('candleUp', 40, 60, 70) + candle('candleUp', 90, 36, 62) + candle('candleDown', 140, 40, 48) + candle('candleDown', 190, 66, 60) + candle('candleUp', 240, 30, 84) + '</svg></section>'
      + '<section><h2>선택과 강조</h2><span style="color:#fff;background:' + v('accent') + '">주요 버튼</span>' + tag('선택한 칸', 'strong', 'select') + tag('마우스를 올린 칸', 'sub', 'hover') + tag('안쪽 상자', 'mute', 'inner') + '</section></body></html>';
  }
  function size() {
    if (!view) return;
    var stage = $('.cs-stage'), wide = stage.offsetWidth > 720 ? 1280 : 390, scale = stage.offsetWidth / wide;
    view.style.width = wide + 'px'; view.style.height = stage.offsetHeight / scale + 'px'; view.style.transform = 'scale(' + scale + ')';
    ring();
  }
  function leave() { visit++; clearTimeout(timer2); if (view) view.remove(); view = null; spots = []; at = 0; $('.cs-ring').hidden = true; }
  function go(index) {
    leave();
    var turn = visit, page = PAGES[index], frame = d.createElement('iframe'), wait = $('.cs-wait');
    all('[data-page]').forEach(function (b) { b.setAttribute('aria-pressed', String(+b.getAttribute('data-page') === index)); });
    wait.hidden = false; wait.textContent = page[0] + ' 화면을 여는 중입니다.';
    $('.cs-spots span').textContent = ''; all('[data-spot]').forEach(function (b) { b.disabled = true; });
    frame.title = page[0] + ' 화면 미리보기'; frame.tabIndex = -1;
    if (trying()) frame.nineColors = shown();   // 그 창의 NineColors가 저장된 색 대신 이 색으로 시작한다
    // load는 광고까지 기다리므로 본문이 준비되면 바로 시작한다.
    function ready() {
      if (turn !== visit) return;
      var win = frame.contentWindow, doc = win && win.document, style;
      if (!doc || !doc.body || doc.readyState === 'loading' || doc.URL === 'about:blank') { timer2 = setTimeout(ready, 150); return; }
      style = doc.createElement('style');
      style.textContent = '#nine-color-draft{display:none!important}';
      doc.head.appendChild(style);
      // 보기 전용: 안쪽 버튼과 링크는 눌리지 않고 스크롤만 된다.
      ['click', 'submit', 'pointerdown', 'mousedown', 'keydown'].forEach(function (type) { win.addEventListener(type, function (e) { e.preventDefault(); e.stopImmediatePropagation(); }, true); });
      win.addEventListener('scroll', ring, true);
      look(turn, 0, -1);
    }
    function put() { view = frame; $('.cs-stage').insertBefore(frame, $('.cs-ring')); size(); ready(); }
    if (page[1].charAt(0) === '/') { frame.src = page[1]; put(); return; }
    frame.srcdoc = sample(pick.mode); put();
  }
  // key가 있으면 그 색이 쓰이는 곳, 없으면 style 번째 스타일 미리보기로 연다.
  function open(mode, key, style) {
    pick = { mode: mode, key: key, style: style };
    var order = (FIRST[key] || []).slice(), box = $('.cs-where');
    $('.cs-try').hidden = !!key; $('.cs-spots').hidden = $('.cs-edit').hidden = !key;
    if (!key) tryStyle();
    PAGES.forEach(function (p, i) { if (order.indexOf(i) < 0) order.push(i); });
    $('.cs-pages').innerHTML = order.map(function (i) { return '<button type="button" data-page="' + i + '" aria-pressed="false">' + PAGES[i][0] + '</button>'; }).join('');
    editor(); box.showModal(); $('.cs-pages').scrollLeft = 0;
    d.documentElement.style.overflow = 'hidden';
    go(order[0]);
  }
  function tryStyle() {
    var p = PRESETS[pick.style], now = same(colors, p[2]);
    $('#cs-where-title').textContent = p[0] + ' 미리보기';
    $('.cs-about').textContent = (pick.style + 1) + ' / ' + PRESETS.length + ' ' + p[3] + '. ' + (now ? '지금 고른 스타일입니다.' : p[1] + '. 아직 바뀐 것은 없습니다.');
    $('[data-choose]').disabled = now;
    all('[data-tone]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-tone') === pick.mode)); });
    if (view) { view.nineColors = p[2]; dress(view.contentWindow, p[2]); }
  }
  function choose() {
    var next = PRESETS[pick.style];
    if (!same(colors, C.defaults()) && !PRESETS.some(function (p) { return same(colors, p[2]); }) && !global.confirm('직접 바꾼 색을 아직 내 스타일로 저장하지 않았습니다. 이 스타일로 바꾸면 사라집니다. 바꿀까요?')) return;
    close(); reset(next[2]); changed();
    if (dirty()) status(next[0] + ' 스타일을 골랐습니다. 아직 이 브라우저에서만 보입니다. 모두에게 보이려면 전체 적용을 누르세요.');
  }
  // 닫기 버튼은 바로 정리하고, Esc로 닫은 경우는 close 이벤트가 정리한다. 이벤트가 늦게 와도 그사이 다시 연 모달은 건드리지 않는다.
  function shut() {
    if ($('.cs-where').open || !pick) return;
    leave(); d.documentElement.style.overflow = '';
    var b = pick.key ? $('.cs-swatch[data-mode="' + pick.mode + '"][data-key="' + pick.key + '"]') : all('.cs-preset')[pick.style];
    pick = null; if (b) b.focus();
  }
  function close() { $('.cs-where').close(); shut(); }
  $('.cs-where').addEventListener('close', shut);
  $('.cs-where').addEventListener('click', function (event) { if (event.target === event.currentTarget) close(); });
  global.addEventListener('resize', size);

  function reset(next) { colors = clone(next); base = clone(next); draw(); editor(); }

  root.addEventListener('click', function (event) {
    var b = event.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (b.hasAttribute('data-key')) open(b.getAttribute('data-mode'), b.getAttribute('data-key'));
    else if (b.hasAttribute('data-page')) go(+b.getAttribute('data-page'));
    else if (b.hasAttribute('data-spot')) { at = (at + +b.getAttribute('data-spot') + spots.length) % spots.length; show(true); }
    else if (b.hasAttribute('data-close')) close();
    else if (b.hasAttribute('data-preset')) open(d.documentElement.classList.contains('dark') ? 'dark' : 'light', '', +b.getAttribute('data-preset'));
    else if (b.hasAttribute('data-turn')) { pick.style = (pick.style + +b.getAttribute('data-turn') + PRESETS.length) % PRESETS.length; tryStyle(); }
    else if (b.hasAttribute('data-tone')) { pick.mode = b.getAttribute('data-tone'); tryStyle(); go(+$('[data-page][aria-pressed="true"]').getAttribute('data-page')); }
    else if (b.hasAttribute('data-choose')) choose();
    else if (b.hasAttribute('data-step')) {
      var hex = colors[pick.mode][pick.key], step = +b.getAttribute('data-step');
      set('#' + [1, 3, 5].map(function (i) { return ('0' + Math.max(0, Math.min(255, parseInt(hex.substr(i, 2), 16) + step)).toString(16)).slice(-2); }).join(''));
    } else if (b.hasAttribute('data-undo')) {
      set(base[pick.mode][pick.key]);
    }
    else if (b.hasAttribute('data-cancel')) { C.draft(null); reset(saved || C.defaults()); idle(); }
    else if (b.hasAttribute('data-save')) send({ colors: colors });
    else if (b.hasAttribute('data-mine') && global.confirm('지금 보이는 색을 내 스타일로 저장할까요? 전에 저장한 내 스타일은 바뀌고, 방문자가 보는 색은 그대로입니다.')) send({ mine: colors });
    else if (b.hasAttribute('data-original') && global.confirm('저장한 색을 지우고 사이트 기본 색으로 돌아갈까요? 모든 방문자에게 바로 적용됩니다.')) send({ colors: null });
  });
  $('.cs-edit').addEventListener('submit', function (event) { event.preventDefault(); });
  $('.cs-edit [type=color]').addEventListener('input', function (event) { set(event.target.value); });
  // 차트는 처음 그릴 때 봉 색을 읽으므로 색을 정한 뒤 화면을 다시 연다.
  $('.cs-edit').addEventListener('change', function () { if (view && /^candle/.test(pick.key) && view.src) go(+$('[data-page][aria-pressed="true"]').getAttribute('data-page')); });
  $('.cs-edit [type=text]').addEventListener('input', function (event) {
    var m = /^#?([0-9a-f]{6})$/i.exec(event.target.value.trim());
    event.target.setAttribute('aria-invalid', String(!m));
    if (m) set('#' + m[1], true);
  });

  /* ── 저장 ── */
  function take(data) {
    var full = C.complete(data.colors), own = C.complete(data.mine), card = all('.cs-preset')[0];
    saved = C.valid(full) ? clone(full) : null; mine = C.valid(own) ? clone(own) : null; revision = data.revision;
    PRESETS[0][2] = mine || C.defaults();
    card.querySelector('.cs-dots').innerHTML = dots(PRESETS[0][2]);
    card.title = PRESETS[0][1] = mine ? '내가 저장한 색' : '지금까지 쓰던 청록과 흰 종이색';
  }
  // body: { colors } 모든 방문자에게 적용(null은 기본 색으로), { mine } 내 스타일 칸에만 저장
  function send(body) {
    busy = true; controls(); status('저장하는 중입니다.');
    global.NineHttp.json(C.url, { private: true, retries: 0, fetchOptions: { method: 'PUT', credentials: 'include', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ revision: revision }, body)) } }).then(function (b) {
      take(b.data); busy = false;
      if (body.mine) { C.saved(b.data); base = clone(colors); changed(); status('내 스타일에 저장했습니다. 방문자에게도 보이려면 전체 적용을 누르세요.'); return; }
      C.draft(null); C.saved(b.data);
      reset(saved || C.defaults()); idle();
    }).catch(function (error) {
      busy = false; controls();
      status(error.status === 403 ? '관리자 로그인이 끊겼습니다. 다시 로그인한 뒤 저장하세요.' : error.status === 409 ? '다른 곳에서 먼저 저장했습니다. 새로고침한 뒤 다시 저장하세요.'
        : '저장하지 못했습니다. 바꾼 색은 이 브라우저에 남아 있습니다.');
    });
  }
  global.NineHttp.json(C.url, { private: true, retries: 1, fetchOptions: { cache: 'no-store' } }).then(function (b) {
    take(b.data); C.saved(b.data);
    if (!C.isDraft() && !pick) reset(saved || C.defaults());
    idle();
  }).catch(idle);

  C.draft(C.isDraft() ? colors : null);   // 설정 화면에서는 떠 있는 미리보기 표시를 거둔다
  draw(); controls();
  var width = root.clientWidth, timer;
  if (global.ResizeObserver) new global.ResizeObserver(function () {
    if (root.clientWidth === width) return;
    width = root.clientWidth; clearTimeout(timer); timer = setTimeout(draw, 120);
  }).observe(root);
})(window);
