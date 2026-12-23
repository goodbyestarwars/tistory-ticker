"""Shared spacing contracts across Tistory, standalone documents and carousels."""
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


class CommonSpacingTest(unittest.TestCase):
    def test_main_and_documents_use_one_responsive_token_source(self):
        tokens = (ROOT / 'css/ui-spacing.css').read_text(encoding='utf-8')
        for name, desktop, mobile in [('card-padding', 18, 14), ('section-gap', 20, 16), ('paragraph-gap', 14, 12)]:
            self.assertRegex(tokens, rf'--ui-{name}: {desktop}px;')
            self.assertRegex(tokens, rf'--ui-{name}: {mobile}px;')
        self.assertIn('(max-width: 760px)', tokens)
        for entry in ['style.css', 'css/legal.css']:
            css = (ROOT / entry).read_text(encoding='utf-8')
            self.assertIn('ui-spacing.css', css)
            self.assertNotRegex(css, r'--ui-(?:card-padding|section-gap|paragraph-gap):\s*\d+px')

    def test_editorial_carousel_preserves_desktop_and_mobile_geometry(self):
        # Since 2026-12-11 the editorial sheet owns the approved 194px,
        # two-row cards, with two fluid columns on mobile (not three old
        # responsive formulas in style.css).
        css = (ROOT / 'css/home-editorial.css').read_text(encoding='utf-8')
        shell = (ROOT / 'js/skin-shell.js').read_text(encoding='utf-8')
        self.assertIn('css/home-editorial.css', shell)
        grids = []
        for match in re.finditer(r'([^{}]+)\{([^{}]*)\}', css):
            if not match[1].strip().endswith('.learn-card-grid'):
                continue
            # 2026-12-24 PC 홈의 두 단 배치(.has-learn, 1101px 이상)는 별도 규칙이다. 기본 두 규칙만 센다.
            if '.has-learn' in match[1]:
                continue
            grids.append(match[2])
        self.assertEqual(len(grids), 2)
        desktop, mobile = grids
        self.assertRegex(desktop, r'grid-template-rows:\s*repeat\(2,\s*auto\)')
        self.assertRegex(desktop, r'grid-auto-flow:\s*column')
        self.assertRegex(desktop, r'grid-auto-columns:\s*194px;')
        gap = re.search(r'\bgap:\s*(\d+)px;', desktop)
        self.assertIsNotNone(gap)
        # Two mobile card widths plus the actual track gap fill one page.
        self.assertIn('(max-width: 720px)', css)
        self.assertRegex(mobile, rf'grid-auto-columns:\s*calc\(\(100% - {gap[1]}px\) / 2\)')
        self.assertRegex(css, r'aspect-ratio:\s*194\s*/\s*235')

    def test_dense_table_and_chart_geometry_is_outside_spacing_module(self):
        tokens = (ROOT / 'css/ui-spacing.css').read_text(encoding='utf-8')
        self.assertNotRegex(tokens, r'(?:\btd\b|\bth\b|canvas|svg)\s*\{')
        self.assertNotIn('!important', tokens)


if __name__ == '__main__':
    unittest.main()
