// Durable idempotency boundary for browser retries. Formal verification stops before filesystem I/O.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appendAnswers, appendLines, readEvents } from './files.mjs';

export function saveOnce({ sessionId, body, rec, logPath, answersDir, date }) {
  if (typeof sessionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId))
    throw Object.assign(new Error('Invalid session ID'), { bad: true });
  const digest=createHash('sha256').update(JSON.stringify(body)).digest('hex');
  const receipts=join(answersDir,'.sessions'), receipt=join(receipts,sessionId+'.json');
  const conflict=()=>{throw Object.assign(new Error('Session ID already used with different data'),{code:409});};
  if (existsSync(receipt)) {
    if(JSON.parse(readFileSync(receipt,'utf8')).digest!==digest) conflict();
    return false;
  }
  const stored=readEvents(logPath).filter(e=>e.sessionId===sessionId);
  if(stored.some(e=>e.sessionDigest!==digest)) conflict();
  const remaining=rec.lines.filter(e=>!stored.some(old=>old.set===e.set));
  if(remaining.length)appendLines(logPath,remaining.map(e=>({...e,sessionId,sessionDigest:digest})));
  const marker=`<!-- drill-session:${sessionId}:${digest} -->`;
  const answers=join(answersDir,`${date}.drill.md`);
  if(!existsSync(answers)||!readFileSync(answers,'utf8').includes(marker))appendAnswers(answersDir,date,marker+'\n'+rec.answers);
  mkdirSync(receipts,{recursive:true});
  writeFileSync(receipt+'.tmp',JSON.stringify({digest,date}));renameSync(receipt+'.tmp',receipt);
  return true;
}
