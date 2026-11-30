import { spawn } from 'node:child_process';
import { mkdtemp, rm, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// CLI-specific flags are kept at this boundary, never accepted from browser input.
export const providers = Object.freeze({
  codex: { command: 'codex', args: ['exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '--color', 'never', '-o', 'response.txt', '-'], file: 'response.txt' },
  claude: { command: 'claude', args: ['-p', '--output-format', 'text', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence', '--permission-mode', 'dontAsk'] },
  qwen: { command: 'qwen', args: ['--prompt', 'Respond to the coaching request on stdin.', '--output-format', 'text', '--safe-mode', '--approval-mode', 'plan', '--max-tool-calls', '0', '--chat-recording=false'] },
  agy: { command: 'agy', args: ['--output-format', 'json', '--mode', 'plan', '--sandbox', '--print-timeout', '120s'], promptArg: true }
});

// What may reach argv from a model or effort choice. Browser text is checked again here, whatever the caller validated.
export const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
export const EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']);
export const isModelId = value => typeof value === 'string' && MODEL_ID.test(value);
export const isEffort = value => typeof value === 'string' && EFFORTS.includes(value);

// Flags for a non-empty choice, placed by each CLI's own syntax. `''` leaves the CLI default. qwen and agy have no effort control.
export function chosenFlags(provider, model = '', effort = '') {
  if (!Object.hasOwn(providers, provider)) throw new Error('Unknown coach provider');
  if (model !== '' && !isModelId(model)) throw new Error('Invalid coach model');
  if (effort !== '' && !isEffort(effort)) throw new Error('Invalid coach effort');
  if (effort !== '' && (provider === 'qwen' || provider === 'agy')) throw new Error(`Coach ${provider} has no effort control`);
  const model1 = model === '' ? [] : provider === 'claude' || provider === 'agy' ? ['--model', model] : ['-m', model];
  const effort1 = effort === '' ? [] : provider === 'codex' ? ['-c', `model_reasoning_effort="${effort}"`] : ['--effort', effort];
  return [...model1, ...effort1];
}

export async function runProvider(provider, prompt, { signal, timeoutMs = 120_000, maxBytes = 262_144, executables = {}, model = '', effort = '' } = {}) {
  if (!Object.hasOwn(providers, provider)) throw new Error('Unknown coach provider');
  const spec = providers[provider], flags = chosenFlags(provider, model, effort);
  // Codex reads the prompt from the final `-`; the choice goes just before it. agy takes the prompt as `--print=`, always last.
  const argv = spec.promptArg ? [...spec.args, ...flags, '--print=' + prompt] : spec.file ? [...spec.args.slice(0, -1), ...flags, spec.args.at(-1)] : [...spec.args, ...flags];
  if (typeof prompt !== 'string' || Buffer.byteLength(prompt) > 131_072) throw new Error('Coach input too large');
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid timeout');
  signal?.throwIfAborted();
  const cwd = await mkdtemp(join(tmpdir(), 'study-coach-'));
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(executables[provider] ?? spec.command, argv, { cwd, shell: false, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
      let bytes = 0, out = '', diagnostic = '', failure = null, settled = false;
      const stop = error => { failure ??= error; try { if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); } catch {} };
      const aborted = () => stop(new Error('Coach request cancelled'));
      const timer = setTimeout(() => stop(new Error('Coach timed out')), timeoutMs);
      signal?.addEventListener('abort', aborted, { once: true });
      if (signal?.aborted) aborted();
      const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', aborted); error ? reject(error) : resolve(value); };
      child.on('error', error => finish(error));
      child.stdin.on('error', () => {});
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', chunk => { bytes += Buffer.byteLength(chunk); if (bytes > maxBytes) stop(new Error('Coach output too large')); else out += chunk; });
      child.stderr.on('data', chunk => { if (diagnostic.length < 8192) diagnostic += chunk.toString('utf8').slice(0, 8192 - diagnostic.length); bytes += chunk.length; if (bytes > maxBytes) stop(new Error('Coach output too large')); });
      child.on('close', async code => {
        if (failure) return finish(failure);
        if (code !== 0) {
          const detail = out + diagnostic;
          const reason = /weekly limit|quota|usage limit|rate.limit/i.test(detail) ? 'usage limit' : /login|log in|authenticate|authentication|unauthorized/i.test(detail) ? 'authentication required' : `exit status ${code}`;
          return finish(new Error(`Coach ${provider}: ${reason}`));
        }
        try {
          if (spec.file && (await stat(join(cwd, spec.file))).size > maxBytes) throw new Error('Coach output too large');
          let text = spec.file ? await readFile(join(cwd, spec.file), 'utf8') : out;
          if (spec.promptArg) {
            const result = JSON.parse(text);
            if (result.status !== 'SUCCESS' || typeof result.response !== 'string') throw new Error('Coach agy did not complete successfully');
            text = result.response;
          }
          if (!text.trim() || Buffer.byteLength(text) > maxBytes) throw new Error('Invalid coach output');
          finish(null, text.trim());
        } catch (error) { finish(error); }
      });
      child.stdin.end(spec.promptArg ? '' : prompt);
    });
  } finally { await rm(cwd, { recursive: true, force: true }); }
}
