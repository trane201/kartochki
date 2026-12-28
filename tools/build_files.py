#!/usr/bin/env python3
"""Собирает files.json: версия сайта и SHA-256 каждого файла из списка APP в sw.js (кроме самого files.json).

По этим суммам service worker проверяет, что скачал все файлы одной версии. Запускать перед каждым коммитом, в котором менялись
файлы сайта: устаревший files.json не даст сайту обновиться (это проверяет tests/unit/files.test.mjs).

    python tools/build_files.py [папка]     папка - где лежит сайт (по умолчанию - этот репозиторий; тесты собирают свои копии)
    python tools/build_files.py --check     только проверить, код 1 - список устарел
"""
import hashlib, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(root, name):
    with open(os.path.join(root, name), encoding="utf-8") as f:
        return f.read()


def build(root=ROOT):
    """Текст files.json для сайта в папке root"""
    sw = read(root, "sw.js")
    arr = lambda name: re.search(rf"const {name} = \[(.*?)\];", sw, re.S).group(1)
    names = [u for u in re.findall(r'"(\./[^"]*)"', arr("APP") + "," + arr("MODULES"))]
    files = {}
    for u in dict.fromkeys(names):
        with open(os.path.join(root, u[2:] or "index.html"), "rb") as f:
            files[u] = hashlib.sha256(f.read()).hexdigest()
    version = re.search(r'APP_VERSION = "([^"]+)"', read(root, "js/util.js")).group(1)
    return json.dumps({"version": version, "files": files}, indent=0) + "\n"


def write(root=ROOT):
    text = build(root)
    with open(os.path.join(root, "files.json"), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    return text


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--check"]
    root = args[0] if args else ROOT
    if "--check" in sys.argv:
        ok = os.path.exists(os.path.join(root, "files.json")) and read(root, "files.json") == build(root)
        print("files.json в порядке" if ok else "files.json устарел: запустите python tools/build_files.py")
        sys.exit(0 if ok else 1)
    print(f"files.json: файлов {len(json.loads(write(root))['files'])}")
