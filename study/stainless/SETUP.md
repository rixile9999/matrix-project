# Stainless environment / Stainless 환경

## Run / 실행

From `study/`, verify the existing example:
현재 `study/`에서 기존 예제를 검증한다.

```sh
./stainless/verify.sh
```

Pass explicit Scala files to verify your own code. Paths are relative to your current directory; multiple files are accepted.
다른 코드는 Scala 파일을 명시한다. 경로는 현재 디렉토리 기준이며 여러 파일을 지정할 수 있다.

```sh
./stainless/verify.sh stainless/p001.example.scala
```

Inside `study/stainless/`, use `./verify.sh`. Do not compile the entire study directory: it contains independent exercises and runtime test harnesses.
`study/stainless/` 안에서는 `./verify.sh`를 쓴다. 전체 study 디렉토리는 독립된 문제와 실행 검사 코드를 포함하므로 통째로 컴파일하지 않는다.

## Dependencies / 의존성

- Scala CLI 1.18.0 and Java 21 were checked locally. / 로컬에서 Scala CLI 1.18.0과 Java 21을 확인했다.
- `project.scala` pins Stainless 0.11.0 and its required Scala compiler. / `project.scala`에서 Stainless 0.11.0과 필요한 Scala 컴파일러를 고정한다.
- Dependencies are downloaded and cached automatically; native Z3 is included on this macOS ARM64 machine. / 의존성은 자동으로 다운로드·캐시되며 이 macOS ARM64 환경에는 native Z3가 포함된다.
- Keep the existing Coursier-managed Scala installation. No global Stainless executable or PATH change is needed. / 기존 Coursier 관리 Scala를 사용한다. 전역 Stainless 실행 파일이나 PATH 변경은 필요 없다.
- Update compiler and plugin versions together according to the release instructions, then rerun verification. / 릴리스 지침에 따라 컴파일러와 플러그인 버전을 함께 변경하고 다시 검증한다.

[Official release configuration / 공식 릴리스 설정](https://github.com/epfl-lara/stainless/releases/tag/v0.11.0)

## Verification evidence / 검증 기록

2026-11-28, Stainless 0.11.0, nativez3:

- `p001.example.scala`: 3 valid conditions, 0 invalid, 0 unknown; postcondition and addition/subtraction overflow checks. / 사후조건과 덧셈·뺄셈 오버플로 검사 3개 통과.
- A temporary function returning `n` while promising `result > n` produced an invalid postcondition and exit code 1. / `n`을 반환하면서 `result > n`을 보장한다고 한 임시 함수는 반례와 종료 코드 1을 반환했다.
- `-Werror` converts compiler warnings, including the observed verification failure, into a failed build. Still inspect the verification summary and scope; compilation alone is not evidence that every intended function was checked. / `-Werror`로 확인된 검증 실패 경고를 빌드 실패로 처리한다. 검증 요약과 대상을 함께 확인한다. 컴파일만으로 모든 의도한 함수가 검증되었다고 판단하지 않는다.

## Web frontend / 웹 프런트엔드

The [study frontend](../frontend/README.md) shares pure Scala source between a JVM verification build and a Scala.js frontend build. UI, DOM, storage and network adapters remain outside that pure core. This directory provides the independent JVM exercise setup.
[study 프런트엔드](../frontend/README.md)는 순수 Scala 소스를 JVM 검증 빌드와 Scala.js 프런트엔드 빌드에서 공유한다. UI·DOM·저장소·통신 어댑터는 순수 로직 밖에 둔다. 이 디렉토리는 별도의 JVM 학습 환경을 제공한다.

Before integration, check compiler compatibility, Scala.js support for every runtime dependency, and the semantics of numeric and platform-specific operations. A JVM proof does not establish DOM, network, browser integration or JavaScript backend correctness. Avoid copying the core into separate implementations.
통합 전에 컴파일러 호환성, 런타임 의존성의 Scala.js 지원, 수치·플랫폼 연산의 의미를 확인한다. JVM 검증으로 DOM·네트워크·브라우저 연결이나 JavaScript 백엔드의 정확성까지 증명되지는 않는다. 핵심 코드를 별도 구현으로 복제하지 않는다.
