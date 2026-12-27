# -*- coding: utf-8 -*-
"""자동매매 메뉴(관리자 전용)는 PC에서 메뉴바 오른쪽 끝에 붙는다(2026-10-11 요청). 방문자에게는 여전히 보이지 않는다."""
import os
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(rel):
    with open(os.path.join(ROOT, rel), encoding='utf-8') as f:
        return f.read()


class AutoTraderMenuEndTests(unittest.TestCase):
    def test_admin_group_holds_admin_tools_at_end(self):
        """2026-11-28: 자동매매·트레이딩 도구·화면 설정·시스템 상태는 메뉴바 끝 '관리자' 묶음 하나에 있다.
        표시는 NineAccess 서버 판정(autotrader/kis/@admin)을 따른다(티스토리 isBlogAdmin 판정은 쓰지 않는다)."""
        menu = read('js/skin-menu.js')
        group = menu[menu.index("label: '관리자', end: true"):]
        group = group[:group.index(']')]
        for href, label in (("/page/admin?view=account", "계좌관리"), ("https://goodbyestar.cloud/kis-tool/", "트레이딩 도구"),
                            ("#access-settings", "화면 설정"), ("/page/admin?view=colors", "색상 설정"), ("/page/admin?view=system", "시스템 구성 및 상태")):
            self.assertIn("{ href: '%s', label: '%s' }" % (href, label), group)
        self.assertNotIn("label: '구성도'", menu)  # 2026-12-26 시스템 상태와 통합
        self.assertNotIn("view=lab-data", menu)  # 2026-12-23 시험 데이터 화면 내림
        self.assertIn("(item.end ? ' nav-item-end' : '')", menu)
        self.assertNotIn("label: '자동매매', end: true", menu)                           # 예전 낱개 끝 항목이 남지 않았다
        gate = read('js/access-gate.js')
        self.assertIn("(q.get('view') === 'system-health' || q.get('view') === 'system-map' || q.get('view') === 'lab-data' || q.get('view') === 'site-colors') ? '@admin' : 'autotrader'", gate)

    def test_rule_is_pc_only_and_in_np_layer(self):
        css = read('style.css')
        tail = css[css.rindex('관리자 도구는 한 묶음'):]
        self.assertIn('@layer np', tail)
        self.assertIn('@media (min-width: 1100px)', tail)
        self.assertIn('.sidebar-left .nav-end-group', tail)
        self.assertIn('position: absolute;', tail)
        self.assertIn('right: 16px;', tail)

    def test_other_menu_items_unchanged(self):
        menu = read('js/skin-menu.js')
        for label in ("label: '홈'", "label: '시장'", "label: '종목'", "label: '캘린더'", "label: '대화방'", "label: 'MY'"):
            self.assertIn(label, menu)


if __name__ == '__main__':
    unittest.main()
