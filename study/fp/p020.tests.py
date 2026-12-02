"""p020 채점기 / grader. python3 -I p020.tests.py <answer.md>

제출한 Scala 블록을 `object Learner`로 감싸 p020.obligations.scala와 함께 study/stainless/verify.sh로 검증한다.
Wraps the submitted Scala block in `object Learner` and verifies it with p020.obligations.scala through study/stainless/verify.sh.
Stainless가 한 번 돌고, 결과를 단계별로 나눠 PASS/FAIL로 낸다. / One Stainless run, reported per stage as PASS/FAIL lines.
"""
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
OBLIGATIONS = HERE / "p020.obligations.scala"
VERIFY = HERE.parent / "stainless" / "verify.sh"
TIMEOUT = 75  # 채점기 제한 90초보다 짧게 / shorter than the 90-second grader limit

CASES = [
    ("case1", "[1] Ask: 번호 next를 대기로 올리고 next + 1 / Ask waits on next and bumps it"),
    ("case2", "[1] 대기 중인 번호의 Reply: 글을 앞에 붙이고 대기를 비운다 / Reply to the pending id shows its text and clears pending"),
    ("case3", "[1] 다른 번호의 Reply는 상태를 바꾸지 않는다 / a Reply with another id changes nothing"),
    ("case4", "[1] 대기가 없을 때의 Reply는 상태를 바꾸지 않는다 / a Reply with nothing pending changes nothing"),
    ("case5", "[1] Ask를 두 번: 새 번호로 대기가 바뀐다 / a second Ask replaces the pending id"),
    ("case6", "[1] 다시 Ask한 뒤 옛 Reply는 무시되고 새 Reply만 받아들여진다 / after a re-Ask only the new Reply counts"),
    ("case7", "[1] 새 글이 앞에 쌓인다 / newest text goes first"),
]
STAGE2 = ("[2] staleIgnored: 늦은 응답은 상태를 바꾸지 않는다 / a late reply changes nothing", "staleIgnored", "staleCheck")
STAGE3 = ("[3] duplicateIgnored: 중복 응답은 한 번과 같다 / a duplicate reply equals one", "duplicateIgnored", "duplicateCheck")
TOTAL = len(CASES) + 2

ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")

HEADER = (
    "import stainless.lang._\nimport stainless.collection._\n"
    "object Learner {\n  import stainless.lang._\n  import stainless.collection._\n  import Screens._\n"
)


def extract(text):
    blocks = re.findall(r"```[^\n]*\n(.*?)\n?```", text, re.S)
    return "\n\n".join(blocks) if blocks else text


def strip_comments(code):
    code = re.sub(r"/\*.*?\*/", "", code, flags=re.S)
    return re.sub(r"//[^\n]*", "", code)


def squash(code):
    return re.sub(r"\s+", "", code)


def form_problems(code):
    bare = strip_comments(code)
    problems = []
    if re.search(r"@\s*\w", bare):
        problems.append("어노테이션(@…)은 쓸 수 없다 / annotations are not allowed")
    for word, why in [(r"\bassume\b", "assume"), (r"\bsorry\b", "sorry"), (r"\bpackage\b", "package"), (r"\bthrow\b", "throw"),
                      (r"\berror\s*\[", "error[…]"), (r"\?\?\?", "???"), (r"\bvar\b", "var"), (r"\bwhile\b", "while"),
                      (r"\bextern\b", "extern"), (r"\bchoose\b", "choose")]:
        if re.search(word, bare):
            problems.append(f"쓸 수 없는 구문 / not allowed: {why}")
    for line in bare.splitlines():
        m = re.match(r"\s*import\s+(.*)", line)
        if m and squash(m.group(1)) not in ("stainless.lang._", "stainless.collection._"):
            problems.append(f"허용되지 않는 import / import not allowed: {m.group(1).strip()}")
    m = re.search(r"\b(class|object|trait|type|enum)\s+(Screen|Msg|Ask|Reply|Screens|Learner|Obligations)\b", bare)
    if m:
        problems.append(f"고정된 타입은 다시 정의하지 않는다 / do not redefine {m.group(2)}")
    flat = squash(bare)
    stale = re.search(r"defstaleIgnored\(s:Screen,id:BigInt,t:String\):Unit=\{require\(s\.pending!=Some\(id\)\).*?\}\.ensuring\(_=>update\(s,Reply\(id,t\)\)==s\)", flat)
    dup = re.search(r"defduplicateIgnored\(s:Screen,id:BigInt,t:String\):Unit=\{.*?\}\.ensuring\(_=>update\(update\(s,Reply\(id,t\)\),Reply\(id,t\)\)==update\(s,Reply\(id,t\)\)\)", flat)
    if not stale or flat.count("defstaleIgnored") != 1:
        problems.append("staleIgnored의 시그니처·require·ensuring은 문제의 문장 그대로여야 한다 / staleIgnored must keep the given signature, require and ensuring")
    if not dup or flat.count("defduplicateIgnored") != 1:
        problems.append("duplicateIgnored의 시그니처·ensuring은 문제의 문장 그대로여야 한다 / duplicateIgnored must keep the given signature and ensuring")
    if flat.count("defupdate") != 1:
        problems.append("update는 정확히 하나 정의한다 / define exactly one update")
    return problems


def parse(output):
    text = ANSI.sub("", output).replace("\r", "\n")
    rows = {}  # (file, name) -> [(line:col, kind, status)]
    for line in text.splitlines():
        m = re.match(r"^║\s*(\S+\.scala):(\d+:\d+):\s+(\S+)\s+(.+?)\s{2,}(\w+)\b", line)
        if m:
            rows.setdefault((Path(m.group(1)).name, m.group(3)), []).append((m.group(2), m.group(4).strip(), m.group(5)))
    examples = {}
    lines = text.splitlines()
    for i, line in enumerate(lines):
        m = re.search(r"Result for '([^']*)' VC for (\w+) @(\d+:\d+):", line)
        if m:
            body = []
            for nxt in lines[i + 1:]:
                if "Result for" in nxt:
                    nxt = nxt.split(" - Result for")[0]
                    if nxt.strip():
                        body.append(nxt.rstrip())
                    break
                if not nxt.strip() or re.match(r"info|[┌╔╟╚║]|-- ", nxt):
                    break
                body.append(nxt.rstrip())
            while body and body[-1].strip() in ("Found counter-example:", "(Empty model)"):
                body.pop()
            examples.setdefault(m.group(2), []).append("\n".join(body[:8]))
    return rows, examples


def verdict(rows, file, names):
    found = [r for n in names for r in rows.get((file, n), [])]
    if not found:
        return None
    bad = [r for r in found if r[2] not in ("valid", "trivial")]
    return "pass" if not bad else "fail"


def main():
    code = extract(Path(sys.argv[1]).read_text())
    results = []  # (ok, label, detail)

    def finish(reason, detail=""):
        for _, label in CASES:
            results.append((False, label, reason))
        for label, *_ in (STAGE2, STAGE3):
            results.append((False, label, reason))
        report(results, detail)

    problems = form_problems(code)
    if problems:
        finish("형식 위반 / form: " + "; ".join(problems))
        return
    work = Path(tempfile.mkdtemp(prefix="p020-"))
    try:
        (work / "Learner.scala").write_text(HEADER + code + "\n}\n")
        shutil.copyfile(OBLIGATIONS, work / "Obligations.scala")
        try:
            run = subprocess.run([str(VERIFY), str(work / "Learner.scala"), str(work / "Obligations.scala")],
                                 cwd=work, capture_output=True, text=True, timeout=TIMEOUT)
            output = run.stdout + run.stderr
        except subprocess.TimeoutExpired:
            finish(f"검증이 {TIMEOUT}초 안에 끝나지 않았다 / verification did not finish in {TIMEOUT}s")
            return
        rows, examples = parse(output)
        if not rows:
            errors = [l for l in ANSI.sub("", output).splitlines() if re.search(r"Error|error|\|", l)][:10]
            finish("컴파일되지 않거나 Stainless가 받아들이지 않았다 / does not compile or is outside the Stainless subset",
                   "\n".join(errors).replace(str(work), "."))
            return
        helper_bad = [(n, r) for (f, n), rs in rows.items() if f == "Learner.scala" and n not in ("staleIgnored", "duplicateIgnored") for r in rs if r[2] not in ("valid", "trivial")]
        for name, label in CASES:
            v = verdict(rows, "Obligations.scala", [name])
            if helper_bad:
                results.append((False, label, f"{helper_bad[0][0]}의 검증 조건이 성립하지 않는다 / a condition of {helper_bad[0][0]} does not hold ({helper_bad[0][1][1]})"))
            elif v == "pass":
                results.append((True, label, ""))
            else:
                ex = (examples.get(name) or [""])[0]
                results.append((False, label, "성립하지 않거나 확인하지 못했다 / does not hold or was not checked" + (("\n" + ex) if ex else "")))
        for label, lemma, fixed in (STAGE2, STAGE3):
            mine = verdict(rows, "Learner.scala", [lemma])
            theirs = verdict(rows, "Obligations.scala", [fixed])
            if mine == "pass" and theirs == "pass":
                results.append((True, label, ""))
            else:
                ex = (examples.get(lemma) or examples.get(fixed) or [""])[0]
                what = "정리를 찾지 못했다 / lemma not found" if mine is None else "증명되지 않았다 / not proved"
                results.append((False, label, what + (("\n" + ex) if ex else "")))
        report(results, "")
    finally:
        shutil.rmtree(work, ignore_errors=True)


def report(results, detail):
    for ok, label, why in results:
        if ok:
            print(f"PASS  {label}")
        else:
            lines = why.splitlines()
            print(f"FAIL  {label}" + (f"  — {lines[0]}" if lines else ""))
            for extra in lines[1:]:
                print(f"      {extra}")
    if detail:
        print(detail)
    print(f"{sum(1 for r in results if r[0])}/{TOTAL}")
    sys.exit(0 if all(r[0] for r in results) else 1)


if __name__ == "__main__":
    main()
