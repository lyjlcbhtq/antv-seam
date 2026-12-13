"""Run the static exhibit locally. No browser is opened."""
import argparse
from functools import partial
import http.server
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]


class Exhibit(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.mjs': 'text/javascript; charset=utf-8',
                      '.js': 'text/javascript; charset=utf-8',
                      '.svg': 'image/svg+xml', '.json': 'application/json'}

    def do_GET(self):
        if self.path == '/__render-test':
            data = (ROOT / 'tests' / 'renderer.html').read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        else:
            super().do_GET()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def log_message(self, fmt, *params):
        if params and len(params) > 1 and str(params[1]) not in ('200', '304'):
            print(fmt % params, file=sys.stderr, flush=True)


if __name__ == '__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--port',type=int,default=45860)
    opt=p.parse_args()
    web=ROOT / 'docs'
    sentinel = (Path(os.environ['CONTEST_SCRATCH']) / 'tmp' / f'seam-{opt.port}-{os.getpid()}.stop'
                if 'CONTEST_SCRATCH' in os.environ else None)
    handler=partial(Exhibit,directory=str(web))
    with http.server.ThreadingHTTPServer(('127.0.0.1',opt.port),handler) as server:
        server.timeout=1
        print(f'Ready at http://127.0.0.1:{opt.port}/',flush=True)
        if sentinel:
            print(f'Stop file: {sentinel.name}',flush=True)
        try:
            while not sentinel or not sentinel.exists():
                server.handle_request()
        except KeyboardInterrupt:
            pass
        finally:
            if sentinel and sentinel.is_file() and sentinel.read_bytes() == b'closed':
                sentinel.unlink()
