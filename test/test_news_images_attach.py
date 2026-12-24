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


def test_attach_restores_truncated_title_only_when_it_matches():
    news_images._cache.clear()
    news_images._titles.clear()
    for n, title in (('1', '코스피, 성탄절 휴장 앞두고 강세…‘삼전·닉스’ 나란히 상승 | 뉴스투데이'), ('2', '전혀 다른 기사 제목입니다 정말로'), ('3', '이미 온전한 제목')):
        news_images._cache['https://a.example/' + n] = (float('inf'), '')
        news_images._remember_title('https://a.example/' + n, title)
    out = news_images.attach([
        {'link': 'https://a.example/1', 'title': '코스피, 성탄절 휴장 앞두고 강세…‘삼전·닉스’ 나란히 상...'},
        {'link': 'https://a.example/2', 'title': '코스피 상승 출발했다 오늘도...'},
        {'link': 'https://a.example/3', 'title': '이미 온전한'}])
    assert [row['title'] for row in out] == ['코스피, 성탄절 휴장 앞두고 강세…‘삼전·닉스’ 나란히 상승', '코스피 상승 출발했다 오늘도...', '이미 온전한']
    news_images._cache.clear()
    news_images._titles.clear()


def test_broken_encoding_title_is_ignored():
    news_images._titles.clear()
    news_images._remember_title('https://a.example/9', '\ufffd\ufffd 제목')
    assert not news_images._titles
