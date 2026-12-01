import { existsSync, readFileSync, statSync } from 'node:fs';
import { learningStanding } from './rules.mjs';

// A goal is `<field>/GOAL.md`: free Markdown plus one `study-goal` JSON block that binds each criterion to a root problem with tests.
// A criterion is met exactly when the log holds a passing executed run of that problem. Here the file and the log become facts;
// the status and the next step are the `learningStanding` rule (rules.mjs). A broken GOAL.md is an author error and fails loudly.
const fail = message => { throw Object.assign(new Error(message), { status: 409 }); };
export const isPass = e => e?.event === 'reviewed' && e.judge === 'tests' && e.verdict === 'pass';

export function createLearningStore({ safe, usable }) {
  function goal(folder) {
    const name = folder + '/GOAL.md', file = safe(name);
    if (!existsSync(file)) return null;
    if (statSync(file).size > 200000) fail(name + ': too large');
    const blocks = [...readFileSync(file, 'utf8').matchAll(/^```study-goal[ \t]*\n([\s\S]*?)\n```[ \t]*$/gm)];
    if (blocks.length !== 1) fail(name + ': exactly one study-goal block is required');
    let definition;
    try { definition = JSON.parse(blocks[0][1]); } catch { fail(name + ': the study-goal block is not valid JSON'); }
    const list = definition?.criteria;
    if (!Array.isArray(list) || list.length < 1 || list.length > 20) fail(name + ': 1 to 20 criteria are required');
    if (definition.title !== undefined && typeof definition.title !== 'string') fail(name + ': title must be text');
    const ids = new Set(), problems = new Set();
    for (const [at, c] of list.entries()) {
      const label = name + ': criterion ' + (at + 1);
      if (!c || typeof c.id !== 'string' || !/^[-a-z0-9]+$/.test(c.id)) fail(label + ': id must match [-a-z0-9]+');
      if (ids.has(c.id)) fail(label + ': duplicate id ' + c.id);
      if (typeof c.problem !== 'string' || !/^p\d+\.md$/.test(c.problem)) fail(label + ' (' + c.id + '): problem must be a root problem file such as p001.md');
      if (problems.has(c.problem)) fail(label + ' (' + c.id + '): problem ' + c.problem + ' is bound twice');
      if (typeof c.description !== 'string' || !c.description.trim() || c.description.length > 4000) fail(label + ' (' + c.id + '): description must be non-empty text');
      if (!existsSync(safe(folder + '/' + c.problem))) fail(label + ' (' + c.id + '): ' + c.problem + ' does not exist');
      if (!usable(folder + '/' + c.problem)) fail(label + ' (' + c.id + '): ' + c.problem + ' has no usable tests file');
      ids.add(c.id); problems.add(c.problem);
    }
    return { criteria: list.map(c => ({ id: c.id, problem: c.problem })) };
  }
  // `rows`: log lines. Returns {learningStatus, nextProblem} for the problem at `path`.
  function standing({ path, rows }) {
    const [folder, file] = path.split('/'), proposal = path.endsWith('.proposal.md');
    const id = file.replace(/(?:\.proposal)?\.md$/, ''), parts = id.split('.');
    const passes = new Set(rows.filter(isPass).map(e => e.field + '/' + e.id));
    const found = goal(folder), criteria = found?.criteria ?? [];
    const parent = parts.length > 1 ? folder + '/' + parts.slice(0, -1).join('.') + '.md' : '';
    const move = learningStanding({ met: criteria.map(c => passes.has(folder + '/' + c.problem.replace(/\.md$/, ''))), passed: passes.has(folder + '/' + id), child: parent !== '' && existsSync(safe(parent)), proposal });
    const nextProblem = move.move === 'return' ? parent : move.move === 'advance' ? folder + '/' + criteria[move.index].problem : '';
    return { learningStatus: move.status, nextProblem };
  }
  return { goal, standing };
}
