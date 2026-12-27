"""사이트 공통 색 설정: 저장 검증·동시 수정·이력 비공개, 화면 색 이름과 서버 항목 일치."""
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts/cloud-vm'))
sys.path.insert(0, str(ROOT / 'scripts'))
import link_site_colors
import site_colors as mod

COLORS = {mode: {key: '#12abEF' for key in keys} for mode, keys in mod.KEYS.items()}


class SiteColorTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.patch = patch.object(mod, 'STATE_PATH', self.temp.name + '/state.json')
        self.patch.start()

    def tearDown(self):
        self.patch.stop()
        self.temp.cleanup()

    def test_save_restore_and_private_history(self):
        self.assertEqual(mod.view(), {'colors': None, 'revision': 0, 'updatedAt': None})
        saved = mod.update({'colors': COLORS, 'revision': 0}, 'admin@example.com')
        self.assertEqual((saved['revision'], saved['colors']['light']['page']), (1, '#12ABEF'))
        self.assertNotIn('admin@example.com', json.dumps(mod.view()))
        self.assertIsNone(mod.update({'colors': None, 'revision': 1}, 'admin')['colors'])
        history = json.loads(Path(mod.STATE_PATH).read_text(encoding='utf-8'))['history']
        self.assertEqual([h['revision'] for h in history], [1, 2])

    def test_my_style_survives_applying_other_styles(self):
        mine = {mode: {key: '#ABCDEF' for key in keys} for mode, keys in mod.KEYS.items()}
        kept = mod.update({'mine': COLORS, 'revision': 0}, 'admin')
        self.assertIsNone(kept['colors'], '내 스타일 저장은 방문자 색을 바꾸지 않는다')
        self.assertEqual(mod.update({'colors': mine, 'revision': 1}, 'admin')['mine'], kept['mine'])
        self.assertEqual(mod.update({'colors': None, 'revision': 2}, 'admin')['mine'], kept['mine'])
        changed = mod.update({'mine': mine, 'revision': 3}, 'admin')
        self.assertEqual((changed['mine'], changed['colors']), (mine, None))
        for body in ({'mine': None, 'revision': 4}, {'revision': 4}, {'mine': {'light': {}}, 'revision': 4}):
            with self.assertRaises(ValueError):
                mod.update(body, 'admin')
        self.assertEqual(mod.view()['mine'], mine)

    def test_rejects_stale_partial_and_unsafe_values(self):
        mod.update({'colors': COLORS, 'revision': 0}, 'admin')
        with self.assertRaises(mod.Conflict):
            mod.update({'colors': None, 'revision': 0}, 'admin')
        unsafe = json.loads(json.dumps(COLORS))
        unsafe['dark']['page'] = 'red;}body{display:none'
        for colors in ({}, {'light': COLORS['light']}, dict(COLORS, dark={}), unsafe):
            with self.assertRaises(ValueError):
                mod.update({'colors': colors, 'revision': 1}, 'admin')
        self.assertEqual(mod.view()['revision'], 1)

    def test_added_colors_are_optional_but_unknown_names_are_not(self):
        extended = {mode: dict(values, link='#2563eb') for mode, values in COLORS.items()}
        self.assertEqual(mod.update({'colors': extended, 'revision': 0}, 'admin')['colors']['dark']['link'], '#2563EB')
        extended['light']['other'] = '#000000'
        with self.assertRaises(ValueError):
            mod.update({'colors': extended, 'revision': 1}, 'admin')

    def test_broken_file_is_not_overwritten(self):
        Path(mod.STATE_PATH).write_text('{broken', encoding='utf-8')
        with self.assertRaises(ValueError):
            mod.update({'colors': COLORS, 'revision': 0}, 'admin')
        self.assertEqual(Path(mod.STATE_PATH).read_text(encoding='utf-8'), '{broken')

    def test_screen_slots_match_server_keys(self):
        shell = (ROOT / 'js/skin-shell.js').read_text(encoding='utf-8')
        block = shell[shell.index('var SLOTS = ['):shell.index('var TOKENS = {')]
        rows = re.findall(r"\['(\w+)', '[^']+', '(#\w{6})', ('#\w{6}'|null)\]", block)
        self.assertEqual({r[0] for r in rows}, set(mod.KEYS['light'] + mod._ADDED))
        self.assertEqual({r[0] for r in rows if r[2] != 'null'}, set(mod.KEYS['dark'] + mod._ADDED))

    def test_css_links_use_known_slots_and_link_is_idempotent(self):
        for path in [ROOT / 'style.css'] + sorted((ROOT / 'css').glob('*.css')):
            css = path.read_text(encoding='utf-8')
            for prefix, key in re.findall(r'var\(--(nc|nd)-(\w+), ', css):
                self.assertIn(key, mod.KEYS['light'] + mod._ADDED + ('top',), path.name)   # top은 페이지 배경에서 만든다
        sample = 'a{color:#64748b;background:url(x#fff)}html.dark a{color:#e5e7eb}.legend{color:#7049c8}'
        once = link_site_colors.convert(sample)
        self.assertEqual(once, 'a{color:var(--nc-sub, #656A75);background:url(x#fff)}html.dark a{color:var(--nd-ink, #F5F5F4)}.legend{color:#6d4fc4}', '분류 색은 가까운 대표색으로만 맞춘다')
        self.assertEqual(link_site_colors.convert(once), once)

    def test_footer_stays_black(self):
        css = (ROOT / 'style.css').read_text(encoding='utf-8')
        rules = re.findall(r'[^\n{}]*site-footer-company[^\n{}]*\{[^}]*background: ?#000[^}]*\}', css)
        self.assertEqual(len(rules), 2, 'PC 바탕과 휴대폰 메뉴 바탕')
        for rule in rules:
            self.assertEqual(link_site_colors.convert(rule), rule)

    def test_chat_stays_pc_blue(self):
        css = (ROOT / 'css' / 'stock-discussion.css').read_text(encoding='utf-8')
        rule = re.search(r'\.market-discussion\.discussion-classic \{[^}]*--discussion-terminal-bg[^}]*\}', css)[0]
        for line in ('--discussion-terminal-bg: #000080;', '--discussion-terminal-line: #6feaff;', '--discussion-input-line: #6feaff;'):
            self.assertIn(line, rule)
        self.assertEqual(link_site_colors.convert(rule), rule)
        self.assertIn('var(--discussion-terminal-bg, #000080)', css)

    def test_kakao_mark_stays_yellow(self):
        css = (ROOT / 'style.css').read_text(encoding='utf-8')
        rules = re.findall(r'\n(\.account-login-kakao-icon \{[^}]*\})', css)
        self.assertEqual(len(rules), 1)
        self.assertIn('background: #fee500; color: #191919;', rules[0])
        self.assertEqual(link_site_colors.convert(rules[0]), rules[0])

    def test_world_map_sea_stays_sky_blue(self):
        for name, sea in (('world-markets.css', '.wm-sea'), ('fx-rates.css', '#fx-rates .fxr-sea')):
            css = (ROOT / 'css' / name).read_text(encoding='utf-8')
            self.assertIn('\n' + sea + ' { fill:#dce8ee; }', css)
            rules = re.findall(r'\n(?!html\.dark)([^\n{}]*(?:wm-sea|wm-land|wm-scroll|wm-point|wm-connector|fxr-sea|fxr-world-scroll) \{[^}]*#[^}]*\})', css)
            self.assertGreaterEqual(len(rules), 3, name)
            for rule in rules:
                self.assertEqual(link_site_colors.convert(rule), rule)


if __name__ == '__main__':
    unittest.main()
