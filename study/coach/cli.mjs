// echo '{"problem":"...","message":"...","model":"sonnet","effort":"medium"}' | node coach/cli.mjs claude
// "model" and "effort" are optional; omitted or "" runs the CLI default.
import { askCoach } from './index.mjs';
let input = '';
try {
  for await (const chunk of process.stdin) { input += chunk; if (Buffer.byteLength(input) > 131072) throw new Error('Input too large'); }
  const request = JSON.parse(input);
  const result = await askCoach({ ...request, provider: process.argv[2] ?? request.provider ?? 'claude', model: request.model ?? '', effort: request.effort ?? '' });
  console.log(JSON.stringify(result, null, 2));
} catch (error) { console.error(error.message); process.exitCode = 1; }
