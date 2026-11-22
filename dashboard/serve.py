"""
대시보드 실행용 정적 서버 (표준 라이브러리만 사용)

    python serve.py          ->  http://127.0.0.1:5500  (브라우저 자동으로 열림)

예측 서버(api.py, 포트 3000)가 켜져 있으면 실시간 AI 엔진으로,
꺼져 있으면 저장된 AI 예측 결과로 자동 전환됩니다.
"""
import http.server
import socketserver
import webbrowser
from pathlib import Path

PORT = 5500
ROOT = Path(__file__).resolve().parent


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    with socketserver.TCPServer(("127.0.0.1", PORT), Handler) as httpd:
        url = f"http://127.0.0.1:{PORT}"
        print(f"상황판: {url}   (저장된 예측으로 보기: {url}/?mode=demo)")
        webbrowser.open(url)
        httpd.serve_forever()
