// Progress journal: the latest snapshot of a running session, kept beside the save receipts and written to the log when the session is
// never finished. One session at a time: a sweep closes every journal it finds.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { UUID, progressDecision, sweptBody } from '../core/progress.mjs';
import { recordSession } from '../core/record.mjs';
import { readEvents } from './files.mjs';
import { saveOnce } from './save.mjs';
import { localIso, ymd } from './time.mjs';

const JOURNAL = /^([0-9a-f-]{36})\.journal\.json$/i;
const dirOf = (answersDir) => join(answersDir, '.sessions');
const fileOf = (answersDir, id) => join(dirOf(answersDir), `${id}.journal.json`);
const readSnap = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

export const removeJournal = (answersDir, sessionId) => {
	if (typeof sessionId === 'string' && UUID.test(sessionId)) try { unlinkSync(fileOf(answersDir, sessionId)); } catch { /* none */ }
};

// -> 'store' | 'stale' | 'closed'
export const storeProgress = (answersDir, snap) => {
	const file = fileOf(answersDir, snap.sessionId);
	const closed = existsSync(join(dirOf(answersDir), `${snap.sessionId}.json`)); // the receipt of a saved session
	const prior = closed ? null : readSnap(file);
	const decision = progressDecision({ closed, storedSeq: Number.isInteger(prior?.seq) ? prior.seq : null, seq: snap.seq });
	if (decision === 'closed') removeJournal(answersDir, snap.sessionId);
	if (decision === 'store') { mkdirSync(dirOf(answersDir), { recursive: true }); writeFileSync(file + '.tmp', JSON.stringify(snap)); renameSync(file + '.tmp', file); }
	return decision;
};

// Writes every open journal to the log as an unfinished session, closes it, and returns how many sessions were written.
export const sweepJournals = ({ logPath, answersDir, policy, stamp, eventOf }) => {
	if (!existsSync(dirOf(answersDir))) return 0;
	let written = 0;
	for (const name of readdirSync(dirOf(answersDir))) {
		const id = JOURNAL.exec(name)?.[1], file = join(dirOf(answersDir), name), snap = id && readSnap(file);
		if (!snap) continue;
		try {
			if (snap.attempts?.length && snap.sessionId === id) {
				const body = sweptBody(snap), rec = recordSession({ body, events: readEvents(logPath), at: localIso(new Date(body.endedAt)), policy, stamp, unfinished: true });
				if (saveOnce({ sessionId: id, body, rec: { ...rec, lines: rec.lines.map(eventOf) }, logPath, answersDir, date: ymd(new Date(body.endedAt)) })) written++;
			}
			unlinkSync(file);
		} catch (e) { if (e.code === 409) unlinkSync(file); /* already in the log with other content: the log wins */ }
	}
	return written;
};
