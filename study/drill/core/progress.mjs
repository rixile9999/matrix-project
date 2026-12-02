// Progress snapshots of a running session. Pure.
import { parseAttempts } from './record.mjs';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const num = (x) => typeof x === 'number' && Number.isFinite(x);

// POST /api/session/progress body -> { value: { sessionId, seq, startedAt, at, secPerLine, attempts } } | { error }
export const parseProgressBody = (b) => {
	if (!b || typeof b !== 'object' || !Array.isArray(b.attempts)) return { error: 'attempts가 없습니다' };
	if (typeof b.sessionId !== 'string' || !UUID.test(b.sessionId)) return { error: 'sessionId가 올바르지 않습니다' };
	if (!Number.isInteger(b.seq) || b.seq < 0) return { error: 'seq가 올바르지 않습니다' };
	if (Number.isNaN(Date.parse(b.startedAt)) || Number.isNaN(Date.parse(b.at))) return { error: '시각이 올바르지 않습니다' };
	const attempts = parseAttempts(b.attempts);
	if (attempts.error) return attempts;
	return { value: { sessionId: b.sessionId, seq: b.seq, startedAt: b.startedAt, at: b.at, secPerLine: num(b.secPerLine) ? b.secPerLine : null, attempts: attempts.value } };
};

// What a snapshot does: a session already in the log wins, then a snapshot not above the stored one is stale (storedSeq: null when none).
export const progressDecision = ({ closed, storedSeq, seq }) => (closed ? 'closed' : storedSeq !== null && seq <= storedSeq ? 'stale' : 'store');

// The body a swept snapshot saves, as the final save would have received it
export const sweptBody = (snap) => ({ attempts: snap.attempts, startedAt: snap.startedAt, endedAt: snap.at, secPerLine: snap.secPerLine });
