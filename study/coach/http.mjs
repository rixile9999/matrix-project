import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, realpathSync, existsSync, renameSync, unlinkSync, lstatSync } from 'node:fs';
import { join, resolve, dirname, sep } from 'node:path';
import { askCoach } from './index.mjs';
import { createNoteService } from './notes.mjs';
import { createWorkStore, limitMillis } from './work.mjs';

const hash = s => createHash('sha256').update(s).digest('hex');
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
const send = (res,status,data) => { if(res.destroyed)return; res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(data)); };
const body = async req => { const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>(req.url==='/api/coach/work'?1000000:150000))fail(413,'Input too large');chunks.push(chunk);}try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{fail(400,'Invalid JSON');} };
export function createCoachHandler(directory, { ask = askCoach, notes = {} } = {}) {
  const root = realpathSync(directory), token = randomUUID();let busy=false;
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
  const frame = path => {
    problemPath(path);const latest=work.read(path).latest;const draft=latest?.text??read(stem(path)+'.draft.md');
    return {path,limitMs:limitMillis(read(path)),work:latest?{session:latest.session,seq:latest.seq}:null,problem:read(path),draft,saved:draft,version:hash(draft),dialogue:read(stem(path)+'.chat.md'),question:'',selection:'',proposal:path.endsWith('.proposal.md')};
  };
  const writeNew = (relative,text) => writeFileSync(safe(relative),text,{flag:'wx',mode:0o600});
  const events = () => {const file=join(root,'log.jsonl');if(existsSync(file)&&lstatSync(file).isSymbolicLink())fail(400,'Symlink log');return existsSync(file)?readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse):[];};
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
        send(res,200,{token,problems:problems.sort(),providers:['codex','claude','qwen','agy'],notionConfigured:noteService.configured()});return true;
      }
      if(req.method==='GET'&&url.pathname==='/api/coach/notes-status'){send(res,200,{note:noteService.read()});return true;}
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
        const checkpoint=work.context(b.path,b.work,b.draft,current.problem);
        if(url.pathname==='/api/coach/submit'){
          if(!b.draft.trim()||!/^[-a-zA-Z0-9]{16,80}$/.test(b.requestId??''))fail(400,'Invalid submission');
          const rows=events();
          let timing=checkpoint?{time:(checkpoint.workMs/1000).toFixed(3)+'s',workMs:checkpoint.workMs,coachMs:checkpoint.coachMs,awayMs:checkpoint.awayMs,limitMs:limitMillis(current.problem),overLimit:limitMillis(current.problem)>0&&checkpoint.workMs>limitMillis(current.problem),workSession:checkpoint.session,workSeq:checkpoint.seq,attempt:checkpoint.attempt}:{time:'unknown'};
          const base=stem(b.path);let destination='',n=1;
          while(true){const name=base+'.answer'+(n===1?'':n)+'.md';const previous=read(name);
            if(previous.split('\n---\n')[0].split('\n').includes('request: '+b.requestId)){if(previous.slice(previous.indexOf('\n---\n')+5)!==b.draft)fail(409,'Submission ID conflict');destination=name;
              const metadata=Object.fromEntries(previous.split('\n---\n')[0].split('\n').slice(1).map(line=>{const at=line.indexOf(': ');return [line.slice(0,at),line.slice(at+2)];}));
              timing={time:metadata.time??'unknown'};
              for(const key of ['workMs','coachMs','awayMs','limitMs','workSeq','attempt'])if(metadata[key]!==undefined)timing[key]=Number(metadata[key]);
              if(metadata.workSession)timing.workSession=metadata.workSession;
              if(metadata.overLimit!==undefined)timing.overLimit=metadata.overLimit==='true';
              break;}
            if(!existsSync(safe(name))){destination=name;writeNew(name,'---\nrequest: '+b.requestId+'\nsource: '+b.path+'\nproposal: '+current.proposal+'\n'+Object.entries(timing).map(([k,v])=>k+': '+v).join('\n')+'\nhelp: '+(current.dialogue?'ai':'none')+'\n---\n'+b.draft);break;}n++;
          }
          if(!rows.some(e=>e.requestId===b.requestId)){
            const context=stamp(b.path),{field,id}=context,at=new Date().toISOString();
            const last=rows.filter(e=>e.field===field&&e.id===id&&['posed','reviewed'].includes(e.event)).at(-1);
            const elapsed=last?Math.max(0,(Date.now()-Date.parse(last.at))/60000):0;
            writeFileSync(join(root,'log.jsonl'),JSON.stringify({at,...context,event:'answered',provider:b.provider,requestId:b.requestId,...timing,help:current.dialogue?'ai':'none',elapsed:last&&Number.isFinite(elapsed)?elapsed:null})+'\n',{flag:'a'});
          }
          void noteService.poll();
          send(res,200,{frame:current,message:'Submitted (not graded) / 제출됨 (미채점): '+destination});return true;
        }
        if(url.pathname!=='/api/coach/ask')fail(404,'Not found');
        const reply=await ask({provider:b.provider,action:b.action,problem:current.problem,draft:b.draft,message:b.message,selection:b.selection,workHistory:checkpoint?.evidence??'',
          history:current.dialogue?[{role:'user',content:current.dialogue.slice(-16000)}]:[]},{signal:controller.signal});
        controller.signal.throwIfAborted();
        // Check disk changes again after the external process returns.
        if(read(b.path)!==current.problem||read(stem(b.path)+'.chat.md')!==current.dialogue)fail(409,'Context changed while coach was responding; retry.');
        const at=new Date().toISOString();let examplePath='';
        if(b.action==='chat'||b.action==='example')events();
        if(b.action==='example'){
          if(typeof reply.message!=='string'||!reply.message.trim()||reply.message.length>16000)fail(502,'Missing example');
          let n=1;while(existsSync(safe(stem(b.path)+'.example'+(n===1?'':n)+'.md')))n++;
          examplePath=stem(b.path)+'.example'+(n===1?'':n)+'.md';
          writeNew(examplePath,'---\nsource: '+b.path+'\nprovider: '+JSON.stringify(b.provider)+'\ncreated_at: '+at+'\nverified: false\n---\n# 풀이 예제 / Worked example\n\n'+reply.message+'\n');
        }
        const turn='\n## '+at+' · '+b.provider+' · '+b.action+'\n\n### Learner\n'+(b.message||b.action)+(b.selection?'\n\n### Selection\n'+b.selection:'')+'\n\n### Coach\n'+reply.message+(examplePath?'\n\nExample file / 예제 파일: `'+examplePath+'`':'')+'\n';
        const chat=safe(stem(b.path)+'.chat.md');writeFileSync(chat,turn,{flag:'a',mode:0o600});
        if(b.action==='chat'||b.action==='example'){
          const context=stamp(b.path);
          const event=b.action==='example'?{event:'example',path:examplePath,verified:false}:{event:'asked',topic:context.id,question:b.message};
          writeFileSync(join(root,'log.jsonl'),JSON.stringify({at,...context,provider:b.provider,...event})+'\n',{flag:'a'});
        }
        void noteService.poll();
        let result=frame(b.path);
        if(b.action==='subproblem'){
          if(!reply.subproblem)fail(502,'Missing subproblem');
          const parent=stem(b.path).replace(/\.proposal$/,'');let n=1;
          while(existsSync(safe(parent+'.'+n+'.md'))||existsSync(safe(parent+'.'+n+'.proposal.md')))n++;
          const child=parent+'.'+n+'.proposal.md';
          writeNew(child,'---\nparent: '+b.path+'\nlimit: '+(Math.min(limitMillis(current.problem)||120000,120000)/1000)+'s\nverified: false\nstatus: proposal\n---\n# '+reply.subproblem.title+'\n\n'+reply.subproblem.prompt+'\n');
          result=frame(child);
        }
        send(res,200,{frame:result,message:examplePath?'Example saved / 예제 저장됨: '+examplePath:b.action==='subproblem'?'Unverified problem · answers accepted / 미검증 하위 문제 · 답 제출 가능':''});return true;
      } finally {busy=false;res.removeListener('close',abort);}
    }catch(error){send(res,error.status??502,{error:error.message});return true;}
  };
  return Object.assign(handler,{start:noteService.start,poll:noteService.poll,close:noteService.close});
}
