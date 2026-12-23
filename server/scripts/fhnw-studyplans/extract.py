"""Extract FHNW HLS study plans (Studienpläne BSLS PDFs) into Daydeck program files.

Each PDF: p1 cover, then per start year (2026, 2025, 2024) a grid page
(Musterstudienplan + weitere Module) and a groups page (module groups with
codes and full names, Assessmentmodule, Pflichtmodule lists).

Usage: python3 extract.py <pdf> [--dump]
"""
import json
import re
import sys
from collections import defaultdict

import pdfplumber

CODE_RE = re.compile(r'^B-LS-[A-Z]{2}\s?\d{3}[a-z]?$')
OFFER_RE = re.compile(r'\s*\((HS|FS)(?:,\s*(HS|FS))?\)\s*$')


def hexcol(c):
    if not isinstance(c, (list, tuple)) or len(c) != 3:
        return None
    return '#' + ''.join(f'{round(x * 255):02x}' for x in c)


def lines_of(chars, ytol=2.0):
    """Group chars into lines: [(top, [chars sorted by x])]."""
    rows = []
    for ch in sorted(chars, key=lambda c: (round(c['top']), c['x0'])):
        for r in rows:
            if abs(r[0] - ch['top']) <= ytol:
                r[1].append(ch)
                break
        else:
            rows.append([ch['top'], [ch]])
    out = []
    for top, cs in sorted(rows, key=lambda r: r[0]):
        cs.sort(key=lambda c: c['x0'])
        out.append((top, cs))
    return out


def words_of(cs, gap=1.5):
    """Split a line's chars into words (by x gaps): [(x0, x1, text, bold)]."""
    words = []
    cur = []
    for ch in cs:
        if cur and (ch['x0'] - cur[-1]['x1'] > gap or ch['text'] == ' '):
            words.append(cur)
            cur = []
        if ch['text'] != ' ':
            cur.append(ch)
    if cur:
        words.append(cur)
    # "UmweltwissenschaftenB-LS-UT": a name running into the next column's code
    split = []
    for w in words:
        t = ''.join(c['text'] for c in w)
        i = t.find('B-LS-')
        if i > 0 and len(t) == len(w):
            split += [w[:i], w[i:]]
        else:
            split.append(w)
    return [(w[0]['x0'], w[-1]['x1'], ''.join(c['text'] for c in w), any('Bold' in c['fontname'] for c in w)) for w in split]


def text_of(cs):
    return ' '.join(w[2] for w in words_of(cs, gap=1.2))


# ---------------------------------------------------------------- groups page
def parse_groups_page(page):
    W = page.width
    headers = []
    for r in page.rects:
        col = hexcol(r.get('non_stroking_color'))
        if not r['fill'] or not col or col in ('#ffffff',):
            continue
        if r['height'] < 15 or r['width'] < 100:
            continue
        inside = [c for c in page.chars if r['x0'] <= c['x0'] <= r['x1'] and r['top'] <= c['top'] <= r['bottom']]
        ls = lines_of(inside)
        if not ls:
            continue
        name = text_of(ls[0][1])
        req = text_of(ls[1][1]) if len(ls) > 1 else ''
        # Double border = "Pflichtmodule Studienrichtung" in the legend: the fill
        # of such a header is 24 pt high, a normal one 26 pt.
        headers.append(dict(x0=r['x0'], x1=r['x1'], top=r['top'], bottom=r['bottom'], color=col, name=name, req=req, mandatory=r['height'] < 25))
    headers.sort(key=lambda h: (round(h['top'] / 10), h['x0']))

    foot = min([w['top'] for w in page.extract_words() if w['text'] in ('Hochschule', 'Erstellt:') and w['top'] > page.height - 80] or [page.height - 20])
    chars = [c for c in page.chars if c['top'] < foot - 1]
    right_x = max(h['x1'] for h in headers) + 5
    xs = sorted({round(h['x0']) for h in headers})
    groups = []
    for h in headers:
        below = [o for o in headers if abs(o['x0'] - h['x0']) < 20 and o['top'] > h['top']]
        end = min([o['top'] for o in below], default=foot - 1)
        nxt = min([x for x in xs if x > h['x0'] + 50], default=right_x)
        band = [c for c in chars if h['bottom'] < c['top'] < end and c['x0'] < right_x - 2]
        ws = []
        for top, line in lines_of(band):
            words = words_of(line, gap=1.5)  # (x0, x1, text, bold), spaces split words
            starts = [i for i, w in enumerate(words) if w[2].startswith('B-LS-')]
            mine = [i for i in starts if h['x0'] - 8 <= words[i][0] <= h['x0'] + 12]
            if mine:
                i0 = mine[0]
                nxt_code = next((i for i in starts if i > i0), len(words))
                sel = words[i0:i0 + 2]
                for w in words[i0 + 2:nxt_code]:
                    if w[0] - sel[-1][1] > 15 and w[0] >= nxt - 6:
                        break  # another column's continuation line
                    sel.append(w)
            else:
                # continuation line: indented name text inside this column (+ overflow)
                sel = [w for w in words if h['x0'] + 20 <= w[0] < nxt - 6]
            if sel:
                ws.append((top, sel))
        groups.append(dict(name=h['name'], req=h['req'], color=h['color'], mandatory=h['mandatory'], modules=parse_entries_words(ws)))

    # Right column: titled lists (Assessmentmodule, Pflichtmodule ...)
    rc = [c for c in chars if c['x0'] > right_x and c['top'] > 40]
    lists = []
    cur = None
    for top, cs in lines_of(rc):
        t = text_of(cs)
        ws = words_of(cs)
        if ws and CODE_RE.match(' '.join(w[2] for w in ws[:2])):
            if cur is not None:
                cur['lines'].append((top, cs))
        elif cur is not None and cur['lines'] and not all(w[3] for w in ws):
            cur['lines'].append((top, cs))  # continuation
        else:
            cur = dict(title=t, lines=[])
            lists.append(cur)
    out_lists = []
    for l in lists:
        cs = [c for _, line in l['lines'] for c in line]
        out_lists.append(dict(title=l['title'], modules=parse_entries(cs)))
    return groups, out_lists


def words_of_chars(cs, gap=1.5):
    words, cur = [], []
    for ch in cs:
        if cur and (ch['x0'] - cur[-1]['x1'] > gap or ch['text'] == ' '):
            words.append(cur)
            cur = []
        if ch['text'] != ' ':
            cur.append(ch)
    if cur:
        words.append(cur)
    return words


def parse_entries_words(lines):
    mods = []
    for top, ws in lines:
        head = ' '.join(w[2] for w in ws[:2])
        if CODE_RE.match(head):
            code = re.sub(r'(B-LS-[A-Z]{2})\s?', r'\1 ', head)
            rest = ws[2:]
            mods.append(dict(code=code, name=' '.join(w[2] for w in rest), bold=[w[2] for w in rest if w[3]]))
        elif mods:
            t = ' '.join(w[2] for w in ws)
            prev = mods[-1]['name']
            if prev.endswith('-') and not prev.endswith(' -') and t[:1].islower():
                mods[-1]['name'] = prev[:-1] + t
            else:
                mods[-1]['name'] = prev + ' ' + t
    return finish_entries(mods)


def parse_entries(cs):
    """Lines like 'B-LS-BZ 003   Humanbiologie' (+ continuation lines)."""
    mods = []
    for top, line in lines_of(cs):
        ws = words_of(line)
        if not ws:
            continue
        head = ' '.join(w[2] for w in ws[:2])
        if CODE_RE.match(head):
            code = re.sub(r'(B-LS-[A-Z]{2})\s?', r'\1 ', head)
            rest = ws[2:]
            name = ' '.join(w[2] for w in rest)
            bold = [w[2] for w in rest if w[3]]
            mods.append(dict(code=code, name=name, bold=bold))
        elif mods:
            t = ' '.join(w[2] for w in ws)
            prev = mods[-1]['name']
            if prev.endswith('-') and not prev.endswith(' -') and t[:1].islower():
                mods[-1]['name'] = prev[:-1] + t
            else:
                mods[-1]['name'] = prev + ' ' + t
    return finish_entries(mods)


def finish_entries(mods):
    for m in mods:
        m['name'] = re.sub(r'\s+', ' ', m['name']).strip()
        o = OFFER_RE.search(m['name'])
        m['offer'] = None
        if o:
            ks = {k for k in o.groups() if k}
            m['offer'] = 'BEIDE' if len(ks) == 2 else ks.pop()
            m['name'] = OFFER_RE.sub('', m['name']).strip()
    return mods


# ------------------------------------------------------------------ grid page
def parse_grid_page(page):
    words = page.extract_words()
    rows = {}
    for w in words:
        if w['text'] in '123456' and len(w['text']) == 1 and w['x0'] < 40 and w['top'] < 300:
            rows[int(w['text'])] = (w['top'] + w['bottom']) / 2
    if not rows:
        raise ValueError('no row labels')
    ytop = rows[max(rows)] - 12
    ybot = rows[min(rows)] + 12
    tiles = []
    for r in page.rects:
        col = hexcol(r.get('non_stroking_color'))
        if not r['fill'] or not col:
            continue
        cy = (r['top'] + r['bottom']) / 2
        if not (ytop <= cy <= ybot) or r['height'] > 30 or r['x0'] < 25:
            continue
        sem = min(rows, key=lambda k: abs(rows[k] - cy))
        inside = [c for c in page.chars if r['x0'] - 0.5 <= c['x0'] and c['x1'] <= r['x1'] + 0.5 and r['top'] - 0.5 <= c['top'] and c['bottom'] <= r['bottom'] + 0.5]
        ls = lines_of(inside, ytol=1.5)
        abbr = ' '.join(text_of(cs) for _, cs in ls).replace('(cid:13)', ' ')
        abbr = re.sub(r'(\w)- (?!u |und )([a-zäöü])', r'\1\2', abbr)
        bold = any('Bold' in c['fontname'] for c in inside)
        tiles.append(dict(sem=sem, x0=r['x0'], x1=r['x1'], w=r['width'], color=col, abbr=abbr.strip(), bold=bold))
    # Lists below the grid: Module QSQ ..., Empf. interdiszipl. Module
    lists = defaultdict(list)
    for w in words:
        pass
    below = [c for c in page.chars if c['top'] > ybot + 20 and c['top'] < page.height - 40]
    title = None
    xcols = {}
    for top, cs in lines_of(below):
        for seg in split_columns(cs):
            t = text_of(seg)
            m = re.match(r'^(B-LS-[A-Z]{2}) ?(\d{3}[a-z]?)\b', t)
            x = round(seg[0]['x0'])
            if m:
                key = min(xcols, key=lambda k: abs(k - x)) if xcols else None
                if key is not None and abs(key - x) < 30:
                    lists[xcols[key]].append(f'{m.group(1)} {m.group(2)}')
            else:
                if any('Bold' in c['fontname'] for c in seg) and len(t) > 3:
                    xcols[x] = t
    return tiles, dict(lists)


def split_columns(cs, gap=25):
    segs = []
    cur = []
    for ch in cs:
        if cur and ch['x0'] - cur[-1]['x1'] > gap:
            segs.append(cur)
            cur = []
        cur.append(ch)
    if cur:
        segs.append(cur)
    return segs


def page_meta(page):
    t = page.extract_text() or ''
    m = re.search(r'Startjahr (\d{4})', t)
    title = t.splitlines()[0].strip()
    notes = []
    m2 = re.search(r'Bitte beachten:(.*?)(?:\n\s*\n|Hochschule für Life Sciences|$)', t, re.S)
    return int(m.group(1)) if m else None, title, t


if __name__ == '__main__':
    pdf = pdfplumber.open(sys.argv[1])
    for gi, pi in [(1, 2), (3, 4), (5, 6)]:
        gp, pp = pdf.pages[gi], pdf.pages[pi]
        year, title, _ = page_meta(gp)
        tiles, glists = parse_grid_page(gp)
        groups, lists = parse_groups_page(pp)
        print('=====', year, title)
        for g in groups:
            print('GROUP', g['name'], '|', g['req'], g['color'], len(g['modules']))
            for m in g['modules']:
                print('   ', m['code'], '|', m['name'], '|', m['offer'], m['bold'])
        for l in lists:
            print('LIST', l['title'], [m['code'] for m in l['modules']])
        print('GRIDLISTS', glists)
        for t in sorted(tiles, key=lambda t: (t['sem'], t['x0'])):
            print('TILE', t['sem'], round(t['w']), t['color'], 'B' if t['bold'] else ' ', t['abbr'])
        if '--one' in sys.argv:
            break
