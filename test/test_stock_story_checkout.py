"""종목 스토리 갱신: 뒤처진 체크아웃은 fast-forward, 수집 중 무관한 커밋은 허용, 수정·데이터 변경은 중단."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'oracle-stock-stories'))
import refresh_stock_stories as job  # noqa: E402


def run(cwd, *args):
    subprocess.run(['git', '-C', str(cwd), '-c', 'user.name=t', '-c', 'user.email=t@t', *args],
                   check=True, capture_output=True)


@unittest.skipIf(os.name == 'nt', 'Oracle(Linux) 환경의 PATH를 쓰는 git()')
class CheckoutTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.up, self.repo = root / 'up', root / 'repo'
        self.up.mkdir()
        run(self.up, 'init', '-q', '-b', 'master')
        self.commit('a.txt')
        run(root, 'clone', '-q', str(self.up), str(self.repo))

    def commit(self, name):
        path = self.up / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(name)
        run(self.up, 'add', '-A')
        run(self.up, 'commit', '-qm', name)

    def test_fast_forward_and_publish_parent(self):
        self.commit('b.txt')
        base = job.current_base(self.repo)
        self.assertTrue((self.repo / 'b.txt').exists())
        self.commit('c.txt')
        self.assertNotEqual(job.publish_parent(self.repo, base), base)
        self.commit('data/stories/000000.js')
        with self.assertRaises(RuntimeError):
            job.publish_parent(self.repo, base)

    def test_dirty_checkout_stops(self):
        (self.repo / 'a.txt').write_text('edited')
        with self.assertRaisesRegex(RuntimeError, 'checkout_dirty'):
            job.current_base(self.repo)


if __name__ == '__main__':
    unittest.main()
