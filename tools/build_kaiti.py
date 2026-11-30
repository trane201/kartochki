"""Нарезка шрифта AR PL KaitiM GB (楷体, лицензия Arphic Public License) на части WOFF2 по unicode-range.

Запуск:
    pip install fonttools brotli
    python tools/build_kaiti.py gkai00mp.ttf SUBTLEX-CH-CHR.json

  gkai00mp.ttf          - AR PL KaitiM GB 2.11 (npm-пакет @fontpkg/ar-pl-kaiti-m-gb или Debian fonts-arphic-gkai00mp)
  SUBTLEX-CH-CHR.json   - частотность иероглифов (npm-пакет subtlex-ch-chr), нужна только для порядка нарезки

Иероглифы сортируются по частотности и режутся на части по CHUNK знаков: самые частые знаки
оказываются в первых частях, поэтому обычному уроку хватает нескольких небольших файлов.
Результат: fonts/kaiti/kaiti-NN.woff2 и fonts/kaiti/kaiti.css (@font-face с unicode-range).
"""
import datetime, io, json, os, sys
from fontTools.ttLib import TTFont
from fontTools import subset

CHUNK = 150
FAMILY = "AR PL KaitiM GB Web"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "fonts", "kaiti")


def ranges(cps):
    cps = sorted(cps); out = []; start = prev = cps[0]
    for c in cps[1:] + [None]:
        if c is not None and c == prev + 1: prev = c; continue
        out.append(f"U+{start:x}" if start == prev else f"U+{start:x}-{prev:x}")
        if c is not None: start = prev = c
    return ", ".join(out)


def main(src, freq_json):
    os.makedirs(OUT, exist_ok=True)
    cmap = TTFont(src).getBestCmap()
    han = [c for c in cmap if 0x3400 <= c <= 0x9fff]
    freq = [x["Character"] for x in json.load(open(freq_json, encoding="utf-8"))["data"]]
    rank = {ord(ch): i for i, ch in enumerate(freq) if len(ch) == 1}
    han.sort(key=lambda c: (rank.get(c, 10**9), c))   # частые - вперёд, остальные - по коду
    chunks = [han[i:i + CHUNK] for i in range(0, len(han), CHUNK)]
    today = datetime.date.today().isoformat()
    note = (f"Modified {today} for the Kartochki site (github.com/trane201/kartochki): "
            f"subset of AR PL KaitiM GB 2.11 split into WOFF2 parts by unicode-range, hinting and bitmaps removed. "
            f"Licensed under the Arphic Public License (ARPHICPL.TXT).")
    css = [f"/* AR PL KaitiM GB (文鼎ＰＬ简中楷) - Arphic Public License, см. fonts/kaiti/ARPHICPL.TXT.\n"
           f"   Нарезано tools/build_kaiti.py: {len(chunks)} частей по unicode-range, браузер качает только нужные. */"]
    total = 0
    for n, cps in enumerate(chunks):
        o = subset.Options(); o.flavor = "woff2"; o.hinting = False; o.name_IDs = ["*"]; o.name_languages = ["*"]
        o.drop_tables += ["EBDT", "EBLC", "EBSC", "gasp", "hdmx", "LTSH", "VDMX", "mort"]
        f = TTFont(src); s = subset.Subsetter(o); s.populate(unicodes=cps); s.subset(f)
        for rec in f["name"].names:                       # заметка об изменении (условие 2a лицензии)
            if rec.nameID == 5: rec.string = rec.toUnicode() + "; kartochki subset " + today
        f["name"].setName(note, 10, 3, 1, 0x409)
        f.flavor = "woff2"; buf = io.BytesIO(); f.save(buf)
        name = f"kaiti-{n:02d}.woff2"
        open(os.path.join(OUT, name), "wb").write(buf.getvalue()); total += len(buf.getvalue())
        css.append("@font-face{font-family:'%s';font-style:normal;font-weight:400;font-display:swap;"
                   "src:url('%s') format('woff2');unicode-range:%s}" % (FAMILY, name, ranges(cps)))
    open(os.path.join(OUT, "kaiti.css"), "w", encoding="utf-8").write("\n".join(css) + "\n")
    print(f"{len(han)} иероглифов, {len(chunks)} частей, всего {total/1048576:.2f} МБ")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
