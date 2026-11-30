"""KOKA=/path/to/koka python3 study/koka/p001.tests.py answer.md"""
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

cases = [(5, 2, 3), (5, 5, 0), (5, 8, 0), (0, 0, 0), (0, 3, 0), (8, 0, 8)]
answer = Path(sys.argv[1]).read_text()
blocks = re.findall(r"```(?:koka|kk)?\s*\n(.*?)```", answer, re.S)
source = "\n".join(blocks) if blocks else answer
with tempfile.TemporaryDirectory(prefix="koka-p001-") as directory:
    path = Path(directory)
    checks = "\n".join(f"  println(remaining({limit}, {used}))" for limit, used, _ in cases)
    (path / "check.kk").write_text(source + "\nfun main() {\n" + checks + "\n}\n")
    subprocess.run([os.environ.get("KOKA", "koka"), "--builddir=" + str(path / "build"), "-o", str(path / "check"), str(path / "check.kk")], cwd=path, check=True)
    result = subprocess.run([str(path / "check")], capture_output=True, text=True, check=True)
    expected = [str(value) for _, _, value in cases]
    assert result.stdout.splitlines() == expected, f"expected {expected}, got {result.stdout!r}"
    print("6 cases passed")
