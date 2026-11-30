import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, realpathSync, existsSync, renameSync, unlinkSync, lstatSync } from 'node:fs';
import { join, resolve, dirname, sep } from 'node:path';
import { askCoach } from './index.mjs';
import { createNoteService } from './notes.mjs';
import { createWorkStore, limitMillis } from './work.mjs';
import { createLearningStore } from './learning.mjs';
import { runTests, reviewText, reviewOutput, numberOrNull } from './grade.mjs';
import { screen, verifySubproblem, problemSource } from './subproblem.mjs';
import { chooseTests, needsRun, reviewPlan, submitPlan, replyRoute, publishesChild, acceptsAgent } from './verified.mjs';
import { createCatalogue, emptyAgent, emptyCatalogue, PROVIDER_IDS } from './agents.mjs';

const hash = s => createHash('sha256').update(s).digest('hex');
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
const send = (res,status,data) => { if(res.destroyed)return; res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(data)); };
const document = raw => {
  const end=raw.startsWith('---\n')?raw.indexOf('\n---\n'): -1;
  return end<0?{metadata:{},text:raw}:{metadata:Object.fromEntries(raw.slice(4,end).split('\n').map(line=>{const at=line.indexOf(': ');return [line.slice(0,at),line.slice(at+2)];})),text:raw.slice(end+5)};
};
const body = async req => { const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>(req.url==='/api/coach/work'?1000000:150000))fail(413,'Input too large');chunks.push(chunk);}try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{fail(400,'Invalid JSON');} };
const fence = text => '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(match => match[0].length + 1)));
const VERDICTS = ['pass', 'fail', 'partial', 'unknown'];
const reviewName = answer => answer.replace(/\.answer(\d*)\.md$/, '.review$1.md');
const nobody = () => ({ cards: 0, notes: [] });
// A chosen model and effort are recorded next to the provider only when they are not the CLI default.
const marks = chosen => ({ ...(chosen.model ? { model: chosen.model } : {}), ...(chosen.effort ? { effort: chosen.effort } : {}) });
const frontMatter = (chosen, quote = text => text) => (chosen.model ? '\nmodel: ' + quote(chosen.model) : '') + (chosen.effort ? '\neffort: ' + quote(chosen.effort) : '');
// `agents` is an async function returning the catalogue of models and efforts; by default it is discovered from the installed CLIs
// (`discovery` may set `home` and the `agy` executable). The catalogue is read here; whether a request may use it is the verified `acceptsAgent`.
export function createCoachHandler(directory, { ask = askCoach, notes = {}, review = nobody, grader = {}, agents, discovery = {} } = {}) {
  const root = realpathSync(directory), token = randomUUID();let busy=false;
  // What the one operation in flight is doing, for the screen's wait indicator: 'saving', 'grading', 'coach', 'checking', or '' when idle.
  let stage='';
  const catalogue = agents ?? createCatalogue(discovery);
  const loadAgents = async () => { try { const found = await catalogue(); return PROVIDER_IDS.map(id => found.find(entry => entry?.id === id) ?? emptyAgent(id)); } catch { return emptyCatalogue(); } };
  const agentOf = async b => {
    const model = b.model === undefined ? '' : b.model, effort = b.effort === undefined ? '' : b.effort;
    if (typeof model !== 'string' || typeof effort !== 'string') return { accepted: false, model: '', effort: '' };
    const entry = (await loadAgents()).find(item => item.id === b.provider), listed = entry?.models.find(item => item.id === model);
    const accepted = acceptsAgent({ providerKnown: Boolean(entry), modelGiven: model !== '', modelListed: Boolean(listed), effortGiven: effort !== '', effortSupported: Boolean(listed?.efforts.includes(effort)) });
    return { accepted, model, effort };
  };
  const noteService=createNoteService(root,{generate:ask,...notes});
  const safe = relative => {
    const path=resolve(root,relative);
    if(!path.startsWith(root+sep)||!realpathSync(dirname(path)).startsWith(root+sep))fail(400,'Invalid path');
    if(existsSync(path) && lstatSync(path).isSymbolicLink())fail(400,'Symlinks are not supported');
    return path;
  };
  const work=createWorkStore({safe});
  const read = relative => { const p=safe(relative);if(!existsSync(p))return '';const s=readFileSync(p,'utf8');if(Buffer.byteLength(s)>200000)fail(413,'File too large');return s; };
  const stem = path => path.replace(/\.md$/,'');
  const stamp = path => {
    const [field,file]=path.split('/'),id=file.replace(/(?:\.proposal)?\.md$/,''),parts=id.split('.');
    return {field,id,parent:parts.length>1?parts.slice(0,-1).join('.'):null,depth:parts.length-1,source:path,proposal:path.endsWith('.proposal.md')};
  };
  const problemPath = path => {
    if(typeof path!=='string'||!/^[-a-zA-Z0-9_]+\/p\d+(?:\.\d+)*(?:\.proposal)?\.md$/.test(path))fail(400,'Invalid problem');
    if(!existsSync(safe(path)))fail(404,'Problem not found');return path;
  };
  const answerNames = path => {
    const base=stem(path).split('/').at(-1);
    return readdirSync(dirname(safe(path))).filter(n=>n.startsWith(base+'.answer')&&/^\.answer(?:[2-9]|[1-9]\d+)?\.md$/.test(n.slice(base.length))).sort((a,b)=>(Number(b.slice(base.length+7,-3))||1)-(Number(a.slice(base.length+7,-3))||1));
  };
  // The review file beside an answer is the record: our executed grading, or a coach's hand-written review that is never overwritten.
  const grading = answer => {
    const raw=read(reviewName(answer));if(!raw)return {verdict:'',grade:'',exists:false,ours:false};
    const {metadata,text}=document(raw),ours=metadata.judge==='tests'&&metadata.answerHash===hash(read(answer));
    return {verdict:VERDICTS.includes(metadata.verdict)?metadata.verdict:'',grade:ours?reviewOutput(text).slice(0,4000):'',exists:true,ours,metadata};
  };
  const gradingText = answer => {const g=grading(answer);return g.ours&&['pass','fail'].includes(g.verdict)?'Executed tests: '+g.verdict+(numberOrNull(g.metadata.total)===null?'':' ('+g.metadata.passed+'/'+g.metadata.total+')')+'\n'+g.grade:'';};
  const gradingFor = answer => {const {verdict,grade}=grading(answer);return {verdict,grade};};
  const frame = path => {
    problemPath(path);const latest=work.read(path).latest;const draft=latest?.text??read(stem(path)+'.draft.md');
    const base=stem(path).split('/').at(-1),folder=path.split('/')[0];
    const last=answerNames(path).find(n=>document(read(folder+'/'+n)).metadata.request);
    return {path,limitMs:limitMillis(read(path)),work:latest?{session:latest.session,seq:latest.seq}:null,problem:read(path),draft,saved:draft,version:hash(draft),dialogue:read(stem(path)+'.chat.md'),question:'',selection:'',proposal:path.endsWith('.proposal.md'),submission:last?folder+'/'+last:'',...(last?gradingFor(folder+'/'+last):{verdict:'',grade:''}),...learning.standing({path,rows:looseEvents()})};
  };
  const writeNew = (relative,text) => writeFileSync(safe(relative),text,{flag:'wx',mode:0o600});
  const logLines = () => {const file=join(root,'log.jsonl');if(existsSync(file)&&lstatSync(file).isSymbolicLink())fail(400,'Symlink log');return existsSync(file)?readFileSync(file,'utf8').split('\n').filter(Boolean):[];};
  const events = () => logLines().map(line=>JSON.parse(line));
  // Showing where to go must not break on one unreadable line; writing paths use the strict `events`.
  const looseEvents = () => logLines().flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}});
  // Files and the `tests:` key are read here; which file grades is decided by the verified rule.
  const testsFor = (path,problem) => {
    const proposal=path.endsWith('.proposal.md'),scala=stem(path)+'.tests.scala',python=stem(path)+'.tests.py';
    const probe=name=>!proposal&&existsSync(safe(name));
    const key=(document(problem).metadata.tests??'').trim().replace(/^(['"])(.*)\1$/,'$2');
    const kind=chooseTests({scalaFile:probe(scala),pythonFile:probe(python),keyScala:key===scala.split('/').at(-1),keyPython:key===python.split('/').at(-1),proposal});
    return kind==='scala'?{kind:'scala',path:scala}:kind==='python'?{kind:'py',path:python}:null;
  };
  const learning=createLearningStore({safe,usable:path=>testsFor(path,read(path))!==null});
  const logReview = (path,answer,meta,at) => writeFileSync(join(root,'log.jsonl'),JSON.stringify({at,...stamp(path),event:'reviewed',verdict:meta.verdict,cause:meta.cause,gap:null,judge:'tests',answer,passed:numberOrNull(meta.passed),total:numberOrNull(meta.total)})+'\n',{flag:'a'});
  // Executed-test grading of a saved answer. What is written (review file, one log line) and what is shown is decided by the verified
  // `reviewPlan`; anything inconclusive is reported as transient 'unavailable' and recorded nowhere, because an append-only log cannot take back a false fail.
  const gradeAnswer = async (path,answer,problem,rows,signal) => {
    const existing=grading(answer);
    const review=!existing.exists?'none':!existing.ours?'foreign':['pass','fail'].includes(existing.verdict)?'own':'own-other';
    const logged=rows.some(e=>e.event==='reviewed'&&e.answer===answer);
    const tests=existing.exists?null:testsFor(path,problem);
    let result=null,source='';
    if(needsRun(review,tests!==null)){
      stage='grading';
      const folder=path.split('/')[0],project=tests.kind==='scala'&&existsSync(safe(folder+'/project.scala'))?safe(folder+'/project.scala'):'';
      source=read(answer);
      result=await runTests({kind:tests.kind,testsPath:safe(tests.path),projectPath:project,body:document(source).text,verified:/^true\b/.test(document(problem).metadata.verified??''),signal,run:grader.run,timeoutMs:grader.timeoutMs,executables:grader.executables});
    }
    const plan=reviewPlan({review,logged,hasTests:tests!==null,run:result===null?'not-run':result.state==='graded'?result.verdict:'unavailable'});
    if(plan.show==='nothing')return {verdict:'',grade:''};
    if(plan.show==='unavailable')return {verdict:'unavailable',grade:result.reason};
    if(plan.show==='existing'){
      if(plan.appendLog)logReview(path,answer,existing.metadata,existing.metadata.graded_at||new Date().toISOString());
      return {verdict:existing.verdict,grade:existing.grade};
    }
    const at=new Date().toISOString();
    if(plan.writeReview){
      try{writeNew(reviewName(answer),reviewText({verdict:result.verdict,passed:result.passed,total:result.total,answer,answerHash:hash(source),tests:tests.path,testsHash:hash(read(tests.path)),at,output:result.output}));}
      catch(error){if(error.code!=='EEXIST')throw error;return gradingFor(answer);}
    }
    if(plan.appendLog)logReview(path,answer,{verdict:result.verdict,cause:result.verdict==='pass'?'none':'unknown',passed:result.passed,total:result.total},at);
    return {verdict:result.verdict,grade:result.output};
  };
  const handler = async (req,res) => {
    const url=new URL(req.url,'http://localhost');if(!url.pathname.startsWith('/api/coach/'))return false;
    try {
      // Reject cross-origin requests and DNS rebinding before exposing context or starting a CLI.
      const host=req.headers.host??'';
      if(!/^(127\.0\.0\.1|localhost):\d+$/.test(host)||(req.headers.origin && req.headers.origin!==`http://${host}`))fail(403,'Local same-origin access required');
      if(req.method==='GET'&&url.pathname==='/api/coach/problems') {
        const problems=[];
        for(const d of readdirSync(root,{withFileTypes:true}))if(d.isDirectory()&&/^[-a-zA-Z0-9_]+$/.test(d.name)){
          for(const name of readdirSync(join(root,d.name)))if(/^p\d+(?:\.\d+)*(?:\.proposal)?\.md$/.test(name)){
            const path=d.name+'/'+name;safe(path);problems.push(path);
          }
        }
        let due=nobody();
        try{const value=review();if(Number.isInteger(value?.cards)&&value.cards>=0&&Array.isArray(value.notes))due={cards:value.cards,notes:value.notes.filter(note=>typeof note==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(note))};}catch{}
        send(res,200,{token,problems:problems.sort(),providers:[...PROVIDER_IDS],agents:await loadAgents(),notionConfigured:noteService.configured(),review:due});return true;
      }
      if(req.method==='GET'&&url.pathname==='/api/coach/notes-status'){send(res,200,{note:noteService.read()});return true;}
      if(req.method==='GET'&&url.pathname==='/api/coach/progress'){send(res,200,{stage});return true;}
      if(req.method!=='POST')fail(405,'Method not allowed');
      if(req.headers['x-study-coach']!==token)fail(403,'Invalid request token');
      const b=await body(req);if(!b||typeof b!=='object')fail(400,'Invalid request');
      if(url.pathname==='/api/coach/session-ended'){
        const rows=events(),last=rows.filter(e=>e.event!=='session-ended').at(-1);
        if(last){const requestId=hash(JSON.stringify(last));if(!rows.some(e=>e.event==='session-ended'&&e.requestId===requestId))writeFileSync(join(root,'log.jsonl'),JSON.stringify({at:new Date().toISOString(),field:null,id:null,parent:null,depth:null,event:'session-ended',requestId})+'\n',{flag:'a'});}
        void noteService.poll();send(res,200,{note:noteService.read(),message:'Session ended; notes update automatically / 세션 종료 · 노트 자동 정리 중'});return true;
      }
      if(url.pathname.startsWith('/api/coach/notes-')){send(res,200,await noteService.perform(url.pathname.slice('/api/coach/notes-'.length),b));return true;}
      problemPath(b.path);
      if(url.pathname==='/api/coach/open'){send(res,200,{frame:frame(b.path),message:''});return true;}
      if(url.pathname==='/api/coach/work'){if(b.problem!==read(b.path))fail(409,'Problem changed on disk');send(res,200,work.append(b.path,b.problem,b.events));return true;}
      // The choice is judged before anything is started: a refused one never reaches a process. A submission only records an accepted one.
      const agentRoute=url.pathname==='/api/coach/ask'||url.pathname==='/api/coach/feedback';
      const judged=agentRoute||url.pathname==='/api/coach/submit'?await agentOf(b):{accepted:false};
      if(agentRoute&&!judged.accepted)fail(400,'Invalid coach model or effort');
      const chosen=judged.accepted?{model:judged.model,effort:judged.effort}:{model:'',effort:''};
      if(busy)fail(409,'Another coach operation is in progress');busy=true;
      const controller=new AbortController();const abort=()=>{if(!res.writableEnded)controller.abort();};res.on('close',abort);
      try {
        const current=frame(b.path);
        if(typeof b.draft!=='string'||b.draft.length>32000)fail(400,'Invalid draft');
        if(b.problem!==current.problem)fail(409,'Problem changed on disk. Save your draft elsewhere and reload.');
        if(url.pathname==='/api/coach/save'){
          if(b.version!==current.version)fail(409,'Draft changed on disk. Copy your draft before reloading.');
          const destination=safe(stem(b.path)+'.draft.md'),temporary=destination+'.'+randomUUID()+'.tmp';
          try {writeFileSync(temporary,b.draft,{flag:'wx',mode:0o600});renameSync(temporary,destination);}finally{if(existsSync(temporary))unlinkSync(temporary);}
          send(res,200,{frame:frame(b.path),message:'Draft saved / 초안 저장됨'});return true;
        }
        if(url.pathname==='/api/coach/feedback'){
          const base=stem(b.path);
          if(typeof b.answer!=='string'||!b.answer.startsWith(base+'.answer')||!/^\.answer(?:[2-9]|[1-9]\d+)?\.md$/.test(b.answer.slice(base.length)))fail(400,'Invalid submitted answer');
          const source=read(b.answer),{metadata,text}=document(source);
          if(!text.trim()||!metadata.request||metadata.source!==b.path)fail(409,'Saved submission is unavailable');
          if(metadata.problemHash&&metadata.problemHash!==hash(current.problem))fail(409,'Problem changed since submission');
          const reference=metadata.workSession?{session:metadata.workSession,seq:Number(metadata.workSeq)}:null;
          const checkpoint=work.context(b.path,reference,text,current.problem);
          const destination=b.answer.replace(/\.answer(\d*)\.md$/,'.feedback$1.md');
          const cached=read(destination);let feedback;
          if(cached){
            feedback=document(cached);
            if(feedback.metadata.answerHash!==hash(source)||feedback.metadata.problemHash!==hash(current.problem))fail(409,'Feedback belongs to a different submission revision');
          }else{
            stage='coach';
            const reply=await ask({provider:b.provider,model:chosen.model,effort:chosen.effort,action:'feedback',problem:current.problem,draft:text,message:b.language==='ko'?'제출한 답안의 실행 결과를 짚어 짧게 피드백해. 새 문제는 내지 말고 한국어로 답해.':'Give short feedback on the saved answer and its executed result. Pose no new problem. Answer in English.',workHistory:checkpoint?.evidence??'',grading:gradingText(b.answer),selection:'',history:current.dialogue?[{role:'user',content:current.dialogue.slice(-16000)}]:[]},{signal:controller.signal});
            controller.signal.throwIfAborted();
            if(read(b.path)!==current.problem||read(b.answer)!==source||read(base+'.chat.md')!==current.dialogue)fail(409,'Submission context changed while feedback was pending');
            if(typeof reply.message!=='string'||!reply.message.trim()||reply.message.length>16000)fail(502,'Missing coach feedback');
            writeNew(destination,'---\nanswer: '+b.answer+'\nanswerHash: '+hash(source)+'\nproblemHash: '+hash(current.problem)+'\nprovider: '+b.provider+frontMatter(chosen)+'\ncreated_at: '+new Date().toISOString()+'\nverified: false\n---\n'+reply.message);
            feedback=document(read(destination));
          }
          const marker='<!-- study:feedback '+hash(b.answer+'\0'+hash(source))+' -->';
          if(!read(base+'.chat.md').includes(marker))writeFileSync(safe(base+'.chat.md'),'\n'+marker+'\n## '+feedback.metadata.created_at+' · '+feedback.metadata.provider+' · feedback\n\n### Learner\nSubmitted answer / 제출 답안: `'+b.answer+'`\n\n### Coach\n'+feedback.text+'\n',{flag:'a',mode:0o600});
          send(res,200,{frame:frame(b.path),message:'Submitted · feedback ready / 제출됨 · 피드백 도착: '+b.answer});return true;
        }
        const checkpoint=work.context(b.path,b.work,b.draft,current.problem);
        if(url.pathname==='/api/coach/submit'){
          stage='saving';
          if(!b.draft.trim()||!/^[-a-zA-Z0-9]{16,80}$/.test(b.requestId??''))fail(400,'Invalid submission');
          const rows=events();
          let timing=checkpoint?{time:(checkpoint.workMs/1000).toFixed(3)+'s',workMs:checkpoint.workMs,coachMs:checkpoint.coachMs,awayMs:checkpoint.awayMs,limitMs:limitMillis(current.problem),overLimit:limitMillis(current.problem)>0&&checkpoint.workMs>limitMillis(current.problem),workSession:checkpoint.session,workSeq:checkpoint.seq,attempt:checkpoint.attempt}:{time:'unknown'};
          // Facts only: which file carries this request id, what the latest answer says. The verified `submitPlan` decides what is written.
          const base=stem(b.path),folder=b.path.split('/')[0];let n=1,same=null,free='';
          while(true){const name=base+'.answer'+(n===1?'':n)+'.md';const previous=read(name);
            if(previous.split('\n---\n')[0].split('\n').includes('request: '+b.requestId)){same={name,previous};break;}
            if(!existsSync(safe(name))){free=name;break;}n++;
          }
          let latestName=null,latestSame=false,unchanged=true;
          if(!same){
            // A new request ID carrying the byte-identical text of the latest saved answer to an unchanged problem is the same submission.
            latestName=answerNames(b.path)[0]??null;const before=latestName?document(read(folder+'/'+latestName)):null;
            latestSame=Boolean(before?.metadata.request)&&before.text===b.draft;unchanged=!before?.metadata.problemHash||before.metadata.problemHash===hash(current.problem);
          }
          const plan=submitPlan({sameId:Boolean(same),sameBody:Boolean(same)&&same.previous.slice(same.previous.indexOf('\n---\n')+5)===b.draft,latestSame,unchanged,logged:rows.some(e=>e.requestId===b.requestId)});
          if(plan.conflict)fail(409,'Submission ID conflict');
          const repeated=plan.repeated;let destination;
          if(plan.writeFile){destination=free;writeNew(free,'---\nrequest: '+b.requestId+'\nsource: '+b.path+'\nproblemHash: '+hash(current.problem)+'\nproposal: '+current.proposal+'\n'+Object.entries(timing).map(([k,v])=>k+': '+v).join('\n')+'\nhelp: '+(current.dialogue?'ai':'none')+'\n---\n'+b.draft);}
          else if(repeated)destination=folder+'/'+latestName;
          else{
            destination=same.name;
            const metadata=Object.fromEntries(same.previous.split('\n---\n')[0].split('\n').slice(1).map(line=>{const at=line.indexOf(': ');return [line.slice(0,at),line.slice(at+2)];}));
            timing={time:metadata.time??'unknown'};
            for(const key of ['workMs','coachMs','awayMs','limitMs','workSeq','attempt'])if(metadata[key]!==undefined)timing[key]=Number(metadata[key]);
            if(metadata.workSession)timing.workSession=metadata.workSession;
            if(metadata.overLimit!==undefined)timing.overLimit=metadata.overLimit==='true';
          }
          if(plan.appendAnswered){
            const context=stamp(b.path),{field,id}=context,at=new Date().toISOString();
            const last=rows.filter(e=>e.field===field&&e.id===id&&['posed','reviewed'].includes(e.event)).at(-1);
            const elapsed=last?Math.max(0,(Date.now()-Date.parse(last.at))/60000):0;
            writeFileSync(join(root,'log.jsonl'),JSON.stringify({at,...context,event:'answered',provider:b.provider,...marks(chosen),requestId:b.requestId,...timing,help:current.dialogue?'ai':'none',elapsed:last&&Number.isFinite(elapsed)?elapsed:null})+'\n',{flag:'a'});
          }
          let graded;
          try{graded=await gradeAnswer(b.path,destination,current.problem,rows,controller.signal);}
          catch(error){graded={verdict:'unavailable',grade:String(error?.message??'').split('\n')[0].slice(0,200)};}
          void noteService.poll();
          send(res,200,{frame:{...current,...learning.standing({path:b.path,rows:looseEvents()}),submission:destination,verdict:graded.verdict,grade:graded.grade},message:(repeated?'Already submitted / 이미 제출한 답: ':'Submitted · requesting feedback / 제출됨 · 피드백 요청 중: ')+destination});return true;
        }
        if(url.pathname!=='/api/coach/ask')fail(404,'Not found');
        stage='coach';
        const reply=await ask({provider:b.provider,model:chosen.model,effort:chosen.effort,action:b.action,problem:current.problem,draft:b.draft,message:b.message,selection:b.selection,workHistory:checkpoint?.evidence??'',
          grading:b.action==='subproblem'&&current.submission?gradingText(current.submission):'',
          history:current.dialogue?[{role:'user',content:current.dialogue.slice(-16000)}]:[]},{signal:controller.signal});
        controller.signal.throwIfAborted();
        // Check disk changes again after the external process returns.
        const unchanged=()=>read(b.path)===current.problem&&read(stem(b.path)+'.chat.md')===current.dialogue;
        if(!unchanged())fail(409,'Context changed while coach was responding; retry.');
        const at=new Date().toISOString();let examplePath='';
        // A subproblem reply is a smaller graded problem, or a missing syntax/API fact; validate before anything is written.
        // Whether a reply carries a subproblem or a valid fact is read here; the verified `replyRoute` picks descend, fact or reject.
        let route=null,fact=null;
        if(b.action==='subproblem'){
          const ok=item=>item&&typeof item.title==='string'&&item.title.trim();
          const candidate=reply.subproblem?null:reply.fact;
          route=replyRoute({hasSubproblem:Boolean(reply.subproblem),hasFact:Boolean(candidate)&&Boolean(ok(candidate)&&typeof reply.message==='string'&&reply.message.trim()&&typeof candidate.example==='string'&&candidate.example.trim()&&candidate.title.length<=200&&candidate.example.length<=8000)});
          if(route==='reject')fail(502,'Missing subproblem');
          if(route==='fact')fact=candidate;
        }
        if(b.action==='chat'||b.action==='example'||fact||route==='descend')events();
        if(b.action==='example'||route==='descend'){
          if(typeof reply.message!=='string'||!reply.message.trim()||reply.message.length>16000)fail(502,b.action==='example'?'Missing example':'Missing subproblem');
        }
        // A smaller problem is published only if its generated tests accept the reference solution and reject a body-less stub (verified `publishesChild`).
        // The reference solution lives in memory for that one check: it is never written, logged or sent.
        let child=null;
        if(route==='descend'){
          const sub=reply.subproblem;
          if(typeof sub.solution==='string'&&sub.solution.trim()&&reply.message.includes(sub.solution.trim()))fail(502,'Coach reply contained the solution');
          const eligible=!current.proposal&&existsSync(safe(stem(b.path).replace(/(?:\.\d+)*$/,'')+'.tests.scala'));
          const screened=eligible?screen(sub):{ok:false};
          let verified={solutionPassed:false,stubFailed:false},path='';
          if(screened.ok){
            const parent=stem(b.path);let n=1;
            while(['.md','.proposal.md','.tests.scala'].some(ext=>existsSync(safe(parent+'.'+n+ext))))n++;
            path=parent+'.'+n+'.md';
            const folder=b.path.split('/')[0],project=existsSync(safe(folder+'/project.scala'))?safe(folder+'/project.scala'):'';
            stage='checking';
            verified=await verifySubproblem({id:stamp(path).id,sub:screened.value,projectPath:project,signal:controller.signal,run:grader.run,timeoutMs:grader.childTimeoutMs,executables:grader.executables});
            controller.signal.throwIfAborted();
            if(!unchanged())fail(409,'Context changed while the smaller problem was verified; retry.');
          }
          if(publishesChild({requested:eligible,screened:screened.ok,solutionPassed:verified.solutionPassed,stubFailed:verified.stubFailed})){
            const context=stamp(path),limit=Math.min(limitMillis(current.problem)||120000,120000)/1000+'s';
            writeNew(path.replace(/\.md$/,'.tests.scala'),verified.source);
            writeNew(path,problemSource({id:context.id,field:context.field,parent:context.parent,depth:context.depth,limit,provider:b.provider,at,...screened.value}).replace('\nsource: coach\nprovider: '+b.provider+'\n',found=>found.slice(0,-1)+frontMatter(chosen)+'\n'));
            writeFileSync(join(root,'log.jsonl'),JSON.stringify({at,...context,event:'posed',provider:b.provider,...marks(chosen),generated:true})+'\n',{flag:'a'});
            child=path;
          }
        }
        if(b.action==='example'||fact){
          let n=1;while(existsSync(safe(stem(b.path)+'.example'+(n===1?'':n)+'.md')))n++;
          examplePath=stem(b.path)+'.example'+(n===1?'':n)+'.md';
          const marks=fact?'verified: false\nkind: fact\ngap: '+JSON.stringify(fact.title)+'\n':'verified: false\n',content=fact?reply.message+'\n\n'+fence(fact.example)+'\n'+fact.example+'\n'+fence(fact.example):reply.message;
          writeNew(examplePath,'---\nsource: '+b.path+'\nprovider: '+JSON.stringify(b.provider)+frontMatter(chosen,JSON.stringify)+'\ncreated_at: '+at+'\n'+marks+'---\n# '+(fact?'문법 예제 / Syntax example':'풀이 예제 / Worked example')+'\n\n'+content+'\n');
        }
        const shown=fact?reply.message+'\n\n'+fence(fact.example)+'\n'+fact.example+'\n'+fence(fact.example):reply.message;
        const turn='\n## '+at+' · '+b.provider+' · '+b.action+'\n\n### Learner\n'+(b.message||b.action)+(b.selection?'\n\n### Selection\n'+b.selection:'')+'\n\n### Coach\n'+shown+(examplePath?'\n\nExample file / 예제 파일: `'+examplePath+'`':'')+(child?'\n\nSmaller problem / 하위 문제: `'+child+'`':'')+'\n';
        const chat=safe(stem(b.path)+'.chat.md');writeFileSync(chat,turn,{flag:'a',mode:0o600});
        if(b.action==='chat'||b.action==='example'||fact){
          const context=stamp(b.path);
          const event=fact?{event:'example',path:examplePath,verified:false,kind:'fact',gap:fact.title}:b.action==='example'?{event:'example',path:examplePath,verified:false}:{event:'asked',topic:context.id,question:b.message};
          writeFileSync(join(root,'log.jsonl'),JSON.stringify({at,...context,provider:b.provider,...marks(chosen),...event})+'\n',{flag:'a'});
        }
        void noteService.poll();
        send(res,200,{frame:frame(child??b.path),message:fact?'Syntax example saved / 문법 예제 저장됨: '+examplePath:examplePath?'Example saved / 예제 저장됨: '+examplePath:child?'Smaller problem / 하위 문제':b.action==='subproblem'?'Hint only / 힌트만':''});return true;
      } finally {busy=false;stage='';res.removeListener('close',abort);}
    }catch(error){send(res,error.status??502,{error:error.message});return true;}
  };
  return Object.assign(handler,{start:noteService.start,poll:noteService.poll,close:noteService.close});
}
