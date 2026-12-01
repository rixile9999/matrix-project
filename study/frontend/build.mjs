import { prepareMarkdown } from './markdown-assets.mjs';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, '../drill/web/frontend.js');
const serverOut = join(root, '../coach/verified.mjs');
const work = join(root, '.build');
mkdirSync(work, { recursive: true });
prepareMarkdown(root);
const inputs = ['shared/Core.scala','shared/Tea.scala','shared/Coach.scala','shared/Server.scala','browser/Main.scala','browser/CoachUI.scala','browser/CoachRules.scala','browser/WorkUI.scala','browser/Markdown.scala','browser/project.scala','verification/project.scala','verification/Laws.scala','verification/TeaLaws.scala','verification/CoachLaws.scala','verification/ServerLaws.scala','server/Exports.scala','server/project.scala','stainless.conf','build.mjs','markdown-assets.mjs','package.json','pnpm-lock.yaml'];
const hash = data => createHash('sha256').update(data).digest('hex');
const sourceHash = hash(inputs.map(p => p+'\0'+readFileSync(join(root,p),'utf8')).join('\0'));
const manifestPath = join(work,'manifest.json');
if (process.argv.includes('--if-needed') && existsSync(manifestPath) && existsSync(out) && existsSync(serverOut)) {
  const manifest = JSON.parse(readFileSync(manifestPath,'utf8'));
  if (manifest.sourceHash === sourceHash && manifest.outputHash === hash(readFileSync(out)) && manifest.serverHash === hash(readFileSync(serverOut))) process.exit(0);
}
const core = ['shared/Core.scala','shared/Tea.scala','shared/Coach.scala','shared/Server.scala','verification/ServerLaws.scala'].map(p=>readFileSync(join(root,p),'utf8')).join('\n');
if (/@(?:extern|ignore|dropVCs)|\bassume\s*\(|\?\?\?/.test(core)) throw Error('Proof escape in shared runtime code');
const run = (args, file) => {
  const r=spawnSync('scala',['--power',...args,'--server=false'],{cwd:root,encoding:'utf8',maxBuffer:30*1024*1024,timeout:240000});
  const log=(r.stdout??'')+(r.stderr??'');writeFileSync(join(work,file),log);
  if (r.status !== 0) {process.stderr.write(log.slice(-12000));throw Error(`${file}: ${r.error?.message??r.status}`);}
  return log.replace(/\x1b\[[0-9;]*m/g,'');
};
console.log('Stainless: verifying shared runtime source…');
const proof=run(['compile','verification/project.scala','shared/Core.scala','shared/Tea.scala','shared/Coach.scala','shared/Server.scala','verification/Laws.scala','verification/TeaLaws.scala','verification/CoachLaws.scala','verification/ServerLaws.scala'],'verification.log');
const summary=[...proof.matchAll(/total:\s*(\d+)\s+valid:\s*(\d+).*?invalid:\s*(\d+)\s+unknown:\s*(\d+)/g)].at(-1);
if (!summary || +summary[1]===0 || summary[1]!==summary[2] || +summary[3] || +summary[4]) throw Error('Proof incomplete; browser artifact not updated');
console.log(`Stainless: ${summary[2]}/${summary[1]} valid; 0 invalid; 0 unknown`);
console.log('Scala.js: linking browser and server rules…');
const temporary=join(work,'frontend.js');
run(['package','browser/project.scala','shared/Core.scala','shared/Tea.scala','shared/Coach.scala','browser/Main.scala','browser/CoachUI.scala','browser/CoachRules.scala','browser/WorkUI.scala','browser/Markdown.scala','--main-class','study.Main','--js-mode','release','-o',temporary,'--force'],'browser-build.log');
// The server module holds only the verified decision rules (shared/Server.scala) behind a thin facade; it has no main class.
const serverTemporary=join(work,'verified.mjs');
run(['package','server/project.scala','shared/Server.scala','server/Exports.scala','--js-mode','release','-o',serverTemporary,'--force'],'server-build.log');
renameSync(temporary,out);
renameSync(serverTemporary,serverOut);
const manifest={sourceHash,coreHash:hash(core),outputHash:hash(readFileSync(out)),serverHash:hash(readFileSync(serverOut)),verification:{total:+summary[1],valid:+summary[2],invalid:0,unknown:0},builtAt:new Date().toISOString()};
writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n');
console.log('Built verified Scala.js frontend and server rules.');
