"""Bounded public article metadata lookup. No bodies, images or credentials stored."""
from collections import OrderedDict
from html.parser import HTMLParser
import http.client
import ipaddress
import socket
import ssl
import threading
import time
from urllib.parse import urljoin, urlsplit, urlunsplit

_cache = OrderedDict()
_lock = threading.Lock()
_slots = threading.BoundedSemaphore(4)
MAX_HTML = 512 * 1024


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
        self.og = self.twitter = ''

    def handle_starttag(self, tag, attrs):
        if tag != 'meta':
            return
        a = dict(attrs)
        name = (a.get('property') or a.get('name') or '').lower()
        if name == 'og:image' and not self.og:
            self.og = a.get('content', '')
        elif name in ('twitter:image', 'twitter:image:src') and not self.twitter:
            self.twitter = a.get('content', '')


def _read(url):
    deadline = time.monotonic() + 8
    for _ in range(4):
        p, ip = target(url)
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError()
        port = p.port or (443 if p.scheme == 'https' else 80)
        # Pin the checked address; keep original hostname for Host and TLS/SNI.
        conn = http.client.HTTPConnection(p.hostname, port, timeout=min(3, remaining))
        sock = socket.create_connection((ip, port), timeout=min(3, remaining))
        try:
            if p.scheme == 'https':
                sock = ssl.create_default_context().wrap_socket(sock, server_hostname=p.hostname)
            conn.sock = sock
            conn.request('GET', urlunsplit(('', '', p.path or '/', p.query, '')),
                         headers={'User-Agent': 'Mozilla/5.0 (9Pay article preview)', 'Accept': 'text/html', 'Accept-Encoding': 'identity'})
            response = conn.getresponse()
            if response.status in (301, 302, 303, 307, 308):
                url = urljoin(url, response.getheader('Location', ''))
                continue
            if response.status != 200 or 'html' not in (response.getheader('Content-Type') or '').lower():
                return ''
            chunks, size = [], 0
            while size < MAX_HTML:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError()
                sock.settimeout(min(3, remaining))
                chunk = response.read1(min(16384, MAX_HTML - size))
                if not chunk:
                    break
                chunks.append(chunk); size += len(chunk)
            parser = Metadata()
            parser.feed(b''.join(chunks).decode('utf-8', errors='replace'))
            image = urljoin(url, parser.og or parser.twitter) if parser.og or parser.twitter else ''
            if image:
                target(image)  # Never point a visitor's browser at a private host.
            return image
        finally:
            conn.close()
            sock.close()
    return ''


def lookup(url):
    now = time.monotonic()
    with _lock:
        cached = _cache.get(url)
        if cached and cached[0] > now:
            _cache.move_to_end(url)
            return {'image': cached[1], 'status': 'ok' if cached[1] else 'unavailable'}
    if not _slots.acquire(blocking=False):
        return {'image': '', 'status': 'busy'}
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
