"""CSS에 직접 적힌 색을 관리자 '색상 설정'(js/skin-shell.js NineColors)의 공통 색으로 바꾼다.

`color: #64748b` → `color: var(--nc-sub, #656A75)`. 괄호 안은 색상 설정의 기본값이며 스크립트가 맞춘다.
--nc-*(라이트)·--nd-*(다크)는 관리자가 색을 저장했을 때만 정의되고, 저장 전에는 기본값이 나온다.
같은 자리에서 단계·종류를 구분하는 색(온도 단계, 분류 색 묶음 등)은 서로 구분되도록 그대로 둔다.
반투명 색은 기본 색 몇 가지와 정해진 투명도로 맞춘다. 여러 번 실행해도 결과가 같다.

사용: python scripts/link_site_colors.py [--check]   (--check: 바꾸지 않고 집계만)
"""
import collections
import glob
import math
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HEX = re.compile(r'#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])')
UP = re.compile(r'(?:^|[-_.\[="\s])(?:up|rise|plus|pos|positive|buy|gain|red)(?=$|[-_.\]"\s:,)])', re.I)
DOWN = re.compile(r'(?:^|[-_.\[="\s])(?:down|fall|minus|neg|negative|sell|loss|blue)(?=$|[-_.\]"\s:,)])', re.I)
PAPER = re.compile(r'rgb\(\s*255,\s*254,\s*252\s*\)')   # 예전 공통 카드 면. 괄호가 있어 따로 찾는다
# 전역 토큰의 원본 정의는 NineColors가 직접 덮으므로 여기서는 그대로 둔다.
# 이야기 글은 자체 색 규칙(남색 글자, 회색·갈색·금색 금지)이 있어 묶지 않는다.
STORY_FILES = {'legal.css', 'learn-cards.css', 'tax-story.css', 'year-end-tax.css'}
SCALE = re.compile(r'heat|scale|spectrum|bubble|cloud|legend|swatch|gauge|nav-logo|hb-spinner|(?<![a-z])cat-|data-cat|data-color|weather|badge-pick', re.I)
LINKED = re.compile(r'var\(--(nc|nd)-(\w+), *(#\w+|rgb\([^)]*\))\)')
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


def defaults():
    """색상 설정의 기본값(js/skin-shell.js NineColors SLOTS): {'nc': {이름: 라이트}, 'nd': {이름: 다크}}"""
    with open(os.path.join(ROOT, 'js', 'skin-shell.js'), encoding='utf-8') as f:
        shell = f.read()
    rows = re.findall(r"\['(\w+)', '[^']+', '(#\w{6})', (?:'(#\w{6})'|null)", shell[shell.index('var SLOTS = ['):shell.index('var TOKENS = {')])
    dark = {k: d or {'barUp': '#E8A39E', 'barDown': '#86AEE1'}[k] for k, _, d in rows}   # 다크 막대는 상승·하락 숫자 색
    # top: 상단 메뉴 줄. 설정 칸 없이 페이지 배경에서 만든다(NineColors css)
    return {'nc': dict({k: l for k, l, _ in rows}, top='#FFFFFF'), 'nd': dark}


def tokens():
    # 어디서나 정의되는 공통 토큰. 이 토큰의 예비값은 쓰일 일이 없으므로 연결하지 않고 기본값으로만 맞춘다.
    css = ''.join(open(os.path.join(ROOT, f), encoding='utf-8').read() for f in ('style.css', 'css/ui-system.css', 'css/soft-ui.css', 'css/liquid-glass.css'))
    return set(re.findall(r'(--[\w-]+)\s*:', css))


DEFAULTS, DEFINED = defaults(), tokens()
# 용도를 묶을 수 없는 색(단계, 분류, 그림)은 눈으로 구분되지 않을 만큼 가까운 대표색 하나로 맞춘다. 새 색이 필요하면 여기서 고른다.
EXTRA = '''
#0ca678 #0d3f8f #111827 #168b70 #16a34a #1e40af #22c55e #244d8a #285d86 #2a3467 #2c5aa8 #2dd4bf #3273c8
#3aa68c #4338ca #4a1511 #4a5a78 #4ade80 #4b7be5 #4f8a82 #55523f #5b32a8 #5b7ab0 #60a5fa #62408d #6b5ca5
#6b84a8 #6d233f #6d28d9 #71588d #7a1912 #7a5d00 #7a72a0 #800020 #818cf8 #8a5a3a #8d68ba #8d8365 #8e2456
#8fb09e #8fd3d0 #92400e #99795c #9c5f14 #9dacc0 #9fd6bf #a36b62 #a4f5ff #a54d78 #a5b4fc #a65551 #a685d0
#a78bfa #a8761f #ae3935 #b5d4f4 #c58b6b #cdbce8 #d08a2e #d6574d #d71920 #d97000 #e0b040 #e28d98 #e3c35a
#e6cf7a #e8590c #e88a43 #f0a868 #f0b98c #f0dcae #f26b38 #f27c52 #f2c3bf #f5c98a #fab005 #fee500 #ff6b6b
#ffa032 #fff47f
'''.split()
# 날씨 그림, 금고 그림, 다른 회사 상표 색, 투자자별 고정 색은 원래 색이 뜻을 가진다. 푸터는 검정, 대화방은 PC통신 파란색, 세계 지도의 바다는 하늘색으로 사용자가 정했다.
PICTURE = re.compile(r'weather|vault|naver|google|kakao|nav-logo|hdc-badge|sea-|investor|--mi-|is-(?:foreign|indiv|inst|pension)|flow-dot|site-footer-company|discussion-(?:classic|terminal|popup)|wm-(?:scroll|sea|land|point|connector)|fxr-(?:sea|world-scroll)')


def script_colors():
    # js가 같은 번호로 그래프 선을 그리는 색은 CSS 범례만 바뀌면 어긋나므로 대표색으로 맞추지 않는다.
    text = ''.join(open(f, encoding='utf-8').read() for f in glob.glob(os.path.join(ROOT, 'js', '*.js')))
    return {c.lower() for c in re.findall(r'#[0-9a-fA-F]{6}\b', text)}


SCRIPTED = script_colors()


def kind_of(prop):
    """속성(또는 화면 전용 변수 이름)이 무엇을 칠하는지: text / bg / line / draw(선 그림) / ''"""
    if prop.startswith('--'):
        if KEEP_VARS.match(prop):
            return ''
        if re.search(r'(?:ink|text|sub|mute|muted|faint|num|strong|accent|label)$', prop):
            return 'text'
        if re.search(r'(?:line|border|rule)$', prop):
            return 'line'
        if re.search(r'(?:bg|surface|paper|card|panel|box|cell|even|head|hover|row|soft|fill|tint)$', prop):
            return 'bg'
        return 'text' if re.search(r'-(?:up|down|red|blue|green|warn|ok|bad|risk|amber|yellow|orange|violet|purple)$', prop) else ''
    if prop == 'color':
        return 'text'
    if prop in ('background', 'background-color'):
        return 'bg'
    if prop in ('fill', 'stroke'):
        return 'draw'
    if (prop.startswith('border') and not prop.endswith(('radius', 'width', 'style', 'spacing', 'image'))) or prop in ('outline', 'outline-color'):
        return 'line'
    return ''


# 막대 위 글자용 진한 상승·하락 색(js/skin-shell.js deep: 기본 색의 80%)도 기본값과 같은 값으로 유지한다.
DEEP = {'#' + ''.join('%02x' % int(int(DEFAULTS['nc'][k][i:i + 2], 16) * .8 + .5) for i in (1, 3, 5)) for k in ('up', 'down')}
PALETTE = sorted({v.lower() for m in DEFAULTS.values() for v in m.values()} | set(EXTRA) | DEEP)


def family(value):
    """무채색이면 '', 아니면 색 계열 이름"""
    L, a, b = lab(value)
    chroma, hue = math.hypot(a, b), math.degrees(math.atan2(b, a)) % 360
    limit = 5 if L > 94 else 7 if L > 86 else 18
    if chroma < limit:
        return ''
    for top, name in ((50, 'red'), (103, 'amber'), (186, 'green'), (236, 'teal'), (295, 'blue'), (328, 'violet'), (352, 'pink')):
        if hue < top:
            return name
    return 'red'


def nearest(value):
    # 원래 색이 기본값·대표색과 충분히 가까울 때만 바꾼다
    at = lab(value)
    best = min(PALETTE, key=lambda c: math.dist(at, lab(c)))
    return best if math.dist(at, lab(best)) <= 10 else value


SOLID = {'amber': 'warn', 'green': 'ok', 'teal': 'teal', 'violet': 'violet', 'pink': 'pink'}
TINT = {'red': 'badBg', 'pink': 'badBg', 'amber': 'warnBg', 'green': 'okBg', 'teal': 'okBg', 'blue': 'infoBg', 'violet': 'violetBg'}


def solid(name, value, where, draw=False):
    if name == 'red':
        return 'up' if draw or UP.search(where) or value.lower() in ('#c8372d', '#d24f45', '#e8a39e') else 'bad'
    if name == 'blue':
        return 'down' if draw or DOWN.search(where) or value.lower() in ('#1261c4', '#86aee1') else 'link'
    return SOLID[name]


def slot_of(value, kind, dark, where):
    L, a, b = lab(value)
    exact, name = value.lower(), family(value)
    if exact == '#075759':
        return 'accent'
    if kind == 'bg':
        role = re.search(r'--[\w-]*(even|head|hover)$', where)   # 표 줄무늬·머리·올림 색은 이름으로 정한다
        if role:
            return 'hover' if role[1] == 'hover' else 'panel'
        if dark:
            if name and math.hypot(a, b) > 24 or L > 36:
                if 58 < L < 88 and name == 'red' and UP.search(where):
                    return 'barUp'
                if 58 < L < 88 and name == 'blue' and DOWN.search(where):
                    return 'barDown'
                return TINT[name] if name and L < 36 else 'ink' if not name and L > 85 else ''
            return 'page' if L < 8 else 'card' if L < 13 else 'inner' if L < 18 else 'hover' if L < 24 else 'select'
        if exact == '#fefdfa':
            return 'page'
        if exact in ('#fff', '#ffffff'):
            return 'card'
        if name and L > 84:
            return TINT[name]
        if name and 58 < L <= 84:   # 밝은 면 위 어두운 글자일 수 있어 막대로 확실한 것만 바꾼다
            return 'barUp' if name == 'red' and UP.search(where) else 'barDown' if name == 'blue' and DOWN.search(where) else ''
        if name:
            return solid(name, value, where) if L > 26 else 'accent'
        return 'accent' if L < 45 else '' if L < 80 else 'hover' if L <= 95 else 'panel'
    if kind == 'line':
        if dark:
            return 'line' if L < 42 else solid(name, value, where) if name else 'ink' if L > 85 else 'mute'
        return 'line' if L > 78 else solid(name, value, where) if name else 'mute' if L > 45 else 'ink'
    # 글자와 선 그림
    if not dark and not name or (not dark and L < 26 and name in ('blue', 'violet')):
        if kind == 'draw' and L > 78:
            return '' if L > 97 else 'line'
        return 'strong' if L < 20 or name else 'ink' if L < 38 else 'sub' if L < 56 else 'mute' if L < 80 else ''
    if dark and not name:
        if kind == 'draw' and L < 45:
            return 'line'
        return 'ink' if L > 88 else 'sub' if L > 70 else 'mute' if L > 40 else 'page' if L < 20 else ''
    if (dark and L < 45) or (not dark and L > 80):
        return ''
    return solid(name, value, where, kind == 'draw')


BASES = {'': None, 'red': ((200, 55, 45), (232, 163, 158)), 'pink': ((200, 55, 45), (232, 163, 158)), 'blue': ((18, 97, 196), (134, 174, 225)),
         'teal': ((26, 127, 75), (95, 207, 143)), 'green': ((26, 127, 75), (95, 207, 143)), 'amber': ((180, 83, 9), (240, 179, 92)), 'violet': ((109, 79, 196), (185, 165, 240))}
ALPHAS = (0, .04, .08, .14, .22, .35, .5, .7, .85, .95, 1)


def translucent(text):
    n = re.findall(r'[\d.]+%?', text)
    if len(n) != 4 or any('.' in x or '%' in x for x in n[:3]):
        return text
    alpha = float(n[3][:-1]) / 100 if n[3].endswith('%') else float(n[3])
    value = '#%02x%02x%02x' % tuple(int(x) for x in n[:3])
    L, name = lab(value)[0], family(value)
    if name in ('blue', 'violet') and L < 26:
        name = ''
    base = BASES[name][L > 62] if name else (255, 255, 255) if L > 86 else (0, 0, 0) if L < 34 else (138, 143, 152)
    step = min(ALPHAS, key=lambda x: abs(x - alpha))
    if alpha and not step:
        step = .04
    return 'rgba(%d, %d, %d, %s)' % (base + (('%g' % step).replace('0.', '.', 1),))


TOKEN = re.compile(r'url\([^)]*\)|' + LINKED.pattern + r'|(?P<alpha>rgba\(\s*\d[^()]*\))|(?P<paper>' + PAPER.pattern + r')|(?P<hex>' + HEX.pattern + ')')


def wrapper(value, at):
    """색을 감싼 함수 이름과 인수 앞부분: var(--x, 의 'var' / 바깥이면 ''"""
    depth = 0
    for i in range(at - 1, -1, -1):
        if value[i] == ')':
            depth += 1
        elif value[i] == '(':
            if not depth:
                return re.search(r'[\w-]*$', value[:i])[0], value[i + 1:at]
            depth -= 1
    return '', ''


def variant(sel):
    """상태·종류만 다른 형제 규칙을 한 묶음으로 본다: .x.is-ok / .x.is-bad → .x"""
    return re.sub(r'(?:[.:#]|--?|\[)[\w="\'-]*\]?$|\d+$', '', sel.split(',')[0].strip())


def block(css, begin, end, sel, context, found):
    selectors = re.split(r',(?![^(]*\))', sel)
    is_dark = [bool(re.search(r'(?<!:not\()\.dark(?![\w-])', re.sub(r':not\([^)]*\)', '', s))) for s in selectors]
    mixed = any(is_dark) and not all(is_dark)   # 라이트·다크 공용 묶음은 어느 색인지 정할 수 없다
    dark = 'prefers-color-scheme: dark' in context or 'prefers-color-scheme:dark' in context or all(is_dark)
    fixed = bool(SCALE.search(sel))
    for d in re.finditer(r'(?:^|(?<=[;\s]))(--[\w-]+|[a-z-]+)(\s*:)([^;]*)', css[begin:end]):
        prop, value, base = d[1], d[3], begin + d.start(3)
        kind, where = kind_of(prop), sel + ' ' + (prop if prop.startswith('--') else '')
        for m in TOKEN.finditer(value):
            start = base + m.start()
            if m[1]:
                found.append((start, start + len(m[0]), m[1], m[2], '', None, False))
            elif m['alpha']:
                if not fixed and not prop.startswith('--np') and not KEEP_VARS.match(prop):
                    found.append((start, start + len(m[0]), '', '', translucent(m[0]), None, False))
            elif m['paper'] or m['hex']:
                func, lead = wrapper(value, m.start())
                color = ('#ffffff' if m['paper'] else m['hex']).lower()
                key = (variant(sel), prop, dark, color)
                slot = ''
                if kind and not mixed and not PICTURE.search(sel + prop) and func in ('', 'var') and not (m['paper'] and kind != 'bg'):
                    slot = slot_of(color, kind, dark, where)
                    if fixed and family(color):
                        slot = ''
                close = '' if m['paper'] or len(color) != 7 or color in PALETTE or color in SCRIPTED or PICTURE.search(sel + prop) else nearest(color)
                token = re.match(r'\s*(--[\w-]+)', lead) if func == 'var' else None
                found.append((start, start + len(m[0]), 'nd' if dark else 'nc', slot, close if close != color else '', key, bool(token and token[1] in DEFINED)))


def rewrite(found, stats):
    """찾은 자리를 바꿀 글로 만든다. 형제 규칙끼리 구분되던 색이 같은 색이 되면 그 묶음은 그대로 둔다."""
    groups, near = collections.defaultdict(set), collections.defaultdict(set)
    for _, _, _, slot, text, key, _ in found:
        if key and slot and family(key[3]):
            groups[key[:3] + (slot,)].add(key[3])
        if key:
            near[key[:3] + (text or key[3],)].add(key[3])

    def apart(colors, limit):
        labs = [lab(c) for c in colors]
        return any(math.dist(x, y) > limit for x in labs for y in labs)
    edits = []
    for start, end, prefix, slot, text, key, defined in found:
        if key and (not slot or (family(key[3]) and apart(groups[key[:3] + (slot,)], 14))):
            if text and not apart(near[key[:3] + (text,)], 8):
                edits.append((start, end, text))
                stats['대표색'] += 1
            else:
                stats['그대로'] += 1
        elif not slot:
            edits.append((start, end, text))
        else:
            value = DEFAULTS[prefix][slot]
            edits.append((start, end, value if defined else 'var(--%s-%s, %s)' % (prefix, slot, value)))
            stats[('라이트 ' if prefix == 'nc' else '다크 ') + slot] += 1
    return edits


def convert(css, stats=None):
    blank = lambda m: re.sub(r'[^\n]', ' ', m[0])
    clean = re.sub(r'/\*.*?\*/', blank, css, flags=re.S)      # 길이를 유지한 채 주석만 지운다
    clean = re.sub(r'"[^"\n]*"|\'[^\'\n]*\'|url\([^)]*\)', lambda m: m[0].replace('{', ' ').replace('}', ' ').replace(';', ' '), clean)
    out, stack, pos, found = [], [], 0, []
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
                    block(clean, begin, m.start(), sel, context, found)
        pos = m.end()
    last = 0
    for s, e, text in rewrite(found, collections.Counter() if stats is None else stats):
        out.append(css[last:s]); out.append(text); last = e
    out.append(css[last:])
    return ''.join(out)


def main():
    stats = collections.Counter()
    for path in [os.path.join(ROOT, 'style.css')] + sorted(glob.glob(os.path.join(ROOT, 'css', '*.css'))):
        with open(path, encoding='utf-8', newline='') as f:
            css = f.read()
        if os.path.basename(path) in STORY_FILES:
            continue
        new = convert(css, stats)
        while (again := convert(new)) != new:   # 바뀐 색끼리 다시 묶일 수 있어 더 바뀌지 않을 때까지 맞춘다
            new = again
        if new != css and '--check' not in sys.argv:
            with open(path, 'w', encoding='utf-8', newline='') as f:
                f.write(new)
    for key, count in sorted(stats.items(), key=lambda x: -x[1]):
        print(count, key)


if __name__ == '__main__':
    main()
