"""Статический сервер для автотестов: как python -m http.server, но сжимает текстовые файлы gzip
и проверяет If-Modified-Since (как GitHub Pages). Запуск: python gzip_server.py ПОРТ ПАПКА
Устаревший CDN: если рядом с файлом лежит ФАЙЛ.stale, запрос без «?» получает его (старая копия в сети доставки),
а запрос с «?» (уникальный адрес мимо CDN) - настоящий файл."""
import gzip, http.server, os, sys
from email.utils import formatdate, parsedate_to_datetime

TEXT = (".html", ".js", ".css", ".json", ".txt", ".svg")

class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def send_head(self):
        path = self.translate_path(self.path)
        if os.path.isdir(path): path = os.path.join(path, "index.html")
        real = path
        if "?" not in self.path and os.path.isfile(path + ".stale"): path += ".stale"
        if not real.endswith(TEXT) or "gzip" not in self.headers.get("Accept-Encoding", "") or not os.path.isfile(path):
            return super().send_head()
        st = os.stat(path); lm = formatdate(st.st_mtime, usegmt=True)
        ims = self.headers.get("If-Modified-Since")
        if ims:
            try:
                if int(parsedate_to_datetime(ims).timestamp()) >= int(st.st_mtime):
                    self.send_response(304); self.send_header("Last-Modified", lm); self.end_headers(); return None
            except Exception: pass
        data = gzip.compress(open(path, "rb").read(), 6)
        self.send_response(200)
        self.send_header("Content-Type", self.guess_type(real)); self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(data))); self.send_header("Last-Modified", lm)
        self.send_header("Cache-Control", "max-age=600")   # как GitHub Pages
        self.end_headers()
        import io; return io.BytesIO(data)

if __name__ == "__main__":
    os.chdir(sys.argv[2])
    http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
