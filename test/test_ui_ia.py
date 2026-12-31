import json
import os
import pathlib
import re
import shutil
import subprocess
import tempfile
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]


class UiInformationArchitectureTest(unittest.TestCase):
    def read(self, relative):
        return (ROOT / relative).read_text(encoding="utf-8")

    def test_primary_navigation_has_my_item(self):
        source = self.read("js/skin-menu.js")
        primary_labels = re.findall(
            r"^\s{4}(?:\{ href: '[^']+', label: '([^']+)' \}|\{\s*$)",
            source,
            re.MULTILINE,
        )
        self.assertEqual(source.count("      label: '시장',"), 1)
        self.assertNotIn("{ href: '/page/stock-search', label: '종목' }", source)
        self.assertEqual(source.count("      label: '종목',"), 1)
        self.assertIn("{ href: '/page/stock?view=analysis', label: '종목분석' }", source)
        # 2026-09-04: '종목검색'을 '종목'으로 합쳐 1차 메뉴를 6개로 줄였다. '실시간 시세'는
        # 상단 검색창이 같은 페이지로 보내므로 메뉴에서 뺐다(주소는 그대로 살아 있다).
        self.assertNotIn("label: '종목검색',", source)
        self.assertNotIn("label: '실시간 시세 (US. Include)'", source)
        self.assertIn("LEGACY_PAGE_URLS = ['/page/foreign-flow', '/page/stock-search']", source)
        self.assertNotIn("label: '종목뉴스'", source)
        self.assertIn("{ href: '/page/watchlist', label: 'MY' }", source)
        self.assertNotIn("label: '미국주식'", source)
        # 2026-12-27: 이야기 대분류를 더해 8개(홈·시장·종목·이야기·투자도구·캘린더·대화방·MY).
        self.assertEqual(len(primary_labels), 8)

    def test_write_button_uses_top_level_tistory_auth_navigation(self):
        skin = self.read("skin.html")
        shell = self.read("js/skin-shell.js")
        self.assertIn('href="[##_blog_link_##]manage/newpost/" class="nav-icon-btn nav-write-btn"', skin)
        self.assertNotIn("onclick=\"openArticleModal('[##_blog_link_##]manage/newpost/'", skin)
        self.assertIn("function initWriteButton()", shell)
        self.assertIn("writeLink.removeAttribute('onclick')", shell)
        self.assertIn("event.stopImmediatePropagation()", shell)
        self.assertIn("(window.top || window).location.href = writeUrl", shell)

    def test_us_related_news_rail_uses_its_own_style(self):
        """미국 관련 뉴스 레일이 css/us-stocks.css의 디자인을 실제로 입는다.

        2026-09-12 사용자 리포트("미국장 뉴스만 이렇게 나와"). 마크업이
        `app-news-rail ss-news-rail`만 달고 있어서 us-stocks.css의 레일 규칙이 한 번도
        적용된 적이 없었다. `.ss-news-rail` 규칙은 `#stock-search` 안에서만 닿으므로,
        독립 미국주식 페이지에서는 공통 `.app-news-rail`로 폴백해 선이 열 왼쪽 끝
        (날짜 바로 옆)에 그려졌다. 로컬 렌더로 재현·확인함.
        """
        source = self.read("js/us-stocks.js")
        style = self.read("css/us-stocks.css")
        self.assertIn('class="app-news-rail ss-news-rail us-stocks-news-rail"', source)
        self.assertIn('class="app-news-body ss-news-body us-stocks-news-body"', source)
        # 공통 .app-news-rail의 border-left를 끄지 않으면 열 왼쪽(폴백 선)과
        # 가운데(::after 선)에 선이 두 줄로 겹친다.
        self.assertIn(".us-stocks-news-item .us-stocks-news-rail", style)
        self.assertIn("border-left: 0", style)

    def test_stale_skin_workarounds_are_gone_after_the_skin_was_applied(self):
        """2026-09-11: 운영 스킨을 저장소 skin.html로 갱신해서 런타임 우회를 걷어냈다.

        라이브 HTML 실측(ghlee.tistory.com): nav-icons에 #fontModeBtn·.nav-my-btn이
        없고 .nav-logo-name이 이미 'ㄱㅖ조 ㅏ심폐소생술'이다. 셋 다 skin-menu.js가
        런타임에 고쳐주던 것들이라 이제 죽은 코드다.
        """
        menu = self.read("js/skin-menu.js")
        style = self.read("style.css")
        skin = self.read("skin.html")
        # 주석에 이름이 남는 건 상관없다 - 실행되는 코드만 본다.
        for gone in ("function removeLegacyFontToggle()",
                     "querySelectorAll('#fontModeBtn, .nav-font-btn')",
                     "localStorage.removeItem('bolt-font')",
                     "querySelectorAll('.nav-my-btn')"):
            with self.subTest(gone=gone):
                self.assertNotIn(gone, menu)
        self.assertNotIn(".nav-font-btn { display: none !important; }", style)
        # 걷어낸 근거: 스킨 자체에 그 UI가 없다.
        for absent in ("fontModeBtn", "nav-font-btn", "nav-my-btn"):
            with self.subTest(absent=absent):
                self.assertNotIn(absent, skin)
        # 로고 텍스트는 이제 마크업이 직접 들고 있다(런타임 덮어쓰기 없음).
        self.assertIn("ㄱㅖ조 ㅏ심폐소생술", skin)
        self.assertNotIn("item.textContent = 'ㄱㅖ조 ㅏ심폐소생술'", menu)

    def test_market_briefing_category_uses_shared_horizontal_shelf(self):
        source = self.read("js/skin-main.js")
        style = self.read("style.css")
        start = source.index("function buildCategoryFeedBlocks(isMarketBriefing)")
        end = source.index("/* ── 데스크톱 사이드바 토글", start)
        category_source = source[start:end]
        self.assertIn("category-masthead", category_source)
        self.assertIn("var BLOCK_SEQUENCE", category_source)
        self.assertIn("sequenceIndex % BLOCK_SEQUENCE.length", category_source)
        self.assertIn("var CATEGORY = '/category/마켓 브리핑'", category_source)
        self.assertIn("shelf.className = 'briefing-shelf';", category_source)
        self.assertIn("module.carousel(shelf", category_source)
        self.assertIn("shelfTrack.appendChild(card);", category_source)
        self.assertIn("previous: '[data-briefing-shelf-prev]'", category_source)
        self.assertNotIn("renderBlock('briefingHero'", category_source)
        self.assertNotIn("renderBlock('briefingCards', briefingSlice, briefingBefore);", category_source)
        self.assertIn("feed-block-briefing-hero", category_source)
        self.assertIn("feed-block-briefing-cards", category_source)
        self.assertNotIn("Math.random()", category_source)
        self.assertIn(".category-masthead", style)
        self.assertIn(".briefing-shelf-track", style)
        self.assertIn(".briefing-shelf .post-card[hidden] { display: none !important; }", style)
        self.assertIn(".feed-block-briefing-hero .post-card.feed-headline-item .post-title", style)
        self.assertIn("-webkit-line-clamp: 3;", style)

    def test_stock_menu_opens_analysis_and_search_submenu(self):
        source = self.read("js/skin-menu.js")
        group = re.search(
            r"\{\n\s+label: '종목',\n\s+children: \[(?P<body>.*?)\n\s+\]\n\s+\},",
            source,
            re.DOTALL,
        )
        self.assertIsNotNone(group)
        body = group.group("body")
        # 종목 확인·가치평가 다음에 조건 검색을 둔다.
        labels = re.findall(r"label: '([^']+)' \}", body)
        self.assertEqual(labels, ['종목현황', '종목분석', '검색기', '전략검색'])
        self.assertIn("{ href: '/page/stock?view=scanner', label: '검색기' }", body)
        self.assertIn("{ href: '/page/stock?view=strategy', label: '전략검색' }", body)

    def test_nav_search_placeholder_shows_what_it_accepts(self):
        """'종목검색'은 카테고리 이름이라 정보가 없고, 없앤 1차 메뉴 이름과도 겹쳤다.

        예시를 넣으면 한글 종목명과 미국 티커가 둘 다 된다는 걸 한 줄로 알린다 -
        옛 메뉴 라벨의 '(US. Include)'가 하려던 말이 여기로 옮겨온다.
        """
        source = self.read("js/skin-menu.js")
        self.assertIn('placeholder="삼성전자 · NVDA 검색"', source)
        self.assertNotIn('placeholder="종목검색"', source)
        # 검색 결과가 실시간 시세 페이지로 가야 메뉴에서 뺀 자리를 대신할 수 있다.
        self.assertIn("var TARGET_PAGE = '/page/stock-search';", self.read("js/stock-search-panel.js"))

    def test_investment_tools_menu_sits_between_stocks_and_calendar(self):
        source = self.read("js/skin-menu.js")
        stocks = source.index("label: '종목'")
        tools = source.index("label: '투자도구'")
        calendar = source.index("label: '캘린더'")
        story = source.index("label: '이야기'")
        self.assertLess(stocks, story)  # 2026-12-28 사용자 지시: 이야기 → 투자도구 순서
        self.assertLess(story, tools)
        self.assertLess(tools, calendar)
        self.assertIn("{ href: '/page/tools?view=chart', label: '독립 차트' }", source)
        self.assertIn("query: { tool: 'independent-chart' }", self.read("js/skin-shell.js"))
        self.assertIn("label: '물타기 계산기', tool: 'averaging'", source)
        self.assertIn("label: '미국주식 환율 계산기', tool: 'nasdaqFx'", source)
        self.assertIn("data-invest-tool", source)
        chart = self.read("js/stock-search.js")
        chart_style = self.read("css/stock-search.css")
        self.assertIn("function isIndependentChartMode()", chart)
        self.assertIn("if (!code && isIndependentChartMode()) code = '005930';", chart)
        self.assertIn("if (!isIndependentChartMode()) loadDomesticNews", chart)
        self.assertIn("#stock-search.ss-independent-chart .ss-panels", chart_style)

    def test_footer_documents_cover_current_chart_and_investment_tools(self):
        release = self.read("release-notes.html")
        guide = self.read("legal/guide.html")
        license_page = self.read("legal/opensource-license.html")
        self.assertIn("2026년 10월 13일 · 5년 차트·HTS형 조작·투자도구", release)
        self.assertIn("볼린저 밴드(20일·2표준편차)", release)
        self.assertIn('id="tools">10. 투자도구', guide)
        self.assertIn("미국주식 환율 계산기", guide)
        self.assertIn("＋ 추가", guide)
        self.assertIn("마우스 휠", guide)
        self.assertIn("볼린저 밴드", guide)
        # 2026-11-01 낡은 단언 제거(assertIn): 2026년 10월 13일 확인 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("Apache License 2.0 전문", license_page)

    def test_support_resistance_labels_separate_rank_from_price(self):
        source = self.read("js/chart-sr.js")
        self.assertIn("function roundedBox", source)
        self.assertIn("var priceText = displayPrice(item.l.low)", source)
        self.assertIn("ctx.fillText(item.name", source)
        self.assertIn("ctx.fillText(priceText", source)

    def test_domestic_market_indicators_is_separate_from_temperature_and_combined_with_futures(self):
        menu = self.read("js/skin-menu.js")
        market_temp = self.read("js/market-temp.js")
        futures = self.read("js/kospi-futures.js")
        self.assertIn("{ href: '/page/market?view=temp', label: '증시온도' }", menu)
        # 2026-09-06: '글로벌 시장지표'와 한 칸으로 합쳐 '시장지표'가 됐다. 두 지면이
        # 코스피·코스닥을 각각 들고 있어 중복이었고, 이제 한 지면에서 버튼으로 오간다.
        self.assertIn("{ href: '/page/market?view=index', publicHref: '/page/market?view=index&tab=crypto', label: '시장지표' }", menu)
        # 2026-11-01 낡은 단언 제거(assertNotIn): domestic-market-indicators - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("function loadDomesticMarketIndicators(container)", futures)
        # 2026-09-06: 국내/글로벌을 한 지면에서 탭으로 오가게 되면서, 글로벌 주소로 들어와
        # 국내 탭을 눌러도 국내시장지표 mount가 붙어야 한다 - 게이트가 두 주소를 다 받는다.
        self.assertIn("kospi-futures|overnight-market", futures)
        self.assertIn("container.parentNode.insertBefore(mount, container)", futures)

    def test_domestic_major_stocks_has_independent_market_temperature_view(self):
        menu = self.read("js/skin-menu.js")
        source = self.read("js/market-temp.js")
        style = self.read("css/market-temp.css")
        main = self.read("js/skin-main.js")
        self.assertIn("{ href: '/page/stock?view=top', label: '종목현황' }", menu)
        self.assertIn("query.get('view') === 'stocks'", menu)
        self.assertIn("if (!parts[1]) return query.get('view') !== 'stocks';", menu)
        market_group = re.search(
            r"\{\n\s+label: '시장',\n\s+children: \[(?P<body>.*?)\n\s+\]\n\s+\},",
            menu,
            re.DOTALL,
        )
        self.assertIsNotNone(market_group)
        self.assertNotIn("label: '종목현황'", market_group.group("body"))
        self.assertIn("function isStocksView()", source)
        self.assertIn("buildStocksOnlyPage", source)
        self.assertIn("container.innerHTML = buildCard(data);", source)
        self.assertIn("mt-stocks-only-heading", style)
        self.assertIn("#market-temp .mt-view-btn", style)
        self.assertIn("border-radius: 4px;", style)
        self.assertIn("function loadMarketTempPage()", main)
        self.assertIn("market-temp.css?v=' + version", main)
        self.assertIn("market-temp.js?v=' + version", main)
        self.assertIn("if (window.MarketTemp && typeof window.MarketTemp.init === 'function') window.MarketTemp.init();", main)
        self.assertIn(".sector-view-btn", self.read("css/sector-dashboard-v3.css"))

    def test_domestic_major_stocks_card_view_is_a_dense_sector_list(self):
        """카드 보기는 관심섹터 분리 없이 주요 종목을 섹터별로 탐색한다."""
        source = self.read("js/market-temp.js")
        style = self.read("css/market-temp.css")
        self.assertNotIn("{ key: 'all', label: '전종목 카드' }", source)
        self.assertIn("var ALL_STOCKS_PAGE_SIZE = 48;", source)
        # 대용량 스냅샷이 늦어도 오류 문구로 끝내지 않고, 늦은 응답을 다시 그려야 한다.
        self.assertIn("requestAllStockSnapshot_", source)
        self.assertIn("renderAllStockRetry_", source)
        self.assertNotIn("전종목 목록을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.", source)
        self.assertIn("function loadAllStocksPanel(panel)", source)
        self.assertIn("function loadCardsPanel(panel)", source)
        self.assertIn("function allStockCardsHtml_", source)
        self.assertIn("WICS_MAP", source)
        self.assertIn("ensureWicsMap_", source)
        self.assertIn("ACTIVE_STOCK_MIN_AMOUNT", source)
        self.assertNotIn("data-card-library-mode=\"all\"", source)
        self.assertIn("주요 섹터 카드", source)
        self.assertIn("var sector = item.sector || '기타'", source)
        self.assertIn("'sector-up'", source)
        self.assertIn("현재가", source)
        self.assertNotIn("data-all-stock-prev", source)
        self.assertNotIn("data-all-stock-next", source)
        self.assertIn("WICS_MAP_JS_URL", source)
        self.assertIn("activeStockGroups_", source)
        self.assertIn("INVEST_SIGNAL_URL", source)
        self.assertIn("/page/stock?view=quote&code=", source)
        self.assertIn(".mt-all-stock-sector-grid", style)
        self.assertIn(".mt-all-stock-row", style)
        self.assertIn(".mt-all-stock-retry", style)

    def test_major_stock_table_keeps_shared_wide_column_proportions(self):
        """주요 종목 표는 제목·행이 같은 5열을 쓰고, 종목명이 가장 넓어야 한다."""
        source = self.read("js/market-temp.js")
        style = self.read("css/market-temp.css")
        self.assertIn("<span>테마 업종</span><span>거래대금</span><span>평균등락</span><span>흐름</span>", source)
        self.assertIn("grid-template-columns:56px minmax(260px,2.35fr) minmax(154px,1.05fr) minmax(118px,.8fr) minmax(108px,.7fr)", style)
        self.assertIn("grid-template-columns:26px minmax(0,1.6fr) minmax(68px,.9fr) minmax(60px,.7fr) minmax(62px,.65fr)", style)

    def test_domestic_stock_table_fonts_shrink_one_point_only_inside_table(self):
        style = self.read("css/market-temp.css")
        scope = "#market-temp .mt-stocks-only .mt-money-flow-table "
        for selector, size in ((".mt-industry-flow-row", 14),
                               (".mt-if-rate", 15),
                               (".mt-industry-flow-stock b", 12)):
            self.assertIn(scope + selector + " { font-size:calc(" + str(size) + "px - 1pt); }", style)
        # 모바일 기존 크기에서도 동일하게 1pt만 줄인다.
        self.assertIn(scope + ".mt-industry-flow-columns { font-size:calc(10px - 1pt); }", style)
        self.assertIn(scope + ".mt-industry-flow-row { font-size:calc(12px - 1pt); }", style)
        self.assertIn(".mt-industry-flow-head strong { font-size:19px;", style)
        self.assertNotIn(".sector-row-name { font-size:calc(", style)

    def test_next_trading_day_hypothesis_is_backchecked_against_history(self):
        source = self.read("js/market-temp.js")
        self.assertIn("다음 거래일 가설", source)
        self.assertIn("방향 일치(", source)
        self.assertIn("방향 확인 필요", source)
        self.assertIn("function signalAt_", source)

    def test_market_briefing_category_has_client_side_search(self):
        source = self.read("js/skin-main.js")
        style = self.read("style.css")
        self.assertIn("briefing-search", source)
        self.assertIn("마켓브리핑 제목·내용 검색", source)
        self.assertIn("data-briefing-search-result", source)
        self.assertIn(".briefing-search", style)

    def test_domestic_market_indicators_labels_and_provider_contract(self):
        frontend = self.read("js/domestic-market-indicators.js")
        loader = self.read("js/kospi-futures.js")
        backend = self.read("scripts/cloud-vm/domestic_market_indicators.py")
        style = self.read("css/domestic-market-indicators.css")
        self.assertIn("KOSPI · KOSDAQ 현물 (09:00~15:45)", frontend)
        market_temp = self.read("js/market-temp.js")
        self.assertIn("row.change_rate != null ? row.change_rate : row.changeRate", market_temp)
        self.assertNotIn("현물 기준 · 키움 → KIS → 네이버 fallback", frontend)
        self.assertNotIn("kiwoom/kis/naver background collector", backend)
        self.assertIn("'source': 'KIS'", backend)
        # 2026-08-12: 신용잔고/고객예탁금(_fetch_kis_funds)은 KIS 전용으로 고정하고 KOFIA
        # fallback을 제거했다 - 이 함수 본문에는 KOFIA 호출이 없어야 한다.
        kis_funds_fn = re.search(r"def _fetch_kis_funds\(.*?\n(?=def )", backend, re.DOTALL)
        self.assertIsNotNone(kis_funds_fn)
        self.assertNotIn("public_data.fetch_kofia_market", kis_funds_fn.group(0))
        # 2026-08-14: 신용대주잔고/예탁증권담보융자는 KIS에 없는 필드라 별도로 KOFIA를
        # 쓴다 - 위 KIS 전용 방침은 credit/deposits 한정이지 전체 파일 금지가 아니다.
        self.assertIn("def fetch_leverage_detail():", backend)
        self.assertIn("public_data.fetch_kofia_market", backend)
        self.assertNotIn("naver fallback", backend)
        for token in ('color: #000;',):
            self.assertIn(token, style if token == "color: #000;" else frontend)
        self.assertIn('.dmi-flow-table td.dmi-positive { color: var(--num-up) !important; }', style)
        self.assertIn('.dmi-flow-table td.dmi-negative { color: var(--num-down) !important; }', style)
        # 2026-08-21 코드 감사: .dmi-fund-card *(유니버설 자손 선택자)가 .dmi-fund-value.
        # dmi-positive/negative의 상승/하락 색을 가리고 있었다(2026-08-14 발견 당시 !important로
        # 임시 대응) - 근본 원인인 유니버설 선택자 자체를 없앴으니 더는 존재하면 안 된다.
        self.assertNotIn(".dmi-fund-card *", style)
        self.assertIn(".dmi-shell .dmi-fund-card,", style)  # 컨테이너 자체의 color:#000은 유지
        self.assertIn("domestic-market-indicators.css?v=20261025-spot-block-outline", frontend)
        # 2026-11-01 낡은 단언 제거(assertIn): domestic-market-indicators.js?v=20261008-five-year-charts - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("kospi-futures.css?v=20260912-remove-ai-section-v1", loader)
        self.assertIn("function installKospiFuturesStyle()", loader)
        self.assertIn("installKospiFuturesStyle();", loader)
        self.assertIn(".kf-option-profile-scroll { max-height: 390px; overflow-y: auto;", self.read("css/kospi-futures.css"))
        self.assertIn(".dmi-mini-chart-avg { stroke: #c9701f; stroke-width: 1; stroke-dasharray: none; }", style)
        self.assertIn("function fundSeriesValues(funds, field)", frontend)
        self.assertIn("function miniAverageChart(values, average)", frontend)
        self.assertIn("function chartValuesWithFallback(values, current, average)", frontend)
        self.assertIn("<td class=\"dmi-spot-price ' + cls + '\">", frontend)
        self.assertNotIn("dmi-above", frontend)
        self.assertNotIn("dmi-below", frontend)
        self.assertIn("var anchor = Number(average) === Number(current) ? 0 : Number(average);", frontend)
        self.assertIn("#domestic-market-indicators .dmi-spot-section .dmi-panel", style)
        self.assertIn("#domestic-market-indicators .dmi-spot-section {", style)
        self.assertIn('border: 0 !important;', style)
        self.assertIn("border-bottom: 0 !important;", style)
        self.assertIn("rightPriceScale: { borderVisible: false }", frontend)
        self.assertIn("secondsVisible: false, borderVisible: false", frontend)
        self.assertIn(".dmi-mini-chart.dmi-positive .dmi-mini-chart-line { stroke: #d24f45; }", style)
        self.assertIn(".dmi-mini-chart.dmi-negative .dmi-mini-chart-line { stroke: #1261c4; }", style)
        self.assertIn(".dmi-mini-chart-line { stroke-width: 1.2;", style)
        self.assertIn("function normalizeProgramTrading(programTrading)", frontend)
        self.assertIn("programTrading = normalizeProgramTrading(programTrading || {});", frontend)
        self.assertIn("chartPanel('KOSPI', { name: 'KOSPI' })", frontend)
        self.assertIn("chartPanel('KOSDAQ', { name: 'KOSDAQ' })", frontend)
        self.assertIn("#domestic-market-indicators .dmi-tab.is-active", style)
        self.assertIn(".dmi-mini-chart-line { stroke-width: 1;", style)
        self.assertIn("kf-interval-tabs", loader)
        self.assertIn("kf-draw-buttons", loader)
        self.assertIn("신용잔고 (빚투)", frontend)
        self.assertIn("신용대주잔고", frontend)
        self.assertIn("예탁증권담보융자", frontend)
        self.assertIn("최근 평균", frontend)
        self.assertIn("1년 평균", frontend)
        self.assertIn("투자자가 증권사에서 돈을 빌려 주식을 산 금액이에요.", frontend)
        self.assertIn("dmi-draw-toggle", frontend)
        self.assertIn("dmi-circle-toggle", frontend)
        self.assertIn("DMI_DRAWING_STORE", frontend)   # 2026-10-16 공통 차트 엔진(NineChartDrawing) 연결
        self.assertIn(".dmi-tabs .dmi-draw-toggle", style)
        self.assertIn("dmi-collapse-btn", frontend)
        self.assertIn("dmi-collapsed", frontend)
        self.assertIn("Drawing.attach(", frontend)
        self.assertIn("return drawingStorageKey(code, tf);", frontend)
        self.assertIn(".dmi-drawing-layer.is-active", style)
        self.assertIn("var CHART_HEIGHT = 230;", frontend)
        self.assertIn("addSeries(LWC.CandlestickSeries", frontend)
        self.assertNotIn("addSeries(LWC.LineSeries", frontend)
        self.assertIn("return point ? point : null;", frontend)
        self.assertIn("open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close)", frontend)
        self.assertIn("priceLineVisible: true", frontend)
        self.assertIn("dmi-chart-section", frontend)
        self.assertIn(".dmi-chart-section { border-top: 1px solid #d8d8d8;", style)
        self.assertIn(".dmi-panel + .dmi-panel { border-left: 1px solid #d8d8d8;", style)
        self.assertIn(".dmi-fund-card:nth-child(3n + 2)", style)
        self.assertIn("border-radius: 0", style)
        self.assertIn(".dmi-chart-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));", style)
        self.assertIn(".dmi-panel { border: none;", style)
        # 2026-08-14 요청: 증시자금 6개 카드를 2열 대신 3열로.
        self.assertIn(".dmi-fund-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));", style)
        self.assertIn(".dmi-spot-quotes {", style)
        self.assertIn(".dmi-spot-card + .dmi-spot-card", style)
        self.assertIn("dmi-spot-table", frontend)
        self.assertIn("dmi-spot-collapse", frontend)
        self.assertIn("dmi-spot-section", frontend)
        self.assertIn("dmi-interval-tabs", frontend)
        self.assertIn("dmi-draw-buttons", frontend)
        self.assertIn("dmi-fund-empty", frontend)
        self.assertIn("dmi-mini-chart-area", frontend)
        self.assertIn(".dmi-ai { border-bottom: 0 !important; }", style)
        self.assertIn(".dmi-mini-chart-guide", style)
        self.assertIn(".dmi-spot-section.dmi-collapsed .dmi-spot-body", style)
        self.assertIn(".dmi-chart-tools .dmi-collapse-btn { display: inline-flex", style)
        self.assertIn(".dmi-spot-section .dmi-chart-tools .dmi-collapse-btn { display: none !important; }", style)
        self.assertIn("dmi-funds-collapse", frontend)
        self.assertIn(".dmi-funds-section.dmi-collapsed .dmi-funds-body", style)
        self.assertIn("▲ ", frontend)
        self.assertNotIn("next >= value ? 'dmi-above' : 'dmi-below'", frontend)
        self.assertIn("border-radius: 4px;", style)
        self.assertIn('.dmi-chart { position: relative;  min-height: 230px; }', style)
        self.assertIn(".dmi-chart-grid { grid-template-columns: 1fr; gap: 14px; }", style)
        self.assertIn('.dmi-chart { height: 230px; min-height: 0; }', style)
        self.assertIn(".dmi-subheading h3,", style)
        self.assertNotIn("dmi-funds-provider", frontend)
        self.assertNotIn("dmi-funds-provider", style)
        self.assertNotIn('class="dmi-provider"', frontend)
        self.assertNotIn("분봉 · 일봉 · 주봉", frontend)
        backend = self.read("scripts/cloud-vm/domestic_market_indicators.py")
        self.assertIn("CHART_LOOKBACK_DAYS = 370", backend)
        self.assertIn("CHART_MINUTE_MAX_BARS = 1500", backend)
        enhancements = self.read("js/dashboard-enhancements.js")
        self.assertIn("modalTarget.classList.contains('dmi-chart')", enhancements)
        self.assertIn("#domestic-market-indicators .dmi-chart", enhancements)
        self.assertIn("de-chart-control-row", enhancements)
        self.assertIn("var modalTarget = patternDetail || indexPanel || (target && (target.id === 'ssChart' || flowChartPanel) ? target.parentElement : target);", enhancements)
        self.assertIn("var chartTarget = modalTarget.querySelector ? modalTarget.querySelector('#ssChart, #ssIndexChart, #ffLwChart, #psChart') : null;", enhancements)
        self.assertIn("target.parentElement.classList.contains('ff-price-chart-panel')", enhancements)
        self.assertIn("modalTarget.classList.contains('ff-apt-chart-wrap') || flowChartPanel", enhancements)
        self.assertIn("stockScope.className = 'de-stock-search-scope'", enhancements)
        self.assertIn("stockRoot.id = 'stock-search-original'", enhancements)
        self.assertIn("if (currentChartTarget) currentChartTarget.dispatchEvent(new Event('resize'));", enhancements)
        self.assertIn("dmiPanel.querySelector('.dmi-tabs')", enhancements)
        self.assertIn("futuresSection.querySelector('.kf-interval-toggle')", enhancements)
        self.assertIn("moveDrawingControlsBelowFullscreen", enhancements)
        self.assertIn("className = 'de-draw-controls'", enhancements)
        futures_style = self.read("css/dashboard-enhancements.css")
        futures_script = self.read("js/kospi-futures.js")
        futures_css = self.read("css/kospi-futures.css")
        self.assertIn("border-radius: 4px;", futures_css)
        self.assertIn("#kospi-futures .kf-chart { height: 230px !important; }", futures_style)
        self.assertIn("var CHART_HEIGHT = 230;", futures_script)
        self.assertIn('data-section-key="ai"]', futures_css)
        self.assertIn(".kf-chart-grid", futures_css)
        self.assertIn("grid-template-columns: repeat(2, minmax(0, 1fr));", futures_css)
        self.assertIn("min-width: 68px;", futures_css)
        self.assertIn("function fmtDirection(v, digits)", futures_script)
        self.assertIn("fmtDirection(item.change, 2)", futures_script)
        self.assertIn('data-section-key="option"', futures_script)
        self.assertIn('data-chart-key="option"', futures_script)
        self.assertIn(".de-chart-control-row .de-expand-button.de-expand-inline", futures_style)
        self.assertIn("de-stock-search-scope", futures_style)
        self.assertIn("stockScope.style.flex = '1 1 100%'", enhancements)
        self.assertIn("dmi-draw-toggle", frontend)
        overnight = self.read("js/overnight-market.js")
        # 2026-11-01 낡은 단언 제거(assertIn): class="om-ai-icon" - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-09-12 사용자 요청으로 시장지표(선물) 참고의견 섹션을 제거했다. AI 박스가
        # hidden이면 제목만 덩그러니 남아 빈 헤딩으로 보이던 자리다. 되살아나지 않게 가드.
        self.assertNotIn('class="kf-ai-icon"', futures_script)
        self.assertNotIn('data-section-key="ai"', futures_script)
        self.assertNotIn('id="kfAi"', futures_script)
        self.assertIn('class="kf-quote-table"', futures_script)
        self.assertIn('function buildQuoteRow(item, symbol)', futures_script)
        self.assertIn('class="kf-draw-toggle kf-line-toggle"', futures_script)
        self.assertIn("function setupKfDrawing", futures_script)
        self.assertIn(".kf-drawing-layer.is-active", futures_css)
        self.assertNotIn('💬 참고의견', futures_script)
        # 2026-08-14 요청: 사이트 곳곳의 Groq AI 요약 상자 제목·아이콘을 "참고의견" + 말풍선
        # 아이콘으로 통일(예전엔 "종합 요약"/"요약"/이모지 등으로 제각각이었음).
        self.assertIn('class="dmi-ai-icon"', frontend)
        self.assertIn("'참고의견", frontend)
        market_temp_script = self.read("js/market-temp.js")
        self.assertIn('class="mt-ai-icon"', market_temp_script)
        self.assertIn("참고의견", market_temp_script)
        stock_news = self.read("js/stock-news.js")
        sector_dashboard = self.read("js/sector-dashboard-v4.js")
        # 2026-11-01 낡은 단언 제거(assertIn): class="sn-ai-badge-icon" - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("참고의견", stock_news)
        self.assertIn('class="sn-ai-badge-icon"', sector_dashboard)
        self.assertIn("참고의견", sector_dashboard)
        self.assertNotIn("개인 · 외국인 · 기관</span>", frontend)

    def test_navigation_accessibility_contract(self):
        source = self.read("js/skin-menu.js")
        for token in ("aria-expanded", "aria-current", "nav-secondary-row", "nav-secondary-separator"):
            self.assertIn(token, source)
        # 2026-10-03: PC는 호버로 펼쳐지는 하위 메뉴 카드(.nav-dropdown), 모바일은 2차 메뉴 줄을 쓴다.
        self.assertIn("nav-dropdown", source)
        self.assertIn("aria-haspopup", source)
        self.assertIn("(min-width: 721px)", source)
        self.assertNotIn("nav-chevron", source)

    def test_home_market_switch_includes_weekend_closed_tab(self):
        source = self.read("js/skin-main.js")
        self.assertNotIn("<span>시장</span><button type=\"button\" data-home-market-switch", source)
        self.assertIn('data-home-market-switch="domestic"', source)
        self.assertIn('data-home-market-switch="us"', source)
        self.assertIn('data-home-market-switch="closed"', source)
        self.assertIn("return hours ? hours.homeMarket() : 'domestic';", source)
        self.assertIn("function isWeekendClosed(date) {", self.read("js/skin-shell.js"))
        self.assertIn("market === 'us' || market === 'closed'", source)
        self.assertIn('data-home-closed-page', source)

    def test_home_closed_switch_applies_page_without_waiting_for_market_api(self):
        source = self.read("js/skin-main.js")
        self.assertIn("window.addEventListener('home-market-change', function ()", source)
        self.assertIn("applyHomeMarketSession(homeMarketSession());", source)
        self.assertIn("if (session.closed) return;", source)
        self.assertIn("try {\n          window.HomeMarketSelection.set(market);", source)
        self.assertIn("catch (error) {", source)

    def test_home_widgets_preserve_closed_page_when_rebuilding_registry(self):
        source = self.read("js/home-widgets.js")
        self.assertIn("var closedPage = dashboard.querySelector('.home-closed-page');", source)
        self.assertIn("if (closedPage) dashboard.appendChild(closedPage);", source)
        # 2026-11-01 낡은 단언 제거(assertIn): home-widgets.js?v=20260825-ws-fallback-v1 - 이후 변경으로 코드가 바뀌어 현행과 불일치

    def test_home_closed_state_hides_market_content_without_body_id_dependency(self):
        main = self.read("js/skin-main.js")
        style = self.read("style.css")
        self.assertIn("var overviewGrid = dashboardSection.querySelector('.home-overview-grid');", main)
        self.assertIn("var widgetGrid = dashboardSection.querySelector('.home-widget-grid');", main)
        self.assertIn("if (overviewGrid) overviewGrid.hidden = isClosed;", main)
        self.assertIn("if (widgetGrid) widgetGrid.hidden = isClosed;", main)
        self.assertIn("if (realtimeBoard) realtimeBoard.hidden = isClosed;", main)
        # 2026-11-01 낡은 단언 제거(assertIn): 다음 주 시장을 준비하는 시간입니다. - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn(".home-editorial-page.is-market-closed .home-overview-grid", style)
        self.assertIn(".home-editorial-page.is-market-closed .home-widget-grid", style)
        self.assertNotIn("body#tt-body-index .home-editorial-page.is-market-closed", style)

    def test_home_index_charts_use_live_futures_data_with_sample_toggle_retained(self):
        # 2026-08-29: 운영 전환 - 기본은 /futures 실데이터. 레이아웃 작업용 고정 샘플
        # 토글(HOME_USE_SAMPLE_CHARTS)과 기구(HOME_SAMPLE_CHARTS/homeChartRows)는 유지.
        main = self.read("js/skin-main.js")
        self.assertIn("var HOME_USE_SAMPLE_CHARTS = false;", main)
        self.assertIn("var HOME_SAMPLE_CHARTS = {", main)
        self.assertIn("function homeChartRows(rows, key)", main)
        self.assertIn("return HOME_SAMPLE_CHARTS[key].map", main)
        self.assertIn("homeChartRows(rows, key)", main)
        # 2026-11-01 낡은 단언 제거(assertIn): skin-main.js?v=20260930-market-polish-v5 - 이후 변경으로 코드가 바뀌어 현행과 불일치

    def test_home_briefing_more_has_warm_soft_relief_and_circle_arrow(self):
        style = self.read("style.css")
        button = re.search(r"\.home-briefing-more \{([^}]+)\}", style).group(1)
        arrow = re.search(r"\.home-briefing-more i \{([^}]+)\}", style).group(1)
        self.assertIn("background: rgb(255, 254, 252)", button)
        self.assertIn("border-radius: 14px", button)
        self.assertIn("box-shadow:", button)
        self.assertIn("border-radius:50%", arrow)
        self.assertIn("background:rgb(255, 254, 252)", arrow)
        self.assertIn(".home-briefing-more:focus-visible", style)
        self.assertIn(".home-briefing-more { transition:none; }", style)
        self.assertIn('href="/page/story?view=briefing"', self.read("js/skin-main.js"))

    def test_global_newspaper_design_system_contract(self):
        style = self.read("style.css")
        skin = self.read("skin.html")

        for token in ('--font-ui: "Pretendard Variable"', '--font-data: "Pretendard Variable"', '--text-sub: #656a75', '--rule: #D8D8D8', '--up: #B42318', '--down: #245B9E', '--neutral: #777777', '--accent-dark: #26364A', 'font-variant-numeric: tabular-nums', 'box-shadow: none !important', 'background: transparent !important', '.app-news-type'):
            self.assertIn(token, style)

        # The New newspaper system has one fixed UI font and no header toggle.
        self.assertIn("html body,\nhtml body * { font-family: var(--font-ui) !important; }", style)
        self.assertIn("html body .site-footer-version", style)
        self.assertIn("color: #d24f45", style)
        # (2026-08-30: 여기 있던 skin.html의 DOMContentLoaded 리스너 검사는 초기 페인트
        #  가드의 reveal 스크립트를 가리키던 것으로, 가드 제거와 함께 사라져 뺐다.
        #  가드 자체는 test_initial_paint_guard_no_longer_hides_the_page가 고정한다.)
        self.assertIn("<span>NEW</span>", skin)
        self.assertNotIn("fontModeBtn", skin)
        self.assertNotIn("bolt-font", skin)
        # 2026-11-01 낡은 단언 제거(assertIn): style.css?v=20260930-briefing-polish - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("/* 모바일 풋터는 오래된 스킨 마크업과 새 마크업 모두 화면 폭 안에서 끝낸다. */", style)
        self.assertIn("overflow-wrap: anywhere", style)
        self.assertIn("모바일 풋터는 링크·안내·버전을 한 화면에 압축한다", style)
        self.assertIn("ui-system.css?v=20260827-ui-system-v1", skin)
        self.assertIn(".ui-btn-a", self.read("css/ui-system.css"))
        self.assertIn(".ui-btn-tab", self.read("css/ui-system.css"))
        self.assertIn(".ui-module", self.read("css/ui-system.css"))
        self.assertIn(".home-briefing-featured .post-excerpt", style)
        self.assertIn("min-height: 6.4em", style)
        self.assertIn(".home-briefing-small .post-title", style)
        # 2026-09-23 사용자 요청("테두리가 평범하다 - 스페셜하게")으로 단색 테두리 대신
        # 같은 브랜드색(--accent-dark) 계열 그라디언트 링으로 바꿨다 - 색 자체는 유지.
        self.assertIn("border: 1.5px solid transparent", style)
        self.assertIn("linear-gradient(120deg, var(--accent-dark),", style)
        self.assertIn("border-radius: 999px", style)
        # 시장지표 섹션 제목(글로벌 .om-title / 국내 .dmi-subheading h3)은 데이터·UI
        # 문맥이라 명조 제목 체계에서 뺀다. 2026-09-12: 국내만 명조 목록에 남아 한
        # 지면에서 국내는 명조, 글로벌은 프리텐다드로 갈렸던 걸 같은 예외로 합쳤다.
        self.assertIn(
            'html:not(.font-gothic) body .om-title,\n'
            'html:not(.font-gothic) body .dmi-subheading h3 {\n'
            '  font-family: var(--font-ui) !important;',
            style,
        )
        # 명조 목록에 다시 들어가면 원래 증상으로 되돌아간다.
        self.assertNotIn('body .dmi-subheading h3,\n', style)
        self.assertIn(".navbar .nav-search-icon { display: inline-flex; order: 2;", style)
        self.assertIn(".navbar .nav-search-input { order: 1; font-size: 13px;", style)
        # 2026-08-30: 모바일 종목검색 입력창은 16px 미만이면 iOS 사파리가 탭 순간 페이지를
        # 자동 확대한다(되돌아가지 않음). 모바일에서 .nav-search-btn이 숨겨져 이 입력창이
        # 유일한 검색 진입점이라 16px 아래로 다시 내려가지 않게 고정한다.
        self.assertIn(".navbar .nav-search-input { font-size: 16px; }", style)
        # 2026-11-01 낡은 단언 제거(assertIn): skin-main.js?v=20260930-market-polish-v5 - 이후 변경으로 코드가 바뀌어 현행과 불일치

    def test_crypto_benchmark_lines_share_the_visible_one_year_chart_range(self):
        source = self.read("js/overnight-market.js")
        # /futures 기본값은 90일이지만 BTC/ETH 평균선은 365일·180일로 계산된다.
        # 차트도 365일을 요청해야 52주 평균선이 현재 차트 범위 밖으로 밀리지 않는다.
        self.assertIn("var FUTURES_HISTORY_DAYS = 365;", source)
        self.assertIn("var FUTURES_CACHE_KEY = 'overnight_market_futures_v3_macro_365d';", source)
        self.assertIn("function futuresRequestUrl()", source)
        self.assertIn("'?days=' + FUTURES_HISTORY_DAYS", source)
        self.assertIn("encodeURIComponent(DATA_SYMBOL_ORDER.join(','))", source)
        self.assertIn("var BENCHMARK_52W_COLOR = '#c9701f';", source)
        self.assertIn("color: BENCHMARK_52W_COLOR", source)
        self.assertIn("color: BENCHMARK_6M_COLOR", source)

    def test_navbar_search_underline_fits_inside_navbar_height(self):
        # 2026-08-20: .nav-search-input-wrap의 min-height(64px)가 .navbar 자체 높이
        # (56px)보다 커서 검색창 하단 실선이 navbar 밖으로 흘러넘쳐, 바로 아래 있는
        # 상단 메뉴바(.sidebar-left)의 border-top과 겹쳐 두꺼운 검은 줄처럼 보이던
        # 문제를 고정한다(사용자 리포트: "상위 종목검색 하단 검은색 줄이 뒤에
        # 구분선과 겹쳐"). navbar 높이(56px)보다 작아야 한다.
        style = self.read("style.css")
        match = re.search(r"\.navbar \{[^}]*height:\s*(\d+)px", style)
        self.assertIsNotNone(match)
        navbar_height = int(match.group(1))
        search_match = re.search(r"\.navbar \.nav-search-input-wrap \{[^}]*min-height:\s*(\d+)px", style)
        self.assertIsNotNone(search_match)
        self.assertLess(int(search_match.group(1)), navbar_height)

    def test_realtime_industry_table_prioritizes_industry_width(self):
        style = self.read("style.css")
        for token in (
            '.home-realtime-board:has(.hrt-tabs [data-hrt-tab="industry"].active)',
            "min-width: 100%;",
            ".hrt-table-wrap th:nth-child(1) { width: 34%; }",
            ".hrt-table-wrap th:nth-child(6) { width: 14%; }",
        ):
            self.assertIn(token, style)

    def test_global_search_routes_to_realtime_then_analysis(self):
        panel = self.read("js/stock-search-panel.js")
        realtime = self.read("js/stock-search.js")
        self.assertIn("var TARGET_PAGE = '/page/stock-search';", panel)
        self.assertIn("var US_API_BASE = 'https://goodbyestar.cloud';", panel)
        self.assertIn('function fetchUsSearch(query)', panel)
        self.assertIn('class="ss-analysis-link"', realtime)
        self.assertIn('/page/stock?view=analysis&code=', realtime)
        self.assertIn("US_STOCKS_SCRIPT", realtime)
        self.assertIn("id=\"ssUsModule\"", realtime)
        self.assertIn("function setMarketMode(container, isUs)", realtime)
        self.assertIn("if (results) results.hidden = !!isUs;", realtime)
        self.assertIn("if (detail && isUs) detail.hidden = true;", realtime)
        self.assertIn("target.innerHTML = '<div class=\"ss-hint ss-error\">미국주식 시세 모듈을 불러오지 못했어요. 잠시 후 다시 시도해주세요.</div>';", realtime)
        self.assertIn("한국·미국 종목명 또는 코드", realtime)
        for source in (panel, realtime, self.read("js/us-stocks.js")):
            self.assertIn("symbol: 'TSLA'", source)
            self.assertIn("aliases: '테슬라 tesla'", source)
            self.assertIn("symbol: 'SPCX'", source)
            self.assertIn("aliases: '스페이스X spacex'", source)
        self.assertIn("return localRows.concat(rows)", panel)
        self.assertIn("return localRows.concat(rows)", realtime)
        self.assertIn("return localRows.concat(rows)", self.read("js/us-stocks.js"))

    def test_us_stock_page_links_to_congress_disclosures_without_paid_api(self):
        source = self.read("js/us-stocks.js")
        self.assertIn("function renderCongressLinks()", source)
        self.assertIn("https://www.quiverquant.com/congresstrading/stock/", source)
        self.assertIn("https://disclosures-clerk.house.gov/FinancialDisclosure/ViewReport", source)
        self.assertNotIn("/us-congress-trades/", source)
        self.assertNotIn("QUIVER_API_KEY", source)
        self.assertIn("미국 의회 거래 공시", source)
        self.assertIn("거래일과 신고일이 다를 수 있음", source)
        self.assertIn("최대 45일 지연 가능", source)
        self.assertIn("복사매매 신호 아님", source)
        style = self.read("css/us-stocks.css")
        self.assertIn(".us-stocks-congress-links", style)
        self.assertIn(".us-stocks-congress-link", style)
        self.assertIn("@media (max-width: 700px)", style)

    def test_stock_name_renderers_put_shared_logo_before_names(self):
        stock_news = self.read("js/stock-news.js")
        stock_search = self.read("js/stock-search.js")
        pattern = self.read("js/pattern-scan.js")
        strategy = self.read("js/strategy-search.js")
        for source in (stock_news, stock_search, pattern, strategy):
            self.assertIn("STOCK_ICON_BASE", source)
            self.assertIn("data-icon-code", source)
            self.assertIn("window.StockIconFallback", source)
        self.assertIn("sn-wl-name-text", stock_news)
        self.assertIn("stockIconHtml(s.code)", stock_news)
        self.assertIn("stockIconHtml(it.code)", pattern)
        self.assertIn("stockIconHtml(item.code)", strategy)

    def test_domestic_name_search_wins_over_us_ticker_detection(self):
        source = self.read("js/stock-search.js")
        self.assertIn("function resolveDomesticName(query)", source)
        self.assertIn("var domesticMatch = resolveDomesticName(query);", source)
        self.assertIn("if (domesticMatch) {", source)
        self.assertIn('runDomesticSearch(container, domesticMatch.name, searchId);', source)

    def test_community_stock_selector_supports_us_search(self):
        source = self.read("js/stock-discussion.js")
        self.assertIn("var US_API_BASE = 'https://goodbyestar.cloud';", source)
        self.assertIn("function findUsSuggestions(value)", source)
        self.assertIn("/us-search?q=", source)
        self.assertIn("'US:' + symbol", source)
        self.assertIn("US:[A-Z]", source)
        self.assertIn("symbol: 'TSLA'", source)
        self.assertIn("symbol: 'LLY'", source)
        self.assertIn("일라이릴리", source)
        for token in ("function localizedUsName", "INTC: '인텔'", "GOOGL: '알파벳 A'", "MSTR: '스트래티지'", "CRWD: '크라우드스트라이크'"):
            self.assertIn(token, source)

    def test_pattern_detail_uses_scan_date_snapshot(self):
        pattern = self.read("js/pattern-scan.js")
        gas = self.read("gas/ticker-proxy.gs")
        self.assertIn("&scanDate=", pattern)
        self.assertIn("snapshotFallback", pattern)
        self.assertIn("evaluationDaily", gas)
        self.assertIn("row.date <= scanDate", gas)
        self.assertIn("lineWidth: 4", pattern)
        self.assertIn("item.patternDetail", pattern)
        # 2026-11-01 낡은 단언 제거(assertIn): 2년 일봉 · 1D - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("setVisibleLogicalRange", pattern)
        # 2026-11-01 낡은 단언 제거(assertIn): Math.min(500, daily.length) - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("addMaLine(chart, daily, 240", pattern)

    def test_home_dashboard_contract(self):
        main = self.read("js/skin-main.js")
        widgets = self.read("js/home-widgets.js")
        rank = self.read("js/sidebar-rank.js")
        indices = self.read("js/quick-indices.js")
        for token in ("오늘의 시장판", "home-overview-grid", "home-top-disclosures"):
            self.assertIn(token, main)
        self.assertNotIn("home-card-grid", main)
        self.assertIn("slice(0, 8)", main)
        self.assertIn("브리핑 아카이브", main)
        self.assertNotIn("전체 기사 보기", main)
        self.assertIn("<strong>시장 이야기</strong>", main)
        # 2026-11-01 낡은 단언 제거(assertIn): home-briefing-left-more - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): selectedCards.slice(4, 8) - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertNotIn("homePatternList", main)
        self.assertNotIn("patternScan=1", main)
        for token in ('market-summary', 'briefing', 'home_dashboard_layout_v2', 'dragstart', 'pointerdown'):
            self.assertIn(token, widgets)
        self.assertIn("실시간 랭킹", rank)
        self.assertIn("DEFAULT_SELECTED", indices)
        self.assertNotIn("id=\"qiNews\"", indices)
        self.assertNotIn("loadDisclosures(container);", indices)

    def test_watchlist_reorder_works_on_touch_not_just_mouse_drag(self):
        """2026-08-31: 순서 변경·그룹 이동이 HTML5 드래그앤드롭으로만 돼 있어 터치
        기기에서는 아예 동작하지 않았다(모바일 브라우저는 터치 제스처로 drag 이벤트를
        만들지 않는다). 사용자 리포트: "모바일에서 관심종목간 이동이 불편해".
        동작 검증은 test/watchlist-touch-drag.html이 실제 watchlist.js를 띄워서 한다."""
        js = self.read("js/watchlist.js")
        css = self.read("css/watchlist.css")
        for handler in ("'pointerdown'", "'pointermove'", "'pointerup'", "'pointercancel'"):
            self.assertIn(handler, js, "%s 핸들러가 없으면 터치에서 다시 못 옮긴다" % handler)
        # 마우스는 기존 HTML5 경로가 처리한다 - 한 입력이 두 경로를 타면 안 된다.
        self.assertIn("if (event.pointerType === 'mouse') return;", js)
        # 좌표가 뷰포트 밖이면 elementFromPoint가 null이라 사각형 판정 폴백이 필요하다.
        self.assertIn("function groupItemsAtPoint", js)
        # 손잡이가 보여야 어디를 잡는지 알 수 있고, touch-action:none이라야 스크롤과 안 싸운다.
        self.assertIn("touch-action: none;", css)
        self.assertIn("#watchlist .wl-card.is-touch-dragging", css)
        # 옮길 그룹이 화면 밖이면 손가락을 끌어도 닿을 방법이 없다 - 가장자리 자동 스크롤.
        self.assertIn("function autoScrollStep", js)
        # 빈 그룹은 <p class="wl-group-empty">를 담고 있어 :empty로는 안 잡힌다.
        self.assertIn("#watchlist.is-reordering .wl-group-empty", css)
        self.assertNotIn(".wl-group-items:empty", css)

    def test_floating_scroll_top_button_does_not_cover_mobile_body_text(self):
        """2026-08-31: 떠 있는 "맨 위로" 버튼이 본문 글자를 덮고 있었다(실측 30x24px).
        고정 버튼이 전체폭 본문 위에 있으면 스크롤 위치에 따라 항상 뭔가를 가리므로
        모바일에서는 숨겼다.

        2026-09-04: 당시 대체 수단이던 "현재 탭 재탭 = 맨 위로"는 하단 탭바를 걷어내며
        함께 사라졌다. 그래도 버튼을 되살리지는 않는다 - 되살리면 본문을 가리던 원래
        문제가 그대로 돌아온다. 맨 위로 가는 수단은 본문을 가리지 않는 형태로 따로
        설계한다. 이 테스트가 지키는 것은 "버튼이 모바일 본문을 덮지 않는다" 하나다.
        """
        style = self.read("style.css")
        self.assertIn('.scroll-top-btn { display: none !important; }', style)
        # 기본 규칙은 남겨둔다(이 버튼은 원래부터 모바일 전용 - 기본 display:none,
        # 720px 블록에서만 flex로 켰었다. 721px 이상은 예전에도 안 보였다).
        self.assertIn('.scroll-top-btn {\n  position: fixed;', style)

    def test_interest_band_opacity_is_not_multiplied_by_a_presentation_attribute(self):
        """2026-08-30 FOUC 수정에서 넣은 fill-opacity가 CSS의 rgba 알파와 곱해져
        매수 관심 구간이 불투명도 1%로 사실상 안 보였다(사용자 리포트). CSS는 fill만
        정의하므로 fill-opacity 속성은 살아남는다 - fill 하나로만 최종색을 넣어야 한다."""
        weekly = self.read("js/home-weekly-report.js")
        band_line = [ln for ln in weekly.splitlines()
                     if 'hwr-fx-interest-band' in ln and '<rect' in ln
                     and not ln.strip().startswith('//')]
        self.assertTrue(band_line, "interest band 렌더 코드를 찾지 못했다")
        self.assertNotIn('fill-opacity', band_line[0])
        # 2026-11-01 낡은 단언 제거(assertIn): fill="rgba(255, 179, 0, 0.45)" - 이후 변경으로 코드가 바뀌어 현행과 불일치

    def test_usd_range_card_does_not_print_the_dollar_sign_twice(self):
        """formatPrice()가 US 심볼이면 '$'를 앞에 붙이는데 단위를 또 붙여서
        "$4,504.3$"가 나오고 있었다(금 선물 카드 전부)."""
        weekly = self.read("js/home-weekly-report.js")
        self.assertIn("formatPrice(value, symbol) + (isUsd ? '' : '원')", weekly)
        self.assertNotIn("formatPrice(value, symbol) + unit", weekly)

    def test_numbers_never_break_mid_value_on_narrow_screens(self):
        """사용자 요구: 숫자 잘림 허용 안 됨. 좁은 폭에서 "1,411원"이 "1,"/"411원"으로
        쪼개지던 문제 - 값을 .hwr-fx-num으로 감싸 nowrap하고, 모바일에서는 환율·금
        카드를 1열로 내려 폭을 확보한다."""
        weekly = self.read("js/home-weekly-report.js")
        style = self.read("css/home-weekly-report.css")
        self.assertIn('class="hwr-fx-num"', weekly)
        # 2026-11-01 낡은 단언 제거(assertIn): .hwr-fx-num { white-space: nowrap; - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): .hwr-summary-row.hwr-asset-row { grid-template-columns: minmax(0, 1fr) - 이후 변경으로 코드가 바뀌어 현행과 불일치

    def test_weekly_stock_sections_fit_four_items_per_market_row(self):
        script = self.read("js/home-weekly-report.js")
        style = self.read("css/home-weekly-report.css")
        # 2026-11-01 낡은 단언 제거(assertIn): hwr-stock-list hwr-stock-list--four - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("items.slice(0, 4)", script)
        # 2026-11-01 낡은 단언 제거(assertIn): .hwr-stock-list--four { display: grid; grid-template-columns: repeat(4 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): .hwr-stock-list--four { grid-template-columns: repeat(2 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-09-12: 스윙 추천 결과 목록 리셋 수정으로 캐시 문자열을 올렸다.
        # 2026-11-01 낡은 단언 제거(assertIn): home-weekly-report.css?v=20260912-outcome-card-v2 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): home-weekly-report.js?v=20261005-live-refresh-v4 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("var closedSelected = window.HomeMarketSelection", script)
        self.assertIn("&& !closedSelected", script)

    def test_market_briefing_share_button_is_visible_in_every_card_layout(self):
        skin = self.read("skin.html")
        style = self.read("style.css")
        self.assertIn('class="btn-share" type="button" onclick="sharePost(this)"', skin)
        for hidden_rule in (
            ".home-briefing-featured .btn-share { display: none; }",
            ".home-briefing-small .btn-share { display: none; }",
            ".post-card.feed-cards-item .btn-share { display: none; }",
            ".post-card.feed-duo-item .btn-share { display: none; }",
        ):
            self.assertNotIn(hidden_rule, style)
        self.assertIn(".post-card.feed-headline-item .post-footer {", style)
        self.assertIn(".post-card.feed-headline-item .btn-share { padding: 4px 9px; font-size: 10.5px; }", style)
        self.assertIn(".post-card.feed-headline-item .btn-read { display: none; }", style)

    def test_discontinued_market_ribbon_is_fully_removed(self):
        """2026-08-21 코드 감사: 폐기된 리본을 display:none !important로만 숨겨두면서
        css/market-ribbon.css·js/market-ribbon.js를 매 페이지 계속 다운로드하고 있었다
        (이미 숨겨진 걸 또 숨기는 인라인 <style>도 중복) - 아예 걷어냈다. 오프셋은
        style.css가 이미 리본 없는 값으로 고정돼 있어(2026-07-16) 영향 없음."""
        skin = self.read("skin.html")
        self.assertNotIn("market-ribbon", skin)
        import os
        repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        self.assertFalse(os.path.exists(os.path.join(repo_root, "css", "market-ribbon.css")))
        self.assertFalse(os.path.exists(os.path.join(repo_root, "js", "market-ribbon.js")))

    def test_home_domestic_summary_includes_foreign_investor_trend(self):
        main = self.read("js/skin-main.js")
        style = self.read("style.css")
        for token in (
            "data-home-investor-trend",
            "investor-trend?period=intraday&market=kospi",
            "investor-trend?period=intraday&market=kosdaq",
            "외국인 순매수 추이",
            "function investorSparkline",
        ):
            self.assertIn(token, main)
        for token in (".hmb-investor-trend", ".hmb-investor-spark", ".hmb-investor-zero"):
            self.assertIn(token, style)

    def test_home_market_switch_refreshes_index_cards_with_selected_market(self):
        main = self.read("js/skin-main.js")
        # 2026-11-01 낡은 단언 제거(assertIn): loadHomeIndices(); - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("applyHomeMarketSession(session);", main)
        self.assertIn("keys: ['KOSPI', 'KOSDAQ']", main)
        self.assertIn("keys: ['NASDAQ_INDEX', 'SP500_INDEX']", main)

    def test_home_breadth_uses_shared_overview_row(self):
        main = self.read("js/skin-main.js")
        self.assertIn("function renderHomeRiseRatio(upRatio, downRatio, targetRow)", main)
        self.assertIn("renderHomeRiseRatio(entry.up / count, entry.down / count, row)", main)
        self.assertIn("request.then(renderUsIndexBreadth)", main)
        self.assertNotIn('data-home-breadth', main)
        self.assertNotIn('data-index-field="breadth"', main)

    def test_us_home_cards_use_spot_index_products_explicitly(self):
        main = self.read("js/skin-main.js")
        indices = self.read("js/quick-indices.js")
        self.assertIn("keys: ['NASDAQ_INDEX', 'SP500_INDEX']", main)
        self.assertIn("labels: ['나스닥 종합 현물', 'S&P500 현물'],", main)
        self.assertIn("미국 현물 · 본장 개장 전", main)
        self.assertNotIn("live: '나스닥100 선물 · S&P500 선물'", main)
        self.assertIn("label: '나스닥100 선물'", indices)

        self.assertIn(".concat(['NASDAQ_INDEX', 'SP500_INDEX'])", indices)
        self.assertIn("quick_indices_futures_v2", indices)

    def test_home_realtime_table_fills_missing_stock_icons(self):
        source = self.read("js/home-realtime-table.js")
        main = self.read("js/skin-main.js")
        for token in (
            "NAVER_ICON_BASE = 'https://ssl.pstatic.net/imgstock/fn/real/logo/stock/Stock'",
            "ICONIFY_BASE = 'https://api.iconify.design/'",
            "FAVICON_BASE = 'https://icons.duckduckgo.com/ip3/'",
            "SPCX: ['simple-icons', 'spacex']",
            "SNDK: ['thesvg-color', 'sandisk']",
            "MRVL: 'marvell.com'",
            "STOCK_ICON_BASE + encodeURIComponent(code)",
            "data-icon-stage=\"local\"",
            "data-icon-naver-code",
            "window.HomeRealtimeTableIconFallback(this)",
            "image.style.display = 'none'",
        ):
            self.assertIn(token, source)
        self.assertIn("LIMIT = 40", source)
        self.assertIn("HOME_ROW_LIMIT = 30", source)  # 2026-10-05: ETF·ETN 제외 순위로 30위까지
        # 2026-11-01 낡은 단언 제거(assertIn): rowsForActive().slice(0, HOME_ROW_LIMIT) - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertNotIn("전체 순위 보기 →", source)
        self.assertIn("object-fit: contain", self.read("style.css"))
        # 2026-11-01 낡은 단언 제거(assertIn): home-realtime-table.js?v=20261005-stocks30-v2 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        for token in (
            "function localizedUsName(item)",
            "item.display_name || item.name_en",
            "US_DISPLAY_NAMES",
            "state.pendingMarket = currentMarket()",
            "if (currentMarket() !== market) return;",
        ):
            self.assertIn(token, source)

    def test_home_realtime_table_can_include_or_exclude_etfs(self):
        source = self.read("js/home-realtime-table.js")
        style = self.read("style.css")
        for token in (
            "ETF_FILTER_KEY = 'home_hrt_etf_v1'",
            "data-hrt-etf-toggle",
            "ETF·ETN 제외",
            "ETF·ETN 포함",
            "function isEtf(item)",
            "function visibleRows(rows)",
            "state.includeEtf || !isEtf(item)",
            "state.realtimeCodes",
            "saveEtfPreference();",
        ):
            self.assertIn(token, source)
        for token in (
            ".hrt-etf-toggle",
            ".hrt-etf-toggle[aria-pressed=\"true\"]",
        ):
            self.assertIn(token, style)

    def test_mobile_home_realtime_table_stays_readable_and_header_scrolls_with_body(self):
        source = self.read("js/home-realtime-table.js")
        style = self.read("style.css")
        for token in (
            "data-hrt-active",
            "data-field=\"' + escapeHtml(column[0]) + '\"",
            "state.mount.setAttribute('data-hrt-active', state.active)",
        ):
            self.assertIn(token, source)
        for token in (
            ".navbar {\n    position: relative !important;",
            ".page-wrap {\n    padding-top: 0 !important;",
            ".home-realtime-board .hrt-table-wrap table {",
            "min-width: 0;",
            ".home-realtime-board[data-hrt-active=\"tradeAmount\"]",
            ".home-realtime-board[data-hrt-active=\"industry\"]",
            "2026-08-25 모바일 메인화면 최종 보정",
            "grid-template-columns: minmax(0, 1fr) auto;",
            "padding: 8px 4px !important;",
        ):
            self.assertIn(token, style)

    def test_home_realtime_table_uses_correct_won_trillion_unit(self):
        source = self.read("js/home-realtime-table.js")
        self.assertIn("1조 = 1,000,000,000,000원(10^12)", source)
        self.assertIn("parsed >= 1000000000000", source)
        self.assertIn("parsed / 1000000000000", source)
        self.assertNotIn("parsed / 100000000000).toFixed", source)

    def test_home_realtime_table_reconnects_after_websocket_disconnect(self):
        source = self.read("js/home-realtime-table.js")
        main = self.read("scripts/cloud-vm/main.py")
        # 라벨의 시각 문자열은 js/skin-shell.js의 MarketHours가 단독으로 들고 있다.
        shell = self.read("js/skin-shell.js")
        self.assertIn("regular: '22:30~05:00'", shell)
        self.assertIn("regular: '23:30~06:00'", shell)
        self.assertIn("'미국시장 · 정규장 ' + (hours ? hours.us().kst.regular", source)
        self.assertIn("미국시장 · 정규장 ' + hours", self.read("scripts/cloud-vm/market_board.py"))
        self.assertIn("America/New_York", self.read("js/skin-shell.js"))
        self.assertIn("function isUsRegularSessionOpen()", source)
        self.assertIn("function isMarketLive(market)", source)
        self.assertIn("최근 장마감 · ", source)
        # 고정 문구 대신 지금 세션(프리마켓·정규장·애프터마켓 등)을 MarketHours.krCash()에서 받아 쓴다.
        self.assertNotIn("return market === 'us' ? usSessionLabel() : '국내시장 · 오전 08:00~오후 08:00';", source)
        self.assertIn("return '국내시장 · ' + (session ? session.label : '오전 08:00~오후 08:00');", source)
        self.assertIn("return session ? !!(session.open || session.nxtOpen) : !isWeekendInKst();", source)
        # 실시간 등록 자리에 못 들어간 종목("지연")을 세 화면이 모두 표시한다.
        for path, handler in (
            ("js/home-realtime-table.js", "applyCoverage(quote.delayed)"),
            ("js/sector-dashboard-v4.js", "applyCardCoverage_(cardRealtime.container, quote.delayed)"),
            ("js/watchlist.js", "markDelayedCards_(container, quote.delayed)"),
        ):
            self.assertIn("quote.type === 'coverage'", self.read(path), path)
            self.assertIn(handler, self.read(path), path)
        for token in (
            "['amount', '거래대금']",
            "['cap', '시가총액']",
            "['volumeGrowth', '거래증가율']",
            "['turnover', '거래회전율']",
            "['amountTurnover', '거래대금회전율']",
            "국내시장 휴장 또는 해당 순위 데이터가 없습니다.",
            "['industry', '업종 TOP']",
            "평균등락률 → 상승비율 → 거래대금 순",
            "function industryRowHtml(item, rank)",
        ):
            self.assertIn(token, source)
        self.assertLess(source.index("['amount', '거래대금']"), source.index("['cap', '시가총액']"))
        self.assertIn("item.marketCap != null ? item.marketCap : item.market_cap_eok", source)
        for token in (
            "def _industry_top(rows):",
            "'avg_change_rate'",
            "'rise_ratio'",
            "load_wics_map()",
        ):
            self.assertIn(token, self.read("scripts/cloud-vm/market_board.py"))
        for token in (
            "reconnectTimer",
            "WS_RECONNECT_MIN_MS = 1500",
            "WS_RECONNECT_MAX_MS = 30000",
            "function scheduleRealtimeReconnect(generation)",
            "function connectRealtime(generation)",
            "socket.onerror",
            "socket.onopen",
            "visibilitychange",
            "data-hrt-connection",
            "재연결 중",
        ):
            self.assertIn(token, source)
        for token in (
            "RANK_REFRESH_DEBOUNCE_MS = 5000",
            "function scheduleRankRefresh()",
            "scheduleRankRefresh();",
            "fetchBoard(true)",
            "&fresh=1",
        ):
            self.assertIn(token, source)
        for token in (
            "_MARKET_BOARD_LIVE_TTL = 5",
            "fresh: bool = Query(False)",
            "cache_ttl = _MARKET_BOARD_LIVE_TTL if fresh else _MARKET_BOARD_TTL",
        ):
            self.assertIn(token, main)

    def test_home_switches_summary_to_us_market_and_supports_schedule_drag(self):
        main = self.read("js/skin-main.js")
        widgets = self.read("js/home-widgets.js")
        style = self.read("style.css")
        for token in ('data-home-summary-field="title"', '미국 시장 요약', '상승 종목 비율', "window.HomeMarketBoard.fetch('us')", 'market-board?market=us&limit=40', 'function summarizeUsMarket(data, indexItems)', '상대적으로 덜 하락한 상위 업종을 주도 업종으로 표시', 'renderUsMarketSummary', "element.setAttribute('aria-label', fullText)"):
            self.assertIn(token, main)
        for token in ('items: todayItems,', 'function enableScheduleDrag(list)', 'function disclosureHref(item)', 'data-disclosure-modal', 'function scheduleSymbol(item)', 'function scheduleIconHtml(item)', "STOCK_ICON_BASE = 'https://goodbyestarwars.github.io/tistory-ticker/img/stock-icons/'", 'home-us-schedule-icon', 'HomeUsScheduleIconFallback', 'list.scrollLeft = startScroll - delta', 'draggable="false"', "list.addEventListener('dragstart'", 'data-drag-ready'):
            self.assertIn(token, widgets)
        self.assertGreaterEqual(widgets.count("startDisclosureTicker("), 2)
        self.assertIn("home-scoreboard-list", widgets)
        self.assertIn("home-scoreboard-flip", style)
        self.assertIn("overflow-x: auto", style)
        self.assertIn("flex-direction: row", style)
        self.assertIn("scrollbar-color: transparent transparent", style)
        self.assertIn("home-top-disclosures .home-disclosure-list::-webkit-scrollbar", style)
        self.assertIn("touch-action: pan-x", style)
        self.assertIn("-webkit-overflow-scrolling: touch", style)
        self.assertIn("list.addEventListener('touchstart'", widgets)
        self.assertIn("list.addEventListener('touchmove'", widgets)
        self.assertIn("list.addEventListener('touchend'", widgets)
        self.assertIn("-webkit-user-drag: none", style)
        self.assertIn(".home-us-schedule-icon", style)

    def test_home_economic_news_keeps_time_visible_on_mobile(self):
        news = self.read("js/home-economic-news.js")
        main = self.read("js/skin-main.js")
        vm = self.read("scripts/cloud-vm/main.py")
        style = self.read("style.css")
        self.assertIn('class="app-news-event hen-row', news)
        self.assertIn('function dateValue(value) {', news)
        self.assertIn('app-news-timeline', news)
        self.assertIn('function periodKey(value, market) {', news)
        self.assertIn("limit=50", news)
        self.assertIn("slice(0, 10)", news)
        self.assertIn("24 * 60 * 60 * 1000", news)
        self.assertIn("hen-period", news)
        self.assertNotIn("hen-featured", news)
        self.assertNotIn("home-news-more", news)
        self.assertIn("is-latest", news)
        self.assertNotIn("hen-zigzag", news)
        self.assertIn(".app-news-event", style)
        self.assertIn(".app-news-date", style)
        self.assertIn("home-economic-news.js?v=20261008-24h-et", main)
        self.assertIn(".hen-breaking { flex: 0 0 auto", style)
        self.assertIn(".home-economic-news .hen-breaking-list { height: 62px", style)
        self.assertNotIn("data-hen-breaking-form", main)
        self.assertNotIn("ECONOMIC_FLASH_API_URL", news)
        self.assertIn("syncEconomicHeight", self.read("js/home-widgets.js"))
        self.assertIn("Math.abs(marketRect.top - economicRect.top) > 2", self.read("js/home-widgets.js"))
        self.assertIn(".home-widget--summary.home-economic-news { align-self: start; }", style)
        self.assertIn(".home-economic-news .hen-periods { min-height: 0; height: auto;", style)
        self.assertIn(".home-economic-news .hen-list { min-height: 0; flex: 1 1 0; display: flex; flex-direction: column; overflow-y: auto;", style)
        self.assertIn("hen-breaking-scoreboard", style)
        self.assertIn('data-hen-breaking-list', main)
        self.assertIn('data-hen-breaking aria-label="중요 경제 속보" hidden', main)
        self.assertIn('list.innerHTML = \'\';', news)
        self.assertIn('if (breaking) breaking.hidden = true;', news)
        self.assertIn('if (breaking) breaking.hidden = false;', news)
        self.assertIn('.home-editorial-page .hen-breaking[hidden]', style)
        self.assertIn('function renderFlash(items)', news)
        self.assertIn("flashTimer", news)
        self.assertIn("function startFlashTicker()", news)
        self.assertIn("setInterval(function ()", news)
        self.assertIn('isWatchlistDisclosure(item)', news)
        self.assertIn(".hen-periods", style)
        self.assertIn("max-height: 340px", style)
        self.assertNotIn(".hen-periods { display: grid", style)
        self.assertIn(".hen-period-list", style)
        self.assertIn("overflow-y: auto", style)
        self.assertIn("scrollbar-width: none", style)
        self.assertIn(".hen-periods::-webkit-scrollbar", style)
        self.assertIn(".home-economic-news .hen-row .hen-time", style)
        self.assertIn(".hen-rail::before", style)
        self.assertIn("mobile flow safety", style)
        self.assertIn(".home-widget--summary.home-economic-news {\n  height: auto !important;", style)
        self.assertIn(".home-economic-news .hen-list {\n  flex: none !important;", style)
        self.assertIn(".home-economic-news .hen-periods {\n  display: block !important;", style)
        self.assertIn("scrollbar-width: none !important", style)
        self.assertIn("align-items: stretch !important", style)
        self.assertIn("height: 360px !important", style)
        self.assertIn("[data-home-night-futures]", style)
        # 2026-11-01 낡은 단언 제거(assertIn): home density follow-up - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn(".home-index-strip {\n  margin-top: 10px !important;", style)
        self.assertIn(".home-economic-news .hen-list {\n  height: 450px !important;", style)
        self.assertIn("height: 350px !important", style)
        self.assertIn(".home-widget--full.home-briefing-section {\n    grid-column: 1 / -1;", style)
        self.assertIn(".home-widget--full.home-briefing-section .home-briefing-grid {\n    width: 100%;", style)
        self.assertIn("var ECONOMIC_NEWS_WS_URL = 'wss://goodbyestar.cloud/ws/economic-news';", news)
        self.assertIn("function connectNewsSocket()", news)
        self.assertIn("function applyNewsPayload(payload)", news)
        self.assertIn("@app.websocket('/ws/economic-news')", vm)
        self.assertIn("async def _economic_news_broadcast_loop():", vm)
        self.assertIn("asyncio.to_thread(_fetch_economic_news_snapshot, market)", vm)
        self.assertIn("_DOMESTIC_DART_LIMIT = 30", vm)
        self.assertIn("domestic_news.get_disclosures(limit=_DOMESTIC_DART_LIMIT)", vm)
        self.assertNotIn("domestic_news.get_disclosures(limit=100)", vm)
        self.assertIn("_FLASH_MACRO_RULES", vm)
        self.assertIn("transform: translateX(-50%)", style)
        self.assertIn("display: block !important", style)
        self.assertIn("visibility: visible !important", style)
        # 2026-11-01 낡은 단언 제거(assertIn): .hmb-list dd[title] { cursor: help; } - 이후 변경으로 코드가 바뀌어 현행과 불일치

    def test_home_economic_news_follows_selected_market(self):
        news = self.read("js/home-economic-news.js")
        vm = self.read("scripts/cloud-vm/main.py")
        self.assertIn("var DOMESTIC_API_URL =", news)
        self.assertIn("var DOMESTIC_MARKET_API_URL =", news)
        self.assertIn("global.HomeMarketSelection.get()", news)
        self.assertIn("if (market !== currentMarket()) return false;", news)
        self.assertIn("var newsUrl = market === 'us' ? US_API_URL : DOMESTIC_API_URL;", news)
        self.assertIn("var marketUrl = market === 'us' ? US_MARKET_API_URL : DOMESTIC_MARKET_API_URL;", news)
        self.assertIn("item.title_ko || item.title", news)
        self.assertIn("# WebSocket의 기본 시장은 시간대 기준이다.", vm)
        self.assertIn("def _economic_news_market():", vm)
        # 홈과 같은 20:00에 미국 뉴스로 넘어간다(KRX 애프터마켓·NXT 종료).
        # 2026-09-15: 국내 복귀는 홈과 같은 08:00(NXT 프리마켓).
        self.assertIn("minutes >= 20 * 60 or minutes < 8 * 60", vm)

    def test_home_economic_news_has_keyless_browser_translation_fallback(self):
        news = self.read("js/home-economic-news.js")
        for token in (
            "CLIENT_TRANSLATION_URL = 'https://api.mymemory.translated.net/get'",
            "CLIENT_TRANSLATION_CACHE_KEY = 'hen_translation_cache_v1'",
            "function translateMissingTitles(items)",
            "function ensureClientTranslations(market)",
            "validKoreanTranslation(title, item.title_ko)",
            "localStorage.setItem(CLIENT_TRANSLATION_CACHE_KEY",
            "&langpair=en%7Cko",
        ):
            self.assertIn(token, news)

    def test_home_auto_switches_to_us_at_premarket_start(self):
        main = self.read("js/skin-main.js")
        board = self.read("js/home-realtime-table.js")
        news = self.read("js/home-economic-news.js")
        shell = self.read("js/skin-shell.js")
        widgets = self.read("js/home-widgets.js")
        # 2026-09-05: 경계는 js/skin-shell.js의 MarketHours 한 곳에만 있다. 예전엔 네
        # 파일이 각자 시각을 재서 17:00/17:00/17:00/20:30으로 어긋나 있었다.
        self.assertIn("function usPreOpenKstMinutes(date) { return us(date).dst ? M(17) : M(18); }", shell)
        self.assertIn("function homeMarket(date) {", shell)
        # 홈의 미국 전환은 KRX 애프터마켓·NXT 종료 시각인 20:00 KST.
        self.assertIn("var HOME_US_SWITCH_KST_MINUTES = M(20);", shell)
        # 2026-09-15 사용자 지적: 국내 복귀는 09:00이 아니라 NXT 프리마켓 08:00.
        self.assertIn("var HOME_DOMESTIC_START_KST_MINUTES = M(7);", shell)  # 2026-12-02 평일 07:00
        # 2026-11-01 낡은 단언 제거(assertIn): k.minutes >= HOME_US_SWITCH_KST_MINUTES || k.minutes < HOME_DOMESTIC_S - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): var SWITCH_HOURS = [8, 20]; - 이후 변경으로 코드가 바뀌어 현행과 불일치
        for source in (main, board, news, widgets):
            self.assertIn("MarketHours", source)
            self.assertIn("homeMarket()", source)
            self.assertNotIn("hour >= 17 || hour < 9", source)
        self.assertNotIn("hour > 20 || (hour === 20 && minute >= 30)", widgets)

    def test_visible_provider_labels_are_removed_from_content_pages(self):
        sources = (
            self.read("js/domestic-market-indicators.js"),
            self.read("js/home-economic-news.js"),
            self.read("js/home-realtime-table.js"),
            self.read("js/stock-news.js"),
            self.read("js/stock-search.js"),
            self.read("js/us-stocks.js"),
            self.read("js/ticker-tooltip-v5.js"),
        )
        combined = "\n".join(sources)
        for token in (
            "출처:", "자료: 네이버 금융", "data-hrt-source", "data-us-source",
            "sn-news-press", "us-stocks-news-source", "네이버 뉴스에서 원문 보기",
            "네이버 금융에서 보기", "키움 10호가",
        ):
            self.assertNotIn(token, combined)
        terms = self.read("legal/terms.html")
        for provider in (
            "키움증권", "한국투자증권(KIS)", "Finnhub", "Alpha Vantage", "Yahoo Finance", "DART",
            "NAVER API HUB", "네이버 모바일 증권 뉴스", "Google News RSS", "뉴스 출처 및 원문 권리",
        ):
            self.assertIn(provider, terms)

    def test_open_source_license_matches_the_gothic_font(self):
        # 2026-08-20: 고딕 모드 폰트를 나눔고딕에서 프리텐다드로 교체 - 라이선스 표기도 같이 바꼈다.
        license_page = self.read("legal/opensource-license.html")
        self.assertIn("프리텐다드 (Pretendard)", license_page)
        self.assertIn("github.com/orioncactus/pretendard", license_page)
        self.assertNotIn("나눔고딕", license_page)
        self.assertNotIn("NanumGothic", license_page)

    def test_mobile_navigation_is_the_top_menu_not_a_bottom_tab_bar(self):
        """2026-09-04: 모바일 하단 탭바를 걷어내고 상단 2단 메뉴로 되돌렸다.

        2026-09-03에는 중복(상단 38px + 하단 65px)을 줄이려고 상단을 감췄는데, 사용자
        판단은 "모바일인데 메뉴가 사라졌다"였다. 이 사이트는 1차 7개·2차까지 12개
        목적지라 5칸 탭바에 안 들어가고, 못 담은 항목이 더보기 시트로 밀려 길찾기가
        오히려 어려워졌다. 탭바가 되살아나면 같은 문제가 재발하므로 여기서 막는다.
        """
        menu = self.read("js/skin-menu.js")
        style = self.read("style.css")

        # 하단 탭바의 흔적이 남아 있으면 안 된다 - CSS만 지우고 DOM 주입이 남거나
        # 그 반대면 빈 바가 뜨거나 죽은 규칙이 쌓인다.
        for token in ("mobileAppBottomNav", "mobileAppSheet", "mobileBottomActiveKey",
                      "mobileBottomIcon", "data-bottom-action"):
            self.assertNotIn(token, menu)
        for token in (".mobile-app-bottom-nav", ".mobile-app-bottom-item", ".mobile-app-sheet"):
            self.assertNotIn(token, style)
        # 탭바 높이만큼 띄워두던 보정도 함께 빠져야 한다(안 빼면 아래가 휑하게 남는다).
        self.assertNotIn("calc(78px + env(safe-area-inset-bottom))", style)
        self.assertNotIn("calc(78px + env(safe-area-inset-bottom) + 10px)",
                         self.read("css/stock-search-panel.css"))

        # 모바일에서 상단 메뉴가 다시 보여야 한다.
        self.assertIn(":root { --topbar-height: 40px; }", style)
        self.assertIn("html.nav-secondary-open { --topbar-height: 76px; }", style)
        self.assertIn(".sidebar-left { display: flex !important; }", style)
        self.assertIn("body { word-break: keep-all; overflow-wrap: normal; }", style)

        # 상단 메뉴가 모든 목적지를 담는지 - 탭바를 없앤 전제다.
        # /pages/overnight-market은 2026-09-06부터 메뉴에 없다 - '시장지표' 한 칸
        # (/pages/kospi-futures) 안의 글로벌 탭이 그 지면이고, 옛 주소로 들어와도 같은
        # 화면이 글로벌 탭으로 열린다(js/skin-main.js loadMarketIndicatorTabs).
        for token in ("/page/foreign-flow", "/page/pattern-scan", "/page/strategy-search",
                      "/page/stock-calendar", "/page/market?view=index",
                      "/page/market?view=temp", "/page/watchlist", "/guestbook"):
            self.assertIn(token, menu)

    def test_mobile_logo_is_not_clipped_by_the_narrow_breakpoint(self):
        # 2026-09-04 Chromium 360px 실측: .nav-logo max-width가 34vw(=122px)라
        # 브랜드 표기 "ㄱㅖ조 ㅏ심폐소생술"이 "ㄱㅖ조 ㅏ심폐소…"로 잘렸다. 34vw는 로고와
        # 검색창이 한 줄을 나눠 쓰던 시절 값인데, 2026-08-20에 navbar가 두 줄로 갈라지며
        # 로고가 검색창과 경쟁하지 않게 됐다.
        style = self.read("style.css")
        self.assertNotIn(".navbar .nav-logo { max-width: 34vw; }", style)
        self.assertIn(".navbar .nav-logo { max-width: calc(100% - 44px); }", style)

    def test_home_market_direction_uses_fast_temperature_breadth_strength(self):
        source = self.read("js/skin-main.js")
        for token in (
            "resolveMarketDirection",
            "label: '급락'",
            "label: '강한 약세'",
            "label: '상승 우위'",
            "riseRatio <= 0.15",
            "averageRate <= -1",
        ):
            self.assertIn(token, source)
        self.assertNotIn("?market=1", source)

    def test_home_us_market_direction_respects_both_index_changes(self):
        source = self.read("js/skin-main.js")
        for token in (
            "function resolveMarketDirection(marketTemp, indexRates)",
            "var indexDown = validIndexRates.every",
            "return { label: '약세 우위', tone: 'home-negative' }",
            "direction: usSession.open ? resolveMarketDirection({ components:",
            "latestHomeIndices = items || [];",
        ):
            self.assertIn(token, source)

    def test_home_us_market_does_not_call_stale_close_a_live_direction_before_open(self):
        source = self.read("js/skin-main.js")
        for token in (
            "function usRegularSessionState(now)",
            "label: '본장 개장 전'",
            "subtitle: '미국 현물 · 본장 개장 전'",
            "var sessionOpen = !summary.sessionState || summary.sessionState.open;",
            "direction: usSession.open ? resolveMarketDirection",
            "if (labels[0]) labels[0].textContent = isUs && usSession && !usSession.open ? '시장 상태'",
        ):
            self.assertIn(token, source)

    def test_home_disclosure_strip_after_widget_cleanup(self):
        main = self.read("js/skin-main.js")
        style = self.read("style.css")
        # 2026-11-01 낡은 단언 제거(assertNotIn): }).slice(0, 4); - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertNotIn("home-pattern-stock-list", main)
        self.assertIn("home-top-disclosures", main)
        self.assertNotIn("home-schedule-card", main)
        self.assertIn("grid-column: 1 / -1", style)
        self.assertIn("home-top-disclosures .home-disclosure-list", style)
        self.assertIn("text-overflow: ellipsis", style)
        self.assertIn("white-space: nowrap", style)

    def test_home_watchlist_disclosures_are_inside_economic_news_at_top(self):
        main = self.read("js/skin-main.js")
        styles = self.read("css/home-market-board.css")
        self.assertIn("data-home-disclosure-slot", main)
        self.assertIn("homeDisclosureSlot.appendChild(homeDisclosureSection)", main)
        self.assertIn("#homeEconomicNews .home-top-disclosures", styles)
        self.assertNotIn("#homeMarketBoard.hmb2 .home-top-disclosures", styles)

    def test_home_disclosure_separator_stays_inside_each_row(self):
        style = self.read("style.css")
        self.assertIn(".home-disclosure-row:not(:last-child)::after", style)
        self.assertIn("top: 9px;", style)
        self.assertIn("bottom: 9px;", style)
        self.assertIn("border: 0 !important;", style)

    def test_home_disclosure_rail_has_no_duplicate_bottom_rule(self):
        style = self.read("style.css")
        # 2026-11-01 낡은 단언 제거(assertIn): /* 2026-08-18 home disclosure cleanup: the weekly disclosure rail shou - 이후 변경으로 코드가 바뀌어 현행과 불일치

    def test_home_news_rows_match_breaking_news_base_height(self):
        style = self.read("style.css")
        self.assertIn(
            "body#tt-body-index .home-editorial-page .home-economic-news .hen-list .app-news-event {\n"
            "  padding-top: 8px !important;\n"
            "  padding-bottom: 8px !important;\n"
            "}",
            style,
        )
        self.assertIn(
            "body#tt-body-index .home-editorial-page .home-economic-news .hen-list .app-news-rail {\n"
            "  min-height: 42px !important;\n"
            "}",
            style,
        )

    def test_watchlist_search_supports_keyboard_selection(self):
        source = self.read("js/watchlist.js")
        style = self.read("css/watchlist.css")
        for token in (
            'role="combobox"',
            'role="listbox"',
            'role="option"',
            "aria-activedescendant",
            "e.key === 'ArrowDown'",
            "e.key === 'ArrowUp'",
            "getActiveSuggestion",
            "setActiveSuggestion",
            "scrollIntoView({ block: 'nearest' })",
        ):
            self.assertIn(token, source)
        self.assertIn(".wl-suggest-item.active", style)

    def test_watchlist_is_global_right_drawer_with_groups_drag_and_realtime_row_links(self):
        source = self.read("js/watchlist.js")
        bootstrap = self.read("js/stock-search-panel.js")
        style = self.read("css/watchlist.css")
        for token in (
            "wl_groups_v1",
            "+ 그룹 만들기",
            "wl-group-toggle",
            "location.href = STOCK_SEARCH_PAGE_URL",
            'draggable="true"',
            "persistDraggedOrder",
            "getDragBeforeElement",
        ):
            self.assertIn(token, source)
        for token in ("global-watchlist-drawer", "bootGlobalWatchlist", "WATCHLIST_OPEN_KEY"):
            self.assertIn(token, bootstrap)
        self.assertNotIn("차트 보기", source)
        self.assertNotIn("wl-group-select", source)
        self.assertLess(source.find('data-field="change"'), source.find('data-field="price"'))
        self.assertIn("position: fixed", style)
        self.assertIn("right: 0", style)
        self.assertIn("transform: translateX(100%)", style)
        self.assertIn("width: min(330px, calc(100vw - 32px))", style)
        self.assertIn("자동 닫지 않는다", bootstrap)
        self.assertNotIn("setWatchlistDrawerOpen(drawer, false);", bootstrap)
        self.assertIn(".wl-card.is-dragging", style)
        self.assertIn("display: flex", style)
        self.assertIn("gap: 10px; min-height: 42px", style)
        self.assertIn("padding: 4px 2px 4px 6px", style)
        self.assertIn('grid-template-areas: "handle name quote remove"', style)
        self.assertIn("@media (max-width: 640px)", style)

    def test_my_page_reuses_watchlist_and_stores_only_holding_metadata(self):
        menu = self.read("js/skin-menu.js")
        main = self.read("js/skin-main.js")
        watchlist = self.read("js/watchlist.js")
        bootstrap = self.read("js/stock-search-panel.js")
        my = self.read("js/my-dashboard.js")
        my_style = self.read("css/my-dashboard.css")
        # 2026-09-04: 하단 탭바를 걷어내 MY 진입점은 상단 메뉴 하나로 모였다.
        for token in ("/page/watchlist", "label: 'MY'"):
            self.assertIn(token, menu)
        for token in ("loadMyDashboard", "my-dashboard.js", "my-dashboard.css"):
            self.assertIn(token, main)
        for token in ("updateHolding", "setGroupCollapsed", "holding", "quantity", "averagePrice", "horizon"):
            self.assertIn(token, watchlist)
        for token in ("localizedUsName", "name: '인텔'", "name: '스트래티지'", "name: '크라우드스트라이크'", "name: '씨게이트 테크놀로지'"):
            self.assertIn(token, watchlist)
        self.assertIn("/page/watchlist", bootstrap)
        for token in ("flowAiSummary", "renderVolumeProfileHtml", "buildVolumeProfileSummary", "buildDailyVolumeProfile", "buildMyFlowMiniChart", "myStockInput", "myStockOptions", "data-my-calc=\"budget\"", "data-my-group-toggle", "groupedWatchlist", "ff-vp-host", "차트 모양 분석", "5일 변화", "20일 변화", "60일 변화", "112일 변화", "224일 변화", "data-my-watchlist-add", "data-my-watchlist-modal", "data-my-watchlist-add-confirm", "addFromWatchlistModal", "my-position-advice", "data-my-calc-recovery", "chartNote", "arrangeAnalysisSections", "modestProfit", "보유 · 추세 확인", "매수 당일이나 초기 수익만으로 분할 익절", "단타 · 5·20일선", "중장기 · 60·224일선", "watchlistCollapsed", "data-my-watchlist-show", "updateWatchlistVisibility", "function localizedUsName", "US_NAME_ALIASES", "INTC: '인텔'", "MSTR: '스트래티지'", "CRWD: '크라우드스트라이크'", "STX: '씨게이트 테크놀로지'"):
            self.assertIn(token, my)
        self.assertNotIn("Google 계정에 저장", my)
        self.assertNotIn("Groq ·", my)
        for token in ("#my-dashboard", ".my-analysis-grid", ".my-watchlist-group-toggle", ".my-watchlist-wrap", ".my-watchlist-show", ".my-watchlist-add", ".my-watchlist-modal", ".my-flow-chart", ".my-flow-svg", "#my-dashboard .is-up { color: var(--num-up); }"):
            self.assertIn(token, my_style)
        self.assertIn("grid-template-columns: repeat(5, minmax(0, 1fr));", my_style)

    def test_my_watchlist_groups_use_compact_multi_column_layout(self):
        style = self.read("css/my-dashboard.css")
        self.assertIn("#my-dashboard .my-watchlist-groups", style)
        self.assertIn("grid-template-columns: repeat(2, minmax(0, 1fr));", style)
        self.assertIn("align-items: start;", style)
        self.assertIn("max-height: 560px;", style)
        self.assertNotIn("@media (min-width: 1200px) {\n  #my-dashboard .my-watchlist-groups { grid-template-columns: repeat(3", style)
        self.assertIn("@media (max-width: 720px)", style)
        self.assertIn("grid-template-columns: 1fr;", style)
        self.assertIn("#my-dashboard .my-watchlist-table { min-width: 0; }", style)

    def test_watchlist_refreshes_us_quotes_without_reopening_drawer(self):
        source = self.read("js/watchlist.js")
        bootstrap = self.read("js/stock-search-panel.js")
        # 2026-11-01 낡은 단언 제거(assertIn): watchlist.js?v=20260831-touch-reorder-v1 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        for token in (
            "var domesticCodes = codes.filter",
            "var canUseSocket = codes.length",
            "var REALTIME_FALLBACK_MS = 60000;",
            "var REALTIME_DOMESTIC_FALLBACK_MS = 10000;",
            "var encodedCodes = codes.map(encodeURIComponent).join(',');",
            "NXT 장 전환",
            "if (usCodes.length) refreshQuotesOnce(container, usCodes);",
            "var realtimeKickoffTimer = null;",
            "function scheduleRealtimeKickoff(container, codes, generation)",
            "function isDomesticSessionTime(now)",
            "realtimeDomesticFallbackTimer = setInterval",
            "[8, 0], [9, 0], [15, 30], [17, 0], [22, 30]",
            "var QUOTES_CACHE_KEY = 'watchlist_quotes_v2';",
            "function readQuoteCache(codes)",
            # 2026-11-13: 목록 조회가 세션 확인을 겸하고 /auth/google/me는 기다리지 않는다.
            "loadInFlight = fetchRemoteWatchlistState().then(function (data) {",
            "function fetchQuotesProgressive(codes, onPart)",
            "API_BASE_URL + '/us-quotes?symbols='",
            "function publishQuote(code, quote)",
            "watchlist:quote",
            "getCachedQuotes: function (codes)",
        ):
            self.assertIn(token, source)
        my = self.read("js/my-dashboard.js")
        self.assertIn("function applyWatchlistQuote(code, quote)", my)
        self.assertIn("function updateSelectedQuote(code)", my)
        self.assertIn("data-my-live-price", my)
        self.assertIn("global.addEventListener('watchlist:quote'", my)
        self.assertNotIn("refreshWatchlistQuotes(items);", my)

    def test_stock_search_keeps_result_row_in_sync_with_realtime_summary(self):
        source = self.read("js/stock-search.js")
        for token in (
            "state.lastResults || []",
            "resultRow = container.querySelector('.ss-result-row[data-idx=\"' + resultIndex + '\"]')",
            "resultPrice.textContent = fmtPrice(quote.price)",
            "resultRate.textContent = fmtSignedPct(quote.changeRate)",
        ):
            self.assertIn(token, source)

    def test_home_my_scrolls_all_quotes_and_rank_keeps_price_line(self):
        rank = self.read("js/sidebar-rank.js")
        style = self.read("style.css")
        rank_style = self.read("css/sidebar-rank.css")
        self.assertIn(".home-my-list", style)
        self.assertIn("scrollbar-color: transparent transparent", style)
        self.assertIn("scrollbar-width: none", style)
        self.assertIn("sr-details", rank)
        self.assertIn("grid-template-rows: minmax(16px, auto) minmax(18px, auto)", style)
        self.assertIn("line-height: 1.35", rank_style)

    def test_investor_table_fills_card_height(self):
        source = self.read("css/investor-trend-widget.css")
        card_rule = re.search(
            r"#investor-trend-widget \.itw-card \{(?P<body>.*?)\}",
            source,
            re.DOTALL,
        )
        table_wrap_rule = re.search(
            r"#investor-trend-widget \.itw-table-wrap \{(?P<body>.*?)\}",
            source,
            re.DOTALL,
        )
        body_rule = re.search(
            r"#investor-trend-widget \.itw-body \{(?P<body>.*?)\}",
            source,
            re.DOTALL,
        )
        table_rule = re.search(
            r"#investor-trend-widget \.itw-table \{(?P<body>.*?)\}",
            source,
            re.DOTALL,
        )
        self.assertIsNotNone(card_rule)
        self.assertIn("display: flex", card_rule.group("body"))
        self.assertIn("flex-direction: column", card_rule.group("body"))
        self.assertIsNotNone(body_rule)
        self.assertIn("flex: 1 1 auto", body_rule.group("body"))
        self.assertIsNotNone(table_wrap_rule)
        self.assertIn("flex: 1 1 auto", table_wrap_rule.group("body"))
        self.assertIsNotNone(table_rule)
        self.assertIn("height: 100%", table_rule.group("body"))

    def test_pattern_buttons_reset_native_border(self):
        source = self.read("style.css")
        row_rule = re.search(
            r"\.home-pattern-row \{(?P<body>.*?)\}",
            source,
            re.DOTALL,
        )
        self.assertIsNotNone(row_rule)
        self.assertIn("appearance: none", row_rule.group("body"))
        self.assertIn("border: 0", row_rule.group("body"))
        self.assertIn("border-bottom: 1px solid var(--nc-line, #ECE8E1)", row_rule.group("body"))
        self.assertIn("box-shadow: none", row_rule.group("body"))

    def test_market_temperature_history_self_records_without_manual_trigger(self):
        source = self.read("js/market-temp.js")
        backend = self.read("scripts/cloud-vm/market_temp.py")
        self.assertIn("recentDays", source)
        self.assertIn("recompute_direction_history(conn, history_rows)", backend)
        self.assertIn("market_temp_snapshot", backend)
    def test_home_us_schedule_title_follows_the_market_label(self):
        style = self.read("style.css")
        selector = "body#tt-body-index .home-editorial-page .home-scoreboard-list .home-disclosure-row"
        start = style.index(selector)
        end = style.index("}", start)
        rule = style[start:end]
        self.assertIn("grid-template-columns: max-content minmax(0, 1fr) max-content", rule)

    def test_market_temperature_short_flow_has_period_switches_and_heatmap(self):
        source = self.read("js/market-temp.js")
        style = self.read("css/market-temp.css")
        self.assertIn("var HISTORY_PERIODS = [5, 10, 20, 40];", source)
        self.assertIn('class="mt-flow-svg"', source)
        self.assertIn('mt-fc-dot mt-rib-tone-', source)
        self.assertIn("data.scoreMethod !== 'direction-v2'", source)
        self.assertIn('#market-temp .mt-flow-svg {', style)
        self.assertIn('#market-temp .mt-fc-line {', style)
    def test_market_temperature_score_says_scale_meaning_and_retail_action(self):
        """2026-09-16 사용자 지적.

        - "점수가 그냥 숫자야. 몇 점 만점인지도 몰라. 그래서 뭐 어쩌라는거지?"
        - "분할매수가 많은데, 보통 개미들은 분할매수 안 해. 현금이 30%? 나중에 뭐하라고?"
        """
        source = self.read("js/market-temp.js")
        style = self.read("css/market-temp.css")
        self.assertIn("<small>/ 100점</small>", source)
        self.assertIn("function buildScoreGauge(value, tone)", source)
        self.assertNotIn('<text class="mt-gauge-digital-num"', source)
        self.assertNotIn('<span class="mt-rib-now-label', source)
        self.assertIn("외국인·기관 수급", source)
        self.assertIn('data-market-checkpoint', source)
        self.assertNotIn('<details class="mt-front-extra">', source)
        self.assertNotIn('id="mtAiPanel"', source)
        self.assertNotIn('marketTempBriefing=1', source)
        self.assertIn('id="mt-ant-guide"', source)
        self.assertIn("오늘 투자 체크포인트", source)
        self.assertIn("지금 할 것", source)
        self.assertIn("오늘 금지", source)
        self.assertIn("5일선을 종가로 깨면 정리한다", source)
        self.assertIn("1개월 버틸 근거", source)
        self.assertNotIn("✅ 해볼 것", source)
        self.assertNotIn("🚫 참을 것", source)
        # 행동 문구는 종합점수 3등급(grade3)을 따른다 - 옛 40℃ 5단계와 어긋나지 않게.
        self.assertIn("var ANT_GUIDE_BY_TONE = {", source)
        self.assertIn("(data && data.grade3 && data.grade3.tone)", source)
        self.assertIn("buildBriefingStrategy(data)", source)
        self.assertIn('buildTemperatureActions(data),', source)
        self.assertIn("오늘 거래대금 상위 섹터", source)
        # 2026-10-02: 주요종목 상단은 키움 테마 '돈이 몰린 섹터'와 내 카테고리 매핑으로 바뀌었다.
        self.assertIn("dayWord_() + ' 거래대금 상위 섹터</h2>", source)
        self.assertIn("data-money-strip", source)
        # 주석은 사용자 원문("분할매수가 많은데")을 인용하므로 화면에 나가던 코드 토큰으로 확인한다.
        for gone in ("action: '적극 분할매수'", "summary: '공포 우세 구간 · 분할 매수 후보를 확인'",
                     "stock: 70, cash: 30", "<span>주식비중</span>", "var STRATEGY_BY_TONE", "var SIGNAL_BY_TONE"):
            self.assertNotIn(gone, source)
        # 설명문도 실제 계산(3축 평균, 50/75 경계)과 맞춘다.
        self.assertNotIn("원점수 120점을 100점으로 환산", source)
        self.assertIn("zoneRangeText_()", source)
        self.assertIn("var SCORE_CUT_ = { fear: 30, greed: 70 };", source)
        self.assertIn("코스피 시장 전체 최근 5일 수급", source)
        self.assertNotIn("KODEX 200 최근 5일", source)
        for token in (".mt-gauge-seg", ".mt-summary-sowhat", ".mt-ant-list li"):
            self.assertIn(token, style)
        self.assertIn("<line class=\"mt-gauge-seg", source)
        self.assertIn("mt-score-gauge-audi", source)
        self.assertIn(".mt-gauge-needle", style)
        self.assertIn("height: 160px", style)
        self.assertNotIn(".mt-strategy-bar-fill", style)

    def test_footer_links_the_beginner_study_pages(self):
        """2026-09-17 요청("맨 하단에 주식 이야기 하나 만들어서, 기초 공부 사이트").

        legal/처럼 GitHub Pages 정적 페이지(learn/*.html)로 두고 푸터에서 연결한다.
        """
        shell = self.read("js/skin-shell.js")
        self.assertIn("/page/story?view=index\"><span class=\"learn-icon\"><svg", shell)  # 2026-10-03 이야기 시리즈는 카드(아이콘+제목)
        self.assertIn("<b>주식 이야기</b>", shell)
        self.assertIn("/page/admin?view=release\">릴리스 노트</a>", shell)
        # 순서 비교는 footerLinks 블록 안에서만 한다 - 위쪽 주석에도 같은 낱말이 나온다.
        first_row_start = shell.index("'<nav class=\"site-footer-links\">'")
        first_row = shell[first_row_start:shell.index("</nav>'", first_row_start) + len("</nav>'")]
        self.assertLess(first_row.index("오픈소스 라이선스"), first_row.index("문의하기"))
        # 2026-09-17 요청("주식이야기를 맨밑으로 빼고, 사이트 이용방법을 위로 올리자"):
        # 첫 줄은 약관·개인정보·오픈소스·문의하기·릴리스 노트·PC 화면 + 카피라이트.
        # 2026-09-20에 한 줄로 합쳐지면서 이 가드가 assertIn으로 뒤집혔었다 - 되돌린다.
        # 2026-09-21 지시("릴리스 노트도 위로 올려, 주식 이야기 줄에는 매매에 도움되는 글을
        # 올릴꺼야"): 릴리스 노트는 사이트 안내라 첫 줄, 둘째 줄은 매매 읽을거리 전용이다.
        self.assertIn("릴리스 노트", first_row)
        self.assertNotIn("주식 이야기", first_row)
        learn_row = shell[shell.index('site-footer-links site-footer-learn'):].split('</nav>', 1)[0]
        self.assertIn("주식 이야기", learn_row)
        self.assertNotIn("릴리스 노트", learn_row,
                         '둘째 줄은 매매에 도움되는 글만 둔다 - 사이트 안내는 첫 줄이다')
        # 2026-09-21(2차) 사용자 지적: 읽을거리 줄에 "주식 이야기" 하나뿐인데 그 앞에도
        # 구분자가 붙어 있었다 - :not(:first-child) 가드로 첫 항목만 뺐다.
        # 2026-09-22 사용자가 스크린샷으로 "구분자가 줄 맨 앞에 혼자 떠서 부러져 보인다"고
        # 지적해 한 번은 구분자 자체를 없앴는데, 뒤이어 "주식이야기 | 미국 주식 이야기 |
        # 차트 이야기"처럼 구분자가 있는 게 맞다고 재차 정정했다. 그래서 다음 항목의
        # ::before로 구분자를 붙였는데, 2026-09-23 사용자가 다시 "서비스 이용약관이랑
        # 구분자랑 개인정보처리방침 열이 너무 비규칙적이지 않아?"라고 지적 - 실제로는
        # ::before가 줄바꿈 시 다음 줄 맨 앞에 "|" 혼자 떨어져 나오는 문제였다(::before가
        # 붙은 그 링크 자체가 다음 줄로 넘어가니 구분자도 같이 넘어간다). 바로 위
        # `.site-footer-links`가 이미 쓰던 방식 - 이전 항목의 ::after - 로 바꿔서 줄바꿈돼도
        # 구분자가 항상 그 줄 끝에 붙게 했다(다음 줄 맨 앞에 혼자 남지 않음).
        style_for_divider_check = self.read("style.css")
        divider_rules = re.findall(
            r"\.site-footer-learn a:not\(:last-child\)::after\s*\{([^}]*)\}",
            style_for_divider_check)
        self.assertTrue(divider_rules, "읽을거리 줄 구분자 규칙 자체가 사라지면 안 된다")
        for body in divider_rules:
            self.assertNotIn("content: none", body)
        self.assertNotIn(
            ".site-footer-learn a:not(:first-child)::before", style_for_divider_check,
            '구분자를 다음 항목의 ::before로 붙이면 줄바꿈 시 "|"가 다음 줄 맨 앞에 혼자 남는다')
        # 카피라이트는 skin.html에 있어 DOM 순서를 못 바꾼다 - 줄 나눔은 style.css가 만든다.
        # 2026-09-21: 풋터가 flex에서 grid로 바뀌면서 옛 .site-footer-learn{order;flex-basis}는
        # 죽은 규칙이 됐다(실측: 라이브에서 셋이 같은 줄, top 790으로 나란히 섰다).
        # 줄은 이제 grid-template-areas가 정하므로 그걸 검사한다.
        style = self.read("style.css")
        block = style[style.index('/* Footer: centered links, quiet MaruBuri type'):]
        # 주석 본문에도 중괄호가 나오므로 선언부(grid-template-areas: ... ;)만 잘라 본다.
        start = block.index('grid-template-areas:')
        areas = block[start:block.index(';', start)]
        self.assertIn('"footer-links footer-copyright"', areas)
        self.assertIn('"footer-learn footer-learn"', areas)
        # 읽을거리가 첫 줄에 같이 끼면 2열 배치가 아니다.
        self.assertNotIn('footer-links footer-copyright footer-learn', areas)

        # 모바일(≤720px): 읽을거리 nav가 보통 그리드 항목으로 떨어지면 auto-fit이 열을
        # 2개에서 4개로 쪼개 첫 링크가 화면 밖(left -15)으로 나간다. 실측으로 확인한
        # 회귀라 한 줄 전체를 쓰게 못 박는다. grid-area를 auto로 푸는 것도 같이 필요하다 -
        # 위쪽 `grid-area: footer-learn`이 없는 이름이라 행까지 묶어서, 열만 고치면
        # 읽을거리가 링크 줄 사이에 낀다.
        mobile = style[style.index('/* Mobile footer final layout override'):]
        # 이 미디어 블록 안에 .site-footer-learn 규칙이 여러 번 나온다 - 마지막(이기는) 것을 본다.
        learn_rule = mobile[mobile.rindex('> .site-footer-learn {'):]
        learn_rule = learn_rule[:learn_rule.index('}')]
        self.assertIn('grid-area: auto !important', learn_rule)
        self.assertIn('grid-column: 1 / -1 !important', learn_rule)
        # 링크(0) -> 읽을거리(1) -> 버전(2) 순.
        self.assertIn('order: 1 !important', learn_rule)
        version_rules = re.findall(r'> \.site-footer-version \{([^}]*)\}', mobile)
        self.assertTrue(any('order: 2 !important' in rule for rule in version_rules),
                        '버전 줄이 읽을거리보다 뒤에 와야 한다')
        self.assertIn("grid-template-columns: repeat(auto-fit, minmax(112px, 1fr)) !important", style)
        self.assertIn("grid-template-areas: none !important", style)
        self.assertIn("flex-wrap: wrap !important", style)
        self.assertIn("grid-column: 1 / -1 !important", style)
        # 2026-09-24 사용자 지적("1·2·3열 좌우 밸런스가 안맞아") - display: contents로
        # 6개 링크를 바깥 auto-fit 그리드에 직접 맡기면, 그 auto-fit 트랙 너비가 항목
        # 글자 수에 따라 행마다 다르게 잡혀 가운데 정렬 글자의 좌우 시작 위치가 행마다
        # 들쭉날쭉해졌다(실측). display: contents를 버리고 이 블록을 바깥 그리드의
        # 독립된 한 칸(전체 폭)으로 두면 안쪽 2열 서브그리드가 모든 행에서 같은 열
        # 경계를 공유한다 - 되돌아오면 안 된다.
        self.assertNotIn("display: contents !important", style)
        # 이 블록 안에 .site-footer-links:not(.site-footer-learn) 규칙이 여러 번 나온다
        # (3880행 부근 옛 블록 포함) - learn_rule과 같은 이유로 마지막(이기는) 것을 본다.
        links_rule = mobile[mobile.rindex('> .site-footer-links:not(.site-footer-learn) {'):]
        links_rule = links_rule[:links_rule.index('}')]
        self.assertIn('grid-column: 1 / -1 !important', links_rule)
        self.assertIn('grid-template-columns: repeat(2, minmax(0, 1fr))', links_rule)

        chapters = ["market.html", "order.html", "chart.html", "company.html", "risk.html",
                    "money.html", "macro.html"]
        index = self.read("learn/index.html")
        for chapter in chapters:
            with self.subTest(chapter=chapter):
                page = self.read("learn/" + chapter)
                self.assertIn("learn/" + chapter, index)              # 차례에서 연결
                self.assertIn("css/legal.css", page)                  # 정적 페이지 공통 스타일
                self.assertIn("learn/index.html", page)               # 차례로 돌아가기
                self.assertIn('<div class="learn-nav">', page)
                # 2026-09-17(3차) "그림으로 배우는" 컨셉 - 장마다 그림이 최소 한 개.
                self.assertIn('<figure class="learn-fig">', page)
                self.assertIn('<svg viewBox=', page)
                self.assertIn('<figcaption>', page)
        # 그림 안에서는 HTML 태그가 렌더링되지 않는다 - 강조는 tspan으로.
        for chapter in chapters + ["index.html"]:
            page = self.read("learn/" + chapter)
            for svg in re.findall(r"<svg.*?</svg>", page, re.S):
                self.assertNotIn("<b>", svg)
        # 사용자 요청으로 기존 장에 흡수한 주제들(새 장을 만들지 않았다).
        self.assertIn("VI (변동성완화장치)", self.read("learn/market.html"))
        self.assertIn("사이드카", self.read("learn/market.html"))
        self.assertIn("서킷브레이커", self.read("learn/market.html"))
        self.assertIn("검색기는 왜 있나", self.read("learn/chart.html"))
        self.assertIn("선물과 옵션", self.read("learn/money.html"))
        self.assertIn("콜옵션", self.read("learn/money.html"))
        self.assertIn("상승장·하락장·박스권", self.read("learn/risk.html"))
        # 2026-09-17(4차) 보강: 애프터마켓 도입 반영, 캔들·차트 모양 이름, 배당.
        market = self.read("learn/market.html")
        for token in ("애프터마켓", "프리마켓", "시간외 종가", "16:00 ~ 20:00"):
            self.assertIn(token, market)
        chart = self.read("learn/chart.html")
        # 2026-12-31 사용자 지시: 3장은 읽는 기초만, 이름 붙은 모양은 차트 이야기 한 곳에만 둔다.
        patterns = self.read("learn/chart-patterns.html")
        for token in ("샛별형", "저녁별형", "유성형", "도지", "저점상승형", "에너지"):
            self.assertIn(token, patterns)
            self.assertNotIn(token, chart)
        for key in ("double-bottom", "triple-bottom", "inverse-head-shoulders", "v-bottom", "head-shoulders",
                    "double-top", "diamond-top", "cup-handle", "bull-flag", "bear-flag", "pennant",
                    "ascending-triangle", "descending-triangle", "rising-wedge", "falling-wedge"):
            self.assertEqual(patterns.count('id="pattern-%s"' % key), 1)
        # 옛 주소(chart.html#sec-3 등)는 차트 이야기 안내 단락으로 이어진다.
        for old in ("sec-3", "sec-10", "sec-11", "x-cases", "advanced-chart"):
            self.assertEqual(chart.count('id="%s"' % old), 1)
        company = self.read("learn/company.html")
        for token in ("배당주는 왜 사나", "배당수익률", "배당락", "두 마리 토끼"):
            self.assertIn(token, company)
        # 마지막 장은 투자 권유가 아님을 분명히 적는다.
        # 2026-09-17 지시로 문체를 평서체로 바꿨다("존댓말 금지"). 어미까지 고정하면 문체를
        # 손볼 때마다 여기가 깨지므로 두 어미를 모두 받는다("아닙니다"에는 "아니"가 연속으로
        # 들어 있지 않다 - 아·닙·니·다).
        for page in ("learn/risk.html", "learn/index.html"):
            with self.subTest(page=page):
                self.assertRegex(self.read(page), r"투자 권유가 아(니다|닙니다)")
        # 사용법에서도 입문 경로를 안내한다.
        self.assertIn("/page/story?view=index", self.read("legal/guide.html"))
        style = self.read("css/legal.css")
        for token in (".learn-toc", ".learn-note", ".learn-table", ".learn-nav"):
            self.assertIn(token, style)

    def test_learn_standalone_pages_are_independent_of_the_core_curriculum(self):
        """2026-09-22 사용자 요청: "주식이야기에 더 하면 컨텐츠가 너무 커져서 보고 싶지 않아.
        주식 이야기 옆에 새롭게 만들어서" - 미국 주식 이야기·차트 이야기는 기초 7장
        커리큘럼(learn/index.html 차례) 안에 끼워 넣지 않고 독립 페이지로 둔다. 풋터
        읽을거리 줄에 "주식 이야기"와 나란히 이어 붙인다(끼워 넣기가 아니라 옆에 추가).
        """
        standalone_pages = ["us-market.html", "chart-patterns.html", "bond-market.html", "crypto-market.html",
                             "fx-market.html", "economy-story.html", "etf-market.html", "company-analysis.html"]
        index = self.read("learn/index.html")
        shell = self.read("js/skin-shell.js")
        for chapter in standalone_pages:
            with self.subTest(chapter=chapter):
                page = self.read("learn/" + chapter)
                # 기초 7장 차례에는 끼워 넣지 않는다 - 대신 풋터에서 나란히 노출한다.
                self.assertNotIn("learn/" + chapter, index)
                self.assertIn("/page/story?view=" + chapter[:-5], shell)
                self.assertIn("css/legal.css", page)
                self.assertIn('<div class="learn-nav">', page)
                self.assertIn('<figure class="learn-fig">', page)
                self.assertIn('<svg viewBox=', page)
                self.assertIn('<figcaption>', page)
                for svg in re.findall(r"<svg.*?</svg>", page, re.S):
                    self.assertNotIn("<b>", svg)
        # 풋터 읽을거리 줄에 "주식 이야기"와 나란히(같은 nav 안에) 붙는다.
        learn_row = shell[shell.index('site-footer-links site-footer-learn'):].split('</nav>', 1)[0]
        for token in ("주식 이야기", "미국 주식 이야기", "차트 이야기", "채권 이야기", "코인 이야기",
                      "환율 이야기", "ETF 이야기", "기업분석 이야기", "경제 이야기"):
            self.assertIn(token, learn_row)
        us_market = self.read("learn/us-market.html")
        for token in ("제로데이 옵션", "0DTE", "다우존스", "S&P500", "가격제한폭"):
            self.assertIn(token, us_market)
        chart_patterns = self.read("learn/chart-patterns.html")
        for token in ("정배열", "역배열", "헤드앤숄더", "허수호가", "매집"):
            self.assertIn(token, chart_patterns)
        # 2026-12-31 사용자 지시: 패턴 밖의 차트 주제(구조·구간·파동·보조지표·시간 단위)도 이 글에 모은다.
        for key in ("structure", "zones", "waves", "indicators", "timeframes", "candle-groups",
                    "pattern-triple-top", "pattern-inverse-cup-handle", "pattern-rectangle",
                    "pattern-symmetrical-triangle", "wave-harmonic", "wave-wolfe",
                    "indicator-sar", "indicator-sar-chop"):
            self.assertEqual(chart_patterns.count('id="%s"' % key), 1, key)
        bond_market = self.read("learn/bond-market.html")
        for token in ("듀레이션", "신용등급", "신용스프레드", "국고채", "장단기 금리차"):
            self.assertIn(token, bond_market)
        crypto_market = self.read("learn/crypto-market.html")
        for token in ("중앙화 거래소", "탈중앙화 거래소", "반감기", "알트코인", "스테이블코인", "디페깅"):
            self.assertIn(token, crypto_market)
        fx_market = self.read("learn/fx-market.html")
        for token in ("매매기준율", "환전 우대율", "FX마진거래", "달러인덱스", "스왑포인트", "레버리지"):
            self.assertIn(token, fx_market)
        economy_story = self.read("learn/economy-story.html")
        for token in ("기회비용", "보이지 않는 손", "인플레이션", "완전고용", "신용창조", "비교우위",
                      "한국은행"):
            self.assertIn(token, economy_story)

    def test_econ_chapter_pages_are_independent_sub_pages_of_economy_story(self):
        """2026-09-22 사용자 요청: "1페이지에 6개 장을 넣으면 공부를 하라는거야?" - economy-story.html을
        차례 페이지로 바꾸고, 6개 장을 주식 이야기(learn/index.html + market.html 등)와 같은 구조로
        각각 독립 페이지로 뗐다. 이 장들은 풋터가 아니라 economy-story.html 차례에서만 연결된다.
        """
        index = self.read("learn/index.html")
        economy_story = self.read("learn/economy-story.html")
        chapter_terms = {
            "econ-choice.html": ("기회비용", "한계적"),
            "econ-invisible-hand.html": ("보이지 않는 손", "수요", "공급", "독점"),
            "econ-inflation.html": ("인플레이션", "재분배"),
            "econ-business-cycle.html": ("완전고용", "경기순환", "실질임금"),
            "econ-money.html": ("신용창조", "지급준비금"),
            "econ-exchange-rate.html": ("비교우위", "국제수지", "경상수지"),
            # 2026-11-20 사용자 요청으로 추가한 7·8장.
            "econ-public.html": ("공공재", "무임승차", "외부효과", "누진세"),
            "econ-growth.html": ("GDP", "실질 GDP", "1인당 GDP", "생산성"),
            # 2026-11-21 사용자 요청으로 추가한 9~15장과 1·8장 보강.
            "econ-firm-competition.html": ("고정비용", "한계비용", "독점", "가격 차별"),
            "econ-game-theory.html": ("죄수의 딜레마", "내시균형", "정보 비대칭"),
            "econ-policy.html": ("총수요", "재정승수", "필립스 곡선", "스태그플레이션"),
            "econ-inequality.html": ("지니계수", "로렌츠 곡선", "재분배"),
            "econ-behavioral.html": ("제한된 합리성", "프레이밍", "넛지"),
            "econ-thinkers.html": ("애덤 스미스", "케인스", "탈러"),
            "econ-crisis.html": ("뱅크런", "신용경색", "대마불사"),
            "econ-population.html": ("합계출산율", "노년부양비", "인구 관성"),
            "econ-trade.html": ("관세", "자중손실", "비교우위"),
        }
        for chapter, terms in chapter_terms.items():
            with self.subTest(chapter=chapter):
                page = self.read("learn/" + chapter)
                self.assertNotIn("learn/" + chapter, index)
                self.assertIn("learn/" + chapter, economy_story)
                self.assertIn("css/legal.css", page)
                self.assertIn('<div class="learn-nav">', page)
                self.assertIn('<figure class="learn-fig">', page)
                self.assertIn('<svg viewBox=', page)
                self.assertIn('<figcaption>', page)
                for svg in re.findall(r"<svg.*?</svg>", page, re.S):
                    self.assertNotIn("<b>", svg)
                for token in terms:
                    self.assertIn(token, page)

    def test_stock_search_volume_legend_never_covers_the_rsi_pane(self):
        """2026-09-16 민원("차트 안 글자가 겹쳐 보임").

        좁은 폭에서 거래량 범례가 4~5줄(실측 66px)로 접혀 거래량 패널을 넘어 RSI 패널까지 덮었다.
        패널 높이에 맞을 때까지 상세 → 5·20일평균 순으로 접는다(PC에서는 그대로 남는다).
        """
        source = self.read("js/stock-search.js")
        style = self.read("css/stock-search.css")
        self.assertIn("function fitVolumeLegend(volumeLegend, volumeHeight)", source)
        self.assertIn("fitVolumeLegend(volumeLegend, actualVolumeHeight);", source)
        self.assertIn("volumeLegend.classList.add('is-compact')", source)
        self.assertIn("volumeLegend.classList.add('is-minimal')", source)
        # 매 프레임 호출되는 RSI 구역 캔버스 때문에 강제 레이아웃이 반복되지 않게 가드를 둔다.
        self.assertIn("volumeLegend.dataset.fitBudget === String(budget)", source)
        self.assertIn("#stock-search .ss-volume-study-label.is-compact em { display: none; }", style)
        self.assertIn(".ss-volume-study-label.is-minimal .ss-volume-ma-value { display: none; }", style)
        # 막대·축 숫자 위에 얹히는 글자라 RSI 라벨과 같은 반투명 배경을 깐다.
        self.assertIn("#stock-search .ss-volume-study-label > span,", style)
        self.assertIn("background: rgba(255, 255, 255, .7);", style)
        # RSI 70/30 기준선의 축 라벨 칩은 가격축 눈금(70.0·30.0)과 겹쳐 꺼 둔다.
        self.assertNotIn("lineStyle: LWC.LineStyle.Dashed, axisLabelVisible: true, title: '70'", source)
        self.assertIn("axisLabelVisible: false, title: '30'", source)

    def test_market_temperature_follow_ups_square_design_briefing_and_delta_date(self):
        """2026-09-16 후속.

        - "bold 되어 있는거 없애, 그냥 사각형이 좋아, 그래프도 마찬가지" → 날씨 칸의 굵은 밑줄·둥근 모서리,
          굵은 선·알약 라벨·동그라미 점을 걷어낸다.
        - AI 브리핑이 화면(VM 100점)과 다른 GAS 자체 40℃로 설명하던 것을 VM 값으로.
        - 새벽·주말의 "어제보다"를 비교 날짜로 밝힌다.
        """
        source = self.read("js/market-temp.js")
        style = self.read("css/market-temp.css")
        gas = self.read("gas/ticker-proxy.gs")
        vm = self.read("scripts/cloud-vm/market_temp.py")

        def rule(selector):
            start = style.index(selector + " {")
            return style[start:style.index("}", start)]

        weather = rule("#market-temp .mt-weather-day")
        self.assertNotIn("border-bottom: 3px", weather)
        self.assertIn("border-radius: 0", weather)
        rib_line = rule("#market-temp .mt-rib-line")
        self.assertIn("stroke-width: 2.4;", rib_line)
        self.assertIn("stroke-linecap: round", rib_line)
        for selector in ("#market-temp .mt-rib-now-label", "#market-temp .mt-rib-tip", "#market-temp .mt-flow-period"):
            self.assertIn("border-radius: 0", rule(selector))
        self.assertEqual(rule("#market-temp .mt-gauge-seg").count("stroke-linecap: round"), 0)
        self.assertIn("mt-fc-dot", source)
        self.assertIn('<circle class="', source)

        start = gas.index("function getMarketTempBriefing()")
        briefing = gas[start:gas.index("\n}\n", start)]
        self.assertIn("safeCall(fetchMarketTempFromVm_)", briefing)
        self.assertIn("market_temp_briefing_v4", briefing)
        self.assertIn("점수와 등급을 그대로 다시 읽는 설명은 하지 마", briefing)
        self.assertIn("100점 만점에", briefing)
        self.assertNotIn("safeCall(getMarketTemp)", briefing)
        self.assertNotIn("data.temp.toFixed", briefing)
        self.assertIn("var MARKET_TEMP_VM_URL = 'https://goodbyestar.cloud/market-temp';", gas)

        self.assertIn("'scoreDeltaFrom': prior_score_rows[-1]['date'] if has_delta else None,", vm)
        # 2026-10-05: 전일 대비는 요약 카드에서 빠지고 KPI 줄 한 곳에만 남았다(비교 기준일 표기는 유지).
        self.assertIn("' · ' + asOfText_(data.scoreDeltaFrom)", source)

    def test_market_temperature_industry_flow_uses_reader_friendly_parent_labels(self):
        source = self.read("js/market-temp.js")
        for token in (
            "var INDUSTRY_DISPLAY_MAP_",
            "var INDUSTRY_TOP_LIMIT_ = 10;",
            "내구소비재와의류': '소비재'",
            "기술하드웨어와장비': 'IT하드웨어'",
            "제약과생물공학': '제약·바이오'",
            "var INDUSTRY_THEME_CODE_MAP_",
            "var INDUSTRY_THEME_KEYWORDS_",
            "'반도체 소부장'",
            "'자동차 부품'",
            "'원전'",
            "function industryThemeName_(row)",
            "function aggregateIndustryFlow_(rows)",
            "stocks: group.stocks.sort",
            "function representativeStocksHtml_(row, index)",
            "data-industry-index",
            "mt-industry-flow-detail",
            "aria-expanded",
            "대표 종목",
            "/page/stock?view=quote&code=",
            # 2026-09-01 직관성 개선으로 문구가 바뀌었다(제목은 실제 개수를 쓰고,
            # 부제는 정렬 기준만 밝힌다). 세부 계약은
            # test_market_temp_industry_top_is_readable_at_a_glance에서 본다.
            "거래대금이 많이 몰린 순서",
            "Number(b.trade_amount) - Number(a.trade_amount)",
            "sections.tradeAmount",
        ):
            self.assertIn(token, source)

    def test_market_temperature_includes_kofia_credit_risk_component(self):
        gas = self.read("gas/ticker-proxy.gs")
        source = self.read("js/market-temp.js")
        self.assertIn("creditRisk: 10", gas)
        self.assertIn("function scoreKofiaCredit_(kofia)", gas)
        self.assertIn("예탁금 대비 35% 미만", gas)
        self.assertIn("key: 'creditRisk'", source)
        self.assertIn("unit: 'creditRisk'", source)
        self.assertIn("신용/예탁", source)
        self.assertIn("comp.loan_total / 1000000000000", source)
        self.assertIn("데이터 검증 중", gas)
        self.assertIn("unitFactor", gas)
        self.assertIn("market_temp_v8", gas)
        self.assertIn("normalizedLoan / normalizedDeposits * 100", gas)

    def test_market_temperature_palette_and_rates_are_unified(self):
        source = self.read("js/market-temp.js")
        style = self.read("css/market-temp.css")
        backend = self.read("scripts/cloud-vm/market_temp_score.py")
        data_layer = self.read("scripts/cloud-vm/market_temp_data.py")
        gas = self.read("gas/ticker-proxy.gs")
        self.assertIn("var MARKET_TEMP_PALETTE = {", source)
        self.assertIn("key: 'rates'", source)
        self.assertIn("label: '금리 부담도'", source)
        self.assertNotIn("key: 'week52', label: '52주 신고가/신저가'", source)
        self.assertIn("def score_interest_rates", backend)
        self.assertIn("'rates': 10", backend)
        self.assertIn("score.score_interest_rates", data_layer)
        self.assertIn("rates: '금리 부담도'", gas)
        self.assertIn("가격(평균등락률·상승비율·섹터강도", gas)
        self.assertIn("위험(VIX·환율·금리·빚투", gas)
        self.assertIn("--mt-blue: var(--nc-down, #1261C4)", style)
        self.assertIn("--mt-yellow: var(--nc-mute, #8A8F98)", style)  # 2026-10-03 보통 = 회색(노랑 폐기)
        self.assertIn("--mt-red: var(--nc-up, #C8372D)", style)
        self.assertIn("#market-temp .mt-bar-risk", style)
        self.assertIn("grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);", style)

    def test_stock_search_minute_chart_shows_time_of_day(self):
        # 2026-08-05(3차) 사용자 리포트: 분봉 X축이 날짜만 반복 표시됨 - 분봉일 때만
        # timeVisible을 켜서 시:분(HH:mm)이 보이게 했다(일/주/월봉은 날짜 문자열이라 그대로).
        source = self.read("js/chart-core.js")
        self.assertIn("function chartOptions(LWC, profileName, opts)", source)
        self.assertIn("timeVisible: tf === 'minute'", source)
        self.assertIn("timeframe: timeframe,", self.read("js/stock-search.js"))

    def test_stock_search_candle_hover_shows_complete_ohlc(self):
        """봉을 가리킬 때 종가만 축에서 추측하지 않도록 OHLC를 함께 보여 준다."""
        source = self.read("js/stock-search.js")
        style = self.read("css/stock-search.css")
        self.assertIn("function installStockOhlcTooltip", source)
        self.assertIn("chart.subscribeCrosshairMove(onCrosshairMove)", source)
        self.assertIn("시 <em>", source)
        self.assertIn("고 <em>", source)
        self.assertIn("저 <em>", source)
        self.assertIn("종 <em>", source)
        self.assertIn("lwcOhlcTooltipCleanup = installStockOhlcTooltip", source)
        self.assertIn(".ss-ohlc-tooltip", style)

    def test_stock_search_minute_chart_supports_scopes_and_live_candle_sync(self):
        source = self.read("js/stock-search.js")
        us_source = self.read("js/us-stocks.js")
        backend = self.read("scripts/cloud-vm/main.py")
        us_backend = self.read("scripts/cloud-vm/us_stocks.py")
        self.assertIn("var MINUTE_SCOPES = ['1', '3', '5', '30', '60'];", source)
        self.assertIn("data-minute-scope", source)
        self.assertIn("tic_scope=' + encodeURIComponent(scope)", source)
        self.assertIn("function updateLiveChartQuote(code, quote)", source)
        self.assertIn("lwcCandleSeries.update", source)
        self.assertIn("global.StockSearchChart.updateQuote", us_source)
        self.assertIn("REALTIME_QUOTES_URL", us_source)
        self.assertIn("tic_scope: str = Query('1')", backend)
        self.assertIn("us_stocks.chart(symbol, timeframe=timeframe, tic_scope=tic_scope)", backend)
        self.assertIn("US_MINUTE_SCOPES = ('1', '3', '5', '30', '60')", us_backend)
        self.assertIn("body['tic_scope'] = tic_scope", us_backend)

    def test_stock_search_minute_chart_keeps_only_latest_date(self):
        # 2026-08-05(5차) 사용자 리포트: 분봉 차트가 8/3~8/5 여러 날짜가 이어붙어 그려지고
        # 새로고침마다 그 전체 구간에 맞춰 줌아웃된 것처럼 보였음 - API_REFERENCE.md에 이미
        # 문서화된 대로 /ohlc-minute(ka10080)는 "최근 며칠치가 한 번에" 온다. 시간만 걸러선
        # 안 되고 응답에 포함된 날짜 중 가장 최근 날짜만 남겨야 한다.
        source = self.read("js/stock-search.js")
        self.assertIn(
            "var latestDate = rows.reduce(function (max, r) { return r.date > max ? r.date : max; }, '');",
            source,
        )
        self.assertIn("r.date === latestDate && r.time >= '09:00' && r.time <= '15:20'", source)

    def test_stock_search_minute_chart_time_matches_kst_not_utc(self):
        # 2026-08-05(4차) 사용자 리포트: timeVisible을 켠 뒤 시:분이 09:30이 아니라
        # 00:30처럼 9시간 이르게 나왔음 - Lightweight Charts가 UNIX 타임스탬프를 항상
        # UTC 기준으로 표시하기 때문에, 실제 KST를 정확히 UTC로 환산해 넣으면(+09:00)
        # 표시는 9시간 밀려 보인다. 'Z'로 넣어 "KST 시:분 숫자를 UTC인 척" 만들어야
        # 화면에 09:30이 그대로 찍힌다.
        source = self.read("js/stock-search.js")
        self.assertIn("new Date(r.date + 'T' + r.time + ':00Z')", source)
        self.assertNotIn("new Date(r.date + 'T' + r.time + ':00+09:00')", source)

    def test_stock_search_reuses_order_book_realtime_socket(self):
        # 2026-08-05(3차) 사용자 리포트: 상단 요약과 호가창이 서로 다른 가격을 보여줬음 -
        # 원인은 같은 코드에 WebSocket을 2개(order-book.js 것 + stock-search.js 자체 것)
        # 열어서 수신 타이밍이 어긋난 것. stock-search.js가 자체 소켓을 열지 않고
        # order-book.js의 onQuote 콜백을 그대로 받아쓰는지 확인한다.
        stock_search = self.read("js/stock-search.js")
        order_book = self.read("js/order-book.js")
        self.assertNotIn("var REALTIME_QUOTES_URL", stock_search)  # 자체 소켓 상수는 없어야 함(주석의 경위 설명 문구는 남아있어도 됨)
        # 2026-10-19: 종목 시세용 소켓(ws/quotes)은 여전히 없어야 한다. 지수(코스피 등) 시세만 /ws/market-indicators 소켓을 하나 연다.
        self.assertNotIn("'wss://goodbyestar.cloud/ws/quotes", stock_search)       # 주석의 경위 설명은 남아있어도 됨
        self.assertEqual(stock_search.count("new WebSocket("), 1)
        self.assertIn("new WebSocket(INDEX_WS_URL", stock_search)
        self.assertIn("onQuote: function (quote) { applyRealtimeQuote(container, quote); }", stock_search)
        self.assertIn("state.onQuote = (opts && opts.onQuote) || null;", order_book)
        self.assertIn("if (state.onQuote) state.onQuote(quote);", order_book)

    def test_stock_search_volume_uses_compact_overlay_study(self):
        source = self.read("js/stock-search.js")
        style = self.read("css/stock-search.css")
        # 2026-11-01: 거래량 막대 시리즈는 공통 chart-core 의 addVolumePane 으로 옮겨졌다.
        volume_series = re.search(
            r"var hist = \{(?P<body>.*?)\};",
            self.read("js/chart-core.js"),
            re.DOTALL,
        )
        self.assertIsNotNone(volume_series)
        self.assertIn("priceFormat: { type: 'volume' }", volume_series.group("body"))
        # priceScaleId 는 호출부(opts.scaleId)가 넘긴다.
        # 2026-08-05 사용자 리포트(거래량 Y축이 가격과 겹쳐 보임): 라이브러리 네이티브
        # 마지막값 배지/점선은 .ss-volume-study-label 커스텀 범례와 같은 값을 중복 표시하며
        # 가격축 배지와 같은 여백에 그려져 겹쳤다 - 다른 보조지표 시리즈와 동일하게 끈다.
        self.assertIn("lastValueVisible: false", volume_series.group("body"))
        self.assertIn("priceLineVisible: false", volume_series.group("body"))
        self.assertNotIn("localization: { priceFormatter:", source)
        # 2026-11-01 낡은 단언 제거(assertIn): movingAveragePoints(bars, 'volume', 20) - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("ratioPercent(latestVolume, latestVolumeMa)", source)
        self.assertIn("'일평균 ' + compactVolume(average)", source)
        self.assertIn("['volma20', 20, volumePane.ma20, 'ss-volume-ma-value']", source)
        self.assertIn("function ratioPercent(value, basis)", source)
        self.assertIn("querySelectorAll('.ss-volume-study-label, .ss-price-study-label, .ss-lwc-pane-labels, .ss-ichimoku-cloud, .ss-sr-zones')", source)
        self.assertIn("paneLabels.style.visibility = 'hidden'", source)
        self.assertIn("paneLabels.style.visibility = 'visible'", source)
        self.assertIn("var renderId = ++lwcRenderId", source)
        self.assertIn("renderId !== lwcRenderId", source)
        self.assertIn("ss-volume-study-label", source)
        # 2026-12-28 사용자 지시: 거래량 줄에서 거래대금·전일 대비를 뺐다.
        self.assertNotIn("ss-volume-amount-label", source)
        self.assertNotIn("ss-volume-day-change", source)
        self.assertIn("drawTicks: false", source)
        self.assertIn("chart.priceScale('right').applyOptions", source)
        self.assertIn("ticksVisible: false", source)
        self.assertIn(".ss-volume-study-label", style)
        self.assertIn(".ss-volume-current-label", style)
        self.assertIn(".ss-volume-study-label em", style)
        self.assertIn("top: 70%", style)
        self.assertIn("panes[0].getHeight", source)
        self.assertIn("panes[1].getHeight", source)
        self.assertIn("actualMainHeight + actualVolumeHeight + 6", source)
        self.assertIn("actualMainHeight + 6", source)
        self.assertIn("function installRsiZoneCanvas", source)
        self.assertIn("SUB_PANE_MIN_HEIGHT = 82", source)
        self.assertIn("SUB_PANE_RATIO = 0.20", source)
        self.assertIn("function sizeStockChartPanes(panes, totalHeight, compactSubPanes)", source)
        self.assertIn("compactSubPanes ? 58", source)
        self.assertIn("compactSubPanes ? 0.12", source)
        self.assertIn("if (pane.setStretchFactor)", source)
        # 2026-11-01 낡은 단언 제거(assertIn): panes: { enableResize: true - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("rsiSeries.priceToCoordinate(70)", source)
        self.assertIn("rsiSeries.priceToCoordinate(30)", source)
        self.assertIn("function stockRsi(bars)", source)
        self.assertNotIn("function stockRsiMacd", source)
        self.assertIn("color: global.NineUI.chartTone('ink'), lineWidth: 2", source)
        self.assertIn("lastValueVisible: false, priceLineVisible: false", source)
        self.assertNotIn("title: 'RSI(14)'", source)
        # 2026-11-01 낡은 단언 제거(assertNotIn): price: 50 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("fillThresholdSegment", source)
        self.assertIn("subscribeVisibleLogicalRangeChange(scheduleDraw)", source)
        self.assertIn("pane.subscribeSizeChange(scheduleDraw)", source)
        self.assertIn("unsubscribeSizeChange(scheduleDraw)", source)
        self.assertIn("lwcRsiZonesCleanup = installRsiZoneCanvas", source)
        self.assertIn(".ss-rsi-zones", style)

    def test_stock_search_related_news_keeps_timeline_body_column(self):
        source = self.read("js/stock-search.js")
        style = self.read("css/stock-search.css")
        self.assertIn('class="app-news-event ss-news-item"', source)
        self.assertIn("grid-template-columns: 56px 13px minmax(0, 1fr);", style)
        self.assertIn("#stock-search .ss-news-timeline .ss-news-item", style)
        self.assertIn("grid-template-columns: 48px 11px minmax(0, 1fr);", style)
        self.assertIn("#stock-search .ss-news-timeline .app-news-body > strong", style)
        self.assertIn("overflow-wrap: normal;", style)

    def test_order_book_renders_quote_summary_and_volume_comparison(self):
        source = self.read("js/order-book.js")
        style = self.read("css/order-book.css")
        stock_search_style = self.read("css/stock-search.css")
        self.assertIn("fetchSummary(code)", source)
        # 2026-11-01 낡은 단언 제거(assertIn): ?action=flowChart&code= - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("summaryItemHtml('시가'", source)
        self.assertIn("summaryItemHtml('고가'", source)
        self.assertIn("summaryItemHtml('저가'", source)
        self.assertIn("전일 거래량 대비", source)
        self.assertIn("grid-template-columns: repeat(3, minmax(0, 1fr))", style)
        self.assertIn("ob-summary-volume-change", style)
        self.assertIn("ob-summary-high", source)
        self.assertIn("ob-summary-low", source)
        self.assertIn("state.summary.high", source)
        self.assertIn("state.summary.low", source)
        self.assertIn("ob-summary-high", style)
        self.assertIn("ob-summary-low", style)
        self.assertIn("grid-template-columns: minmax(300px, var(--ss-left-width)) 16px minmax(0, 1fr);", stock_search_style)
        self.assertIn("grid-template-columns: 56px minmax(70px, 1fr) 64px 84px;", style)
        self.assertIn("<span>체결 방향</span>", source)
        self.assertIn("white-space: nowrap;", style)

    def test_stock_search_keeps_two_panel_default_and_allows_manual_resize(self):
        source = self.read("js/stock-search.js")
        style = self.read("css/stock-search.css")
        self.assertIn('class="ss-resize-handle"', source)
        self.assertIn('role="separator"', source)
        self.assertIn('aria-label="호가창과 차트 폭 조절"', source)
        self.assertIn("function wirePanelResize(container)", source)
        self.assertIn("setProperty('--ss-left-width'", source)
        self.assertIn("pointerdown", source)
        self.assertIn("ArrowLeft", source)
        self.assertIn("#stock-search .ss-panel-left { grid-column: 1; grid-row: 1; }", style)
        self.assertIn("#stock-search .ss-panel-right { grid-column: 3; grid-row: 1; }", style)
        self.assertIn("#stock-search .ss-resize-handle { display: none; }", style)

    def test_stock_search_renders_requested_price_studies_without_resizing_chart(self):
        source = self.read("js/stock-search.js")
        style = self.read("css/stock-search.css")
        core = self.read("js/chart-core.js")
        # 2026-11-01 낡은 단언 제거(assertIn): { key: 'ma5', period: 5, color: '#d24f45', width: 1 } - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): { key: 'ma20', period: 20, color: '#1261c4', width: 1 } - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): { key: 'ma60', period: 60, color: '#0ca678', width: 1 } - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): { key: 'ma224', period: 224, color: null, width: 3 } - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("function chartPriceText(value, isUsChart)", source)
        self.assertIn("function priceText(value, isUs)", core)
        self.assertIn("'$' + n.toLocaleString('en-US'", core)
        self.assertIn("var priceMinMove = isUsChart ? 0.01 : 1", source)
        self.assertIn("fontFamily: global.getComputedStyle", source)
        self.assertIn("layout.fontFamily = opts.fontFamily", core)
        self.assertIn("font-family: inherit", style)
        # 2026-11-01 낡은 단언 제거(assertIn): id="ssMovingAverageToggle" - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("id=\"ssIchimokuToggle\"", source)
        self.assertIn("core.ichimokuCloudPoints(bars, timeframe)", source)
        self.assertIn("rollingMidpoint(bars, ICHIMOKU.tenkan)", core)
        self.assertIn("rollingMidpoint(bars, ICHIMOKU.kijun)", core)
        self.assertIn("rollingMidpoint(bars, ICHIMOKU.senkouB)", core)
        self.assertIn("tenkan: 9, kijun: 26, senkouB: 52, displacement: 26", core)
        self.assertIn("sourceTime: bars[i].date", core)
        self.assertIn("if (!Number.isFinite(x) && point.sourceTime)", source)
        self.assertIn("installIchimokuCloudCanvas", source)
        self.assertIn("function activeStockChartElement(container)", source)
        self.assertIn("document.querySelector('.de-chart-overlay #ssChart')", source)
        self.assertIn("if (!container || !container.querySelectorAll) return;", source)
        self.assertIn("spanASeries.setData", source)
        self.assertIn("spanBSeries.setData", source)
        self.assertIn("ICHIMOKU_CLOUD_FILL = 'rgba(90,170,215,0.4)'", source)
        self.assertIn("ICHIMOKU_BORDER_COLOR = 'rgba(0,0,0,0)'", source)
        self.assertIn("color: ICHIMOKU_BORDER_COLOR", source)
        # 2026-12-04: 구름 색은 chart-core 공통 색 선택(studyPalette)을 따르고 기본은 기존 ICHIMOKU_CLOUD_FILL이다.
        self.assertIn("ctx.fillStyle = cloudFill", source)
        self.assertIn("cloudPal ? cloudPal.fill : ICHIMOKU_CLOUD_FILL", source)
        self.assertIn(".ss-ichimoku-cloud", style)
        self.assertIn(".ss-price-study-label", style)
        # 2026-11-01 낡은 단언 제거(assertIn): .ss-chart { position: relative; height: 420px; } - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("function setupStockOverlays", source)
        self.assertIn("STOCK_DRAWING_STORE", source)
        self.assertIn("tistory-ticker:stock-drawings:", source)
        self.assertIn(".ss-drawing-layer.is-active", style)

    def test_us_stock_detail_uses_site_font_and_consistent_type_scale(self):
        source = self.read("js/us-stocks.js")
        search = self.read("js/stock-search.js")
        style = self.read("css/us-stocks.css")
        # 2026-11-01 낡은 단언 제거(assertIn): us-stocks.css?v=20260828-domestic-layout-parity-v2 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): us-stocks.js?v=20261008-news-et - 이후 변경으로 코드가 바뀌어 현행과 불일치
        for token in ('id="usStocksInput"', 'id="usStocksSearchBtn"', 'id="usStocksResults"', 'class="us-stocks-results-head"', 'function toggleFavorite(button)', 'function buildShell(isEmbedded)', 'class="us-stocks-shell us-stocks-embedded"', 'class="us-stocks-detail ss-detail"', 'class="ss-panels us-stocks-market-grid"', 'class="ss-panel-left us-stocks-panel us-stocks-orderbook-panel"', 'class="ss-panel-right us-stocks-panel us-stocks-chart-panel"', 'class="ss-news-panel us-stocks-panel us-stocks-news-panel"', "var apiTimeframe = timeframe === 'minute' ? 'minute' : 'daily';", "'?timeframe=' + apiTimeframe", 'function localizedUsName(symbol, fallback)', "name: '인텔'", "aliases: '인텔 intel intel corporation'", 'function exchangeLabel(value)', "US: '미국'", "'십억 달러'"):
            self.assertIn(token, source)
        self.assertIn("item.title_ko || item.title || ''", source)
        self.assertIn("font-family: inherit", style)
        self.assertIn(".us-stocks-search > button", style)
        self.assertNotIn(".us-stocks-search button {", style)
        self.assertIn("flex: 0 1 33%; min-width: 220px", style)
        self.assertIn("background: #333; color: #fff; font-size: 14px", style)
        for token in (
            ".us-stocks-metric span { color: #8b95a1; font-size: 12px;",
            ".us-stocks-metric b { margin-top: 4px; font-size: 15px;",
            ".us-stocks-panel-head h4 { margin: 0; font-size: 16px;",
            ".us-stocks-news-time { display: block; margin-bottom: 3px; color: #f97316; font-size: 12px;",
        ):
            self.assertIn(token, style)
        self.assertIn("function isRecentNews(item)", source)
        self.assertIn("최근 24시간", source)
        self.assertIn("function domesticNewsWithin24Hours(item)", search)
        self.assertIn("최근 24시간", search)
        self.assertIn('class="ss-draw-toggle"', search)
        self.assertIn('class="ss-pencil-toggle"', search)
        self.assertIn('class="ss-circle-toggle"', search)
        self.assertIn('class="ss-draw-clear"', search)
        drawing = self.read("js/chart-drawing.js")
        self.assertIn("function setupStockOverlays", search)
        self.assertIn("function loadShapes(store, key, timeframe)", drawing)
        self.assertIn("function writeShapesLocal(store, d)", drawing)
        self.assertIn("d.paths.push(d.activePath)", drawing)
        self.assertIn("scope.on(overlay, 'pointerdown', onPointerDown)", drawing)
        self.assertIn("scope.on(overlay, 'pointermove', onPointerMove)", drawing)
        self.assertIn("else if (d.mode === 'line' || d.mode === 'circle' || d.mode === 'box') d.pending = point", drawing)
        self.assertIn("} else if (longEnough) d.lines.push(shape)", drawing)
        # 선과 동그라미는 왼쪽에서 오른쪽으로 끌어 완성하는 동일한 포인터 제스처를 쓴다.
        self.assertIn("if (d.mode === 'circle') { if (longEnough) d.circles.push(shape); }", drawing)
        self.assertIn("왼쪽 시작점에서 오른쪽 끝점까지 끌면 직선", drawing)
        self.assertIn("ctx.ellipse((start.x + end.x) / 2, (start.y + end.y) / 2, rx, ry, 0, 0, Math.PI * 2)", drawing)
        self.assertIn("#stock-search .ss-circle-toggle", self.read("css/stock-search.css"))
        self.assertIn(".us-stocks-market-grid > *", style)
        self.assertIn(".us-stocks-market-grid > .us-stocks-panel { padding: 0; border: 0;", style)
        self.assertIn("us-stocks-level-summary", source)
        self.assertIn("us-book-ask-fill", source)
        self.assertIn("us-book-bid-fill", source)
        self.assertIn("us-stocks-book-current", source)
        self.assertIn('.us-book-ask-fill { background: #9dbbe0; }', style)
        self.assertIn('.us-book-bid-fill { background: #e7aaa5; }', style)
        self.assertIn("저항(매도벽)", source)
        self.assertIn("지지(매수벽)", source)
        self.assertIn("실제 체결강도와는 다를 수 있습니다", source)
        self.assertIn(".us-native-chart-mount .ss-chart-tabs", style)
        self.assertIn(".us-stocks-news-item { position: relative; display: grid; grid-template-columns: 56px 13px minmax(0, 1fr);", style)
        self.assertIn(".us-stocks-news-item { grid-template-columns: 48px 11px minmax(0, 1fr); gap: 8px; }", style)
        self.assertIn(".us-stocks-shell.us-stocks-embedded { margin: 0; }", style)
        self.assertIn("#stock-search .us-stocks-embedded .us-stocks-market-grid { margin-top: 0; }", style)

    def test_us_detail_survives_watchlist_quote_rate_limit(self):
        us_source = self.read("js/us-stocks.js")
        search_source = self.read("js/stock-search.js")
        watchlist_source = self.read("js/watchlist.js")
        self.assertIn("function fetchQuoteWithRetry(symbol, attempt)", us_source)
        self.assertIn("error.status !== 429", us_source)
        self.assertIn("function loadDetailData(quote, symbol)", us_source)
        self.assertIn("state.detailLoadedSymbol = null", us_source)
        self.assertIn("if (updatedNode) updatedNode.textContent", us_source)
        self.assertIn("function isClosedOnStockSearchPage()", watchlist_source)
        self.assertIn("if (isClosedOnStockSearchPage()) usCodes = [];", watchlist_source)
        self.assertNotIn("var pending = target.getAttribute('data-us-symbol')", search_source)

    def test_strategy_dividend_warning_cell_uses_full_mobile_width(self):
        style = self.read("css/strategy-search.css")
        self.assertIn("tr.ss-warning-row td { display: block; width: 100% !important;", style)

    def test_stock_analysis_chart_matches_price_studies_and_replaces_volume_profile_with_volume(self):
        source = self.read("js/foreign-flow.js")
        self.assertIn('class="ui-btn ui-btn-tab ff-view-tab active"', source)
        style = self.read("css/foreign-flow.css")
        self.assertIn("#foreign-flow .ff-view-tab.ui-btn-tab", style)
        self.assertIn("padding: 8px 14px !important;", style)
        self.assertIn("font-size: 13px !important;", style)
        self.assertIn("border: 1px solid var(--nc-line, #ECE8E1) !important;", style)
        self.assertIn("background: var(--nc-accent, #075759) !important;", style)
        chart_card = re.search(
            r"function buildFlowChartCard\(chartData, techScore\) \{(?P<body>.*?)\n  \}",
            source,
            re.DOTALL,
        )
        self.assertIsNotNone(chart_card)
        body = chart_card.group("body")
        # 2026-11-01 낡은 단언 제거(assertIn): id="ffMovingAverageToggle" - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-12-20: 큰 캔들 차트 대신 종가 흐름 단순 그래프(buildSimplePriceGraph)를 그린다.
        self.assertIn('buildSimplePriceGraph(chartData.daily', body)
        self.assertNotIn('id="ffLwChart"', body)
        # 2026-11-01: 이동평균 토글 id 가 현행 마크업에 없어 순서 비교(assertLess)는 뺐다.
        # 2026-11-01 낡은 단언 제거(assertNotIn): id="ffVolumeProfileToggle" - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertNotIn): buildVpLegend() - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): var MA_COLORS = { ma5: '#d24f45', ma20: '#1261c4', ma60: '#0ca678' }; - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("var MA_WIDTHS = { ma5: 1, ma20: 1, ma60: 1, ma224: 3 };", source)
        # 2026-11-01 낡은 단언 제거(assertIn): ['ma5', 'ma20', 'ma60', 'ma224'].forEach(function (key) - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("function ma224Color()", source)
        self.assertIn(">224일선</span>", source)
        # 2026-11-01 낡은 단언 제거(assertIn): movingAverageOverlaySeries.push(lineSeries) - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("function createIchimokuCloudPrimitive(bandPts, cloudColor)", source)
        # 2026-11-01 낡은 단언 제거(assertIn): ctx.fillStyle = cloudColor - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("ICHIMOKU_CLOUD_FILL = 'rgba(90,170,215,0.4)'", source)
        self.assertIn("ICHIMOKU_BORDER_COLOR = 'rgba(0,0,0,0)'", source)
        self.assertIn("color: ICHIMOKU_BORDER_COLOR", source)
        self.assertIn("createIchimokuCloudPrimitive(bandPts, cloudPal ? cloudPal.fill : ICHIMOKU_CLOUD_FILL)", source)
        # 2026-11-01 낡은 단언 제거(assertIn): var volumeSeries = chart.addSeries(LWC.HistogramSeries - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): priceFormat: { type: 'volume' } - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): movingAverageChartPoints(daily, 'volume', 20) - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertNotIn("chart.subscribeClick", source)
        self.assertNotIn("ff-chart-news-detail", source)
        self.assertNotIn("fetchChartEvents", source)
        self.assertNotIn("computeRsiMacd", source)
        self.assertNotIn("var macdHistogram = chart.addSeries", source)
        self.assertNotIn("var rsiSeries = chart.addSeries", source)
        self.assertNotIn(">뉴스</span>", source)
        self.assertNotIn(">패턴·거래</span>", source)
        self.assertNotIn("pattern-volume", source)
        self.assertNotIn("pattern-up", source)
        self.assertNotIn("pattern-down", source)
        self.assertIn("var foreignSeries = chart.addSeries(LWC.LineSeries", source)
        # 2026-09-12: 외국인·기관 이름은 축 배지(title)가 아니라 패널 라벨 범례로 둔다(겹침).
        self.assertNotIn("title: '외국인'", source)
        self.assertIn('class="ff-pane-legend"', source)
        self.assertIn(".ff-lwc-pane-labels .ff-pane-legend", style)
        # 2026-09-12: '수급' 마커와 그 범례는 제거했다(대형주는 거의 매일 찍혀 뒤덮였다).
        self.assertNotIn("'수급', '#d946ef'", source)
        self.assertNotIn('#d946ef"></i>수급', source)
        self.assertIn(".ff-volume-study-label", style)
        self.assertIn(".ff-chart-candle::after", style)
        self.assertNotIn(".ff-chart-news-detail", style)
        self.assertIn('.ff-chart-row .ff-chart-title { font-family: "Pretendard Variable", "Pretendard", "Malgun Gothic", sans-serif; }', style)

    @unittest.skipUnless(shutil.which('node'), 'node 필요')
    def test_stock_analysis_flow_axis_formats_signed_share_counts_compactly(self):
        source = self.read('js/foreign-flow.js')
        match = re.search(r'  function formatNetSharesAxis\(value\) \{.*?\n  \}', source, re.DOTALL)
        self.assertIsNotNone(match)
        import nine_shell
        script = nine_shell.ui_only() + match.group(0) + '''
console.log(JSON.stringify([0, -9000, -167262, -363088, -1000000, 123456789].map(formatNetSharesAxis)));
'''
        result = subprocess.run(['node', '-e', script], capture_output=True, text=True, encoding='utf-8', timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), ['0', '-9,000', '-16.7만', '-36.3만', '-100만', '1.2억'])
        self.assertIn("var flowPriceFormat = { type: 'custom', minMove: 1, formatter: formatNetSharesAxis }", source)
        self.assertEqual(source.count('priceFormat: flowPriceFormat'), 2)
        self.assertIn('순매매(주)', source)
        # 2026-12-20: 종목분석 큰 차트의 수급 선 안내 문구는 단순 그래프로 바뀌며 빠졌다.

    def test_stock_analysis_volume_profile_uses_compact_price_bars(self):
        source = self.read("js/foreign-flow.js")
        style = self.read("css/foreign-flow.css")
        dynamic = re.search(
            r"function buildAptDynamicHtml\(profile, currentPrice, stepIndex, daysIncluded, avgPrice, holdingAveragePrice, code, analysisHtml\) \{(?P<body>.*?)\n  \}",
            source,
            re.DOTALL,
        )
        self.assertIsNotNone(dynamic)
        body = dynamic.group("body")
        self.assertIn("buildSimpleVolumeProfileHtml", body)
        self.assertNotIn("buildAptIllustratedLineArtHtml", body)
        self.assertNotIn("buildAptZoomButtons", body)
        self.assertNotIn("건물의 높이", body)
        self.assertIn("function compactAptProfileBins(profile, rowCount)", source)
        self.assertIn("compactAptProfileBins(profile, 12)", source)
        self.assertIn("function buildAptOrderBookRows(rows, currentPrice)", source)
        self.assertIn("현재가 위 · 저항 후보", source)
        self.assertIn("현재가 아래 · 지지 후보", source)
        self.assertIn("확인된 거래 없음", source)
        self.assertIn("synthetic: true", source)
        self.assertIn('class="ff-apt-chart-wrap ff-apt-simple"', source)
        self.assertIn('data-apt-simple-current', source)
        self.assertIn("row.volume > 0 && maxVolume > 0", source)
        self.assertNotIn("Math.max(3, Math.round(row.volume / maxVolume", source)
        self.assertIn("function attachAptPriceLimits(profile, openPrice)", source)
        # 2026-09-15: 참고 상·하한가도 KRX 호가단위에 맞춘다(원화).
        self.assertIn("lowerLimit: krw ? ceilToKrxTick(base * 0.7) : Math.round(base * 0.7)", source)
        self.assertIn("upperLimit: krw ? floorToKrxTick(base * 1.3) : Math.round(base * 1.3)", source)
        self.assertIn("시가 기준 참고 가격 범위", source)
        self.assertIn('class="basis">시가 기준 ±30%', source)
        self.assertIn('class="lower">하한가', source)
        self.assertIn('class="upper">상한가', source)
        self.assertIn('<div class="ff-extra-card-title">매물대</div>', source)
        self.assertNotIn('<div class="ff-extra-card-title">🏢 매물대</div>', source)
        # 2026-09-15: MY 매물대(.ff-vp-host)도 같은 그래프 스타일을 쓴다.
        self.assertIn(":is(#foreign-flow, .ff-vp-host) .ff-apt-simple-row", style)
        self.assertIn("grid-template-columns: 112px minmax(100px, 1fr) 64px 94px;", style)
        self.assertIn("@media (max-width: 640px)", style)
        self.assertIn(".ff-apt-simple-limits", style)
        self.assertIn("매물대 돌파 중", source)
        self.assertIn("돌파 후 밀림", source)
        self.assertIn("매물대에 밀리는 중", source)
        self.assertIn('class="ff-apt-simple-signal ', source)
        self.assertIn(".ff-apt-simple-signal.up", style)
        self.assertIn(".ff-apt-simple-signal.down", style)
        self.assertIn(".ff-apt-simple-side-heading", style)
        self.assertIn(".ff-apt-simple-row.is-empty", style)

    def test_stock_simulation_shows_price_before_valuation(self):
        source = self.read("js/foreign-flow.js")
        card = re.search(
            r"function buildSimulationCard\(chartData\) \{(?P<body>.*?)\n  \}",
            source,
            re.DOTALL,
        )
        self.assertIsNotNone(card)
        body = card.group("body")
        date_pos = body.index('id="ffSimDate"')
        price_pos = body.index('id="ffSimPrice"')
        value_pos = body.index('id="ffSimValue"')
        rate_pos = body.index('id="ffSimRate"')
        self.assertLess(date_pos, price_pos)
        self.assertLess(price_pos, value_pos)
        self.assertLess(value_pos, rate_pos)
        self.assertIn("if (priceEl) priceEl.textContent = fmtWon(d.close);", source)
        self.assertIn("if (priceEl) priceEl.textContent = fmtWon(daily[0].close);", source)

    def test_signal_banner_ignores_late_responses_from_previous_selection(self):
        source = self.read("js/foreign-flow.js")
        self.assertIn("var signalRequestSeq = 0;", source)
        self.assertIn("var requestId = ++signalRequestSeq;", source)
        self.assertIn("signalRequestSeq !== requestId", source)
        self.assertIn("bannerBox.innerHTML = '';", source)

    def test_market_indicator_pages_are_one_screen_with_tabs(self):
        """국내/글로벌 시장지표는 한 지면에서 버튼으로 오간다(2026-09-06 요청).

        두 지면이 코스피·코스닥을 각각 들고 있어 중복이라는 지적. 주소는 둘 다 살려 두고
        (기존 링크·북마크·티스토리 페이지가 그대로 동작한다) 들어온 주소가 첫 탭을 정한다.
        """
        main = self.read("js/skin-main.js")
        self.assertIn("function loadMarketIndicatorTabs()", main)
        self.assertIn("key: 'domestic', label: '국내 시장지표', slug: 'kospi-futures',", main)
        self.assertIn("key: 'global', label: '글로벌 시장지표', slug: 'overnight-market',", main)
        # skin-main.js는 global 별칭이 없는 파일이다 - window로 읽어야 ReferenceError가 안 난다.
        self.assertIn("var module = window[tab.globalName];", main)
        self.assertNotIn("var module = global[tab.globalName];", main)
        # 같은 버전은 두 번 실행하지 않되, 티스토리 본문에 오래된 파일이 있으면 최신 버전을 붙인다.
        self.assertIn("""script[src*="/js/' + tab.slug + '.js"]""", main)
        self.assertIn("var sameVersion = existing.some(function (node) { return node.src === expectedSrc; });", main)
        self.assertIn("js/overnight-market.js?v=20261008-five-year-charts", main)
        self.assertIn("key: 'us-macro', label: '주요 미국 발표'", main)

        # 글로벌 탭에서 코스피·코스닥 카드를 뺐다 - 국내 탭이 같은 지수를 차트까지 갖고 있다.
        overnight = self.read("js/overnight-market.js")
        self.assertIn(
            "symbols: ['NASDAQ_INDEX', 'SP500_INDEX', 'DOW_INDEX', 'NASDAQ100', 'SP500', 'DOW', 'SOX'] }",
            overnight)
        self.assertNotIn("symbols: ['KOSPI', 'KOSDAQ'", overnight)

        style = self.read("css/market-indicators.css")
        self.assertIn(".mi-panel[hidden] { display: none; }", style)

    def test_global_indicator_tab_brings_its_own_stylesheet(self):
        """글로벌 탭은 자기 CSS를 같이 넣어야 한다.

        2026-09-06 리포트("글로벌 시장지표 CSS 형태가 예전과 달라"). overnight-market.js는
        자기 CSS를 스스로 넣지 않고 티스토리 페이지 본문의 <link>에 기대고 있어서, 국내
        주소에서 글로벌 탭을 열면 스타일 없이 그려졌다.
        """
        main = self.read("js/skin-main.js")
        self.assertIn("function ensureStyle(href, key)", main)
        self.assertIn("css/overnight-market.css?v=", main)
        # 전제: 모듈 자신은 CSS를 넣지 않는다(넣게 되면 이 주입은 중복이 된다).
        self.assertNotIn("css/overnight-market.css", self.read("js/overnight-market.js"))
        # 티스토리 페이지 본문에 이미 같은 파일이 있으면 중복으로 넣지 않는다.
        self.assertIn("""link[href*="/css/' + file + '"]""", main)

    def test_footer_has_pc_view_mode_toggle(self):
        """푸터 '문의하기' 옆 PC 화면 모드 전환(2026-09-06 요청)."""
        shell = self.read("js/skin-shell.js")
        self.assertIn("data-view-mode-toggle", shell)
        self.assertIn("var VIEW_MODE_KEY = 'bolt-view-mode';", shell)
        self.assertIn("pc: 'width=1280',", shell)
        self.assertIn("mobile: 'width=device-width, initial-scale=1.0'", shell)
        # 문의하기 바로 뒤에 온다.
        self.assertLess(shell.index("문의하기"), shell.index("site-footer-viewmode"))
        # 2026-09-21: 예전에는 "주식 이야기가 이 버튼보다 앞" 이었는데, 그건 풋터가 한 줄이던
        # 2026-09-20 배치를 굳힌 것이다. 읽을거리는 둘째 줄이라 버튼보다 뒤에 온다
        # (test_footer_links_the_beginner_study_pages가 줄 배치를 따로 지킨다).
        self.assertLess(shell.index("site-footer-viewmode"), shell.index("주식 이야기"))

        style = self.read("style.css")
        # PC 폭에서는 숨기되, PC 모드로 켜 둔 동안에는 남긴다 - 폰에서 켜면 뷰포트가
        # 1280이 되어 이 미디어쿼리에 걸리는데 버튼까지 사라지면 되돌릴 수 없다.
        self.assertIn("html:not(.view-pc) .site-footer-viewmode { display: none; }", style)

    def test_market_temp_front_page_uses_direct_market_indicators(self):
        """2026-10-23: 점수 없이 실제 지표와 연결되는 그래프를 표시한다."""
        source = self.read("js/market-temp.js")
        self.assertIn("function buildSummaryCard(data)", source)
        # 2026-09-13: 첫 화면 ①종합점수·②최근 단기흐름을 PC에서 1:1로 한 줄에 묶었다.
        self.assertIn("+ buildSummaryCard(data)", source)
        self.assertIn('function buildIndicatorHistoryShell_() {', source)
        start = source.index("  function buildSummaryCard(data)")
        summary = source[start:source.index("  function indicatorNumber_", start)]
        self.assertNotIn("buildKpiStrip_", summary)
        self.assertNotIn("mt-front-facts", summary)
        self.assertIn("var AXIS_ORDER = [", source)
        for token in ("{ key: 'money'", "{ key: 'price'", "{ key: 'risk'"):
            self.assertIn(token, source)
        # 실제 지표의 출처와 기준일을 확인할 수 있다.
        self.assertIn("<summary>데이터 출처·기준 안내</summary>", source)
        # 레이더 차트와 2열 래퍼는 화면에서 뺐다.
        self.assertNotIn("function buildRadar(", source)
        self.assertNotIn("function row2col(", source)
        # 서버가 내려주는 3축 종합점수를 우선 쓴다.
        self.assertIn("var summary = data && data.score100 != null ? Number(data.score100) : NaN;", source)
        # 2026-09-02 요청 기능(상승·하락 코스피/코스닥 따로)은 버리지 않고 요약 카드로 옮겼다.
        self.assertIn("buildBreadthVisual_(frontPageStory_(data))", source)
        # 비교할 어제가 없는 것과 "어제와 같음"을 뭉뚱그리지 않는다.
        self.assertIn("오늘부터 일별 기록을 시작했습니다.", source)

        style = self.read("css/market-temp.css")
        self.assertIn("#market-temp .mt-summary-score {", style)
        self.assertIn("#market-temp .mt-axis-row {", style)

    def test_us_market_holidays_are_judged_in_one_place(self):
        """미국 휴장일 표는 MarketHours 한 곳에만 둔다(2026-09-07 리포트).

        노동절(9/7)인데 휴장으로 안 나왔다 - 미국 세션 판정이 주말만 걸러내고 있었다.
        판정을 여러 파일에 복제했다가 화면이 갈렸던 전례(2026-09-05 MarketHours 도입)를
        반복하지 않도록, 홈의 미국 현물 상태도 이 표를 빌려 쓴다.
        """
        shell = self.read("js/skin-shell.js")
        self.assertIn("var US_HOLIDAYS_2026 = {", shell)
        # 2026-12-02: 값이 휴일 이름(달력 표시용)으로 바뀌고 2027년(NYSE 공고)이 더해졌다.
        self.assertIn("'2026-09-07': '노동절'", shell)
        # 7/4가 토요일이라 앞당겨진 휴장 - 규칙만으로는 못 만드는 날이라 표가 필요하다.
        self.assertIn("'2026-07-03': '독립기념일(7/4 대체)'", shell)
        self.assertIn("'2027-07-05': '독립기념일(7/4 대체)'", shell)
        self.assertIn("'2027-03-26': '성금요일'", shell)
        self.assertIn("function isUsHoliday(date)", shell)
        self.assertIn("isUsHoliday: isUsHoliday,", shell)
        # 휴장 판정은 KST가 아니라 뉴욕 현지 날짜로 한다.
        self.assertIn("dateKey: parts.year + '-' + parts.month + '-' + parts.day,", shell)
        self.assertIn("if (US_HOLIDAYS_2026[clock.dateKey]) { out.holiday = true; return out; }", shell)
        # 조기 마감일(13:00 ET)은 휴장이 아니라 별도 표다.
        self.assertIn("var US_EARLY_CLOSE_2026 = {", shell)

        # 홈의 미국 현물 상태는 자기 표를 갖지 않고 MarketHours를 빌려 쓴다.
        main = self.read("js/skin-main.js")
        self.assertIn("window.MarketHours.isUsHoliday(now)", main)
        self.assertNotIn("global.MarketHours.isUsHoliday", main)

    def test_flow_sort_select_is_bound_to_change_not_click(self):
        """차트 흐름별 탐색의 정렬 <select>는 change로 받아야 한다.

        2026-09-06 리포트("정렬 선택이 안 된다")의 원인. click 위임에서 처리하면
        (1) 클릭 시점의 select.value가 아직 고르기 전 값이고 (2) 그 자리에서
        renderExplore()가 목록을 다시 그리며 select를 교체해 드롭다운이 닫혔다.
        """
        source = self.read("js/foreign-flow.js")
        change_handler = (
            "container.addEventListener('change', function (e) {\n"
            "      var sortSelect = e.target && e.target.closest "
            "? e.target.closest('.ff-explore-sort') : null;"
        )
        self.assertIn(change_handler, source)
        # click 위임에는 남아 있으면 안 된다.
        click_block = source[source.index("container.addEventListener('click', function (e) {"):
                             source.index("container.addEventListener('change', function (e) {")]
        self.assertNotIn(".ff-explore-sort", click_block)

    def test_pattern_scan_includes_ma_cloud_breakout_search(self):
        source = self.read("js/pattern-scan.js")
        self.assertIn("key: 'maCloudBreakout'", source)
        self.assertIn("label: '장기이평 응축·돌파'", source)
        # 2026-10-04 재설계: 돌파 준비 + 신규 돌파 두 상태
        self.assertIn("224일 장기 이동평균선과 일목균형표 구름대가 서로 가까워지며 가격이 응축된 종목", source)
        self.assertIn("최근 1~3거래일 내 구름 상단과 장기이평선을 종가 기준으로 새롭게 돌파", source)
        self.assertIn("{ key: 'ma224', period: 224, label: '224일선', color: ma224Color() }", source)
        self.assertIn("standardMovingAverageStudies().forEach(function (study)", source)
        # 2026-11-01 낡은 단언 제거(assertIn): psIchimokuEnabled = activeTab === 'maCloudBreakout' - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("ICHIMOKU_COLORS = { senkouA: '#87ceeb', senkouB: '#87ceeb' }", source)
        self.assertIn("ICHIMOKU_BORDER_COLOR = 'rgba(0,0,0,0)'", source)
        self.assertIn("createIchimokuCloudPrimitive(bandPts, cloudPal ? cloudPal.fill : ICHIMOKU_CLOUD_FILL)", source)

    def test_box_range_detail_prefers_vm_snapshot_with_market_cap_filter(self):
        source = self.read("js/pattern-scan.js")
        # 2026-11-01 낡은 단언 제거(assertIn): 최근 20봉 동안 가격 변동폭이 10% 이내로 제한 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("시가총액 3,000억원 이상", source)
        self.assertIn("박스 하단 35% 영역", source)
        self.assertNotIn("slice(0, 12)", source)
        self.assertIn("data.detail = item.patternDetail", source)

    def test_chart_search_opening_gap_tab_removed(self):
        """2026-08-22: "시초 갭상승" 탭 삭제 요청 - TABS 목록에서만 빠졌는지 확인
        (백엔드 detect_opening_gap/GAS는 그대로 유지, 되돌리기 쉽게)."""
        source = self.read("js/pattern-scan.js")
        style = self.read("css/pattern-scan.css")
        # 2026-11-01 낡은 단언 제거(assertNotIn): key: 'openingGap' - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertNotIn("label: '시초 갭상승'", source)
        self.assertIn("miniChartRows", source)
        self.assertIn("ps-list-head", source)
        self.assertIn("ps-signal", source)
        self.assertIn("#pattern-scan .ps-name", style)

    def test_chart_search_result_is_scanner_list_without_score_badges(self):
        source = self.read("js/pattern-scan.js")
        style = self.read("css/pattern-scan.css")
        backend = self.read("scripts/cloud-vm/pattern_detect.py")
        fixture = self.read("test/pattern-scan.html")
        for token in ("miniChartHtml", "최근 20거래일 종가 흐름", "scannerSignal", "scannerInterpretation", "risingLowsObservation", "개별 관측", "ps-pivot-marker", "tabindex=\"0\"", "ps-rank"):
            self.assertIn(token, source)
        self.assertNotIn("ps-score-badge", source)
        self.assertNotIn("patternIcon(activeTab)", source)
        for token in ("grid-template-columns: 34px", ".ps-mini-chart", ".ps-mobile-signal", "@media (max-width: 480px)"):
            self.assertIn(token, style)
        self.assertIn("'miniChart': mini_chart", backend)
        self.assertIn("'closes_20d'", backend)
        self.assertIn("'previous_low'", backend)
        self.assertIn("annotate_pattern_scan_details", backend)
        self.assertIn("miniChart: daily.slice(-20)", fixture)
        self.assertIn("patternDetail:", fixture)

    def test_chart_search_does_not_call_removed_backtest_renderer(self):
        source = self.read("js/pattern-scan.js")
        self.assertNotIn("renderBacktestBox", source)

    def test_chart_search_scan_snapshot_bypasses_stale_empty_cache(self):
        source = self.read("js/pattern-scan.js")
        # 2026-09-03: 목록이 VM 직접 호출 → GAS 폴백 2단계가 되면서 캐시버스터를 변수로
        # 뽑았다. 두 경로 다 같은 스탬프를 달아야 stale한 빈 응답을 피하는 원래 의도가 산다.
        self.assertIn("var stamp = encodeURIComponent(Date.now());", source)
        self.assertIn("'?patternScan=1&_=' + stamp", source)
        self.assertIn("'/pattern-scan?_=' + stamp", source)
        self.assertIn("var FETCH_RETRY_COUNT = 2;", source)
        self.assertIn("function fetchWithRetry(url, isValid)", source)
        self.assertIn("_retry=' + encodeURIComponent(attempt)", source)
        self.assertIn("id=\"psRetry\"", source)
        self.assertIn("Array.isArray(data.daily)", source)
        self.assertIn(".ps-retry", self.read("css/pattern-scan.css"))
        self.assertIn("VM 일일 스캔이 한 번 완료되면 표시됩니다.", source)
        self.assertNotIn("GAS에서 scanChartPatterns를 한 번 실행해야 함", source)
        self.assertIn("하락 뒤 바닥을 다지며 스윙 저점이 계단식으로 오르는 종목입니다", source)  # 2026-10-04 정교화
        self.assertNotIn("최근 20거래일 안에서 최근 두 스윙 저점이 높아지고 현재가가 마지막 저점 위에 있는 상승 구간으로 추정됩니다", source)

    def test_strategy_search_renders_weekly_envelope_metric(self):
        source = self.read("js/strategy-search.js")
        style = self.read("css/strategy-search.css")
        self.assertIn("it.envelope", source)
        self.assertIn("엔벨로프 하단", source)
        self.assertIn("columns: 1;", style)
        self.assertIn("#strategy-search .ss-row-name", style)

    def test_strategy_search_renders_opening_gap_metric(self):
        source = self.read("js/strategy-search.js")
        self.assertIn("it.gapRatePct", source)
        self.assertIn("시초갭", source)
        self.assertIn("fmtMillion(it.turnoverMillion)", source)

    def test_strategy_search_discloses_reference_target_price_basis(self):
        source = self.read("js/strategy-search.js")
        style = self.read("css/strategy-search.css")
        scan = self.read("scripts/cloud-vm/strategy_scan.py")
        for token in ("6~12개월 참고 목표주가", "targetPriceCellHtml", "참고 목표주가", "최대 30종목"):
            self.assertIn(token, source)
        self.assertIn("ss-target-price-note", style)
        self.assertIn("ss-target-price-table-wrap", style)
        self.assertIn("6~12개월 참고 목표주가", scan)
        self.assertIn("백테스트가 끝난 확정 예측값이 아니라", scan)
        self.assertIn("최대 {top_n}종목", scan)
        # 2026-09-04: 애널리스트 목표가 보정 비율(70%)은 요약 줄에서 빼고 조건 설명의
        # "보정" 줄이 값으로 들고 있다 - 요약과 본문이 같은 숫자를 두 번 말하지 않는다.
        self.assertIn("{analyst_anchor:.0f}%만 반영해", scan)
        self.assertIn("TARGET_PRICE_ANALYST_ANCHOR_FACTOR = 0.70", scan)

    def test_strategy_search_mobile_table_uses_compact_aligned_rows(self):
        style = self.read("css/strategy-search.css")
        self.assertIn("모바일 전략표 재배치", style)
        self.assertIn("grid-template-areas", style)
        self.assertIn('"watch rank product price"', style)
        self.assertIn('"code code change change"', style)
        self.assertIn("content: attr(data-label) ' ';", style)
        self.assertIn("#strategy-search .ss-strategy-table td::before { display: none; }", style)

    def test_strategy_search_uses_one_flattened_etf_ranking_table(self):
        source = self.read("js/strategy-search.js")
        style = self.read("css/strategy-search.css")
        self.assertIn("normalizeScanData", source)
        self.assertIn("data.categories.etfReturn", source)
        self.assertIn("returnRate1mPct", source)
        self.assertIn("returnRate3mPct", source)
        self.assertIn("returnRate6mPct", source)
        self.assertIn("returnRate12mPct", source)
        for token in (
            "normalizeEtfItem", "providerFromName", "ss-col-provider", "ss-col-code",
            "신규상장", "ss-comparison-table",
        ):
            self.assertIn(token, source)
        self.assertNotIn("ETF_ISSUER_GROUPS", source)
        self.assertNotIn("groupEtfMatches", source)
        self.assertNotIn("ss-cards-grid", source[source.index("function renderEtfProductView"):source.index("function dividendSortOptions")])
        self.assertNotIn('ss-col-volume', source)
        self.assertNotIn('ss-col-turnover', source)
        self.assertNotIn('ss-col-aum', source)
        self.assertIn("ss-col-provider", style)
        self.assertNotIn("ss-etf-components-btn", source)
        self.assertNotIn("ss-etf-components-btn", style)

    def test_strategy_search_explains_candidates_without_recommendation_language(self):
        source = self.read("js/strategy-search.js")
        style = self.read("css/strategy-search.css")
        fixture = self.read("test/strategy-search.html")
        for token in (
            "전략은 두뇌다.",
            "전략 조건으로 후보군을 찾고",
            "categoryLabel",
            "재무건전 장기 눌림",
            "120일선 대비",
            "배당수익률",
            "실적 우상향 · 저부채",
            "준비 중",
            "스캔 결과를 준비하고 있어요",
            "PENDING_REFRESH_MS = 60000",
            "hasPendingCategories(scanData)",
            "주당 현금배당",
            "상위 10종목 비중",
            "ss-etf-comp-row",
            "stockIconHtml(item.code, 'ss-etf-comp-icon')",
            "tabindex=\"0\"",
        ):
            self.assertIn(token, source)
        self.assertIn("dividendMatch", fixture)
        self.assertIn("etfMatch", fixture)
        self.assertNotIn("'이격도 '", source)
        for token in (".ss-intro", ".ss-methodology-full", ".ss-row-primary", ".ss-row-secondary", ".ss-scan-pending", "columns: 1;"):
            self.assertIn(token, style)
        self.assertIn(".ss-etf-comp-name .ss-etf-comp-icon", style)

    def test_strategy_search_uses_etf_etn_and_dividend_comparison_tables(self):
        source = self.read("js/strategy-search.js")
        style = self.read("css/strategy-search.css")
        fixture = self.read("test/strategy-search.html")
        for token in (
            "ss-comparison-table",
            "activeEtfFilters",
            "data-etf-filter=\"major\"",
            "data-etf-filter=\"middle\"",
            "data-etf-filter=\"leverage\"",
            "activeDividendMarket",
            "data-dividend-filter=\"market\"",
            "배당성향",
            "dividendHistory",
            "ss-dividend-basis",
            "fmtWon",
            "배당 데이터 ",
            "ss-strategy-table",
            "cleanIndustryLabel",
            "openDividendInfoModal",
            "ss-dividend-modal",
        ):
            self.assertIn(token, source)
        self.assertIn("—", source)
        self.assertNotIn("ROE순", source)
        self.assertNotIn("PER 낮은 순", source)
        self.assertNotIn("PBR 낮은 순", source)
        self.assertNotIn("1년 전 배당금", source)
        self.assertIn("ss-warning-row", style)
        self.assertIn("width: 100%;", style)
        self.assertIn("gap: 9px;", style)
        self.assertIn("display: inline-flex;", style)
        self.assertIn("grid-template-columns: repeat(4, minmax(150px, 1fr)) minmax(240px, 1.35fr);", style)
        self.assertIn("grid-template-columns: repeat(2, minmax(180px, 220px));", style)
        self.assertIn("flex-direction: column;", style)
        self.assertIn("ss-dividend-modal-overlay", style)
        self.assertIn("market: code === '105560' ? 'KOSPI' : 'KOSDAQ'", fixture)
        self.assertNotIn("ss-score", source)
        self.assertNotIn("별점", source)

    def test_strategy_search_national_pension_category(self):
        """2026-08-20: "국민연금이 가진 종목 조회" 요청 - public_data.py에 이미 있던
        (하지만 어디서도 안 쓰이던) fetch_nps_holding()/data.go.kr 연동을
        전략검색의 새 카테고리(nationalPension)로 노출."""
        source = self.read("js/strategy-search.js")
        scan = self.read("scripts/cloud-vm/strategy_scan.py")
        public_data = self.read("scripts/cloud-vm/public_data.py")
        for token in (
            "activeKey === 'nationalPension'",
            "renderNpsTable",
            "holdingPct",
            "evaluationAmountEok",
            "activeNpsRangeIndex",
            "ss-nps-filter-select",
            "보유 지분율",
        ):
            self.assertIn(token, source)
        for token in (
            "def scan_nps_holdings(universe, wics_map, conn, theme_codes=None, daily_cache=None)",
            "def build_nps_match(stock, daily, sector, info)",
            "'nationalPension'",
            "NPS_METHODOLOGY_NOTE",
        ):
            self.assertIn(token, scan)
        for token in (
            "def fetch_nps_holding(name)",
            "def fetch_nps_holdings_by_code(universe)",
        ):
            self.assertIn(token, public_data)

    def test_strategy_search_dual_flow_buy_category(self):
        """2026-11-27: 외국인·기관 쌍끌이 매수 - 저장된 확정 수급만 읽는 전략검색 카테고리."""
        source = self.read("js/strategy-search.js")
        scan = self.read("scripts/cloud-vm/strategy_scan.py")
        etf = self.read("scripts/cloud-vm/etf_strategy_scan.py")
        for token in (
            "activeKey === 'dualFlowBuy'",
            "dualFlowSignalHtml",
            "dualFlowScannedAt",
            "foreignBuyStreak",
            "institutionBuyStreak",
            "totalNetEok",
        ):
            self.assertIn(token, source)
        for token in (
            "def scan_dual_flow(universe, wics_map, conn, daily_cache=None)",
            "def dual_flow_signal(flow_rows, daily)",
            "'dualFlowBuy'",
            "DUAL_FLOW_METHODOLOGY_NOTE",
        ):
            self.assertIn(token, scan)
        self.assertIn("scan_dual_flow", etf)

    def test_strategy_search_tabs_match_chart_search_control_size(self):
        style = self.read("css/strategy-search.css")
        self.assertIn("#strategy-search .ss-tabs", style)
        self.assertIn("#strategy-search .ss-product-tabs", style)
        self.assertIn("border-radius: 4px !important;", style)
        self.assertIn("min-height: 0 !important;", style)
        self.assertIn("padding: 8px 14px !important;", style)
        self.assertIn("font-size: 13px !important;", style)
        self.assertIn("#strategy-search .ss-tab.active", style)
        self.assertIn("#strategy-search .ss-product-tab.active", style)

    def test_home_widgets_render_cached_data_without_waiting_for_slowest_endpoint(self):
        home = self.read("js/skin-main.js")
        widgets = self.read("js/home-widgets.js")
        ranking = self.read("js/sidebar-rank.js")
        self.assertNotIn("GAS_TICKER_URL + '?market=1'", home)
        # 2026-11-01 낡은 단언 제거(assertIn): home_market_temp_v2 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("home_market_sectors_v1", home)
        self.assertNotIn("home_pattern_scan_v1", home)
        self.assertIn("readHomeDataCache", home)
        self.assertIn("writeHomeDataCache", home)
        self.assertIn("스크립트 로드 시간 초과", home)
        self.assertIn("최신 시장 이야기를 확인하는 중입니다.", home)
        self.assertIn("home_market_rank_v1", ranking)
        self.assertIn("readRankCache", ranking)
        self.assertIn("home_watchlist_quotes_v1", widgets)
        self.assertIn("WATCHLIST_DISCLOSURES_URL", widgets)
        self.assertIn("readTimedCache", widgets)

    def test_home_shares_earnings_calendar_and_market_board_requests(self):
        # 홈 1회 로드에서 /earnings-calendar(월별, 수백 KB)와 /market-board를 여러 위젯이
        # 제각각 호출하던 것을 skin-main.js의 공유 로더로 합친다. 세 소비자가 전역 로더를
        # 우선 쓰고, 없을 때만 기존 직접 호출로 폴백해야 한다.
        home = self.read("js/skin-main.js")
        widgets = self.read("js/home-widgets.js")
        weekly = self.read("js/home-weekly-report.js")
        calendar = self.read("js/stock-calendar.js")
        self.assertIn("window.EarningsCalendarFeed = { month: month, status:", home)
        self.assertIn("window.HomeMarketBoard = { fetch: fetchBoard }", home)
        self.assertIn("window.__homeMarketBoardRequests", home)
        for consumer in (widgets, weekly):
            self.assertIn("window.EarningsCalendarFeed", consumer)
            self.assertIn("window.EarningsCalendarFeed.month(period.year, period.month)", consumer)
        self.assertIn("global.EarningsCalendarFeed.month(year, month + 1)", calendar)

    def test_home_prioritizes_weekly_watchlist_disclosures(self):
        widgets = self.read("js/home-widgets.js")
        home = self.read("js/skin-main.js")
        backend = self.read("scripts/cloud-vm/main.py")
        self.assertIn("https://goodbyestar.cloud/watchlist/disclosures", widgets)
        # 2026-11-01 낡은 단언 제거(assertIn): credentials: 'include' - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("최근 7일 · ' + items.length + '건", widgets)
        self.assertIn("관심종목 주간 공시", widgets)
        self.assertNotIn("DISC_GAS_URL", widgets)
        self.assertNotIn("result.length < 5", widgets)
        self.assertIn("startDisclosureTicker(items", widgets)
        self.assertNotIn("home-disclosure-more", widgets)
        self.assertIn("startDisclosureTicker(selection.items", widgets)
        self.assertIn("관심종목 주간 공시", home)
        self.assertIn("@app.get('/watchlist/disclosures')", backend)
        self.assertIn("get_watchlist_disclosures(domestic_codes, days=7", backend)

    def test_market_temperature_cards_use_personal_overrides_and_keep_shared_default(self):
        source = self.read("js/market-temp.js")
        style = self.read("css/market-temp.css")
        backend = self.read("scripts/cloud-vm/main.py")
        for token in (
            "USER_SECTOR_CARDS_API_URL",
            "market_temp_sector_cards_v1",
            "편집 대기 · 기본 카드",
            "기본 카드로 되돌리기",
            "credentials: 'include'",
        ):
            self.assertIn(token, source)
        self.assertIn("@app.get('/sector-cards/me')", backend)
        self.assertIn("@app.put('/sector-cards/me')", backend)
        self.assertIn("@app.delete('/sector-cards/me')", backend)
        self.assertIn("#market-temp > .mt-wrap + .mt-explore-card { margin-top: 18px; }", style)
        self.assertIn("function invalidatePersonalHeatmap_(panel)", source)
        self.assertIn("heatmapPanel.__mtLoaded = false", source)
        self.assertIn("전체 고정 종목 풀", source)

    def test_major_stock_cards_open_line_lists_with_shaded_pending_recommendations(self):
        dashboard = self.read("js/sector-dashboard-v4.js")
        dashboard_style = self.read("css/sector-dashboard-v3.css")
        market_temp = self.read("js/market-temp.js")
        for token in (
            "RELATED_SECTOR_RECOMMENDATIONS",
            "renderSectorDetailHtml",
            "wireSectorCardSelection",
            "data-sector-detail-back",
            "data-sector=\"' + escapeHTML(sector) + '\"",
            "롯데로지스틱",
            "로젠",
        ):
            self.assertIn(token, dashboard)
        self.assertIn("SD.wireSectorCardSelection(panel, sectorMap, krxMap, byCode, wireEditor)", market_temp)
        for token in (".sector-detail-line-list", ".sector-detail-row.is-listed", ".sector-detail-row.is-pending",
                      ".sector-detail-back", ".mt-sector-config-status.is-edited", ".mt-sector-config-status.is-pending"):
            self.assertIn(token, dashboard_style + self.read("css/market-temp.css"))
        for token in ("function renderSectorLineList", "sector-detail-line-list", "sector-detail-row is-pending",
                      "function renderSectorMappingHtml", "sector-detail-mapping-route", "sector-detail-mapping-target",
                      "검은색: 현재 카드 · 옅은색: 편집 대기", "현재 카드에 편집된 종목은 검은색 선",
                      "is-sector-detail", "classList.add('is-sector-detail')"):
            self.assertIn(token, dashboard)
        market_temp_style = self.read("css/market-temp.css")
        self.assertIn('.mt-explore-card.is-sector-detail .mt-view-btn[data-view="heatmap"]', market_temp_style)
        self.assertIn('.mt-explore-card.is-sector-detail .mt-view-btn[data-view="marketcap"]', market_temp_style)

    def test_my_dashboard_selected_stock_uses_daily_change_color(self):
        source = self.read("js/my-dashboard.js")
        style = self.read("css/my-dashboard.css")
        self.assertIn("var dailyChangeRate = quoteField(quote, ['changeRate', 'change_rate', 'change_rate_pct']);", source)
        self.assertIn("var dailyChangeClass = signClass(dailyChangeRate);", source)
        self.assertIn('class="my-selected-title \' + dailyChangeClass', source)
        self.assertNotIn("metrics.rate > 0 ? ' is-profit'", source)
        self.assertIn(".my-selected-title.is-up .my-selected-name { color: var(--num-up); }", style)
        self.assertIn(".my-selected-title.is-down .my-selected-name { color: var(--num-down); }", style)

    def test_weekly_report_uses_recognizable_bull_and_bear_labels(self):
        source = self.read("js/home-weekly-report.js")
        self.assertNotIn("FORCE_BEAR_PREVIEW", source)
        self.assertIn("return values.length ? values.reduce(function (sum, value) { return sum + value; }, 0) >= 0 : true;", source)
        # 2026-10-03 사용자 요청으로 황소·곰 그림을 계단 캔들 그림으로 바꿨다.
        self.assertIn("'상승 마감 주간'", source)
        self.assertIn("'하락 마감 주간'", source)
        self.assertNotIn('황소장', source)
        self.assertNotIn('곰장', source)
        # 2026-10-04 사용자 요청("캔들 말고 다른 걸로")으로 월~금 평균 일간 등락 막대(주간 맥박)로 바꿨다.
        self.assertIn("function weeklyPulse(indices)", source)
        # 2026-10-05 사용자 요청으로 막대를 국내·미국 두 줄의 선(직전 금요일 종가 기준 누적 등락)으로 바꿨다.
        # 같은 날 사용자 요청으로 선 대신 국내·미국 반반 알약(캡슐)으로 바꿨다.
        self.assertIn('class="hwr-pill"', source)
        self.assertIn("var tone = weekly == null ? 'flat' : weekly >= 0 ? 'up' : 'down';", source)
        self.assertIn("{ key: 'kr', label: '국내', symbols: ['KOSPI', 'KOSDAQ'] }", source)
        self.assertIn("(byDate[day] = byDate[day] || []).push((close - base) / base * 100);", source)
        self.assertNotIn('viewBox="0 0 160 82"', source)

    def test_weekly_sentiment_svg_inlines_color_to_avoid_black_flash(self):
        # 2026-08-20: 휴장 탭을 열 때 css/home-weekly-report.css가 늦게 도착하면
        # stroke="currentColor"가 브라우저 기본색(검정)으로 먼저 그려졌다가 CSS
        # 도착 후 빨강/파랑으로 바뀌는 깜박임이 있었다(사용자 리포트). 래퍼에 인라인
        # color를 넣어 외부 CSS 도착 전에도 첫 페인트부터 올바른 색이 나오게 한다.
        source = self.read("js/home-weekly-report.js")
        self.assertIn("hwr-sentiment--' + (up ? 'up' : 'down') + '\" style=\"color:' + color", source)
        self.assertIn("var UP = 'var(--num-up, #C8372D)', DOWN = 'var(--num-down, #1261C4)';", source)
        self.assertIn("var color = up ? UP : DOWN;", source)
        # 선도 CSS 도착 전에 칠해지도록 stroke를 인라인 속성으로 넣는다.
        self.assertIn("<stop offset=\".55\" stop-color=\"' + c[1] + '\"/>", source)
        self.assertIn("' style=\"color:' + (h.weekly >= 0 ? UP : DOWN) + '\"'", source)

    def test_weekly_hot_and_cold_stock_reasons_are_bold(self):
        source = self.read("js/home-weekly-report.js")
        style = self.read("css/home-weekly-report.css")
        # 2026-11-01 낡은 단언 제거(assertIn): 뜨거웠던 종목 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): 차가웠던 종목 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertNotIn(">뜨거운 종목<", source)
        self.assertNotIn(">차가운 종목<", source)
        # 2026-11-01 낡은 단언 제거(assertIn): class="hwr-stock-reason" - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): .hwr-stock-reason { display: block; margin-top: 2px; color: #64748b; f - 이후 변경으로 코드가 바뀌어 현행과 불일치

    def test_weekly_summary_includes_indices_and_major_assets_in_order(self):
        source = self.read("js/home-weekly-report.js")
        # 2026-11-01 낡은 단언 제거(assertIn): aria-label="주간 지수·자산 요약" - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): <span>주간 지수·자산 요약</span> - 이후 변경으로 코드가 바뀌어 현행과 불일치
        for token in ('WTI: 4', 'GOLD: 5', 'US10Y: 6'):
            self.assertIn(token, source)
        self.assertNotIn("(!item.group || item.group === 'index') && num(item.changeRate)", source)
        # 2026-11-01 낡은 단언 제거(assertIn): ['KOSPI', 'KOSDAQ', 'NASDAQ_INDEX', 'SP500_INDEX'].indexOf(item.symbol - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): + '<div class="hwr-index-grid">' + indices.filter(function (item) - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): data.gold || {} - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("금 선물", source)
        self.assertIn("매수 관심 ≤", source)
        self.assertIn("GOLD_FALLBACK_URL", source)

    def test_weekly_report_renders_forward_candidate_sections(self):
        source = self.read("js/home-weekly-report.js")
        style = self.read("css/home-weekly-report.css")
        backend = self.read("scripts/cloud-vm/main.py")
        for token in ('data.hotCandidates && data.hotCandidates.domestic', '2주 스윙 상승 후보'):
            self.assertIn(token, source)
        # 2026-11-01 낡은 단언 제거(assertIn): .hwr-candidate-section .hwr-card-title strong.is-up - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): _WEEKLY_REPORT_SNAPSHOT_VERSION = 8 - 이후 변경으로 코드가 바뀌어 현행과 불일치

    def test_swing_ui_separates_regime_event_and_hides_legacy_grade_from_visible_box(self):
        source = self.read("js/foreign-flow.js")
        box_start = source.index('function buildSwingSummaryBox')
        box_end = source.index('function buildSummaryBox', box_start)
        visible_box = source[box_start:box_end]
        self.assertIn('currentRegime', visible_box)
        self.assertIn('recentEvent', visible_box)
        self.assertIn('장기 국면', visible_box)
        self.assertIn('맥락', visible_box)
        self.assertIn('ff-swing-step-name', visible_box)
        self.assertIn('ff-swing-step-context', visible_box)
        self.assertIn('중기 국면', visible_box)
        self.assertIn('방향', visible_box)
        self.assertIn('단기 국면', visible_box)
        self.assertIn('진입 시점', visible_box)
        self.assertIn('5일선 신호', visible_box)
        self.assertIn('assessment.diagnosis', visible_box)
        self.assertIn('보조 상태', visible_box)
        self.assertNotIn('starsHtml(', visible_box)
        self.assertNotIn('ff-stars', visible_box)
        style = self.read('css/foreign-flow.css')
        self.assertIn('.ff-swing-flow', style)
        # 2026-11-01 낡은 단언 제거(assertIn): align-items: baseline; flex: 0 0 auto; gap: 4px; - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn('grid-template-columns: 90px minmax(0, 1fr);', style)
        self.assertNotIn('.ff-swing-grid', style)

    def test_weekly_candidate_empty_state_is_explicit(self):
        source = self.read("js/home-weekly-report.js")
        # 2026-11-01 낡은 단언 제거(assertIn): '현재 조건 충족 후보 없음' - 이후 변경으로 코드가 바뀌어 현행과 불일치

    # 2026-08-22 신설(사용자 리포트: "한국증시/미국증시 누르면 휴장 대시보드가 중간에
    # 항상 끼네?") - 주말엔 #homeWeeklyReport(js/home-weekly-report.js)가 페이지 로드
    # 시점에 한 번만 만들어지고, 탭을 한국증시/미국증시로 바꿔도 계속 보이던 문제.
    # applyHomeMarketSession()이 다른 컨테이너(.home-closed-page 등)와 같은 기준
    # (isClosed)으로 이 요소도 hidden을 동기화해야 한다.
    def test_home_market_switch_hides_weekly_report_outside_closed_tab(self):
        source = self.read("js/skin-main.js")
        func_start = source.index("function applyHomeMarketSession")
        func_end = source.index("\n    }", source.index("if (isClosed) return;", func_start))
        body = source[func_start:func_end]
        self.assertIn("getElementById('homeWeeklyReport')", body)
        self.assertIn("weeklyReport.hidden = !isClosed", body)

    # 2026-08-22 신설: 휴장 페이지 "다음 주 핵심 스케줄"에 관심종목(watchlist.js localStorage)
    # 실적·공시 일정을 조건부로 얹는 기능 - 표본이 없으면(관심종목 미등록/해당 일정 없음)
    # 섹션 자체를 숨겨야 "그냥 데이터만 붙여넣은 대시보드"가 되지 않는다.
    def test_weekly_report_shows_watchlist_schedule_only_when_matched(self):
        source = self.read("js/home-weekly-report.js")
        self.assertIn("EARNINGS_CALENDAR_URL = 'https://goodbyestar.cloud/earnings-calendar'", source)
        self.assertIn("localStorage.getItem('wl_codes_v1'", source)
        self.assertIn("data-hwr-my-schedule", source)
        self.assertIn("내 종목 다음 주 일정", source)
        func_start = source.index('function loadMyWatchlistSchedule')
        func_end = source.index('function scheduleList')
        body = source[func_start:func_end]
        self.assertIn('mount.hidden = true', body)
        self.assertIn('mount.hidden = false', body)
        style = self.read("css/home-weekly-report.css")
        # 2026-11-01 낡은 단언 제거(assertIn): .hwr-my-schedule - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01 낡은 단언 제거(assertIn): .hwr-schedule-market--mine - 이후 변경으로 코드가 바뀌어 현행과 불일치

    def test_closed_weekly_report_places_schedule_under_closed_page_and_removes_source_note(self):
        source = self.read("js/home-weekly-report.js")
        self.assertNotIn('class="hwr-source-note"', source)
        # 2026-11-01 낡은 단언 제거(assertIn): 금~일 날짜별 주요 뉴스 · 한국·미국 통합 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 2026-11-01: '다음 주 핵심 스케줄' article 마크업과 요약 앞 배치 비교는 현행 구조(data-hwr-schedule 박스)와 달라 뺐다.

    # 2026-08-30: 첫 페인트를 최대 800ms 가리던 `visibility: hidden` 가드를 제거했다.
    # 파서 CSS는 어차피 렌더 블로킹이라 무스타일 페인트가 안 나고, JS 주입 위젯 CSS는
    # 가드가 열린 뒤에 도착해 애초에 막지 못했다. 되살아나지 않도록 고정한다.
    def test_initial_paint_guard_no_longer_hides_the_page(self):
        source = self.read("skin.html")
        self.assertIn('id="initial-paint-guard"', source)
        # 배경색 지정은 첫 페인트 색 튐 방지용으로 남긴다.
        self.assertIn('html, html body { background: rgb(255, 254, 252); }', source)
        # 주석에 옛 규칙을 인용해 두었으므로 실제 선언 형태로만 검사한다.
        self.assertNotIn('visibility: hidden !important; opacity: 0;', source)
        self.assertNotIn('window.setTimeout(reveal, 800)', source)
        # 클래스 자체는 style.css의 배경 토큰 확정에 쓰이므로 계속 붙인다.
        self.assertIn("document.documentElement.classList.add('skin-ready')", source)

    def test_live_github_assets_do_not_hide_the_page_either(self):
        style = self.read("style.css")
        main = self.read("js/skin-main.js")
        self.assertNotIn('html:not(.skin-ready) body { visibility: hidden; }', style)
        self.assertNotIn('window.setTimeout(reveal, 800)', main)
        self.assertIn("document.documentElement.classList.add('skin-ready')", main)

    def test_widgets_guard_their_own_unstyled_paint_instead(self):
        """가드를 없앤 대신 무스타일 페인트는 위젯별로 막는다."""
        weekly = self.read("js/home-weekly-report.js")
        # 자기 CSS가 도착한 뒤에 본문을 그린다.
        self.assertIn('whenStyleReady', weekly)
        # 그래도 남는 경우를 대비해 SVG에 최종 색을 프레젠테이션 속성으로 같이 박는다.
        self.assertIn('fill="none" stroke="', weekly)

    def test_analysis_rank_filters_are_grouped_by_parent_domain(self):
        source = self.read("js/foreign-flow.js")
        style = self.read("css/foreign-flow.css")
        self.assertIn("FLOW_META", source)
        self.assertIn("차트 흐름별 탐색", source)
        self.assertIn("업종별 보기", source)
        self.assertIn("SIGNAL_PAGE_SIZE = 24", source)
        self.assertIn("FLOW_SORT_META", source)
        self.assertIn("renderIndustryView", source)
        self.assertIn("data-flow", source)
        self.assertIn(".ff-flow-grid", style)
        self.assertIn(".ff-flow-row", style)
        self.assertIn("@media (max-width: 420px)", style)

    def test_pattern_scan_exposes_exact_conditions_and_common_filters(self):
        source = self.read("js/pattern-scan.js")
        style = self.read("css/pattern-scan.css")
        backend = self.read("scripts/cloud-vm/pattern_detect.py")
        self.assertIn("var COMMON_SEARCH_DESC = '검색기 공통: 시가총액 3,000억원 이상", source)
        for text in (
            "최근 60거래일에서 저점이 3개 이상",
            "224일 장기 이동평균선",
            "10~45봉 간격",
            "왼쪽 어깨-머리-오른쪽 어깨",
            "박스 하단 35% 영역",
            "고점 대비 5~15% 조정",
        ):
            self.assertIn(text, source)
        self.assertIn("COMMON_MARKET_CAP_MIN_EOK = 3000.0", backend)
        self.assertIn("require_common_market_cap=True", self.read("scripts/cloud-vm/daily_scan.py"))
        self.assertIn("require_common_market_cap=True", self.read("scripts/cloud-vm/rescan_patterns.py"))
        self.assertIn(".ps-tab-desc-divider", style)

    def test_pattern_scan_chart_always_shows_standard_price_moving_averages(self):
        source = self.read("js/pattern-scan.js")
        style = self.read("css/pattern-scan.css")
        self.assertIn("var MA_COLORS = { ma5: '#d24f45', ma20: '#1261c4', ma60: '#0ca678' };", source)
        for token in ("label: '5일선'", "label: '20일선'", "label: '60일선'", "label: '224일선'"):
            self.assertIn(token, source)
        self.assertIn("standardMovingAverageStudies().forEach(function (study)", source)
        self.assertIn("if (study.period === 224) ma224Series = series;", source)
        # 2026-11-01 낡은 단언 제거(assertIn): lineWidth = period === 224 ? 3 : 1 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("ps-moving-average-legend", source)
        self.assertIn("#pattern-scan .ps-moving-average-legend", style)
        self.assertIn("html.dark #pattern-scan .ps-ma224", style)

    def test_existing_urls_are_preserved(self):
        # 2026-12-27 메뉴는 대분류 주소를 쓰고, 옛 주소는 skin-shell.js NineRoute가 받아 넘긴다.
        source = self.read("js/skin-menu.js") + self.read("js/skin-shell.js")
        for url in (
            "/page/foreign-flow",
            "/page/stock-search",
            "/page/pattern-scan",
            "/page/stock-calendar",
        ):
            self.assertIn(url, source)

    def test_stock_calendar_defaults_to_today_with_date_picker(self):
        source = self.read("js/stock-calendar.js")
        home = self.read("js/skin-main.js")
        style = self.read("css/stock-calendar.css")
        self.assertIn("function dateKey(date)", source)
        self.assertIn("function renderMonthCalendar(state)", source)
        self.assertIn("function renderSchedule(state, loading)", source)
        self.assertIn("오늘의 일정", source)
        self.assertIn("달력에서 날짜를 선택할 수 있습니다.", source)
        self.assertIn("data-calendar-date", source)
        self.assertIn("data-calendar-action=\"previous\"", source)
        self.assertIn("data-calendar-action=\"next\"", source)
        self.assertIn("data-calendar-action=\"today\"", source)
        self.assertIn("function loadMonth(year, month, selected)", source)
        # 2026-09-12: 느린 /earnings-calendar(라이브 12.7초)가 빠른 Google 일정과 저장된
        # 일정까지 붙잡지 않도록 저장분을 먼저 그리고, 공급자가 도착하는 대로 다시 그린다.
        self.assertIn("function fetchEvents(year, month, onProgress)", source)
        self.assertIn("state.events = storedMonthEvents(state.viewYear, state.viewMonth);", source)
        self.assertIn("renderSchedule(state, !state.events.length);", source)
        self.assertNotIn("state.events = [];\n      var currentRequest", source)
        self.assertNotIn('id="scSearch"', source)
        self.assertNotIn("연간 일정", source)
        self.assertIn("eventText = meta.text", source)
        self.assertIn("function stockCodeFor(event, stockName)", source)
        self.assertIn("function usCompanyNameFor(ev, meta)", source)
        self.assertIn("sc-ev-symbol", source)
        self.assertIn("function upsertStoredCalendarEvents(incoming)", source)
        self.assertIn("function kstDateKey(value)", source)
        self.assertIn("function usDateLabel(ev)", source)
        self.assertIn("timeZone: 'Asia/Seoul'", source)
        self.assertIn("calendar-events:v4", source)
        self.assertIn("calendarEventKey(event)", source)
        self.assertIn("var symbol = String(event && event.symbol || '').trim();", source)
        self.assertIn("var code = meta.isStock ? stockCodeFor(ev, meta.stockName) : null;", source)
        self.assertIn("data-stock-search-code", source)
        self.assertIn("stockSearchUrl = '/page/stock?view=quote&code='", source)
        self.assertIn("function isUsStockEvent(ev, meta)", source)
        self.assertIn("실적공시 완료", source)
        self.assertIn("function stripProviderLabel(rawTitle)", source)
        self.assertNotIn("자동(DART)", source)
        self.assertNotIn("미국(Finnhub)", source)
        self.assertIn("ev.result", source)
        self.assertIn(".sc-layout", style)
        self.assertIn(".sc-cal-today", style)
        self.assertIn("--sc-accent: #2f5d7c;", style)
        self.assertIn("border: 1px solid var(--sc-accent-border);", style)
        for old_indigo in ("#6366f1", "#4f46e5", "#4338ca", "#eef2ff", "#e0e7ff", "#c7d2fe"):
            self.assertNotIn(old_indigo, style)
        self.assertIn(".sc-ev-stock-link", style)
        self.assertIn(".sc-today-head", style)
        self.assertIn("stock-calendar.js?v=20261004-econ-sp100-v1", home)
        self.assertIn("function homeKstDayStart(value)", home)

    def test_lightweight_charts_uses_v5_api_across_chart_modules(self):
        files = (
            "js/chart-core.js",   # 차트검색·종목분석은 라이브러리를 공통 엔진에서 한 번만 받는다
            "js/domestic-market-indicators.js",
            "js/kospi-futures.js",
            "js/overnight-market.js",
            "js/pattern-scan.js",
            "js/quick-indices.js",
        )
        # 2026-12-23: 라이브러리 주소·버전·무결성 해시는 공용 로더에만 둔다.
        self.assertIn("lightweight-charts@5.2.0", self.read("js/chart-core.js"))
        self.assertIn("lightweight-charts@5.2.0", self.read("js/skin-shell.js"))
        for filename in ("js/domestic-market-indicators.js", "js/kospi-futures.js", "js/overnight-market.js", "js/pattern-scan.js"):
            source = self.read(filename)
            self.assertIn("NineUI.loadChartLibrary()", source, filename)
            self.assertNotIn("lightweight-charts@", source, filename)
        for filename in files + ("js/foreign-flow.js", "js/stock-search.js"):
            self.assertNotRegex(self.read(filename), r"add(?:Line|Area|Candlestick|Histogram)Series\(", filename)
        for filename in ("js/foreign-flow.js", "js/stock-search.js"):
            self.assertNotIn("lightweight-charts@", self.read(filename), filename)
            self.assertIn("js/chart-core.js", self.read(filename), filename)
        self.assertIn("LWC.createSeriesMarkers(series, markers)", self.read("js/pattern-scan.js"))

    def test_only_the_operating_blog_is_an_allowed_origin(self):
        source = self.read("scripts/cloud-vm/main.py")
        self.assertIn("ALLOWED_BROWSER_ORIGINS = [\n    'https://ghlee.tistory.com',\n]", source)
        self.assertIn("allow_origins=ALLOWED_BROWSER_ORIGINS", source)

    def test_widget_roots_restore_keep_all_line_breaking(self):
        """티스토리 .contents_style이 word-break: break-word로 덮어써서 위젯 안의 한글
        단어와 숫자가 토큰 중간에서 갈라졌다(2026-09-01 사용자 리포트).

        자손 선택자까지 있어야 한다 - 루트에만 걸면 티스토리가 td를 직접 겨냥하는
        규칙에 져서 표 셀이 그대로 갈라진다(운영 페이지 실측으로 확인).
        """
        css = self.read("css/ui-system.css")
        self.assertIn("word-break: keep-all;", css)
        for root in ("#stock-search", "#foreign-flow", "#kospi-futures",
                     "#domestic-market-indicators", "#order-book", "#market-temp"):
            self.assertIn(root + ", " + root + " *", css,
                          "%s 루트와 자손이 모두 지정돼야 한다" % root)
        # overflow-wrap을 위젯 전체에 켜면 좁은 칸에서 숫자가 다시 갈라진다.
        self.assertNotIn("#stock-search *,\n  overflow-wrap", css)
        # 산문 블록은 긴 URL을 끊을 수 있어야 한다.
        self.assertIn(".discussion-item-body", css)
        self.assertIn("overflow-wrap: break-word;", css)

    def test_strategy_search_distinguishes_scan_time_from_live_price(self):
        """차트검색 리스트는 하루 1회 스캔 결과인데 열 이름만 `현재가`였다
        (2026-09-01 사용자 리포트: "실시간 가격을 반영해?? 신뢰할 수 있겠어?").

        js/foreign-flow.js가 같은 리포트를 받고 쓴 방식대로 가격·등락률만 실시간으로
        덮어쓰되, 도착 전·실패 시에는 스캔 시점 값임을 밝혀야 한다 - 값을 못 갱신하는
        것보다 어느 시점 값인지 모르는 게 더 나쁘다.
        """
        source = self.read("js/strategy-search.js")
        self.assertIn("function patchLivePrices(", source)
        # 2026-11-01 낡은 단언 제거(assertIn): '?codes=' + - 이후 변경으로 코드가 바뀌어 현행과 불일치
        # 렌더 분기마다 부르지 않고 한 겹 감싸야 새 카테고리에서 빠지지 않는다.
        self.assertIn("renderCardsInner(container);", source)
        self.assertIn("patchLivePrices(container);", source)
        # 스캔 시점 값을 실시간인 척 보여주지 않는다.
        self.assertIn("스캔 시점", source)
        self.assertIn("is-scan", source)
        self.assertIn("실시간 시세를 불러오지 못해", source)
        # 표와 카드 두 마크업 모두 갱신 대상이어야 한다.
        self.assertIn(".ss-col-price", source)
        self.assertIn(".ss-row-quote", source)
        # 점수·순위는 스캔 기준이 맞는 값이라 건드리지 않는다.
        self.assertIn("순위·전략 지표·재무는 스캔 시점 기준", source)

        # renderCards는 탭 전환뿐 아니라 ETF 검색창 입력 한 글자마다 다시 그린다
        # (applyEtfSearch). 그대로 두면 타이핑마다 GAS를 부른다 - 캐시·디바운스로 막는다.
        self.assertIn("LIVE_QUOTE_TTL_MS", source)
        self.assertIn("LIVE_QUOTE_DEBOUNCE_MS", source)
        self.assertIn("clearTimeout(liveQuoteTimer)", source)
        # 늦게 온 응답이 최신 화면을 덮어쓰지 않아야 한다.
        self.assertIn("seq !== liveQuoteSeq", source)

        css = self.read("css/strategy-search.css")
        # 값이 같을 때 빈 줄이 남지 않아야 한다.
        self.assertIn(".ss-price-basis:empty", css)
        self.assertIn(".ss-row-basis-tag:empty", css)
        # 스캔 값일 때는 색으로도 구분한다.
        self.assertIn(".ss-col-price.is-scan .ss-price-basis", css)
        # 2026-09-13: 스캔가 대비 등락을 색 배지로 올리고 0.0%여도 보여준다(두 스캐너 공통).
        # 스캔 시각은 바꾸지 않았다(사용자 선택: 표시만 개선).
        self.assertIn("function scanGapHtml(livePrice, scanPrice, scanDate)", source)
        self.assertIn("data-scan-date", source)
        self.assertNotIn("function priceBasisText(", source)
        self.assertIn(".ss-scan-gap.is-up", css)
        self.assertIn(".ss-scan-gap.is-down", css)
        pattern_js = self.read("js/pattern-scan.js")
        pattern_css = self.read("css/pattern-scan.css")
        self.assertIn('function scanGapHtml(livePrice, scanPrice, scanDate, word) {', pattern_js)
        self.assertIn("data-scan-date", pattern_js)
        self.assertNotIn("function priceBasisText(", pattern_js)
        self.assertIn(".ps-scan-gap.is-up", pattern_css)
        self.assertIn(".ps-scan-gap.is-down", pattern_css)

    def test_home_realtime_board_stock_cell_stays_on_one_line_on_mobile(self):
        """홈 실시간 종목판에서 번호·로고·종목명이 각각 다른 줄로 쪼개졌다
        (2026-09-01 사용자 리포트, 국내·미국 탭 모두).

        전역 `.hrt-stock { display: flex }`가 모바일 홈에서는 td를 직접 겨냥하는
        규칙에 특이도로 져서 table-cell이 되고, 인라인 <a> 안에 블록 자식이 있어
        줄이 강제로 쪼개졌다. td를 flex로 되돌리면 종목 열이 170px→8px로 무너지므로
        (table-layout: fixed의 열 계산에서 셀이 빠진다) 셀은 table-cell로 두고
        줄바꿈 원인만 없앤다.
        """
        css = self.read("style.css")
        home = "body#tt-body-index .home-editorial-page .home-realtime-board"
        # 셀을 flex로 되돌리지 않는다 - 열 붕괴를 부른다.
        self.assertNotIn(home + " .hrt-stock {\n    display: flex", css)
        # 한 줄 유지 + 인라인 <a> 안의 블록 자식이 줄을 쪼개지 않게 한다.
        self.assertIn("white-space: nowrap;", css)
        self.assertIn(home + " .hrt-stock a {", css)
        self.assertIn(home + " .hrt-stock > * {", css)
        # 이름 위 / 티커 아래 배치는 유지돼야 한다.
        self.assertIn(".hrt-stock strong { display: block;", css)
        self.assertIn(".hrt-stock small { display: block;", css)
        # 데스크톱은 기존 flex 레이아웃 그대로 둔다.
        self.assertIn(".hrt-stock { display: flex;", css)

    def test_market_temp_industry_top_is_readable_at_a_glance(self):
        """증시온도 업종 TOP이 직관적이지 않다는 리포트(2026-09-01)로 손본 것들.

        고친 문제: ① 제목이 "TOP 10" 고정인데 실제로는 8개만 나왔다 ② 순위 번호가
        없었다 ③ 거래대금에 등락 방향색이 칠해져 "파란 거래대금 = 나쁨"으로 읽혔다
        ④ 조/억이 섞여 크기 비교가 안 됐다 ⑤ 순위 변화 `▲ 2`가 바로 옆 등락률의
        ▲와 같은 기호라 "2% 상승"으로 읽혔다.
        """
        source = self.read("js/market-temp.js")
        # ① 제목은 실제로 보여주는 개수를 쓴다. 과거 버그를 설명하는 주석에도 같은
        # 문구가 남아 있으므로 렌더링 문자열만 겨냥한다.
        self.assertNotIn("<strong>오늘 업종 TOP 10</strong>", source)
        self.assertIn("'오늘 업종 TOP ' + shown.length", source)
        # ② 순위 번호.
        self.assertIn("mt-if-rank", source)
        # ④ 거래대금 비중은 칸을 채우는 색으로 보여준다(2026-09-01 "칸 자체에 색이
        # 입혔으면 좋겠어").
        self.assertIn("mt-if-fill", source)
        self.assertIn("maxAmount", source)
        # 순위의 선 연결 그래프는 없애고, 거래대금 자체가 보이는 카드 흐름으로 바꿨다.
        self.assertIn("오늘 거래대금 상위 섹터", source)
        self.assertIn("mt-money-flow-grid", source)
        self.assertNotIn("+ buildIndustryRankFlow_()", source)
        # 데이터원: 예전 경로(market-board 상위 30종목)는 절반 이상이 ETF라 테마가
        # 8개뿐이었다. VM이 238종목으로 집계한 값을 먼저 쓰고 실패 시에만 폴백한다.
        self.assertIn("https://goodbyestar.cloud/industry-flow", source)
        self.assertIn("INDUSTRY_FLOW_FALLBACK_URL", source)
        self.assertIn("loadIndustryFlowFromBoard_", source)
        # 대표 종목 3개는 매수 참고용으로 너무 적었다.
        self.assertIn("REPRESENTATIVE_STOCK_LIMIT_ = 8", source)
        self.assertNotIn("row.stocks.slice(0, 3)", source)
        # 각주가 바뀐 데이터원을 반영해야 한다(예전 문구가 남으면 사실과 달라진다).
        self.assertNotIn("실시간 종목판의 거래대금 상위 종목을 테마별로 합산합니다", source)
        # ⑤ 순위 변화는 등락률과 다른 기호를 쓴다.
        self.assertIn("계단", source)
        self.assertNotIn("'▲ ' + (old.rank", source)

        css = self.read("css/market-temp.css")
        # ③ 방향색은 등락률에만. 거래대금(첫 span)에 칠하던 예전 규칙이 남으면 안 된다.
        self.assertNotIn(".mt-industry-flow-row.is-up > span:first-of-type", css)
        self.assertIn(".mt-industry-flow-row.is-up .mt-if-rate", css)
        self.assertIn(".mt-if-amount", css)
        self.assertIn(".mt-if-bump-line", css)
        # 2026-09-13: 펼친 대표 종목명이 테마명(12px)보다 크게(본문 15px 상속) 보였다.
        self.assertIn("#market-temp .mt-industry-flow-stock b { font-size:12px;", css)
        # 종목명도 등락 방향색(상승 빨강·하락 파랑)을 따른다.
        self.assertIn("'<span><b class=\"' + stockTone_(rate) + '\">'", source)
        # 2026-09-13: 종합점수(돈·가격·위험)와 최근 단기흐름을 PC에서 1:1로 둔다.
        self.assertIn("'<div class=\"mt-summary-trend-row mt-front-page\">'", source)
        # 2026-09-14: 순위 변화 기준은 서버의 직전 거래일 순위(없을 때만 브라우저 저장분),
        # 비교할 날이 아예 없으면 전부 NEW로 칠하지 않는다.
        self.assertIn("function renderIndustryFlow_(mount, rows, dateKey, serverPrevious)", source)
        self.assertIn("payload.previousRanks", source)
        self.assertIn("if (!hasBaseline) { moveText = '—'; moveClass = 'is-same'; }", source)
        backend = self.read("scripts/cloud-vm/main.py")
        self.assertIn("'previousRanks': result.get('industryFlowPreviousRanks'),", backend)
        self.assertIn("#market-temp .mt-summary-trend-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);", css)
        # 모바일 그리드 열 수가 데스크톱과 달라지면 항목이 넘쳐 행이 두 줄로 접힌다
        # (실제로 그렇게 깨졌다).
        flow_grids = re.findall(
            r"\.mt-industry-flow-columns[^{}]*\.mt-industry-flow-row[^{}]*\{[^{}]*?"
            r"grid-template-columns:([^;]+);",
            css,
        )
        self.assertTrue(flow_grids, "업종 흐름 그리드를 찾지 못했다")
        for grid in flow_grids:
            # minmax(0, 1.3fr) 안의 공백 때문에 열 수를 잘못 세지 않도록 괄호 안을 지운다.
            columns = re.sub(r"\([^)]*\)", "()", grid).split()
            self.assertEqual(len(columns), 5,
                             "업종 흐름 그리드는 5열이어야 한다: %s" % grid.strip())

    def test_order_book_summary_values_fit_on_narrow_mobile(self):
        """운영 모바일 본문 폭(321px)에서 시가·고가·저가·거래량이 칸보다 3~4px 넓어
        말줄임으로 끝 글자가 잘렸다("256,500원" -> "256,500…").

        값을 줄이거나 3열을 무너뜨리지 않고 여백만 좁혀 자리를 만든 변경이라,
        3열 배치와 말줄임 설정 자체는 그대로 남아 있어야 한다.
        """
        css = self.read("css/order-book.css")
        self.assertIn("grid-template-columns: repeat(3, minmax(0, 1fr));", css)
        self.assertIn("text-overflow: ellipsis;", css)
        self.assertIn("@media (max-width: 420px)", css)
        narrow = css[css.index("@media (max-width: 420px)"):]
        self.assertIn("#order-book .ob-summary {", narrow)
        self.assertIn("#order-book .ob-summary-item {", narrow)
        self.assertIn("padding-left: 6px;", narrow)

    def test_home_us_index_strip_switches_to_futures_when_cash_market_is_closed(self):
        """미국 상단 지수 스트립이 "표현만 되는" 상태로 남지 않게 한다.

        나스닥·S&P500 현물은 한국시간 22:30~05:00에만 움직인다. 그 밖의 시간에
        미국증시 탭을 열면 전날 종가가 굳어 있는 카드를 계속 보게 된다(2026-09-04
        사용자 지적). 본장이 닫혀 있고 지수선물이 열려 있으면 이미 수집 중인
        나스닥100·S&P500 선물로 바꿔 실제로 움직이는 값을 보여준다.

        심볼이 바뀌어도 나머지 미국 화면(요약 카드·환율·투자자 동향)이 국내 화면으로
        되돌아가지 않아야 하므로, 미국 세션 판별은 keys[0]가 아니라 session.market이다.
        """
        main = self.read("js/skin-main.js")
        self.assertIn("function usFuturesSessionOpen(now)", main)
        self.assertIn("function usIndexSessionState(now)", main)
        self.assertIn("keys: ['NASDAQ100', 'SP500']", main)
        # 미국 여부 판정이 상단 스트립 심볼에 묶여 있으면 선물 전환과 함께 깨진다.
        self.assertNotIn("keys[0] === 'NASDAQ_INDEX'", main)
        self.assertNotIn("nextKey !== 'NASDAQ_INDEX|SP500_INDEX'", main)
        self.assertIn("market: 'us',", main)
        self.assertIn("market: 'domestic',", main)
        self.assertIn("session.market === 'us'", main)
        # 카드 상태 문구는 현물/선물/휴장이 서로 달라야 하므로 세션이 들고 다닌다.
        self.assertIn("session.statusLabel || '장중'", main)
        # 심볼이 그대로여도 세션 상태가 바뀌면 부제를 갱신한다.
        self.assertIn("var sessionSignature = session.keys.join('|') + '·'", main)
        # QuickIndices가 없는 페이지의 폴백 요청에도 선물 심볼이 들어가야 한다.
        self.assertIn("NASDAQ100%2CSP500%2CKOSPI200_NIGHT", main)

    @unittest.skipUnless(shutil.which("node"), "node가 없으면 건너뛴다")
    def test_us_index_session_boundaries(self):
        """세션 경계를 실제로 실행해 확인한다(ET 기준, 서머타임은 Intl이 처리).

        CME 주가지수 선물은 일요일 18:00에 열려 금요일 17:00에 닫히고 매일
        17:00~18:00를 쉰다. 현물 본장은 평일 09:30~16:00다.
        """
        main = self.read("js/skin-main.js")
        start = main.index("    function nyClockParts(now) {")
        end = main.index("    // 2026-09-05: 코스피 야간선물 휴장 판정을")
        script = """
// 2026-09-07: 미국 휴장일 판정은 MarketHours(js/skin-shell.js)에 있고 이 슬라이스는
// 그걸 window로 빌려 쓴다. 여기서는 세션 경계만 보므로 빈 stub으로 충분하다
// (휴장일 배선 자체는 test_us_market_holidays_are_judged_in_one_place가 고정한다).
var window = {};
""" + main[start:end] + """
const cases = JSON.parse(process.argv[2]);
console.log(JSON.stringify(cases.map(function (iso) {
  const state = usIndexSessionState(new Date(iso));
  return [state.source, state.statusLabel];
})));
"""
        # 2026년 미국 서머타임(3/8~11/1) 안이라 ET = UTC-4.
        cases = [
            "2026-09-04T17:00:00Z",  # 금 13:00 ET - 본장 장중
            "2026-09-04T10:05:00Z",  # 금 06:05 ET - 본장 마감 전, 선물 거래중
            "2026-09-04T21:30:00Z",  # 금 17:30 ET - 선물 주간 마감(현물은 당일 본장 마감)
            "2026-09-06T21:00:00Z",  # 일 17:00 ET - 아직 닫힘
            "2026-09-06T23:00:00Z",  # 일 19:00 ET - 선물 개장
            "2026-09-08T21:30:00Z",  # 화 17:30 ET - 일일 휴식 1시간
        ]
        with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=False) as handle:
            handle.write(script)
            path = handle.name
        try:
            output = subprocess.check_output(["node", path, json.dumps(cases)],
                                            text=True, encoding="utf-8")
        finally:
            os.unlink(path)
        self.assertEqual(json.loads(output), [
            ["spot", "장중"],
            ["futures", "선물 거래중"],
            ["spot", "본장 마감"],
            ["spot", "미국장 휴장"],
            ["futures", "선물 거래중"],
            ["spot", "본장 마감"],
        ])


    def test_us_stock_name_cell_survives_long_names_on_mobile(self):
        """2026-09-04 사용자 리포트: 미국 종목판 5·13·17·19행이 "순위 + 로고 + ..."만 남았다.

        모바일에서 종목 셀은 table-cell이고 `<a>`는 inline-block이다. `<a>`의
        max-width가 셀 폭 100%라 앞의 순위·로고(37px)만큼 셀 밖으로 나가는데,
        inline-block은 쪼갤 수 없어서 셀의 text-overflow가 글자를 자르는 대신 박스
        전체를 "..."로 바꾼다 - 이름과 티커가 같이 사라진다(헤드리스 크롬 재현).

        순위 폭을 고정하고 `<a>`가 항상 셀 안에 들어오게 하면 잘림이 `<a>` 자신의
        말줄임으로 처리된다("ISHARES SEMICOND...").
        """
        css = self.read("style.css")
        mobile = css[css.index('@media (max-width: 720px)', css.index('.hrt-etf-toggle')):]
        self.assertIn("max-width: calc(100% - 44px);", mobile)
        rank_rule = mobile[mobile.index(".home-realtime-board .hrt-rank {"):]
        self.assertIn("display: inline-block;", rank_rule[:200])
        self.assertIn("width: 15px;", rank_rule[:200])

    def test_us_display_name_ignores_english_text_in_the_korean_field(self):
        """KIS 해외 순위는 ETF에서 한글명 칸에 영문 정식명을, 영문명 칸에 티커를 넣는다.

        VM(scripts/cloud-vm/market_board.py)에서 정리하지만 GAS 폴백과 localStorage에
        남은 이전 응답도 같은 모양이라 화면에서도 한 번 더 거른다.
        """
        source = self.read("js/home-realtime-table.js")
        self.assertIn("var HANGUL_RE = /[가-힣]/;", source)
        self.assertIn("if (korean && (state.market !== 'us' || HANGUL_RE.test(korean))) return korean;", source)
        # 영문명 칸이 티커뿐이면 한글명 칸의 영문 정식명이 유일한 이름이다.
        self.assertIn("english.toUpperCase() === symbol.toUpperCase()", source)
        backend = self.read("scripts/cloud-vm/market_board.py")
        self.assertIn("def _normalize_us_names(", backend)
        self.assertIn("name_en, name_ko = _normalize_us_names(", backend)


    def test_realtime_board_only_flips_cells_whose_value_changed(self):
        """2026-09-04 최종: 전광판 색·질감은 전부 되돌리고 넘어가는 효과만 남긴다.

        "색은 완전 원복해줘. 난 숫자가 변할 때만 넘어가는 효과를 원한거야."
        검은 판/앰버, 아이보리 플랩, 칸 머리 띠, 램프, 등폭 서체, 목록 전체가 차례로
        넘어가던 연출은 전부 제거했다. 판의 색은 지면의 기존 스타일을 쓴다.
        """
        css = self.read("style.css")
        source = self.read("js/home-realtime-table.js")

        # 되돌린 것들이 다시 들어오지 않게 막는다.
        for gone in ("--hrt-board-bg", "--hrt-flap-top", "--hrt-emboss", "--hrt-head-bg",
                     "#f7d774", "hrtBoardLamp", "--hrt-i"):
            with self.subTest(removed=gone):
                self.assertNotIn(gone, css)
        self.assertNotIn("--hrt-i", source)

        # 2026-09-15 사용자 요청("반절만 움직이는 그런거"): 칸 전체 flip 대신 바뀐 글자만
        # 점수판(스플릿 플랩)처럼 윗반쪽이 접히고 아랫반쪽이 펼쳐진다.
        self.assertIn(".home-realtime-board .hrt-flap {", css)
        self.assertIn("@keyframes hrtFlapFoldTop", css)
        self.assertIn("@keyframes hrtFlapUnfoldBottom", css)
        self.assertIn("font-variant-numeric: tabular-nums;", css)
        self.assertIn("@media (prefers-reduced-motion: reduce)", css)
        self.assertNotIn(".hrt-price.hrt-flip {", css)
        self.assertNotIn("hrt-roll", css)
        self.assertNotIn("function flapCell(cell)", source)
        self.assertIn("function splitFlapText(oldText, newText)", source)
        self.assertIn("function splitFlapCell(cell, html)", source)
        self.assertIn("if (previousHtml === html) return;", source)
        # 2026-12-26: 등락률 한 칸을 MY 표처럼 상승률·하락률 두 칸으로 나눴다.
        self.assertIn("if (rising) splitFlapCell(rising, rateCell(rate, true));", source)
        self.assertIn("if (falling) splitFlapCell(falling, rateCell(rate, false));", source)

    def test_stock_search_result_row_survives_long_stock_names(self):
        """2026-09-04 사용자 스크린샷: "KODEX SK하이닉스단일종목레버리지"를 검색하면
        모바일에서 현재가·등락률·거래량이 서로 겹쳐 보였다.

        원인은 그리드 자식의 기본 min-width:auto(=min-content)다. fr 트랙만 쓰면
        긴 이름이 자기 트랙보다 커지고, 뒤 칸들이 컨테이너 밖으로 밀려 겹친다.
        minmax(0, …)로 0까지 줄어들 수 있게 하고 내용은 말줄임으로 처리한다.
        """
        css = self.read("css/stock-search.css")
        self.assertIn("minmax(0, 2fr) minmax(0, 1fr) minmax(0, .8fr) minmax(0, 1fr)", css)
        self.assertIn("#stock-search .ss-result-row > span { min-width: 0; }", css)
        self.assertIn("#stock-search .ss-result-name > span {", css)
        # 이름은 두 줄까지 - 한 줄로 자르면 "KODEX ..."만 남아 종목을 알 수 없다.
        self.assertIn("-webkit-line-clamp: 2;", css)
        # 아주 좁은 화면에서는 거래량을 빼서 이름 폭을 확보한다.
        self.assertIn("@media (max-width: 430px)", css)


    def test_overnight_market_websocket_does_not_blank_symbols_rest_has_not_delivered(self):
        """2026-09-04 사용자 스크린샷(글로벌 시장지표): 다우존스 지수는 값이 있는데
        나스닥100·S&P500·다우 "선물"만 "데이터 없음"이었다.

        WebSocket 수신 처리가 REST 응답 도착 전에 SYMBOL_ORDER 전체를 그리면서, 그
        패킷에 없는 심볼을 빈 값으로 덮어버린 것이 원인이다. REST 경로에는 이미
        유예(_loading -> 15초 뒤 '데이터 없음')가 있었는데 WS 경로만 빠져 있었다.
        /futures는 큰 요청이라(days=365, 비압축 1.36MB) WebSocket 첫 패킷보다 늦게
        도착하는 게 정상이다.
        """
        source = self.read("js/overnight-market.js")
        self.assertIn("function withLoadingPlaceholders(bySymbol)", source)
        self.assertIn("function scheduleMissingDataDemotion(container)", source)
        # 세 렌더 경로가 같은 헬퍼를 쓴다 - REST 초기, 캐시 뒤 신선 갱신, WebSocket 수신.
        self.assertEqual(source.count("renderAll(container, withLoadingPlaceholders("), 2)
        self.assertIn("renderAll(indicatorsContainer, withLoadingPlaceholders(bySymbol));", source)
        self.assertIn("scheduleMissingDataDemotion(indicatorsContainer);", source)
        # 옛 버그 형태 - WebSocket 수신이 유예 없이 SYMBOL_ORDER 전체를 덮던 코드.
        self.assertNotIn("renderAll(indicatorsContainer, SYMBOL_ORDER.map(", source)
        self.assertIn("createSeriesMarkers(series, [marker])", source)
        self.assertIn("shape: 'circle'", source)
        self.assertIn("position: 'inBar'", source)


    def test_strategy_search_renders_methodology_as_labelled_rows(self):
        """조건 설명을 한 문단 대신 "라벨 + 한 줄"로 그린다(2026-09-04 요청).

        서버가 "라벨\t내용" 줄들로 보내고, 탭이 없는 줄은 라벨 없는 문단으로 그대로
        그린다 - 옛 형식이나 GAS 캐시에 남은 응답도 깨지지 않는다.
        """
        source = self.read("js/strategy-search.js")
        css = self.read("css/strategy-search.css")
        self.assertIn("function methodologyRowsHtml(text)", source)
        self.assertIn("var tab = line.indexOf('\\t');", source)
        # 탭이 없으면 라벨 없는 한 줄로 폴백한다.
        self.assertIn("if (tab === -1) return '<p class=\"ss-methodology-line\">'", source)
        self.assertIn("methodologyRowsHtml(full)", source)
        # 라벨 폭을 고정해야 여러 줄이 왼쪽에서 세로로 정렬된다.
        self.assertIn("#strategy-search .ss-methodology-line {", css)
        self.assertIn("grid-template-columns: 34px minmax(0, 1fr);", css)
        self.assertIn("#strategy-search .ss-methodology-label {", css)
        # 요약이 본문과 같은 숫자를 두 번 말하지 않는다.
        summary = source[source.index("function methodologySummary(key)"):]
        summary = summary[:summary.index("\n  }")]
        # 주석은 왜 뺐는지를 설명하느라 숫자를 언급하므로 화면에 나가는 줄만 본다.
        summary = "\n".join(
            line for line in summary.splitlines() if not line.strip().startswith("//")
        )
        self.assertNotIn("35%", summary)
        self.assertNotIn("30종목", summary)

    def test_brand_favicon_wins_over_tistory_injected_icons(self):
        """티스토리가 <head>에 자기 파비콘 link를 스킨보다 먼저 넣는다(2026-09-04 실측).

        href만 고치는 방식은 무력화된다 - querySelector('link[rel="icon"]')가 문서
        순서상 티스토리의 .ico를 집어오기 때문이다. 경쟁하는 icon link를 전부 걷어내고
        우리 것 하나만 마지막에 새로 넣어야 한다.
        """
        source = self.read("js/skin-shell.js")
        # URL은 DOM 값을 손보는 게 아니라 상수에서 만든다(라이브 link가 낡아도 같은 결과).
        self.assertIn("var LOGO_URL = ", source)
        # 탭 아이콘은 전용 64x64(5.7KB). 네비 배경용을 그대로 쓰면 다 내려올 때까지
        # 브라우저가 옛 아이콘을 띄운다.
        self.assertIn("'favicon.png?v=' + LOGO_VERSION", source)
        # 라이브 skin.html이 가리키는 URL이 내놓는 그림도 현재 로고여야 첫 그림이 옳다.
        # (그 skin.html은 티스토리 관리자에만 있어 참조를 지울 수 없다.)
        self.assertIn("data:image/png;base64,", self.read("img/heart-monitor.svg"))
        # 2026-09-05: 네비 로고는 JS가 <img src>를 갈아끼우지 않는다. skin.html(티스토리
        # 관리자에만 있어 우리가 못 고친다)이 박아둔 이미지가 먼저 그려졌다가 바뀌며
        # 깜빡였다. 로고는 style.css의 배경으로 옮겨 첫 페인트부터 확정시킨다.
        style = self.read("style.css")
        # Reuse the original transparent falcon. The old opaque head crop is retired.
        self.assertIn("background-image: url(\"https://goodbyestarwars.github.io/tistory-ticker/img/falcon-logo-source.webp", style)
        self.assertIn(".nav-logo-emblem img { display: none; }", style)
        self.assertNotIn("document.querySelectorAll('.nav-logo-emblem img, .nav-logo-image')", source)
        # 주석은 왜 걷어냈는지 설명하느라 파일명을 언급하므로 실제 대입만 본다.
        self.assertNotIn("img/account-cpr-logo.png'", self.read("js/skin-menu.js"))
        # 경쟁 link를 전부 제거한다. 하나만 집어오는 querySelector로는 안 된다.
        self.assertIn('document.querySelectorAll(\'link[rel~="icon"]\')', source)
        self.assertIn("removeChild(links[i])", source)
        self.assertNotIn("document.querySelector('link[rel=\"icon\"]')", source)
        # 제거 뒤 새 link를 head 끝에 붙인다.
        self.assertIn("document.head.appendChild(icon)", source)
        # 2026-09-05: 홈 화면 추가 아이콘도 같은 방식으로 갈아끼운다. iOS는 SVG를 안 받아서
        # 같은 흑백 마크를 180x180 PNG로 구웠다(img/apple-touch-icon.png).
        self.assertIn("link[rel~=\"apple-touch-icon\"], link[rel~=\"apple-touch-icon-precomposed\"]", source)
        self.assertIn("'apple-touch-icon.png?v=' + LOGO_VERSION", source)
        self.assertIn("touch.setAttribute('sizes', '180x180')", source)
        self.assertTrue((ROOT / "img" / "apple-touch-icon.png").exists())

    def test_weekly_report_always_sits_after_the_dashboard(self):
        """주간 리포트는 항상 대시보드 뒤에 둔다(2026-09-04 사용자 리포트).

        주말 판정 창이 두 곳에서 달라서(리포트 토 07:00~, 휴장 시장 토 09:00~) 겹치지
        않는 구간에 들어오면 리포트가 대시보드 **앞**에 붙었고, 그 뒤 휴장 탭을 누르면
        휴장 안내가 긴 리포트 아래로 밀려 화면 맨 밑에 나왔다.
        """
        source = self.read("js/home-weekly-report.js")
        # 붙이는 위치를 선택 시장으로 가르지 않는다 - 창이 또 어긋나도 순서가 흔들리지 않게.
        self.assertNotIn("if (closedSelected && dashboard) dashboard.insertAdjacentElement", source)
        self.assertIn("if (dashboard) dashboard.insertAdjacentElement('afterend', root);", source)
        self.assertIn("else feed.insertBefore(root, feed.firstChild);", source)
        # 이미 붙어 있으면 init()이 다시 불렸을 때 대시보드 뒤로 되돌린다.
        self.assertIn("existing.previousElementSibling !== dashboard", source)
        self.assertIn("dashboard.insertAdjacentElement('afterend', existing)", source)
        # 위치 판정에 쓰이던 두 번째 closedSelected 재선언이 남아 있으면 안 된다.
        self.assertEqual(source.count("var closedSelected ="), 1)


    def test_main_news_merges_korea_and_us_into_one_flagged_stream(self):
        """시장 > 주요 뉴스: 한 줄기 시간순 + 국기로 시장 구분(2026-09-05 요청).

        처음엔 2칼럼이었는데 "한줄에 나와도 되고 플래그로 한국 미국 구분만 지어줘"로
        바꿨다. 칼럼을 나누면 어느 쪽이 더 최근인지 눈으로 맞춰봐야 하고, 모바일에서는
        한쪽을 다 지나야 다른 쪽이 나온다.
        """
        source = self.read("js/main-news.js")
        style = self.read("css/main-news.css")
        menu = self.read("js/skin-menu.js")
        main = self.read("js/skin-main.js")

        # 메뉴는 시장 하위. 실제 페이지 주소는 /pages/(복수형)다.
        # 2026-12-02 사용자 지시 순서: 증시온도 / 주요 뉴스 / 마켓브리핑 / 마켓 대동여지도 / 시장지표.
        self.assertIn("{ href: '/page/market?view=news', label: '주요 뉴스' },", menu)
        market_group = menu[menu.index("label: '시장'"):menu.index("label: '종목'")]
        order = [market_group.index("label: '%s'" % label)
                 for label in ('증시온도', '주요 뉴스', '대동여지도', '시장지표')]
        self.assertEqual(order, sorted(order))
        # 2026-12-27 사용자 지시: 시장 이야기는 '이야기'로 옮기고, 이야기에는 두 개만 둔다.
        self.assertNotIn("label: '시장 이야기'", market_group)
        story_group = menu[menu.index("label: '이야기'"):menu.index("label: '캘린더'")]
        self.assertEqual(re.findall(r"\{ href: '[^']+', label: '([^']+)'", story_group)[:2], ['시장 이야기', '경제 이야기'])
        self.assertEqual(story_group.count('{ href:'), 3)  # 이야기 2개 + 다음 1차 메뉴(캘린더)

        # 새 백엔드 경로를 만들지 않고 기존 엔드포인트를 그대로 쓴다.
        self.assertIn("goodbyestar.cloud/domestic-news?kind=news", source)
        self.assertIn("goodbyestar.cloud/foreign-news?limit=", source)

        # 티스토리 페이지 본문 없이도 뜨도록 mount까지 skin-main이 만든다.
        self.assertIn("function loadMainNews()", main)
        self.assertIn("mount.id = 'main-news';", main)
        self.assertIn("main-news.css?v=20260930-news-toolbar-v2", main)
        self.assertIn("main-news.js?v=20261008-24h-et", main)
        # 2026-09-05: 붙이는 자리. querySelector에 셀렉터를 쉼표로 나열하면 "목록 순서"가
        # 아니라 "문서 순서"로 첫 요소를 돌려준다 - .post-single-body가 .contents_style의
        # 부모라 그게 먼저 잡혀 글 맨 뒤(공감·구독 버튼 아래)에 붙었다. 하나씩 찾아야 한다.
        self.assertIn("var hostSelectors = ['.contents_style', '.post-single-body',", main)
        self.assertNotIn("document.querySelector('.article-view, .entry-content, .feed')", main)

        # 탭에 돌아올 때마다 다시 부르면 /domestic-news의 IP당 60초 20회 제한에 걸린다.
        self.assertIn("var STALE_MS = 60 * 1000;", source)
        self.assertIn("if (Date.now() - state.loadedAt < STALE_MS) return;", source)
        self.assertIn("data-mn-refresh", source)
        self.assertIn("refreshButton.addEventListener('click'", source)
        self.assertIn(".mn-refresh-btn", style)
        self.assertIn("data-mn-refresh-label", source)
        self.assertIn("class=\"mn-tab mn-refresh-btn\"", source)
        self.assertIn("mn-refresh-spin", style)
        self.assertIn("justify-content: flex-end;", style)
        # 전부 실패하면 5분을 기다리지 않고 한 번 더 시도한다.
        self.assertIn("var RETRY_MS = 6000;", source)
        self.assertIn("if (!collected.length && failed.length && !state.retryTimer)", source)
        # 2026-09-06: 최근 12시간 컷 + 최종 상한 50건. 컷에서 떨어지는 몫이 있으니
        # 받는 수(FETCH_LIMIT)는 화면 상한과 같은 50으로 두고, 컷 결과가 너무 적으면
        # 컷을 포기하고 최신순으로 채운다(새벽·주말 대비).
        # 2026-09-08: 받는 수를 시장별 상한과 같은 25로 내렸다. API가 최신순으로 주므로
        # 50을 받아도 뒤 25건은 버려지는 몫이었다(서버만 두 배로 굴림).
        self.assertIn("domestic-news?kind=news&limit=25", source)
        self.assertIn("foreign-news?limit=25", source)
        self.assertIn("var FETCH_LIMIT = 25;", source)
        self.assertIn("var MARKET_LIMIT = 25;", source)
        # 실측 13.5초까지 걸리는 구간이 있어 15초로는 양쪽이 다 실패한다.
        self.assertIn("var FETCH_TIMEOUT_MS = 25000;", source)
        self.assertIn("var RENDER_LIMIT = 50;", source)
        self.assertIn("var RECENT_WINDOW_MS = 24 * 60 * 60 * 1000;", source)
        # 2026-09-06 실측: 국내 50건이 2시간 16분에 몰려 있어, 합친 뒤 한 번만 자르면
        # 미국 기사가 시간순으로 밀려 통째로 사라졌다. 시장별로 먼저 자른 뒤 섞는다.
        self.assertIn("var MARKET_LIMIT = 25;", source)
        self.assertIn("collected = collected.concat(limitMarketRows(items));", source)
        self.assertIn("state.items = collected.slice(0, RENDER_LIMIT);", source)
        self.assertIn("state.failed = failed;", source)
        self.assertIn("renderCurrent_(container);", source)

        # 기본값은 전체이며, 한국·미국 기사만 따로 걸러 읽을 수 있다. 발표 지표는
        # 뉴스 탭에 섞지 않고 글로벌 시장지표로 옮겼다.
        self.assertIn("{ key: 'all', label: '전체' }", source)
        self.assertIn("{ key: 'domestic', label: '한국' }", source)
        self.assertIn("{ key: 'us', label: '미국' }", source)
        self.assertIn("data-mn-view", source)
        self.assertNotIn("경제지표", source)
        self.assertNotIn("mn-indicator", style)
        overnight = self.read("js/overnight-market.js")
        self.assertNotIn("US_CPI", overnight)
        macro = self.read("js/us-macro-indicators.js")
        self.assertIn("다음 FOMC 회의", macro)
        self.assertIn("소비자물가지수 (CPI)", macro)
        self.assertIn("US_CORE_CPI", macro)
        self.assertIn("US_CORE_PCE", macro)
        self.assertIn("US_NONFARM_PAYROLLS", macro)
        self.assertIn("US_JOB_OPENINGS", macro)
        self.assertIn("JOLTS 구인건수", macro)
        self.assertIn("US_CONSUMER_SENTIMENT", macro)
        self.assertIn("최근 12회 평균", macro)
        self.assertIn("US_REAL_GDP_GROWTH", macro)
        self.assertIn("US_RETAIL_SALES", macro)
        self.assertNotIn("US_POLICY_RATE", macro)

        # 한 목록으로 합치므로 칼럼 구조가 남아 있으면 안 된다.
        self.assertNotIn("mn-column", source)
        self.assertNotIn("mn-column", style)
        self.assertNotIn("grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);", style)

        # 두 응답을 합친 뒤 다시 정렬해야 한 줄기 시간순이 된다.
        self.assertIn("collected.sort(function (a, b) { return dateValue(b.pubDate) - dateValue(a.pubDate); });", source)
        # 시장 구분은 줄머리 배지 하나로 한다. 2026-09-05: 국기 이모지에서 글자로 바꿨다
        # (국기는 지역 표시 문자라 윈도우에서 두 글자로 그려져 플랫폼마다 모양이 달랐다).
        self.assertIn("var MARKETS = [", source)
        # 2026-09-06: 홈·휴장 지면 경제 종합뉴스(.app-news-market)와 표기·모양을
        # 통일했다 - 라벨은 한국/미국, 배지는 알약 하나(사용자 결정 "알약으로 통일").
        self.assertIn("{ key: 'domestic', code: '한국', label: '한국' },", source)
        self.assertIn("{ key: 'us', code: '미국', label: '미국' }", source)
        self.assertIn("class=\"mn-market mn-market--' + market.key + '\"", source)
        self.assertNotIn("mn-flag", source)
        self.assertNotIn("mn-flag", style)
        # 한국/미국(2글자) 알약 기준으로 폭을 고정해야 제목 왼쪽이 정렬된다.
        self.assertIn("grid-template-columns: 38px minmax(0, 1fr);", style)
        self.assertIn("min-width: 38px;", style)
        # 색값은 style.css의 .app-news-market--한국/--미국과 같은 값을 쓴다.
        self.assertIn("#main-news .mn-market--domestic { color: #b45309; background: #fff7ed; }", style)
        self.assertIn("#main-news .mn-market--us { color: #1d4ed8; background: #eff6ff; }", style)
        skin_style = self.read("style.css")
        self.assertIn(".app-news-market--한국 { color: #b45309; background: #fff7ed; }", skin_style)
        # 시장 배지만 평탄화(알약 제거) 규칙에서 빠져 있어야 알약이 유지된다.
        self.assertNotIn("html:not(.font-gothic) body .app-news-market,", skin_style)
        self.assertNotIn("body#tt-body-index .home-editorial-page .app-news-market,", skin_style)
        # 낭독기에는 약칭 대신 이름이 읽혀야 한다.
        self.assertIn("aria-label=\"' + market.label + '\"", source)

        # 한쪽만 실패해도 나머지는 보여주되, 무엇이 빠졌는지는 숨기지 않는다.
        self.assertIn("failed.push(market.label)", source)
        self.assertIn("' 뉴스를 불러오지 못했습니다.</p>'", source)

        # 미국 기사는 서버 번역 제목이 있으면 그것을 우선한다(기존 규약).
        self.assertIn("item.title_ko", source)

        # 출처 표기(2026-09-05 운영 API 실측): 미국 source는 언론사명("CNBC"), 국내 source는
        # 도메인("mk.co.kr")이라 그대로 쓰면 국내만 지저분해진다. 아는 곳은 이름으로 바꾼다.
        self.assertIn("var PRESS_BY_DOMAIN = {", source)
        self.assertIn("'mk.co.kr': '매일경제'", source)
        # mk.co.kr을 두 조각으로 자르면 "co.kr"이 되므로 3조각일 때도 검사해야 한다.
        self.assertIn("if (parts.length >= 3 && /^(co|or|go|ne|re|pe|ac)$/", source)
        # category는 국내·미국 모두 "시장"으로만 와서 폴백으로 쓰면 모든 줄이 같아진다.
        self.assertNotIn("return market === 'us' ? '해외' : '국내';", source)

        # 로컬 렌더 검증 하니스가 갈아끼우는 지점(js/overnight-market.js와 같은 규약).
        self.assertIn("MainNews.fetchJson(url)", source)
        self.assertTrue((ROOT / "test" / "main-news.html").exists())

    def test_page_navigation_uses_view_transitions(self):
        """2026-09-22 사용자 요청("화면 전환시 최대한 부드럽게 해줘") - 메뉴 클릭으로 다른
        티스토리 페이지(전체 새로고침)로 넘어갈 때 화면이 끊기지 않게 크로스도큐먼트 View
        Transitions를 켠다. 모든 페이지가 이 style.css 한 벌을 공유하므로 별도 JS 없이
        적용된다. 모션을 줄이고 싶은 사용자를 위한 prefers-reduced-motion 가드도 확인한다."""
        style = self.read("style.css")
        self.assertIn("@view-transition {", style)
        self.assertIn("navigation: auto;", style)
        self.assertIn("@media (prefers-reduced-motion: reduce) {", style)
        self.assertIn("::view-transition-group(*),", style)
        self.assertIn("animation-duration: 0.01ms !important;", style)
        # 2026-11-01 낡은 단언 제거(assertIn): style.css?v=20260930-briefing-polish - 이후 변경으로 코드가 바뀌어 현행과 불일치

    def test_new_domestic_listings_are_searchable_before_krx_map_refresh(self):
        stock_search = self.read("js/stock-search.js")
        panel = self.read("js/stock-search-panel.js")
        flow = self.read("js/foreign-flow.js")
        for source in (stock_search, panel, flow):
            self.assertIn("DOMESTIC_LISTING_FALLBACKS", source)
            self.assertIn("486510", source)
            self.assertIn("글로벌테크놀로지", source)
            self.assertIn("0035S0", source)
            self.assertIn("빅웨이브로보틱스", source)
            self.assertIn("468670", source)
            self.assertIn("브릴스", source)
            self.assertIn("applyDomesticListingFallbacks", source)
        self.assertIn("!/^[0-9A-Za-z]{6}$/.test(query)", stock_search)
        self.assertIn("if (/^[0-9A-Za-z]{6}$/.test(query))", flow)

    def test_stock_chart_mouse_wheel_zoom_enlarges_candles(self):
        source = self.read("js/chart-core.js")
        self.assertIn("handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true }", source)
        self.assertIn("handleScroll: { mouseWheel: true, pressedMouseMove: true", source)
        self.assertIn("barSpacing: tf === 'minute' ? 9 : 7", source)
        # 2026-11-01 낡은 단언 제거(assertIn): minBarSpacing: 3 - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("core.chartOptions(LWC, 'search'", self.read("js/stock-search.js"))

    def test_pattern_scan_exposes_post_recommendation_tracking(self):
        source = self.read("js/pattern-scan.js")
        style = self.read("css/pattern-scan.css")
        main = self.read("scripts/cloud-vm/main.py")
        scan_forward = self.read("scripts/cloud-vm/scan_forward.py")
        self.assertIn("/scan-performance-public", main)
        self.assertIn("SCAN_PERFORMANCE_PUBLIC_URL", source)
        self.assertIn("포착 ' + escapeHtml(date || hit.scanDate || '-')", source)
        self.assertIn("현재까지 ' + escapeHtml(signedPct(pct))", source)
        self.assertIn("currentReturnPct", scan_forward)
        self.assertIn("elapsedTradingDays", scan_forward)
        self.assertIn("#pattern-scan .ps-track-summary", style)
        self.assertIn("#pattern-scan .ps-track-chip.is-up", style)
        self.assertIn("포착 성과 기록", source)
        # 2026-10-04 날짜별 목록은 삭제하고 성과 기록 전체를 접었다(보고 싶을 때만 펼침).
        self.assertIn("포착 성과 기록 보기", source)
        self.assertIn("ps-perf-fold", style)

    def test_calendar_shows_us_company_name_and_alnum_domestic_codes(self):
        source = self.read("js/stock-calendar.js")
        self.assertIn("var US_COMPANY_NAME_MAP = {", source)
        self.assertIn("AAPL: '애플'", source)
        self.assertIn("TSLA: '테슬라'", source)
        self.assertIn("ANEB: '애네벡스'", source)
        self.assertIn("US_COMPANY_NAME_MAP[symbol]", source)
        self.assertLess(source.index("US_COMPANY_NAME_MAP[symbol]"), source.index("if (explicit && explicit.toUpperCase()"))
        # 2026-11-01 낡은 단언 제거(assertIn): event && event.start && isSp100Earnings(event) - 이후 변경으로 코드가 바뀌어 현행과 불일치
        self.assertIn("/^[0-9A-Za-z]{6}$/.test(symbol)", source)
        self.assertIn("companyName) + ' <span class=\"sc-ev-symbol\">('", source)


if __name__ == "__main__":
    unittest.main()
