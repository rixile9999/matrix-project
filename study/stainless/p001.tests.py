"""Validate a learner-provided counterexample; run from any working directory."""
import json
from pathlib import Path
import re
import sys


def check(text):
    fenced = re.search(r"```(?:json)?\s*\n(.*?)\n```", text, re.S)
    answer = json.loads(fenced.group(1) if fenced else text)
    keys = {"limit", "used", "actual", "expected"}
    if not isinstance(answer, dict) or set(answer) != keys:
        raise ValueError("필요한 키 / Required keys: limit, used, actual, expected")
    if any(type(answer[k]) is not int for k in keys):
        raise ValueError("모든 값은 정수 / All values must be integers")
    limit, used, actual, expected = (answer[k] for k in ("limit", "used", "actual", "expected"))
    if not 0 <= used <= limit <= 100:
        raise ValueError("허용 입력 범위 밖 / Input violates the precondition")
    if actual != 0 or not actual >= 0:
        raise ValueError("구현의 반환값을 확인 / Check the implementation's result")
    if expected != limit - used:
        raise ValueError("요구사항의 반환값을 확인 / Check the required result")
    if actual == expected:
        raise ValueError("반례가 아님 / This input is not a counterexample")


if __name__ == "__main__":
    try:
        check(Path(sys.argv[1]).read_text())
    except (ValueError, OSError, IndexError) as error:
        print(f"FAIL: {error}")
        sys.exit(1)
    print("PASS: valid input, satisfied postcondition, violated requirement")
