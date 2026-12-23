import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts' / 'cloud-vm'))

import news_images


def test_attach_fills_cached_image_and_queues_unknown(monkeypatch):
    news_images._cache.clear()
    news_images._cache['https://a.example/1'] = (float('inf'), 'https://img.example/1.jpg')
    queued = []
    monkeypatch.setattr(news_images, '_warm', queued.append)
    source = [{'link': 'https://a.example/1'}, {'link': 'https://a.example/2'},
              {'link': 'https://dart.fss.or.kr/x'}, {'link': 'https://a.example/3', 'kind': 'disclosure'},
              {'link': 'https://a.example/4', 'image': 'https://img.example/4.jpg'}]
    out = news_images.attach(source)
    assert out[0]['image'] == 'https://img.example/1.jpg'
    assert 'image' not in source[0]  # provider cache is not mutated
    assert queued == ['https://a.example/2']
    assert out[4]['image'] == 'https://img.example/4.jpg'
    news_images._cache.clear()


def test_attach_accepts_empty_list():
    assert news_images.attach(None) == []
