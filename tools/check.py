"""全部の検証を1回で行う。1つでも失敗したら、終了コード 1 で終わる

使い方: python tools/check.py
Node.js と、Edge か Chrome が要る。
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def commands():
    for path in sorted(ROOT.glob("**/*.js")):
        name = path.relative_to(ROOT).as_posix()
        yield name, ["node", "--check", name]
    for game in (".", "nariwai"):
        yield f"run_tests.py {game}", [sys.executable, "run_tests.py", game]


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    failed = []
    for name, command in commands():
        print(f"== {name}", flush=True)
        if subprocess.run(command, cwd=ROOT).returncode:
            failed.append(name)
    print("失敗: " + ", ".join(failed) if failed else "OK すべて通りました")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
