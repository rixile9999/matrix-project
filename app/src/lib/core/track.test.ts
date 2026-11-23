import { describe, expect, it } from 'vitest';
import { close, evaluate, gradeExpr, type ExprSpec, type Mat } from './matexpr.ts';
import { answerText, gradeItem, optionOrder, passes, permutation, recommend, struggled, validConcept, type Concept, type TrackItem } from './track.ts';

const base = { q: 'q', note: 'n', card: 'c' };

describe('evaluate', () => {
	const env = { A: [[1, 2], [3, 4]] as Mat, B: [[0, 1], [1, 0]] as Mat, v: [[1, 10]] as Mat, k: 2 };
	it('follows Python precedence: * / @ bind tighter than + -, left to right', () => {
		expect(evaluate('A + k * B @ A', env)).toEqual([[7, 10], [5, 8]]); // (k*B)@A = [[6,8],[2,4]]
		expect(evaluate('k / 4 * 8', env)).toBe(4);
		expect(evaluate('-k + 3', env)).toBe(1);
	});
	it('supports transpose, column norms and row broadcasting', () => {
		expect(evaluate('A.T', env)).toEqual([[1, 3], [2, 4]]);
		expect(evaluate('(A @ B).T', env)).toEqual(evaluate('B.T @ A.T', env));
		expect(evaluate('norm(B)', env)).toEqual([[1, 1]]);
		expect(evaluate('A * v', env)).toEqual([[1, 20], [3, 40]]);
		expect(evaluate('A / v', env)).toEqual([[1, 0.2], [3, 0.4]]);
	});
	it('explains what went wrong', () => {
		expect(() => evaluate('A @ v', env)).toThrow('행렬곱: 모양이 맞지 않는다 (2×2) @ (1×2)');
		expect(() => evaluate('A + C', env)).toThrow('모르는 이름: C');
		expect(() => evaluate('(A + B', env)).toThrow('닫는 괄호');
		expect(() => evaluate('A # B', env)).toThrow('읽을 수 없는 문자');
		expect(() => evaluate('A B', env)).toThrow('여기에 올 수 없는 기호');
		expect(() => evaluate('constructor', env)).toThrow('모르는 이름');
	});
	it('close compares shapes and values', () => {
		expect(close([[1, 2]], [[1, 2]])).toBe(true);
		expect(close([[1, 2]], [[1], [2]])).toBe(false);
		expect(close(1, [[1]])).toBe(false);
	});
});

describe('gradeExpr', () => {
	const merge: ExprSpec = {
		env: { W0: [3, 5], B: [3, 2], A: [2, 5], alpha: 8, r: 2 },
		a: 'W0 + (alpha / r) * B @ A',
		wrongs: [['W0 + B @ A', '스케일이 빠졌다.']]
	};
	it('accepts any expression with the same value', () => {
		expect(gradeExpr('W0 + B @ A * alpha / r', merge).ok).toBe(true);
		expect(gradeExpr('alpha * B @ A / r + W0', merge).ok).toBe(true);
	});
	it('names a known mistake, a shape mismatch, or a plain value mismatch', () => {
		expect(gradeExpr('W0 + B @ A', merge)).toEqual({ ok: false, msg: '스케일이 빠졌다.' });
		expect(gradeExpr('B @ A @ W0.T', merge).msg).toContain('(3×3)');
		expect(gradeExpr('W0 + 3 * B @ A', merge).msg).toContain('값을 넣은 결과가 다르다');
		expect(gradeExpr('W0 + A @ B', merge).msg).toContain('모양이 맞지 않는다');
	});
	it('rejects banned forms before evaluating', () => {
		const spec: ExprSpec = { env: { A: [3, 2], B: [2, 5] }, a: 'B.T @ A.T', ban: ['\\)\\s*\\.T', '따로 붙여서 쓴다.'] };
		expect(gradeExpr('(A @ B).T', spec)).toEqual({ ok: false, msg: '따로 붙여서 쓴다.' });
		expect(gradeExpr('B.T @ A.T', spec).ok).toBe(true);
	});
});

describe('gradeItem', () => {
	it('num: tolerance, separators and known wrong values', () => {
		const it1: TrackItem = { ...base, t: 'num', a: 65536, wrong: { '32768': '한쪽만 셌다.' } };
		expect(gradeItem(it1, '65,536').ok).toBe(true);
		expect(gradeItem(it1, '32768')).toEqual({ ok: false, msg: '한쪽만 셌다.' });
		expect(gradeItem(it1, 'abc').msg).toBe('숫자로 답한다.');
		expect(gradeItem(it1, '').ok).toBe(false);
		expect(gradeItem({ ...base, t: 'num', a: 0.693, tol: 0.006 }, '0.69').ok).toBe(true);
		expect(gradeItem({ ...base, t: 'num', a: 0.693, tol: 0.006 }, '0.7').ok).toBe(false);
		expect(gradeItem({ ...base, t: 'num', a: -100 }, '-100').ok).toBe(true);
	});
	it('shape: two numbers in any notation', () => {
		const s: TrackItem = { ...base, t: 'shape', a: [3, 5] };
		expect(gradeItem(s, '3 5').ok).toBe(true);
		expect(gradeItem(s, '(3×5)').ok).toBe(true);
		expect(gradeItem(s, '5x3').msg).toBe('행과 열이 바뀌었다.');
		expect(gradeItem(s, '3').msg).toContain('두 개');
	});
	it('choice and line compare the original index', () => {
		const c: TrackItem = { ...base, t: 'choice', o: ['a', 'b', 'c', 'd'], a: 0 };
		expect(gradeItem(c, 0).ok).toBe(true);
		expect(gradeItem(c, 2).ok).toBe(false);
		expect(gradeItem(c, '0').ok).toBe(false);
		expect(answerText(c)).toBe('a');
	});
	it('expr: drops a leading "W =" and grades by value', () => {
		const e: TrackItem = { ...base, t: 'expr', env: { a: [3, 1], b: [3, 1] }, a: 'a.T @ b' };
		expect(gradeItem(e, 'y = b.T @ a').ok).toBe(true);
		expect(gradeItem(e, 'a @ b.T').ok).toBe(false);
	});
});

describe('option order', () => {
	it('is a stable permutation per session and item', () => {
		const c: TrackItem = { ...base, t: 'choice', o: ['a', 'b', 'c', 'd'], a: 0 };
		const o = optionOrder(c, 12, 3);
		expect([...o].sort()).toEqual([0, 1, 2, 3]);
		expect(optionOrder(c, 12, 3)).toEqual(o);
		expect(optionOrder({ ...base, t: 'line', lines: ['x', 'y', 'z'], a: 1, fixed: 'f' }, 1, 0)).toEqual([0, 1, 2]);
	});
	it('does not leave the answer in the same place across sessions', () => {
		const firsts = new Set(Array.from({ length: 40 }, (_, s) => permutation(4, s * 131 + 7).indexOf(0)));
		expect(firsts.size).toBe(4);
	});
});

describe('rules', () => {
	it('struggled: anything but a clean, in-time, unaided first answer', () => {
		expect(struggled({ status: 'ok', hints: 0, over: false })).toBe(false);
		expect(struggled({ status: 'retry', hints: 0, over: false })).toBe(true);
		expect(struggled({ status: 'ok', hints: 1, over: false })).toBe(true);
		expect(struggled({ status: 'ok', hints: 0, over: true })).toBe(true);
	});
	it('passes: every item right on some try', () => {
		expect(passes(['ok', 'retry'], 2)).toBe(true);
		expect(passes(['ok', 'bad'], 2)).toBe(false);
		expect(passes(['ok'], 2)).toBe(false);
		expect(passes([], 0)).toBe(false);
	});
	it('recommend: first unpassed with prerequisites met, else first unpassed', () => {
		const cs = [{ id: 'a', need: [] }, { id: 'b', need: ['a'] }, { id: 'c', need: [] }];
		expect(recommend(cs, new Set())).toBe('a');
		expect(recommend(cs, new Set(['a']))).toBe('b');
		expect(recommend(cs, new Set(['c']))).toBe('a');
		expect(recommend([{ id: 'b', need: ['x'] }], new Set())).toBe('b');
		expect(recommend(cs, new Set(['a', 'b', 'c']))).toBeNull();
	});
	it('validConcept checks the shape of a concept file', () => {
		const c: Concept = { id: 'x', layer: 0, title: 't', need: [], formula: 'f', say: ['s'], why: 'w', items: [{ ...base, t: 'num', a: 1 }] };
		expect(validConcept(c, 'x')).toBe(true);
		expect(validConcept(c, 'y')).toBe(false);
		expect(validConcept({ ...c, items: [] }, 'x')).toBe(false);
		expect(validConcept({ ...c, items: [{ ...base, t: 'choice', o: ['a'], a: 0 }] }, 'x')).toBe(false);
	});
});
