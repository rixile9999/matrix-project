// Test helper: deep-freeze inputs so any mutation by the code under test throws (ESM is strict).
export const deepFreeze = (x) => {
	if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); for (const v of x instanceof Map ? [...x.values()] : Object.values(x)) deepFreeze(v); }
	return x;
};
