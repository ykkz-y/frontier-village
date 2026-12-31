"""ヘッドレスの Edge / Chrome で tests/test.html を開き、結果を表示する。

python run_tests.py          # 辺境村の復興記
python run_tests.py nariwai  # 荒地の生業
"""
from __future__ import annotations

import re
import shutil
import subprocess
import sys
import tempfile
from html import unescape
from pathlib import Path

BROWSERS = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    "msedge",
    "google-chrome",
    "chromium",
]


def find_browser() -> str:
    for b in BROWSERS:
        if Path(b).exists() or shutil.which(b):
            return b
    sys.exit("Edge か Chrome が見つからない")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    game_dir = Path(__file__).parent / (sys.argv[1] if len(sys.argv) > 1 else ".")
    page = (game_dir / "tests" / "test.html").resolve().as_uri()
    with tempfile.TemporaryDirectory() as profile:
        dom = subprocess.run(
            [find_browser(), "--headless", "--disable-gpu", f"--user-data-dir={profile}", "--dump-dom", page],
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=300,
        ).stdout
    m = re.search(r'<pre id="out">(.*?)</pre>', dom, re.S)
    if not m:
        print(dom[:2000])
        return 1
    text = unescape(m.group(1))
    print(text)
    return 0 if "PASSED" in text.splitlines()[-1] else 1


if __name__ == "__main__":
    sys.exit(main())
