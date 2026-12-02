"""Grade p018: verify the learner's two lemmas with Stainless against a fixed obligations file.

Usage: python3 -I p018.tests.py answer.md
Prints `PASS  name` / `FAIL  name` per check and a final `k/n`. Stages:
  [1] no forbidden constructs (proof escape hatches, library lemmas, redefining sumOf)
  [2] the two lemma statements are unchanged
  [3] sumAppend verifies
  [4] mapFusion verifies
Each lemma is verified in its own Stainless run (the other lemma is @ignore'd by the grader), together with the
obligation in p018.obligations.scala that calls the learner's lemma, so a weakened or vacuous lemma cannot pass.
An answer whose proof Stainless cannot finish is cut off after TIMEOUT seconds and fails.
"""
import os
import re
import signal
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
VERIFY = (HERE.parent / "stainless" / "verify.sh").resolve()
OBLIGATIONS = HERE / "p018.obligations.scala"
STALL = 15    # seconds without any sign of Stainless before a run is restarted
TIMEOUT = 55  # seconds per Stainless run; both runs go in parallel, so a whole grade stays under a minute (a correct answer takes about 10)

# The two fixed statements, whitespace removed. The `}` makes sure the ensuring belongs to the lemma body.
SIG_A = "defsumAppend(a:List[BigInt],b:List[BigInt]):Unit="
ENS_A = "}.ensuring(_=>sumOf(a++b)==sumOf(a)+sumOf(b))"
SIG_B = "defmapFusion[A,B,C](xs:List[A],f:A=>B,g:B=>C):Unit="
ENS_B = "}.ensuring(_=>xs.map(f).map(g)==xs.map(x=>g(f(x))))"

FORBIDDEN = [
    (r"\bListSpecs\b", "ListSpecs"),
    (r"\bassume\b", "assume"),
    (r"\bsorry\b", "sorry"),
    (r"\bUnreachable\b", "Unreachable"),
    (r"\bthrow\b", "throw"),
    (r"\berror\s*\[", "error[...]"),
    (r"\?\?\?", "???"),
    (r"\bwhile\b", "while"),
    (r"\b(def|val|lazy\s+val|var)\s+sumOf\b", "sumOf 재정의 / redefining sumOf"),
    (r"\b(class|object|trait|type|enum)\s+(List|Cons|Nil|BigInt|Obligations)\b", "표준 타입 재정의 / redefining a standard type"),
]
ALLOWED_ANNOTATIONS = {"induct", "tailrec"}
ALLOWED_IMPORTS = {"stainless.lang._", "stainless.collection._", "stainless.math._", "stainless.proof._"}
ANNOTATION = re.compile(r"(?<![\w)\]])@(?! )([\w.]+)")

ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")


def extract(text):
    blocks = re.findall(r"```(?:scala)?[ \t]*\n(.*?)\n[ \t]*```", text, re.S)
    return "\n".join(blocks) if blocks else text


def strip_comments(code):
    code = re.sub(r"/\*.*?\*/", "", code, flags=re.S)
    return re.sub(r"//[^\n]*", "", code)


def squash(code):
    return re.sub(r"\s+", "", code)


def obligation(name):
    """The `//@@ name` ... `//@@ end` slice of the obligations file, plus everything outside any slice."""
    keep, inside, wanted = [], False, False
    for line in OBLIGATIONS.read_text().split("\n"):
        mark = re.match(r"\s*//@@ (\w+)", line)
        if mark:
            inside, wanted = mark[1] != "end", mark[1] == name
            continue
        if not inside or wanted:
            keep.append(line)
    return "\n".join(keep)


def run_verify(tmp):
    """Run verify.sh in tmp. -> (output, exit code, timed out). The build tool sometimes stalls before Stainless starts
    (a repository metadata check); a run that shows no sign of Stainless after STALL seconds is restarted (up to twice, within the deadline)."""
    deadline = time.monotonic() + TIMEOUT
    for attempt in range(3):
        proc = subprocess.Popen(
            [str(VERIFY), "Lemmas.scala", "Obligations.scala"], cwd=tmp, stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
        chunks = []
        reader = threading.Thread(target=lambda: chunks.extend(iter(lambda: os.read(proc.stdout.fileno(), 4096), b"")), daemon=True)
        reader.start()
        started = time.monotonic()
        stalled = False
        while proc.poll() is None and time.monotonic() < deadline:
            time.sleep(0.2)
            if time.monotonic() - started > STALL and not re.search(r"Preprocessing|Running phase|Verifying", b"".join(chunks).decode("utf-8", "replace")):
                stalled = True
                break
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()
            reader.join(timeout=2)
            if stalled:
                continue
            return b"".join(chunks).decode("utf-8", "replace"), None, True
        reader.join(timeout=5)
        return b"".join(chunks).decode("utf-8", "replace"), proc.returncode, False
    return "", None, True


def verify(name, code, other):
    """Verify one lemma in a temporary directory. Returns (ok, detail)."""
    ignore = re.compile(rf"^([ \t]*)(def {other}\b)", re.M)
    if not ignore.search(code):
        return False, f"def {other} 를 찾지 못함 / def {other} not found"
    marked = ignore.sub(r"\1@stainless.annotation.ignore\n\1\2", code, count=1)
    answer = "import stainless.lang._\nimport stainless.collection._\n\n" + marked + "\n"
    with tempfile.TemporaryDirectory(prefix="p018-") as tmp:
        Path(tmp, "Lemmas.scala").write_text(answer)
        Path(tmp, "Obligations.scala").write_text(obligation(name))
        out, code_, timed_out = run_verify(tmp)
        if timed_out:
            return False, (f"{TIMEOUT}초 안에 끝나지 않음: 증명도 반례도 못 찾고 계속 돈다. 귀납 가정(재귀 호출)이 빠지지 않았는지 / "
                           f"no verdict within {TIMEOUT}s: the solver keeps searching. Is the induction hypothesis (recursive call) missing?")
    out = ANSI.sub("", out).replace("\r", "\n")
    total = re.search(r"total:\s*(\d+)\s+valid:\s*(\d+).*?invalid:\s*(\d+)\s+unknown:\s*(\d+)", out)
    holds = re.search(rf"{name}Holds\s+postcondition\s+valid", out)
    if code_ == 0 and total and total[3] == "0" and total[4] == "0" and holds:
        return True, f"{total[2]}/{total[1]} VC"
    lines = out.split("\n")
    detail = []
    for i, line in enumerate(lines):
        if "Found counter-example" in line or "Result for" in line:
            detail += [l.strip() for l in lines[max(0, i - 1):i + 4] if l.strip()]
            break
    if total:
        detail.append(f"invalid {total[3]}, unknown {total[4]}")
    if not detail:  # compile error or the like
        errs = [l.strip() for l in lines if re.search(r"-- (\[E\d+\] )?(Syntax |Type |Not Found |Reference )?(Error|Warning)", l) or "error" in l.lower()]
        detail = [re.sub(r"\S*/(Lemmas|Obligations)\.scala", r"\1.scala", e) for e in errs[:4]] or ["검증을 시작하지 못함 / verification did not run"]
    return False, " | ".join(detail[:6])


def main(path):
    try:
        text = Path(path).read_text()
    except OSError as error:
        print(f"FAIL  grader: {error}")
        print("0/4")
        return
    code = extract(text)
    plain = strip_comments(code)
    squashed = squash(plain)
    results = []

    def report(ok, name, detail=""):
        results.append(ok)
        print(("PASS  " if ok else "FAIL  ") + name)
        if detail and not ok:
            print("      " + detail)

    # [1] forbidden constructs
    found = [label for pattern, label in FORBIDDEN if re.search(pattern, plain)]
    found += ["@" + a for a in ANNOTATION.findall(plain) if a not in ALLOWED_ANNOTATIONS]
    found += ["import " + i for i in re.findall(r"^\s*import\s+(\S+)", plain, re.M) if i not in ALLOWED_IMPORTS]
    empty = not plain.strip()
    if not empty and len(re.findall(r"\bobject\s+Lemmas\b", plain)) != 1:
        found.append("object Lemmas가 정확히 하나 있어야 함 / exactly one `object Lemmas`")
    report(not found and not empty, "[1] 금지 구문 없음 / no forbidden constructs",
           "빈 답 / empty answer" if empty else "사용 금지 / not allowed: " + ", ".join(found))
    clean = not found and not empty

    # [2] statements unchanged
    missing = []
    for sig, ens, label in ((SIG_A, ENS_A, "sumAppend"), (SIG_B, ENS_B, "mapFusion")):
        if squashed.count(sig) != 1 or squashed.count(ens) != 1:
            missing.append(label)
    report(not missing and not empty, "[2] 두 정리의 문장이 그대로 / both statements unchanged",
           "시그니처나 ensuring이 달라졌거나 없음 / signature or ensuring changed or missing: " + ", ".join(missing))

    # [3], [4] verification, in parallel
    outcome = {}
    todo = (("sumAppend", "mapFusion", "[3] sumAppend 검증 / sumAppend verified"),
            ("mapFusion", "sumAppend", "[4] mapFusion 검증 / mapFusion verified"))
    if clean:
        def work(name, other):
            outcome[name] = verify(name, code, other)
        threads = [threading.Thread(target=work, args=(n, o)) for n, o, _ in todo if n not in missing]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
    for name, _, label in todo:
        if name in outcome:
            ok, detail = outcome[name]
            report(ok, label, detail)
        else:
            report(False, label, "문장이 바뀌었거나 금지 구문이 있어 검증하지 않음 / not verified: statement changed or forbidden construct")
    print(f"{sum(results)}/{len(results)}")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        main(sys.argv[1])
    else:
        print("FAIL  grader: answer path missing")
        print("0/4")
