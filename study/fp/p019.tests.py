"""Grade p019: verify the learner's Duel.damage/healF/fight with Stainless against a fixed obligations file.

Usage: python3 -I p019.tests.py answer.md
Prints `PASS  name` / `FAIL  name` per check and a final `k/n`. Stages:
  [1] form: Fighter and the three preconditions are untouched, no proof escape hatches
  [2] Stainless: every verification condition of damage, healF, fight is valid (0 invalid, 0 unknown)
  [3] Stainless: the fixed theorems and concrete values in p019.obligations.scala hold
"""
import re
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
VERIFY = HERE.parent / "stainless" / "verify.sh"
OBLIGATIONS = HERE / "p019.obligations.scala"
TIMEOUT = 80

STAGE2 = [("damage", "damage"), ("healF", "healF"), ("fight", "fight")]
STAGE3 = [
    ("specDamage", "damage: 모든 입력에서 hp-d, 0 밑으로 안 내려감 / for all inputs hp-d, floored at 0"),
    ("valueDamageFloor", "damage(Fighter(5,20), 9) == Fighter(0,20)"),
    ("valueDamagePlain", "damage(Fighter(10,20), 3) == Fighter(7,20)"),
    ("specHeal", "healF: 모든 입력에서 hp+n, maxHp 위로 안 올라감 / for all inputs hp+n, capped at maxHp"),
    ("valueHealCap", "healF(Fighter(18,20), 5) == Fighter(20,20)"),
    ("valueHealPlain", "healF(Fighter(10,20), 4) == Fighter(14,20)"),
    ("specFightNil", "fight(f, Nil) == f"),
    ("specFightCons", "fight(f, d :: t) == fight(damage(f, d), t)"),
    ("valueFightSequence", "fight(Fighter(10,20), List(3,4)) == Fighter(3,20)"),
    ("valueFightFloor", "fight(Fighter(5,20), List(3,4,1)) == Fighter(0,20)"),
]
FORM = [
    "[1] 형식: object Duel, 세 함수 시그니처, Fighter 재정의 없음 / form: object Duel, three signatures, no Fighter redefinition",
    "[1] 금지: assume, @extern 등 증명 우회 없음 / no proof escape hatches",
    "[1] 전제조건 고정: d >= 0, n >= 0, ds.forall(_ >= 0) / fixed preconditions",
]

SIGNATURES = [
    "def damage(f: Fighter, d: BigInt): Fighter",
    "def healF(f: Fighter, n: BigInt): Fighter",
    "def fight(f: Fighter, ds: List[BigInt]): Fighter",
]
ALLOWED_REQUIRES = {"d >= 0", "n >= 0", "ds.forall(_ >= 0)"}
ALLOWED_IMPORTS = {"stainless.lang._", "stainless.collection._", "stainless.math._"}
ALLOWED_ANNOTATIONS = {"induct", "tailrec"}
BANNED_WORDS = ["assume", "error", "sorry", "throw", "Unreachable", "???", "package", "unchecked", "ghost"]


def squash(text):
    return re.sub(r"\s+", " ", text)


def extract(body):
    found = re.findall(r"```([^\n]*)\n(.*?)```", body, re.S)
    blocks = [code for info, code in found if info.strip() == "scala"] or [code for _, code in found]
    text = "\n\n".join(blocks) if blocks else body
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return re.sub(r"//[^\n]*", "", text)


def form_checks(code):
    """-> three (ok, detail) results."""
    flat = squash(code)
    problems = []
    if len(re.findall(r"\bobject\s+Duel\b", code)) != 1:
        problems.append("object Duel이 정확히 하나 있어야 함 / exactly one `object Duel`")
    for signature in SIGNATURES:
        if squash(signature) not in flat:
            problems.append(f"시그니처가 바뀜 / signature changed: {signature}")
    if re.search(r"\b(class|object|trait|type|enum)\s+Fighter\b", code):
        problems.append("Fighter는 채점 파일이 정의함 / Fighter is defined by the grader")
    first = (not problems, "; ".join(problems))

    bad = []
    for word in BANNED_WORDS:
        pattern = r"\berror\s*[\[(]" if word == "error" else r"\?\?\?" if word == "???" else rf"\b{word}\b"
        if re.search(pattern, code):
            bad.append(word)
    for name in re.findall(r"@(\w+)", code):
        if name not in ALLOWED_ANNOTATIONS:
            bad.append("@" + name)
    for imported in re.findall(r"^\s*import\s+(\S+)", code, re.M):
        if imported not in ALLOWED_IMPORTS:
            bad.append("import " + imported)
    second = (not bad, "쓸 수 없음 / not allowed: " + ", ".join(sorted(set(bad))))

    requires = [squash(r).strip() for r in re.findall(r"\brequire\s*\(([^\n]*)\)", code)]
    wrong = [r for r in requires if r not in ALLOWED_REQUIRES]
    missing = [r for r in ALLOWED_REQUIRES if r not in requires]
    third = (not wrong and not missing,
             "; ".join(([f"허용되지 않은 require / disallowed: {', '.join(wrong)}"] if wrong else [])
                       + ([f"빠진 require / missing: {', '.join(sorted(missing))}"] if missing else [])))
    return [first, second, third]


ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")


def parse(output):
    """-> (rows {definition: [(kind, status)]}, counterexamples {definition: text}, saw_table)"""
    rows, counter, saw = {}, {}, False
    lines = ANSI.sub("", output).replace("\r", "\n").split("\n")
    for line in lines:
        if line.startswith("║") and re.search(r":\d+:\d+:", line):
            saw = True
            cells = [c for c in re.split(r"\s{2,}", line.strip("║ \t")) if c]
            if len(cells) >= 4:
                rows.setdefault(cells[1], []).append((cells[2], cells[3]))
        if "total:" in line and line.startswith("║"):
            saw = True
    for i, line in enumerate(lines):
        m = re.search(r"Result for '([^']*)' VC for (\w+) @", line)
        if m and i + 1 < len(lines):
            block = [m.group(1)]
            for follow in lines[i + 1:i + 14]:
                if re.match(r"\s+\w+:\s.*->", follow):
                    block.append(follow.strip())
                elif follow.startswith("info") and "Result for" in follow:
                    break
            if len(block) > 1:
                counter.setdefault(m.group(2), " | ".join(block))
    return rows, counter, saw


def bad_rows(rows, name):
    return [r for r in rows.get(name, []) if not (r[1].startswith("valid") or r[1] == "trivial")]


def report():
    answer = Path(sys.argv[1]).read_text()
    code = extract(answer)
    results = []  # (ok, name, detail)

    form = form_checks(code)
    for name, (ok, detail) in zip(FORM, form):
        results.append((ok, name, detail))
    all_stage3 = [(o, d) for o, d in STAGE3]
    skip = "건너뜀: [1]을 먼저 통과해야 함 / skipped: pass [1] first"
    output, failure = "", None
    if all(ok for ok, _ in form):
        with tempfile.TemporaryDirectory(prefix="p019-") as directory:
            work = Path(directory)
            (work / "Obligations.scala").write_text(OBLIGATIONS.read_text())
            (work / "Duel.scala").write_text(code)
            try:
                run = subprocess.run([str(VERIFY), str(work / "Obligations.scala"), str(work / "Duel.scala")],
                                     capture_output=True, text=True, timeout=TIMEOUT, cwd=directory)
                output = run.stdout + "\n" + run.stderr
            except subprocess.TimeoutExpired:
                failure = f"{TIMEOUT}초 안에 끝나지 않음 / did not finish in {TIMEOUT}s"
            except OSError as error:
                failure = f"verify.sh를 실행하지 못함 / could not run verify.sh: {error}"
    else:
        failure = skip

    rows, counter, saw = parse(output) if output else ({}, {}, False)
    if failure is None and not saw:
        errors = [re.sub(r"\S*/(Duel|Obligations)\.scala", r"\1.scala", ANSI.sub("", l).strip()) for l in output.split("\n") if re.search(r"error|Error", l)]
        failure = "컴파일 또는 추출 실패 / compile or extraction failed: " + " | ".join(errors[:4])

    for definition, label in STAGE2:
        if failure:
            results.append((False, f"[2] Stainless {label}", failure))
            continue
        bad = bad_rows(rows, definition)
        detail = "; ".join(f"{kind}: {status}" for kind, status in bad)
        if definition in counter:
            detail += f"  (반례 / counterexample: {counter[definition]})"
        results.append((not bad, f"[2] Stainless {label}", detail))
    for definition, label in STAGE3:
        if failure:
            results.append((False, f"[3] {label}", failure))
            continue
        present = definition in rows
        bad = bad_rows(rows, definition)
        detail = "; ".join(f"{kind}: {status}" for kind, status in bad) if present else "검증 항목이 없음 / no verification conditions"
        results.append((present and not bad, f"[3] {label}", detail))

    passed = 0
    for ok, name, detail in results:
        passed += ok
        print(f"{'PASS' if ok else 'FAIL'}  {name}")
        if not ok and detail:
            print(f"      {detail}")
    print(f"{passed}/{len(results)}")


if __name__ == "__main__":
    try:
        report()
    except (OSError, IndexError) as error:
        print(f"FAIL  grader: {error}")
        print("0/16")
