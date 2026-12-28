"""Serves this folder at http://localhost:8123, to this computer only. Needs Python 3, nothing to install."""
import http.server, os, sys, webbrowser
from functools import partial

PORT = 8123
ROOT = os.path.dirname(os.path.abspath(__file__))


class Handler(http.server.SimpleHTTPRequestHandler):
    # Set here because Windows can report the wrong type for scripts, and the browser then refuses them.
    extensions_map = {"": "application/octet-stream", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                      ".mjs": "text/javascript; charset=utf-8", ".mp4": "video/mp4",
                      ".css": "text/css; charset=utf-8", ".woff2": "font/woff2",
                      ".wasm": "application/wasm", ".json": "application/json"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"


try:
    server = Server(("127.0.0.1", PORT), partial(Handler, directory=ROOT))
except OSError:
    sys.exit(f"Port {PORT} is already in use. Motion Tracker may already be running: http://localhost:{PORT}")
print(f"Motion Tracker is running at http://localhost:{PORT}\nClose this window to stop it.", flush=True)
if sys.argv[1:] == ["open"]:
    webbrowser.open(f"http://localhost:{PORT}")
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
