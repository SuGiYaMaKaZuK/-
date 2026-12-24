"""Build the private title face with fonttools[woff] from the author's v0.04 Kana A.
Usage: python tools/build-impact-font.py /path/to/851CHIKARA-DZUYOKU_kanaA_004.ttf
See css/fonts/README.txt for source, terms and details of the conversion.
"""
import hashlib
from io import BytesIO
from pathlib import Path
import sys
from fontTools import subset
from fontTools.ttLib import TTFont


def build(source):
    data = source.read_bytes()
    if hashlib.sha256(data).hexdigest() != '8ed0a61010d19efd0b9cb59e6cb114cd1a25fe4a67c9dfb47288aeca78beec70':
        raise ValueError('Expected 851CHIKARA-DZUYOKU_kanaA_004.ttf from pm85122.onamae.jp')
    font = TTFont(BytesIO(data), recalcTimestamp=False)
    # The original cmap maps more than 11,000 characters to empty glyphs.
    # Leave those out so the browser can select the Japanese fallback face.
    cmap = font.getBestCmap()
    codes = {cp for cp, name in cmap.items() if font['glyf'][name].numberOfContours}
    assert len(codes) == 3859
    codes.update((32, 0xA0, 0x3000))
    options = subset.Options()
    options.hinting = False
    options.bidi_closure = False
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6]
    options.name_languages = ['*']
    options.drop_tables += ['mort', 'GSUB', 'vhea', 'vmtx']
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=codes)
    subsetter.subset(font)
    # Avoid name collisions with a copy installed on the editing computer.
    for record in font['name'].names:
        if record.nameID in (1, 3, 4, 6):
            record.string = 'NOLAB-851Chikara-A'.encode(record.getEncoding())
    font.flavor = 'woff2'
    output = Path(__file__).resolve().parents[1] / 'css/fonts/851-chikara-a.woff2'
    output.parent.mkdir(parents=True, exist_ok=True)
    font.save(output)
    # Confirm that compression preserved advances and every contour point.
    web = TTFont(output)
    mapping = web.getBestCmap()
    assert set(mapping) == codes
    for cp, name in mapping.items():
        original = cmap[cp]
        assert web['hmtx'][name] == font['hmtx'][original]
        assert web['glyf'][name].getCoordinates(web['glyf']) == font['glyf'][original].getCoordinates(font['glyf'])
    print(output.name, output.stat().st_size, hashlib.sha256(output.read_bytes()).hexdigest())


if __name__ == '__main__':
    build(Path(sys.argv[1]))
