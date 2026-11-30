import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalogue } from '../core/catalogue.mjs';
import { defaultPolicy } from '../core/policy.mjs';

test('status partitions live cards, counts due carved cards, and excludes retired history', () => {
  const sets = [{ id: 'f/core', lang: 'Scala', needs: [], cards: [1,2,3,4].map(n => ({ n, title: `Card ${n}`, code: 'secret' })) }];
  const states = new Map([
    ['f/core.2', {stage:-1,due:null}],
    ['f/core.3', {stage:0,due:'2026-12-03'}],
    ['f/core.4', {stage:defaultPolicy.steps.length,due:'2026-12-01'}],
    ['retired.1', {stage:0,due:'2020-01-01'}]
  ]);
  const before = JSON.stringify([...states]);
  const result = buildCatalogue({sets,states,today:'2026-12-01',policy:defaultPolicy});
  assert.deepEqual(result.summary,{total:4,new:1,learning:1,review:1,carved:1,due:1,nextDue:'2026-12-01'});
  assert.equal(result.sets[0].cards[3].dueNow,true);
  assert.ok(result.sets[0].cards.every(c => !('code' in c)));
  assert.equal(JSON.stringify([...states]),before);
  assert.deepEqual(buildCatalogue({sets:[],states,today:'2026-12-01',policy:defaultPolicy}).summary,
    {total:0,new:0,learning:0,review:0,carved:0,due:0,nextDue:null});
});
