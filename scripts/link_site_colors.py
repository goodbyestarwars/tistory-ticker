"""CSS에 직접 적힌 색을 관리자 '색상 설정'(js/skin-shell.js NineColors)의 공통 색에 연결한다.

`color: #64748b` → `color: var(--nc-sub, #64748b)`.
--nc-*(라이트)·--nd-*(다크)는 관리자가 색을 저장했을 때만 정의되므로, 저장 전 화면은 원래 색 그대로다.
용도를 확실히 알 수 없는 색(분류 색, 경고 색, 그림 색 등)은 건드리지 않는다. 여러 번 실행해도 결과가 같다.

사용: python scripts/link_site_colors.py [--check]   (--check: 바꾸지 않고 집계만)
"""
import collections
import glob
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HEX = re.compile(r'#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])')
UP = re.compile(r'(?:^|[-_.\[="\s])(?:up|rise|plus|pos|positive|buy|gain|red)(?=$|[-_.\]"\s:,)])', re.I)
DOWN = re.compile(r'(?:^|[-_.\[="\s])(?:down|fall|minus|neg|negative|sell|loss|blue)(?=$|[-_.\]"\s:,)])', re.I)
PAPER = re.compile(r'rgb\(\s*255,\s*254,\s*252\s*\)')   # 예전 공통 카드 면. 괄호가 있어 따로 찾는다
# 전역 토큰의 원본 정의는 NineColors가 직접 덮으므로 여기서는 그대로 둔다.
KEEP_VARS = re.compile(r'^--(?:dk-|soft-|nc-|nd-|np-|pb-|ui-clear-|chart-|bar-|text-(?:up|down)$)')


def lab(value):
    h = value.lstrip('#')
    if len(h) == 3:
        h = ''.join(c * 2 for c in h)
    rgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    r, g, b = [c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in rgb]
    xyz = ((.4124 * r + .3576 * g + .1805 * b) / .95047, .2126 * r + .7152 * g + .0722 * b,
           (.0193 * r + .1192 * g + .9505 * b) / 1.08883)
    fx, fy, fz = [t ** (1 / 3) if t > .008856 else 7.787 * t + 16 / 116 for t in xyz]
    return 116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)


def kind_of(prop):
    """속성(또는 화면 전용 변수 이름)이 무엇을 칠하는지: text / bg / line / ''"""
    if prop.startswith('--'):
        if KEEP_VARS.match(prop):
            return ''
        if re.search(r'(?:ink|text|sub|mute|muted|faint|num)$', prop):
            return 'text'
        if re.search(r'(?:line|border|rule)$', prop):
            return 'line'
        if re.search(r'(?:bg|surface|paper|card|panel|box|cell|even|head|hover)$', prop):
            return 'bg'
        return 'text' if re.search(r'-(?:up|down|red|blue)$', prop) else ''
    if prop == 'color':
        return 'text'
    if prop in ('background', 'background-color'):
        return 'bg'
    if prop.startswith('border') and not prop.endswith(('radius', 'width', 'style', 'spacing', 'image')):
        return 'line'
    return ''


def slot_of(value, kind, dark, where):
    L, a, b = lab(value)
    chroma = (a * a + b * b) ** .5
    exact = value.lower()
    red, blue = a > 14 and b > -4, b < -14
    if kind == 'text':
        if red and chroma > 18 and (UP.search(where) or exact in ('#c8372d', '#d24f45')):
            return 'up'
        if blue and chroma > 22 and (DOWN.search(where) or exact == '#1261c4'):
            return 'down'
        if exact == '#075759':
            return 'accent'
        if not dark and L < 30 and b < -10 and a < 22 and chroma < 38:
            return 'strong'   # 예전 제목용 남색
        if chroma >= 18:
            return ''
        if dark:
            return 'ink' if L > 88 else 'sub' if L > 70 else 'mute' if L > 48 else ''
        return 'strong' if L < 20 else 'ink' if L < 38 else 'sub' if L < 56 else 'mute' if L < 75 else ''
    if kind == 'line':
        if exact == '#075759':
            return 'accent'
        if dark:
            return 'line' if 12 < L < 42 and chroma < 20 else ''
        return 'line' if 80 < L < 99 and chroma < 8 and a < 2.2 else ''
    if kind == 'bg':
        role = re.search(r'--[\w-]*(even|head|hover)$', where)   # 표 줄무늬·머리·올림 색은 이름으로 정한다
        if role:
            return 'hover' if role[1] == 'hover' else 'panel'
        if 58 < L < 88 and chroma > 20:
            if red and UP.search(where):
                return 'barUp'
            if blue and DOWN.search(where):
                return 'barDown'
            return ''
        if dark:
            if L > 36 or chroma > 24:
                return ''
            return 'page' if L < 8 else 'card' if L < 13 else 'inner' if L < 18 else 'hover' if L < 24 else 'select'
        if exact == '#fefdfa':
            return 'page'
        if exact in ('#fff', '#ffffff'):
            return 'card'
        if exact == '#075759' or (L < 32 and chroma < 18):
            return 'accent'
        if a > 2:
            return ''
        if L > 95 and chroma < 5:
            return 'panel'
        return 'hover' if L > 86 and chroma < 7 else ''
    return ''


def split_value(value):
    """var(...)·url(...)·gradient 등 괄호 안은 건드리지 않고 바깥 색만 바꾼다."""
    depth, start, parts = 0, 0, []
    for i, ch in enumerate(value):
        if ch == '(':
            if depth == 0:
                name = re.search(r'[\w-]*$', value[start:i]).start() + start   # 함수 이름은 괄호와 한 조각으로 둔다
                parts.append((True, value[start:name])); start = name
            depth += 1
        elif ch == ')':
            depth -= 1
            if depth == 0:
                parts.append((False, value[start:i + 1])); start = i + 1
    parts.append((depth == 0, value[start:]))
    return parts


def convert(css, stats=None):
    blank = lambda m: re.sub(r'[^\n]', ' ', m[0])
    clean = re.sub(r'/\*.*?\*/', blank, css, flags=re.S)      # 길이를 유지한 채 주석만 지운다
    clean = re.sub(r'"[^"\n]*"|\'[^\'\n]*\'|url\([^)]*\)', lambda m: m[0].replace('{', ' ').replace('}', ' ').replace(';', ' '), clean)
    out, stack, pos, edits = [], [], 0, []
    for m in re.finditer(r'[{}]', clean):
        head = clean[pos:m.start()]
        if m[0] == '{':
            cut = head.rfind(';') + 1
            stack.append((' '.join(head[cut:].split()), m.end()))
        elif stack:
            sel, begin = stack.pop()
            context = ' '.join(s for s, _ in stack)
            if not sel.startswith('@') and 'print' not in context and 'keyframes' not in context:
                if begin >= pos:
                    edits += block(clean, begin, m.start(), sel, context, stats)
        pos = m.end()
    last = 0
    for s, e, text in edits:
        out.append(css[last:s]); out.append(text); last = e
    out.append(css[last:])
    return ''.join(out)


def block(css, begin, end, sel, context, stats):
    scheme_dark = 'prefers-color-scheme: dark' in context or 'prefers-color-scheme:dark' in context
    selectors = re.split(r',(?![^(]*\))', sel)
    is_dark = [bool(re.search(r'(?<!:not\()\.dark(?![\w-])', re.sub(r':not\([^)]*\)', '', s))) for s in selectors]
    if any(is_dark) and not all(is_dark):
        return []   # 라이트·다크 공용 묶음은 어느 색인지 정할 수 없다
    dark = scheme_dark or all(is_dark)
    edits = []
    for d in re.finditer(r'(?:^|(?<=[;\s]))(--[\w-]+|[a-z-]+)(\s*:)([^;]*)', css[begin:end]):
        prop, value = d[1], d[3]
        kind = kind_of(prop)
        if not kind:
            continue
        where, offset = sel + ' ' + (prop if prop.startswith('--') else ''), begin + d.start(3)
        for plain, text in split_value(value):
            if kind == 'bg' and not dark and text.startswith('rgb(') and PAPER.fullmatch(text):
                edits.append((offset, offset + len(text), 'var(--nc-card, %s)' % text))
                if stats is not None:
                    stats['라이트 card'] += 1
            if plain:
                for h in HEX.finditer(text):
                    slot = slot_of(h[0], kind, dark, where)
                    if slot:
                        s = offset + h.start()
                        edits.append((s, s + len(h[0]), 'var(--%s-%s, %s)' % ('nd' if dark else 'nc', slot, h[0])))
                        if stats is not None:
                            stats[('다크 ' if dark else '라이트 ') + slot] += 1
                    elif stats is not None:
                        stats['그대로'] += 1
            offset += len(text)
    return edits


def main():
    stats = collections.Counter()
    for path in [os.path.join(ROOT, 'style.css')] + sorted(glob.glob(os.path.join(ROOT, 'css', '*.css'))):
        with open(path, encoding='utf-8', newline='') as f:
            css = f.read()
        new = convert(css, stats)
        if new != css and '--check' not in sys.argv:
            with open(path, 'w', encoding='utf-8', newline='') as f:
                f.write(new)
    for key, count in sorted(stats.items(), key=lambda x: -x[1]):
        print(count, key)


if __name__ == '__main__':
    main()
