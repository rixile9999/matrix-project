// Tiny matrix expression evaluator, used to grade formulas by value instead of by text.
// Grammar (Python-like): + - * / @, parentheses, unary minus, postfix .T, norm(X) = column norms as (1×n).
// In + - * /, a (1×n) row broadcasts over an (m×n) matrix.

export type Mat = number[][];
export type Value = number | Mat;
export type Env = Record<string, Value>;
/** name -> [rows, cols] (a random matrix) or a number. */
export type EnvSpec = Record<string, number | [number, number]>;
export type Verdict = { ok: boolean; msg?: string };

const isM = (v: Value): v is Mat => typeof v !== 'number';
export const shapeOf = (v: Value) => (isM(v) ? `(${v.length}×${v[0].length})` : '스칼라');
const same = (a: Mat, b: Mat) => a.length === b.length && a[0].length === b[0].length;
const map2 = (a: Mat, b: Mat, f: (x: number, y: number) => number) => a.map((row, i) => row.map((x, j) => f(x, b[i][j])));
const grow = (row: Mat, n: number): Mat => Array.from({ length: n }, () => row[0]);

function fit(a: Mat, b: Mat): [Mat, Mat] | null {
	if (same(a, b)) return [a, b];
	if (a[0].length !== b[0].length) return null;
	if (b.length === 1) return [a, grow(b, a.length)];
	if (a.length === 1) return [grow(a, b.length), b];
	return null;
}
function add(a: Value, b: Value, s: 1 | -1): Value {
	if (!isM(a) && !isM(b)) return a + s * b;
	const p = isM(a) && isM(b) ? fit(a, b) : null;
	if (p) return map2(p[0], p[1], (x, y) => x + s * y);
	throw new Error(`${s > 0 ? '덧셈' : '뺄셈'}: 모양이 다르다 ${shapeOf(a)} 와 ${shapeOf(b)}`);
}
function mul(a: Value, b: Value): Value {
	if (!isM(a) && !isM(b)) return a * b;
	if (!isM(a)) return (b as Mat).map((r) => r.map((x) => a * x));
	if (!isM(b)) return a.map((r) => r.map((x) => x * b));
	const p = fit(a, b);
	if (p) return map2(p[0], p[1], (x, y) => x * y);
	throw new Error(`\`*\`는 원소별 곱이라 모양이 맞아야 한다 ${shapeOf(a)} * ${shapeOf(b)}. 행렬곱은 \`@\`다.`);
}
function div(a: Value, b: Value): Value {
	if (!isM(b)) return isM(a) ? a.map((r) => r.map((x) => x / b)) : a / b;
	const p = isM(a) ? fit(a, b) : null;
	if (p) return map2(p[0], p[1], (x, y) => x / y);
	throw new Error(`나눗셈: 모양이 맞지 않는다 ${shapeOf(a)} / ${shapeOf(b)}`);
}
function matmul(a: Value, b: Value): Value {
	if (!isM(a) || !isM(b)) throw new Error('`@`는 행렬끼리만 쓴다. 스칼라 곱은 `*`다.');
	if (a[0].length !== b.length) throw new Error(`행렬곱: 모양이 맞지 않는다 ${shapeOf(a)} @ ${shapeOf(b)}`);
	return a.map((r) => b[0].map((_, j) => r.reduce((s, x, k) => s + x * b[k][j], 0)));
}
function transpose(a: Value): Value {
	if (!isM(a)) throw new Error('`.T`는 행렬에만 쓴다.');
	return a[0].map((_, j) => a.map((r) => r[j]));
}
function norm(a: Value): Value {
	if (!isM(a)) throw new Error('`norm`은 행렬에만 쓴다.');
	return [a[0].map((_, j) => Math.sqrt(a.reduce((s, r) => s + r[j] * r[j], 0)))];
}

const TOKEN = /\s*(\.T\b|[A-Za-z_]\w*|\d+\.?\d*|[-+*/@()])/y;
const MAX_LEN = 500;

/** Evaluates `src` with the names in `env`. Throws an Error with a Korean message the learner can act on. */
export function evaluate(src: string, env: Env): Value {
	if (src.length > MAX_LEN) throw new Error('식이 너무 길다.');
	const toks: string[] = [];
	let pos = 0;
	while (pos < src.length && !/^\s*$/.test(src.slice(pos))) {
		TOKEN.lastIndex = pos;
		const m = TOKEN.exec(src);
		if (!m) throw new Error(`읽을 수 없는 문자: "${src.slice(pos).trim()[0]}"`);
		toks.push(m[1]);
		pos = TOKEN.lastIndex;
	}
	let i = 0;
	const close = () => {
		if (toks[i++] !== ')') throw new Error('닫는 괄호가 없다.');
	};
	const primary = (): Value => {
		const t = toks[i++];
		if (t === undefined) throw new Error('식이 중간에 끝났다.');
		if (t === '(') {
			const v = expr();
			close();
			return v;
		}
		if (t === '-') return mul(-1, atom());
		if (/^\d/.test(t)) return Number(t);
		if (t === 'norm' && toks[i] === '(') {
			i++;
			const v = expr();
			close();
			return norm(v);
		}
		if (/^[A-Za-z_]/.test(t)) {
			if (!Object.hasOwn(env, t)) throw new Error(`모르는 이름: ${t}. 쓸 수 있는 이름은 ${Object.keys(env).join(', ')}`);
			return env[t];
		}
		throw new Error(`여기에 올 수 없는 기호: ${t}`);
	};
	const atom = (): Value => {
		let v = primary();
		while (toks[i] === '.T') {
			i++;
			v = transpose(v);
		}
		return v;
	};
	const term = (): Value => {
		let v = atom();
		while (toks[i] === '*' || toks[i] === '/' || toks[i] === '@') {
			const o = toks[i++];
			const w = atom();
			v = o === '*' ? mul(v, w) : o === '/' ? div(v, w) : matmul(v, w);
		}
		return v;
	};
	const expr = (): Value => {
		let v = term();
		while (toks[i] === '+' || toks[i] === '-') {
			const s = toks[i++] === '+' ? 1 : -1;
			v = add(v, term(), s);
		}
		return v;
	};
	const v = expr();
	if (i < toks.length) throw new Error(`여기에 올 수 없는 기호: ${toks[i]}`);
	return v;
}

const EPS = 1e-9;
export function close(a: Value, b: Value): boolean {
	if (isM(a) && isM(b)) return same(a, b) && a.every((r, i) => r.every((x, j) => Math.abs(x - b[i][j]) < EPS));
	return !isM(a) && !isM(b) && Math.abs(a - b) < EPS;
}

export function makeEnv(spec: EnvSpec, rng: () => number = Math.random): Env {
	const rnd = (r: number, c: number): Mat => Array.from({ length: r }, () => Array.from({ length: c }, () => rng() * 2 - 1));
	return Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, Array.isArray(v) ? rnd(v[0], v[1]) : v]));
}

export type ExprSpec = {
	env: EnvSpec;
	a: string; // the model answer, in the same grammar
	wrongs?: [string, string][]; // [expression of a known mistake, message]
	ban?: [string, string]; // [regex source, message]: forms the answer must not use
};

/** Grades `src` against `spec.a` on random inputs. A wrong answer gets the most specific message available. */
export function gradeExpr(src: string, spec: ExprSpec, rng: () => number = Math.random): Verdict {
	if (spec.ban && new RegExp(spec.ban[0]).test(src)) return { ok: false, msg: spec.ban[1] };
	const env = makeEnv(spec.env, rng);
	const want = evaluate(spec.a, env);
	let got: Value;
	try {
		got = evaluate(src, env);
	} catch (e) {
		return { ok: false, msg: e instanceof Error ? e.message : String(e) };
	}
	if (close(got, want)) return { ok: true };
	for (const [w, msg] of spec.wrongs ?? []) {
		try {
			if (close(got, evaluate(w, env))) return { ok: false, msg };
		} catch {
			// this known mistake does not apply
		}
	}
	if (shapeOf(got) !== shapeOf(want)) return { ok: false, msg: `결과 모양이 ${shapeOf(got)}다. ${shapeOf(want)}여야 한다.` };
	return { ok: false, msg: '모양은 맞지만 무작위 값을 넣은 결과가 다르다.' };
}
