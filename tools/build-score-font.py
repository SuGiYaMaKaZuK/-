"""Rebuild the horizontal scoreboard face with fonttools[woff].
Pass NotoSerifJP[wght].ttf as the only argument. See css/fonts/README.txt.
"""
import hashlib
from io import BytesIO
from pathlib import Path
import sys
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path

# Numerals are tabular so that changing a score does not move the unit.
# The short foot and diamond head follow the high contrast of the Japanese face.
DIGITS = {
    '1': 'M174 694 Q336 746 433 807 Q491 757 589 734 L543 693 Q531 442 534 258 L544 0 L318 0 Q332 455 320 693 L202 641 Z',
    '2': 'M31 0 Q51 162 247 321 Q434 470 434 629 Q434 757 314 757 Q154 757 76 600 L44 729 Q174 800 343 800 Q628 800 628 602 Q628 447 376 319 Q221 241 155 154 L473 154 L572 236 L667 102 L587 -37 Q533 0 444 0 Z'
}


def build(source):
    data = source.read_bytes()
    if hashlib.sha256(data).hexdigest() != '2fd527ba12b6a44ec30d796d633360da0aeba6c5d4af1304ce12bb4dc15a7dfc':
        raise ValueError('Expected Google Fonts Noto Serif JP 2.003 variable TTF')
    font = TTFont(BytesIO(data), recalcTimestamp=False)
    codes = {n for n in font.getBestCmap() if n <= 0xff or 0x2000 <= n < 0x2700 or
             0x3000 <= n <= 0x30ff or 0xff00 <= n <= 0xffef or chr(n).encode('iso2022_jp', 'ignore')}
    options = subset.Options()
    options.hinting = False
    options.layout_features = []
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    options.name_languages = ['*']
    options.drop_tables += ['vhea', 'vmtx', 'GSUB', 'GPOS', 'GDEF', 'BASE']
    sub = subset.Subsetter(options=options)
    sub.populate(unicodes=codes)
    sub.subset(font)
    instantiateVariableFont(font, {'wght': 900}, inplace=True)
    if 'STAT' in font:
        del font['STAT']
    cmap = font.getBestCmap()
    for ch in '0123456789':
        name = cmap[ord(ch)]
        base = font['glyf'][name]
        pen = TTGlyphPen(None)
        if ch in DIGITS:
            parse_path(DIGITS[ch], pen)
        else:
            sx = 605 / (base.xMax - base.xMin)
            sy = 810 / (base.yMax - base.yMin)
            base.draw(TransformPen(pen, (sx, 0, 0, sy, 45 - sx * base.xMin, -8 - sy * base.yMin)), font['glyf'])
        glyph = pen.glyph()
        glyph.recalcBounds(font['glyf'])
        font['glyf'][name] = glyph
        font['hmtx'][name] = (680, glyph.xMin + (26 if ch == '2' else 0))
    for r in font['name'].names:
        if r.nameID in [1, 3, 4, 6]:
            r.string = 'NOLAB-Score-Mincho'.encode(r.getEncoding())
        elif r.nameID == 2:
            r.string = 'Regular'.encode(r.getEncoding())
    font['OS/2'].usWeightClass = 400
    font.flavor = 'woff2'
    out = Path(__file__).resolve().parents[1] / 'css/fonts/score-mincho.woff2'
    font.save(out)
    web = TTFont(out)
    assert all(ord(c) in web.getBestCmap() for c in '総勝利数敗率0123456789％ー')
    print(len(web.getBestCmap()), out.stat().st_size, hashlib.sha256(out.read_bytes()).hexdigest())


if __name__ == '__main__':
    build(Path(sys.argv[1]))
