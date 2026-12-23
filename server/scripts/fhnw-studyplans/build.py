"""Turn the FHNW HLS study plans ("Studienpläne BSLS" PDFs) into Daydeck
program files: one JSON template per degree and start year.

    pip install pdfplumber
    python3 build.py PDF_DIR OUT_DIR      # e.g. ~/Downloads server/src/data/templates

PDF_DIR holds the PDFs as downloaded (bsls-studienplan_BT_Start_2024_bis_2026.pdf, …).
Writes OUT_DIR/<degree>-hs<yy>.json and prints a report: unmatched grid tiles,
weak abbreviation matches, notes it couldn't place. Check the report, and check
a plan or two by hand in Study after importing.

How it reads a plan (per start year, two pages):
  grid page    Musterstudienplan + weitere Module: a tile's row = recommended
               semester, its width = ECTS (one 3-ECTS tile ≈ 38 pt), its colour =
               module group; the "Module QSQ" list = QSQ Digitalisierung tags.
  groups page  every module group with its minimum ("mind. 18 CP"), colour, codes
               and full names ("(HS, FS)" markers = offer), plus the Assessment-
               module and Pflichtmodule lists (-> tags + groups counting modules).
Tiles carry abbreviations ("Grdl. Kompakt Analyt. Chemie"); they're matched to
the full names by a fuzzy score within the tile's group.

fhnw-hls-ut-uiw-hs25 is NOT written: that start year is fhnw-uiw-hs25.js, the
original hand-made template existing installs use (the script's output for it
is identical, which is how this script was checked).
"""
import json
import os
import re
import sys
import unicodedata

import pdfplumber

from extract import page_meta, parse_grid_page, parse_groups_page

SCHOOL = 'FHNW · Hochschule für Life Sciences'
DEGREES = {
    # file stem: (degree key, id stem)
    'BT': ('fhnw-hls-bt', 'fhnw-hls-bt'),
    'BZ': ('fhnw-hls-bz', 'fhnw-hls-bz'),
    'CE': ('fhnw-hls-ce', 'fhnw-hls-ce'),
    'CH_Chemische_Synthese': ('fhnw-hls-ch-synthese', 'fhnw-hls-ch-synthese'),
    'CH_Nachhaltige_Chemie': ('fhnw-hls-ch-nachhaltig', 'fhnw-hls-ch-nachhaltig'),
    'MI': ('fhnw-hls-mi', 'fhnw-hls-mi'),
    'MT': ('fhnw-hls-mt', 'fhnw-hls-mt'),
    'PT': ('fhnw-hls-pt', 'fhnw-hls-pt'),
    'UT_Umweltingenieurswesen': ('fhnw-hls-ut-uiw', 'fhnw-hls-ut-uiw'),
    'UT_Umweltwissenschaften': ('fhnw-hls-ut-uws', 'fhnw-hls-ut-uws'),
}
# The grid names the Praxisprojekt "Medizininformatikprojekt" (2024 plan).
# PT 015 is listed as "Praktikum Reinraumtechnik und Sterilproduktion" on the
# groups page and as "Pr. Parenteralia u biol. Wirkstoffe" in the grid: one
# module, see NAMES.
MANUAL_TILES = {
    ('MI', 'Medizininformatikprojekt'): 'B-LS-MI 026',
    ('PT', 'Pr. Parenteralia u biol. Wirkstoffe'): 'B-LS-PT 015',
}
# Names the groups page has wrong. PT 015: the FHNW Modulkatalog PT 2024/25
# (code + title, 5. Sem) and the Studienführer PT 2026/27 (7 Vertiefungspraktika).
NAMES = {('PT', 'B-LS-PT 015'): 'Praktikum Parenteralia und biologische Wirkstoffe'}
# Offers of modules a plan only lists as Interdisziplinär (no semester row there).
# MT 006: 4. Sem in every plan with a tile; BZ 046: 2. Sem in the FHNW Modulkatalog
# 2024/25. The planner refuses a module in a semester it isn't offered in, so
# leave an offer out rather than guess.
OFFERS = {'B-LS-MT 006': 'FS', 'B-LS-BZ 046': 'FS'}
ASSESS_COLOR = '#b45309'
PFLICHT_COLOR = '#64748b'
STUDIENRICHTUNG = 'Pflichtmodule Studienrichtung'  # double border in the plan
STUDIENRICHTUNG_COLOR = '#0f766e'
QSQ_COLOR = '#1f5fa8'
NUMWORDS = {'eins': 1, 'zwei': 2, 'drei': 3, 'vier': 4, 'fünf': 5, 'sechs': 6, 'sieben': 7, 'acht': 8}

STOP = {'in', 'die', 'der', 'das', 'den', 'des', 'und', 'u', 'of', 'the', 'and', 'for', 'für', 'mit', 'im', 'i', 'd', '-', '&', 'or', 'to', 'zu', 'von', 'an', 'am'}
EXPAND = {'u': 'und', 'pr': 'praktikum', '&': 'und'}


def norm(s):
    s = s.lower().replace('ß', 'ss')
    return s


def toks(s):
    s = norm(s)
    s = re.sub(r'\((hs|fs)(, ?(hs|fs))?\)', ' ', s)
    s = re.sub(r'[()/,:]', ' ', s)
    out = []
    for t in re.split(r'[\s]+', s):
        t = t.strip('.').strip()
        if not t:
            continue
        for p in re.split(r'(?<=\w)\.(?=\w)', t):  # "inf.syst" -> inf, syst
            p = p.strip('.-')
            if p:
                out.append(EXPAND.get(p, p))
    return out


def subseq(a, b):
    it = iter(b)
    return all(c in it for c in a)


def tok_match(a, n):
    if a == n or n.startswith(a):
        return 1.0
    if a[0] == n[0] and subseq(a, n):
        return 0.85
    if len(a) >= 4 and a in n:
        return 0.7
    return 0


def score(abbr, name):
    at = [t for t in toks(abbr) if t not in STOP or t in ('und',)]
    nt = [t for t in toks(name) if t not in STOP]
    at = [t for t in at if t not in STOP]
    if not at or not nt:
        return 0
    # each abbreviation token must match a distinct name token, in order (mostly)
    used = set()
    s_a = 0
    for a in at:
        best, bi = 0, None
        for i, n in enumerate(nt):
            if i in used:
                continue
            m = tok_match(a, n)
            # compound: abbreviation token may cover two name words ("umweltws")
            if not m and i + 1 < len(nt) and subseq(a, nt[i] + nt[i + 1]) and a[0] == nt[i][0]:
                m = 0.8
                used.add(i + 1)
            if m > best:
                best, bi = m, i
        if bi is not None:
            used.add(bi)
        s_a += best
    cov = len(used) / len(nt)
    return 0.65 * (s_a / len(at)) + 0.35 * cov


def ects_of(w, unit):
    return max(1, round((w + 2) / (unit + 2) * 3))


def notes_of(pdf_path, pageno):
    """The "Bitte beachten" bullets of a grid page: the left column under the
    Modulgruppen legend, up to the next column's heading (Empf. interdiszipl. Module)."""
    page = pdfplumber.open(pdf_path).pages[pageno - 1]
    words = page.extract_words(extra_attrs=['fontname'])
    mg = next((w for w in words if w['text'] == 'Modulgruppen' and w['x0'] < 60), None)
    head = next((w for w in words if w['text'].startswith('Bitte') and mg and w['top'] > mg['top']), None)
    if not head or not mg:
        return []
    right = min([w['x0'] for w in words if abs(w['top'] - mg['top']) < 4 and w['x0'] > mg['x1'] + 40] or [page.width * 0.4])
    foot = min([w['top'] for w in words if w['text'] in ('Hochschule', 'Erstellt:') and w['top'] > page.height - 80] or [page.height - 20])
    crop = page.crop((head['x0'] - 2, head['top'] - 0.5, right - 4, foot - 2))
    t = (crop.extract_text() or '').replace('(cid:13)', '')
    t = re.sub(r'^Bitte [Bb]eachten:\s*', '', t)
    out = []
    for p in re.split(r'(?:^|\n)\s*[•\-]\s+|^\s*-\s*', t):
        p = re.sub(r'-\n(?=[a-zäöü])', '', p)
        p = re.sub(r'\s*\n\s*', ' ', p).strip()
        if len(p) > 15:
            out.append(p)
    return out


def build_year(stem, gp, pp, offers_hint, notes):
    year, title, text = page_meta(gp)
    program = re.sub(r'\s*ÄNDERUNGEN VORBEHALTEN\s*$', '', title).strip()
    tiles, glists = parse_grid_page(gp)
    groups, lists = parse_groups_page(pp)

    by_code = {}
    group_of_color = {}
    for g in groups:
        group_of_color.setdefault(g['color'], g['name'])
        for m in g['modules']:
            by_code.setdefault(m['code'], dict(m, groups=[]))['groups'].append(g['name'])
    # Tiles -> modules
    widths = sorted(round(t['w']) for t in tiles)
    unit = max(set(widths), key=widths.count)
    real_tiles = [t for t in tiles if 'wahlmodul' not in t['abbr'].lower()]
    pairs = []
    for ti, t in enumerate(real_tiles):
        gname = group_of_color.get(t['color'])
        for code, m in by_code.items():
            s = score(t['abbr'], m['name'])
            if gname and gname not in m['groups']:
                s -= 0.25
            # the Musterstudienplan (left) wins over a duplicate in "weitere Module"
            s -= t['x0'] / 1e5
            pairs.append((s, ti, code))
    pairs.sort(reverse=True)
    tile_mod, mod_tile = {}, {}
    # Hand-checked exceptions (see report): tile abbreviation -> module code.
    for ti, t in enumerate(real_tiles):
        code = MANUAL_TILES.get((stem, t['abbr']))
        if code and code in by_code:
            tile_mod[ti] = (code, 1.0)
            mod_tile[code] = ti
    for s, ti, code in pairs:
        if s < 0.45:
            break
        if ti in tile_mod or code in mod_tile:
            continue
        tile_mod[ti] = (code, s)
        mod_tile[code] = ti
    for (s, code), name in NAMES.items():
        if s == stem and code in by_code:
            by_code[code]['name'] = name
    issues = []
    for ti, t in enumerate(real_tiles):
        if ti not in tile_mod:
            issues.append(f'UNMATCHED TILE sem {t["sem"]}: {t["abbr"]!r} ({group_of_color.get(t["color"])})')
        elif tile_mod[ti][1] < 0.7:
            issues.append(f'weak {tile_mod[ti][1]:.2f}: {t["abbr"]!r} -> {by_code[tile_mod[ti][0]]["name"]!r}')

    def fixcode(c):
        if c in by_code:
            return c
        base = re.sub(r'(\d{3})[a-z]$', r'\1', c)
        return base if base in by_code else c
    lists_by_title = {l['title']: [fixcode(m['code']) for m in l['modules']] for l in lists}
    # dict.fromkeys: the list may name both variants of a module (KT 029 in HS and
    # KT 029a in FS, UT 2024). That's one module to pass, not two.
    assess = list(dict.fromkeys(next((v for k, v in lists_by_title.items() if k.lower().startswith('assessment')), [])))
    pflicht_title = next((k for k in lists_by_title if k.lower().startswith('pflicht')), None)
    pflicht = lists_by_title.get(pflicht_title, []) if pflicht_title else []
    other_lists = {k: v for k, v in lists_by_title.items() if k not in (pflicht_title,) and not k.lower().startswith('assessment')}
    if other_lists:
        issues.append(f'other lists on groups page: {list(other_lists)}')
    qsq_key = next((k for k in glists if 'digital' in k.lower()), None)
    qsq = [fixcode(c) for c in glists.get(qsq_key, [])] if qsq_key else []
    for k in glists:
        if k != qsq_key and 'interdiszipl' not in k.lower():
            issues.append(f'other grid list: {k}')

    mandatory = {g['name'] for g in groups if g['mandatory']}
    courses = []
    for code, m in by_code.items():
        ti = mod_tile.get(code)
        t = real_tiles[ti] if ti is not None else None
        gname = m['groups'][0]
        if t and len(m['groups']) > 1:
            gname = group_of_color.get(t['color'], gname)
        if len(m['groups']) > 1:
            issues.append(f'{code} {m["name"]} in several groups {m["groups"]} -> {gname}')
        c = dict(name=m['name'], code=code, group=gname, sem=t['sem'] if t else None)
        offer = m['offer']
        if not offer and t and gname != 'Interdisziplinär':
            offer = 'HS' if t['sem'] % 2 == 1 else 'FS'
        if not offer:
            offer = offers_hint.get(code)
        if offer:
            c['offer'] = offer
        e = None
        mm = re.search(r'(\d+)\s*ECTS', m['name'])
        if mm:
            e = int(mm.group(1))
        elif t:
            e = ects_of(t['w'], unit)
        if e and e != 3:
            c['ects'] = e
        tags = []
        if code in assess:
            tags.append('Assessmentmodule')
        if gname in mandatory:
            tags.append(STUDIENRICHTUNG)
        if code in pflicht:
            tags.append(pflicht_title)
        if code in qsq:
            tags.append('QSQ Digitalisierung')
        if tags:
            c['tags'] = tags
        courses.append(c)
    missing_qsq = [c for c in qsq if c not in by_code]
    if missing_qsq:
        issues.append(f'QSQ codes not in any group: {missing_qsq}')
    for code in assess + pflicht:
        if code not in by_code:
            issues.append(f'list code not in any group: {code}')
    # Same name, different codes (e.g. an old and a new version in the 2024 plan):
    # Daydeck keys courses by name, so both get their code in the name.
    from collections import Counter
    dup = Counter(c['name'].lower() for c in courses)
    for c in courses:
        if dup[c['name'].lower()] > 1 and c.get('code'):
            issues.append(f'duplicate name {c["name"]!r} -> with code {c["code"]}')
            c['name'] = f'{c["name"]} ({c["code"].replace("B-LS-", "")})'
    courses.sort(key=lambda c: (c['sem'] if c['sem'] else 99, [g['name'] for g in groups].index(c['group']), c.get('code', '')))

    gs = []
    for g in groups:
        mreq = re.search(r'mind\.\s*(\d+)\s*(CP|ECTS|Module)', g['req'])
        d = dict(name=g['name'])
        if mreq:
            d['required'] = int(mreq.group(1))
            if mreq.group(2) == 'Module':
                d['unit'] = 'modules'
        else:
            issues.append(f'group {g["name"]}: no minimum in {g["req"]!r}')
        req = g['req']
        if g['mandatory']:
            total = sum(c.get('ects', 3) for c in courses if c['group'] == g['name'])
            if total != d.get('required'):
                issues.append(f'group {g["name"]}: marked as Pflicht, but its modules are {total} of {d.get("required")} CP')
            req += '. Pflichtmodule Studienrichtung: alle Module dieser Gruppe sind Pflicht'
        for n in notes:
            low = n.lower()
            gl = g['name'].lower()
            # BZ: '"Vertiefungen"' means its three groups "Vertiefung …"
            if f'"{gl}"' in low or f'modulgruppe {gl}' in low or (gl.startswith('vertiefung ') and '"vertiefungen"' in low):
                req += f'. Hinweis: {n}' if req else n
            elif (gl.startswith('interdisz') and 'interdisziplinären' in low) or (gl.startswith('betriebswirt') and 'ethik' in low):
                req += f'. {n}' if req else n
        d['requirement'] = req
        d['color'] = g['color']
        gs.append(d)
    if assess:
        gs.append(dict(name='Assessmentmodule', required=len(assess), unit='modules', requirement=f'Assessmentmodule (im Musterstudienplan fett): alle {len(assess)} Module der Liste', color=ASSESS_COLOR))
    n_mand = sum(STUDIENRICHTUNG in c.get('tags', []) for c in courses)
    if n_mand:
        gs.append(dict(name=STUDIENRICHTUNG, required=n_mand, unit='modules', requirement=f'Pflichtmodule Studienrichtung (im Musterstudienplan doppelt umrandet): alle {n_mand} Module', color=STUDIENRICHTUNG_COLOR))
    if pflicht:
        gs.append(dict(name=pflicht_title, required=len(pflicht), unit='modules', requirement=f'Pflicht für Spezialisierung (alle {len(pflicht)} {pflicht_title})', color=PFLICHT_COLOR))
    if qsq:
        mq = re.search(r'gung\s+von\s+(\w+)\s+entsprechenden', text)
        n = None
        if mq:
            w = mq.group(1).lower()
            n = NUMWORDS.get(w) or (int(w) if w.isdigit() else None)
        if not n:
            issues.append('QSQ count not found, using 5')
            n = 5
        qword = mq.group(1) if mq else str(n)
        qreq = f'Erwerb der Querschnittsqualifikation DIGITALISIERUNG: Belegung von {qword} entsprechenden Modulen plus Ausrichtung der Bachelorarbeit'
        gs.append(dict(name='QSQ Digitalisierung', required=n, unit='modules', requirement=qreq, color=QSQ_COLOR))
    # notes no group picked up
    for n in notes:
        if not any(n in g['requirement'] for g in gs) and 'DIGITALISIERUNG' not in n:
            issues.append(f'note not attached: {n}')

    sems = max(t['sem'] for t in tiles)
    yy = year % 100
    labels = {str(i): (f'HS {yy + (i - 1) // 2:02d}' if i % 2 == 1 else f'FS {yy + i // 2:02d}') for i in range(1, sems + 1)}
    return year, program, dict(
        format='daydeck-study-program',
        version=1,
        title=f'FHNW HLS · {program} (start HS {year})',
        program=program,
        ectsRequired=180,
        terms='hs-fs',
        grading='ch',
        creditUnit='ECTS',
        defaultCredits=3,
        semesters=labels,
        groups=gs,
        courses=courses,
    ), issues, dict(tiles=len(real_tiles), matched=len(tile_mod), modules=len(by_code))


HERE = os.path.dirname(os.path.abspath(__file__))
EXISTING = os.path.join(HERE, '..', '..', 'src', 'data', 'templates', 'fhnw-uiw-hs25.js')


def offers_from_existing():
    # Offers of the interdisciplinary modules came from the timetable; reuse them.
    src = open(EXISTING).read()
    return {m.group(1): m.group(2) for m in re.finditer(r"code: '([^']+)'.*?offer: '(\w+)'", src)}


def find_pdf(pdf_dir, stem):
    import glob
    for pat in (f'*studienplan_{stem}_Start*.pdf', f'{stem}.pdf'):
        hits = sorted(glob.glob(os.path.join(pdf_dir, pat)))
        if hits:
            return hits[0]
    raise SystemExit(f'no PDF for {stem} in {pdf_dir}')


if __name__ == '__main__':
    pdf_dir = sys.argv[1] if len(sys.argv) > 1 else '.'
    out_dir = sys.argv[2] if len(sys.argv) > 2 else 'out'
    hint = {**offers_from_existing(), **OFFERS}
    plans = {}
    paths = {stem: find_pdf(pdf_dir, stem) for stem in DEGREES}
    for stem in DEGREES:
        pdf = pdfplumber.open(paths[stem])
        for gi, pi in [(1, 2), (3, 4), (5, 6)]:
            plans[(stem, gi)] = (pdf.pages[gi], pdf.pages[pi])
    # Pass 1: offers seen in any plan with a fixed row (for interdisciplinary modules)
    built = {}
    for (stem, gi), (gp, pp) in plans.items():
        built[(stem, gi)] = build_year(stem, gp, pp, hint, notes_of(paths[stem], gi + 1))
    for (stem, gi), (year, program, file, issues, stats) in built.items():
        for c in file['courses']:
            if c.get('offer') and c.get('code') and c['code'] not in hint and c['group'] != 'Interdisziplinär' and c.get('sem'):
                hint[c['code']] = c['offer']
    os.makedirs(out_dir, exist_ok=True)
    import io
    with io.StringIO() as rep:
        for (stem, gi), (gp, pp) in plans.items():
            year, program, file, issues, stats = build_year(stem, gp, pp, hint, notes_of(paths[stem], gi + 1))
            deg, idstem = DEGREES[stem]
            tid = f'{idstem}-hs{year % 100}'
            file = dict(file, school=SCHOOL, degree=deg, start=f'HS {year}', calendarGuide='fhnw')
            no_offer = [c['name'] for c in file['courses'] if not c.get('offer')]
            if no_offer:
                issues.append(f'no offer: {no_offer}')
            if tid == 'fhnw-hls-ut-uiw-hs25':
                tid += ' (not written: fhnw-uiw-hs25.js)'
            else:
                with open(os.path.join(out_dir, f'{tid}.json'), 'w') as f:
                    json.dump(file, f, ensure_ascii=False, indent=2)
                    f.write('\n')
            rep.write(f'== {tid}  {program}  tiles {stats["matched"]}/{stats["tiles"]}  modules {stats["modules"]}  groups {len(file["groups"])}\n')
            for i in issues:
                rep.write(f'   {i}\n')
        print(rep.getvalue())
