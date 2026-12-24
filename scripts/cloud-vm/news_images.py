"""Bounded public article metadata lookup. No bodies, images or credentials stored."""
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor, wait
import codecs
from html.parser import HTMLParser
import http.client
import ipaddress
import re
import socket
import ssl
import threading
import time
from urllib.parse import urljoin, urlsplit, urlunsplit

_cache = OrderedDict()
_titles = OrderedDict()  # 기사 주소 -> og:title. 네이버가 잘라 준 제목을 되살리는 데만 쓴다.
_lock = threading.Lock()
SLOTS = 12
_slots = threading.BoundedSemaphore(SLOTS)
_pool = ThreadPoolExecutor(max_workers=SLOTS, thread_name_prefix='news-image')
MAX_HTML = 512 * 1024
BATCH_MAX = 12
BATCH_WAIT = 6
# 목록에 실린 기사 사진 주소를 미리 찾아 둔다. 방문자 조회 몫의 슬롯을 남기려고 4개만 쓴다.
_prefetch = ThreadPoolExecutor(max_workers=4, thread_name_prefix='news-prefetch')
_pending = set()
PREFETCH_MAX = 200
NO_IMAGE_HOSTS = ('dart.fss.or.kr', 'kind.krx.co.kr', 'sec.gov')


def target(url):
    p = urlsplit(str(url or '').strip())
    if p.scheme not in ('https', 'http') or not p.hostname or p.username or p.password:
        raise ValueError('invalid URL')
    if p.port not in (None, 443 if p.scheme == 'https' else 80):
        raise ValueError('invalid port')
    addresses = socket.getaddrinfo(p.hostname, p.port or (443 if p.scheme == 'https' else 80), type=socket.SOCK_STREAM)
    if not addresses or any(not ipaddress.ip_address(a[4][0]).is_global or ipaddress.ip_address(a[4][0]).is_multicast for a in addresses):
        raise ValueError('non-public address')
    return p, addresses[0][4][0]


class Metadata(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.og = self.twitter = self.title = ''
        self.done = False  # og:image, twitter:image and og:title live in <head>.

    def handle_starttag(self, tag, attrs):
        if tag == 'body':
            self.done = True
        if tag != 'meta':
            return
        a = dict(attrs)
        name = (a.get('property') or a.get('name') or '').lower()
        if name == 'og:image' and not self.og:
            self.og = a.get('content', '')
        elif name == 'og:title' and not self.title:
            self.title = a.get('content') or ''
        elif name in ('twitter:image', 'twitter:image:src') and not self.twitter:
            self.twitter = a.get('content', '')

    def handle_endtag(self, tag):
        if tag == 'head':
            self.done = True


def _remember_title(url, title):
    title = ' '.join(str(title or '').split())
    if title and '\ufffd' not in title:
        with _lock:
            _titles[url] = title[:200]
            _titles.move_to_end(url)
            while len(_titles) > 2048:
                _titles.popitem(last=False)


def full_title(title, url):
    """'...'로 잘린 제목을 기사 원문 제목으로 되돌린다. 앞부분이 같을 때만 바꾼다."""
    cut = re.sub(r'(\.{3}|…)\s*$', '', str(title or ''))
    found = _titles.get(url)
    if not found or cut == title:
        return title
    key = lambda text: re.sub(r'[\W_]+', '', text).lower()
    head = key(cut)
    if len(head) < 8 or not key(found).startswith(head):
        return title
    short = re.sub(r'\s+[|\-]\s+[^|\-]{1,20}$', '', found)  # 끝의 매체명
    return short if key(short).startswith(head) else found


def _read(url):
    article = url
    deadline = time.monotonic() + 8
    for _ in range(4):
        p, ip = target(url)
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError()
        port = p.port or (443 if p.scheme == 'https' else 80)
        # Default ports only, so send the bare host: some sites serve an empty page to 'host:443'.
        host = '[%s]' % p.hostname if ':' in p.hostname else p.hostname
        # Pin the checked address; keep original hostname for Host and TLS/SNI.
        conn = http.client.HTTPConnection(p.hostname, port, timeout=min(3, remaining))
        sock = socket.create_connection((ip, port), timeout=min(3, remaining))
        try:
            if p.scheme == 'https':
                sock = ssl.create_default_context().wrap_socket(sock, server_hostname=p.hostname)
            conn.sock = sock
            conn.request('GET', urlunsplit(('', '', p.path or '/', p.query, '')),
                         headers={'Host': host, 'User-Agent': 'Mozilla/5.0 (9Pay article preview)', 'Accept': 'text/html', 'Accept-Encoding': 'identity'})
            response = conn.getresponse()
            if response.status in (301, 302, 303, 307, 308):
                url = urljoin(url, response.getheader('Location', ''))
                continue
            if response.status != 200 or 'html' not in (response.getheader('Content-Type') or '').lower():
                return ''
            # Stop once og:image and og:title are both read, or at the end of <head>: article bodies are not needed.
            parser, size = Metadata(), 0
            decoder = codecs.getincrementaldecoder('utf-8')(errors='replace')
            while size < MAX_HTML and not (parser.og and parser.title) and not parser.done:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError()
                sock.settimeout(min(3, remaining))
                chunk = response.read1(min(16384, MAX_HTML - size))
                if not chunk:
                    break
                size += len(chunk)
                parser.feed(decoder.decode(chunk))
            _remember_title(article, parser.title)
            image = urljoin(url, parser.og or parser.twitter) if parser.og or parser.twitter else ''
            if image:
                target(image)  # Never point a visitor's browser at a private host.
            return image
        finally:
            conn.close()
            sock.close()
    return ''


def _cached(url):
    with _lock:
        cached = _cache.get(url)
        if cached and cached[0] > time.monotonic():
            _cache.move_to_end(url)
            return {'image': cached[1], 'status': 'ok' if cached[1] else 'unavailable'}
    return None


def lookup(url):
    hit = _cached(url)
    if hit:
        return hit
    if not _slots.acquire(blocking=False):
        return {'image': '', 'status': 'busy'}
    return _fetch(url)


def _fetch(url):
    """Caller holds one slot; released here."""
    now = time.monotonic()
    try:
        try:
            image = _read(url)
        except Exception:
            image = ''
        with _lock:
            _cache[url] = (now + (21600 if image else 1800), image)
            _cache.move_to_end(url)
            while len(_cache) > 2048:
                _cache.popitem(last=False)
        return {'image': image, 'status': 'ok' if image else 'unavailable'}
    finally:
        _slots.release()


def attach(items):
    """Return the news list with already-known article images filled in.
    Unknown articles are looked up in the background; this never waits."""
    out = []
    for item in items or []:
        if isinstance(item, dict) and not item.get('image') and not item.get('thumbnail') and item.get('kind') != 'disclosure':
            url = str(item.get('link') or '')
            try:
                host = (urlsplit(url).hostname or '') if url.startswith(('https://', 'http://')) else ''
            except ValueError:
                host = ''
            if host and not host.endswith(NO_IMAGE_HOSTS):
                hit = _cached(url)
                if hit is None:
                    _warm(url)
                else:
                    if hit['image']:
                        item = dict(item, image=hit['image'])
                    title = full_title(item.get('title'), url)
                    if title != item.get('title'):
                        item = dict(item, title=title)
        out.append(item)
    return out


def _warm(url):
    with _lock:
        if url in _pending or len(_pending) >= PREFETCH_MAX:
            return
        _pending.add(url)
    _prefetch.submit(_warm_one, url)


def _warm_one(url):
    try:
        if _cached(url) is None and _slots.acquire(timeout=10):
            _fetch(url)
    finally:
        with _lock:
            _pending.discard(url)


def lookup_many(urls):
    """Resolve up to BATCH_MAX articles in parallel under the shared slot limit.
    Unfinished lookups report busy and keep running so a retry hits the cache."""
    urls = list(dict.fromkeys(u for u in urls if u))[:BATCH_MAX]
    result, futures = {}, {}
    for url in urls:
        hit = _cached(url)
        if hit:
            result[url] = hit
        elif _slots.acquire(blocking=False):
            futures[_pool.submit(_fetch, url)] = url
        else:
            result[url] = {'image': '', 'status': 'busy'}
    if futures:
        done, _ = wait(futures, timeout=BATCH_WAIT)
        for future, url in futures.items():
            result[url] = future.result() if future in done else {'image': '', 'status': 'busy'}
    return {'items': [dict(result[u], url=u) for u in urls]}
