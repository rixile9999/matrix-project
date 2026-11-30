// echo '{"problem":"...","message":"..."}' | node coach/cli.mjs claude
import { askCoach } from './index.mjs';
let input = '';
try {
  for await (const chunk of process.stdin) { input += chunk; if (Buffer.byteLength(input) > 131072) throw new Error('Input too large'); }
  const request = JSON.parse(input);
  const result = await askCoach({ ...request, provider: process.argv[2] ?? request.provider ?? 'claude' });
  console.log(JSON.stringify(result, null, 2));
} catch (error) { console.error(error.message); process.exitCode = 1; }
