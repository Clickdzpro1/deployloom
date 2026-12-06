import fs from 'node:fs';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';

const ignored=new Set(['node_modules','.git','.next','dist','build','coverage','.vercel','.venv','.deployloom']);
const sourceExtensions=new Set(['.js','.jsx','.ts','.tsx','.mjs','.cjs']);
const envName=/^[A-Za-z_][A-Za-z0-9_]*$/;
export const profiles={
  vercel:{CI:'true',VERCEL:'1',VERCEL_ENV:'preview'},
  github:{CI:'true',GITHUB_ACTIONS:'true'},
  generic:{CI:'true'}
};
export function redact(text,env=process.env){
  let value=String(text);
  const secrets=Object.entries(env).filter(([k,v])=>/secret|token|password|passwd|api.?key|database.?url|credential/i.test(k)&&v&&v.length>=4).map(([,v])=>v).sort((a,b)=>b.length-a.length);
  for(const secret of secrets)value=value.split(secret).join('[REDACTED]');
  return value.replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/g,'$1[REDACTED]@')
    .replace(/\b((?:sk|ghp|gho|github_pat)[_-])[A-Za-z0-9_-]{12,}/g,'[REDACTED]');
}
function jsonFile(root,name,issues){
  const location=path.join(root,name);
  if(!fs.existsSync(location))return null;
  try{return JSON.parse(fs.readFileSync(location,'utf8'));}
  catch{issues.push({code:'INVALID_JSON',severity:'error',file:name,message:'Invalid JSON configuration.',fix:'Fix the JSON syntax before building.'});return null;}
}
function filesUnder(root,limit=1500){
  const found=[];let truncated=false;
  function walk(directory){
    for(const entry of fs.readdirSync(directory,{withFileTypes:true})){
      if(found.length>=limit){truncated=true;return;}
      if(entry.isSymbolicLink()||ignored.has(entry.name)||entry.name.startsWith('.env'))continue;
      const full=path.join(directory,entry.name);
      if(entry.isDirectory())walk(full);else if(entry.isFile())found.push(full);
    }
  }
  walk(root);return {found,truncated};
}
function resolveImport(base,relative){
  const normalized=relative;
  const candidates=[normalized,...['.js','.jsx','.ts','.tsx','.mjs','.cjs','.json','.css'].map(x=>normalized+x),
    ...['index.js','index.jsx','index.ts','index.tsx'].map(x=>path.join(normalized,x))];
  for(const candidate of candidates){
    const parts=candidate.split(/[\\/]+/);
    let current=base,mismatch=false,valid=true;
    for(const part of parts){
      if(!part||part==='.')continue;
      if(part==='..'){current=path.dirname(current);continue;}
      try{
        const entries=fs.readdirSync(current);
        const actual=entries.includes(part)?part:entries.find(x=>x.toLowerCase()===part.toLowerCase());
        if(!actual){valid=false;break;}
        mismatch ||= actual!==part;current=path.join(current,actual);
      }catch{valid=false;break;}
    }
    if(valid&&fs.statSync(current).isFile())return {mismatch,actual:current};
  }
  return null;
}
function inside(root,value){
  const target=path.resolve(root,value),relative=path.relative(root,target);
  return relative!==''&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);
}
export function inspect(project,{provider='auto',env=process.env}={}){
  const root=fs.realpathSync(project),issues=[];
  const add=(code,severity,message,fix,file)=>issues.push({code,severity,message,fix,...(file?{file}:{})});
  const pkg=jsonFile(root,'package.json',issues),config=jsonFile(root,'deployloom.json',issues)||{};
  const vercel=jsonFile(root,'vercel.json',issues);
  let chosen=provider==='auto'?(config.provider||(vercel?'vercel':fs.existsSync(path.join(root,'.github','workflows'))?'github':'generic')):provider;
  if(!profiles[chosen])throw new Error('Provider must be auto, vercel, github, or generic.');
  if(pkg===null&&!fs.existsSync(path.join(root,'Dockerfile'))&&!config.steps)
    add('NO_BUILD_CONTRACT','warning','No package.json, Dockerfile, or custom build steps found.','Add deployloom.json steps for your build system.');
  if(pkg?.scripts?.build===undefined&&!config.steps)
    add('NO_BUILD_SCRIPT','warning','No build script is configured.','Add a build script or explicit deployloom.json steps.','package.json');
  if(!pkg?.scripts?.test&&!config.steps)
    add('NO_TEST_SCRIPT','warning','No test script is configured.','Add meaningful tests; a successful build alone does not verify behavior.','package.json');
  const lockNames=['package-lock.json','npm-shrinkwrap.json','pnpm-lock.yaml','yarn.lock','bun.lock','bun.lockb'];
  const locks=lockNames.filter(x=>fs.existsSync(path.join(root,x)));
  if(locks.length>1)add('CONFLICTING_LOCKFILES','error','Multiple package-manager lockfiles found: '+locks.join(', '),'Keep the lockfile used by your deployment provider.');
  if(pkg&&!locks.length)add('NO_LOCKFILE','warning','No dependency lockfile found.','Commit a lockfile and use frozen installs in CI.','package.json');
  if(pkg?.engines?.node)add('NODE_RANGE_REVIEW','info','Project declares Node '+String(pkg.engines.node),'Confirm the local and provider Node versions satisfy this range. Deployloom does not implement a semver solver.','package.json');
  if(chosen==='vercel'&&vercel?.buildCommand&&!config.steps)
    add('PROVIDER_BUILD_OVERRIDE','error','vercel.json overrides the build command.','Mirror this command as an explicit command array in deployloom.json steps; it will not be silently ignored.','vercel.json');
  const required=new Set();
  if(config.requiredEnv!==undefined&&(!Array.isArray(config.requiredEnv)||config.requiredEnv.some(x=>typeof x!=='string'||!envName.test(x))))
    add('INVALID_ENV_CONTRACT','error','requiredEnv must contain environment-variable names.','Use a JSON array such as ["DATABASE_URL"].','deployloom.json');
  else for(const key of config.requiredEnv||[])required.add(key);
  const envExample=path.join(root,'.env.example');
  if(fs.existsSync(envExample)){
    for(const line of fs.readFileSync(envExample,'utf8').split(/\r?\n/)){
      const match=line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
      if(match)required.add(match[1]);
    }
  }
  const runEnv={...env,...profiles[chosen]};
  for(const name of required){
    if(!runEnv[name])add('MISSING_ENV','error','Required environment variable is missing: '+name,'Set it in the shell running the rehearsal and in the matching cloud environment.','.env.example / deployloom.json');
    if(/^(NEXT_PUBLIC_|VITE_|PUBLIC_).*(SECRET|PRIVATE|PASSWORD|TOKEN)/i.test(name))
      add('PUBLIC_SECRET_NAME','warning','A public client variable looks sensitive: '+name,'Confirm the value is safe to ship to browsers. Rename and rotate it if it contains a secret.');
  }
  if(config.steps!==undefined&&(!Array.isArray(config.steps)||config.steps.some(s=>!s||typeof s.name!=='string'||!Array.isArray(s.command)||!s.command.length||s.command.some(x=>typeof x!=='string'||!x||x.includes('\0'))||(s.timeoutSeconds!==undefined&&(!Number.isFinite(s.timeoutSeconds)||s.timeoutSeconds<=0)))))
    add('INVALID_STEPS','error','Build steps have an invalid shape.','Use {name,command:[executable,...args],timeoutSeconds:120}.','deployloom.json');
  const outputDir=config.outputDir??vercel?.outputDirectory;
  if(outputDir!==undefined&&(typeof outputDir!=='string'||!inside(root,outputDir)))
    add('INVALID_OUTPUT_PATH','error','The output directory must be a non-root path inside the project.','Use an output directory such as dist or .next.','deployloom.json');
  const {found,truncated}=filesUnder(root);
  if(truncated)add('SCAN_LIMIT','warning','Source scan reached its 1,500-file budget.','Review unscanned files or run narrower project roots.');
  let checked=0;
  for(const file of found){
    if(!sourceExtensions.has(path.extname(file))||fs.statSync(file).size>512000)continue;
    checked++;
    const text=fs.readFileSync(file,'utf8');
    const imports=/(?:from\s*|import\s*\(|import\s*|require\s*\()(['"])(\.[^'"]+)\1/g;
    for(const match of text.matchAll(imports)){
      const relative=match[2].split(/[?#]/)[0];
      const resolved=resolveImport(path.dirname(file),relative);
      if(resolved?.mismatch)add('IMPORT_CASE_MISMATCH','error','Import casing differs from the filesystem: '+relative,'Match every path segment exactly; Linux builds use case-sensitive paths.',path.relative(root,file));
    }
  }
  const manager=locks.includes('pnpm-lock.yaml')?'pnpm':locks.includes('yarn.lock')?'yarn':locks.some(x=>x.startsWith('bun.lock'))?'bun':'npm';
  const report={
    schema_version:1,tool:'deployloom',version:'0.1.0',created_at:new Date().toISOString(),
    project:path.basename(root),provider:chosen,local_node:process.versions.node,local_os:process.platform,
    mode:'inspect',issues,steps:[],checked_source_files:checked,
    required_env_names:[...required],output_directory:typeof outputDir==='string'?outputDir:null,
    parity:[
      {area:'Project configuration, env names, import casing',status:'checked',detail:'Static local checks; source import scanning is heuristic.'},
      {area:'Provider environment flags',status:'simulated',detail:'CI flags only; no cloud runner or hosted services are created.'},
      {area:'Build and tests',status:'unverified',detail:'Use rehearse to run the local build contract.'},
      {area:'Clean dependency install and Linux filesystem',status:'unverified',detail:'Dependencies and OS are those already present locally.'},
      {area:'Cloud runtime, routing, secrets, permissions, quotas, billing',status:'unverified',detail:'A real provider preview is still required.'}
    ]
  };
  return {root,pkg,config,manager,env:runEnv,report};
}
function defaultCommand(manager,script){
  if(manager==='npm'){
    const cli=path.join(path.dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
    if(fs.existsSync(cli))return [process.execPath,cli,'run',script];
  }
  // These tokens are fixed, never derived from project-controlled script text.
  return process.platform==='win32'?[process.env.ComSpec||'cmd.exe','/d','/s','/c',manager+' run '+script]:[manager,'run',script];
}
export function diagnose(log){
  const rules=[
    [/cannot find module|module not found|could not resolve/i,'MODULE_NOT_FOUND','Check dependency declarations, import paths, and exact filename casing.'],
    [/environment variable|missing.*(?:api.?key|secret|token)|DATABASE_URL/i,'BUILD_ENV_MISSING','Provide the variable in the local shell and the provider’s matching build environment.'],
    [/heap out of memory|allocation failed|ENOMEM/i,'BUILD_OUT_OF_MEMORY','Reduce build concurrency or increase the build memory budget, then repeat.'],
    [/TS\d{4}|type error|TypeScript error/i,'TYPECHECK_FAILED','Resolve the reported TypeScript error and repeat the build.'],
    [/EACCES|permission denied/i,'BUILD_PERMISSION','Check executable permissions and writable output paths.'],
    [/ENOSPC|no space left/i,'BUILD_DISK_FULL','Free local build space or revise the runner disk budget.']
  ];
  return rules.filter(([re])=>re.test(log)).map(([,code,fix])=>({code,severity:'error',message:'Build output matched '+code.toLowerCase().replaceAll('_',' ')+'.',fix}));
}
export function executeStep(step,{root,env,timeout=120}){
  return new Promise(resolve=>{
    const start=Date.now(),budget=step.timeoutSeconds??timeout;
    let log='',timedOut=false,failedToStart=null,settled=false;
    const child=spawn(step.command[0],step.command.slice(1),{cwd:root,env,windowsHide:true,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe']});
    const append=data=>{log=(log+data.toString()).slice(-1000000);};
    child.stdout?.on('data',append);child.stderr?.on('data',append);
    const finish=(code,signal)=>{
      if(settled)return;settled=true;clearTimeout(timer);
      const clean=redact(log,env);
      resolve({name:redact(step.name,env),status:timedOut?'timeout':failedToStart?'error':code===0?'passed':'failed',
        exit_code:code,signal:signal||null,duration_seconds:(Date.now()-start)/1000,
        log:clean,...(failedToStart?{error:failedToStart}:{}),diagnostics:diagnose(clean)});
    };
    const stop=()=>{
      if(!child.pid)return;
      if(process.platform==='win32')spawnSync('taskkill.exe',['/pid',String(child.pid),'/t','/f'],{windowsHide:true,stdio:'ignore'});
      else {try{process.kill(-child.pid,'SIGKILL');}catch{}}
    };
    const timer=setTimeout(()=>{timedOut=true;stop();},budget*1000);
    child.on('error',err=>{failedToStart=err.code||'SPAWN_ERROR';finish(null,null);});
    child.on('close',(code,signal)=>finish(code,signal));
  });
}
export async function rehearse(state,{timeout=120,skipTests=false}={}){
  if(!Number.isFinite(timeout)||timeout<=0)throw new Error('Timeout must be positive.');
  const {root,pkg,config,manager,env,report}=state;report.mode='rehearse';
  if(report.issues.some(x=>x.severity==='error'))return report;
  const steps=config.steps||[
    ...(pkg?.scripts?.build?[{name:'build',command:defaultCommand(manager,'build')}]:[]),
    ...(!skipTests&&pkg?.scripts?.test?[{name:'test',command:defaultCommand(manager,'test')}]:[])
  ];
  if(!steps.length)report.issues.push({code:'NOTHING_EXECUTED',severity:'error',message:'No build or test command was available.',fix:'Configure deployloom.json steps for this project.'});
  for(const step of steps){
    const result=await executeStep(step,{root,env,timeout});report.steps.push(result);
    if(result.status!=='passed'){
      report.issues.push(...result.diagnostics);
      report.issues.push({code:result.status==='timeout'?'STEP_TIMEOUT':'STEP_FAILED',severity:'error',message:result.name+' '+result.status+'.',fix:result.status==='timeout'?'Investigate a stalled command or raise its explicit timeout.':'Read the redacted step log, fix the error, and repeat.'});
      break;
    }
  }
  const parity=report.parity.find(x=>x.area==='Build and tests');
  if(report.steps.length){
    parity.status=report.steps.every(x=>x.status==='passed')?'checked':'failed';
    parity.detail='Ran '+report.steps.map(x=>x.name).join(', ')+' locally. Only these commands are verified.';
  }
  if(skipTests)report.issues.push({code:'TESTS_SKIPPED',severity:'warning',message:'Default test command was skipped.',fix:'Run your test suite separately before deployment.'});
  if(report.output_directory&&report.steps.length&&report.steps.every(x=>x.status==='passed')){
    const output=path.join(root,report.output_directory);
    if(!fs.existsSync(output)||!fs.statSync(output).isDirectory()||!fs.readdirSync(output).length)
      report.issues.push({code:'MISSING_BUILD_OUTPUT',severity:'error',message:'Configured output directory is missing or empty.',fix:'Align outputDir with the directory produced by your build.'});
    else report.issues.push({code:'OUTPUT_PRESENT',severity:'info',message:'Configured output directory contains files.',fix:'Check artifact freshness, routes, functions and asset paths in a provider preview.'});
  }
  return report;
}
export function renderHtml(report){
  const e=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const errors=report.issues.filter(x=>x.severity==='error').length;
  const issues=report.issues.map(x=>'<article><b>'+e(x.severity.toUpperCase()+' / '+x.code)+'</b><h3>'+e(x.message)+'</h3><p>'+e(x.fix)+'</p>'+(x.file?'<code>'+e(x.file)+'</code>':'')+'</article>').join('');
  const ledger=report.parity.map(x=>'<tr><td>'+e(x.area)+'</td><td><b>'+e(x.status)+'</b></td><td>'+e(x.detail)+'</td></tr>').join('');
  const steps=report.steps.map(s=>'<details><summary>'+e(s.name+' — '+s.status+' / '+s.duration_seconds.toFixed(2)+'s')+'</summary><pre>'+e(s.log)+'</pre></details>').join('');
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Deployloom — deployment rehearsal report</title><style>body{margin:0;background:#f5f4ef;color:#162633;font:16px/1.6 system-ui,sans-serif}main{max-width:1050px;margin:auto;padding:40px 24px}header{border-bottom:1px solid #ccd4d5;padding-bottom:30px}h1{font-size:clamp(36px,7vw,70px);letter-spacing:-.055em;line-height:1.05}small{letter-spacing:.1em}article,details{background:white;padding:22px;border:1px solid #d8ddda;border-radius:12px;margin:15px 0}article p{color:#435660}h3{margin:8px 0}table{width:100%;border-collapse:collapse;font-size:14px}td,th{padding:14px;text-align:left;border-bottom:1px solid #ccd4d5;vertical-align:top}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#162633;color:#e7eff4;padding:20px;font-size:12px}summary{cursor:pointer}footer{margin-top:35px;border-top:1px solid #ccd4d5;padding-top:20px}a{color:inherit}</style><main><header><small>DEPLOYLOOM / OPEN SOURCE BY CLICKDZ.AI</small><h1>Rehearse the build.<br>Catch the failure early.</h1><p>'+e(report.project)+' · '+e(report.provider)+' · '+e(report.mode)+' · '+errors+' blocking issue(s)</p><p>Local evidence, not a production guarantee. No deployment was performed by Deployloom.</p></header><h2>Findings & fixes</h2>'+issues+'<h2>Cloud parity ledger</h2><table><tr><th>Area</th><th>Evidence</th><th>What it means</th></tr>'+ledger+'</table><h2>Build evidence</h2>'+ (steps||'<p>No build was run.</p>')+'<footer><a href="https://clickdz.ai">Clickdz.ai</a> · '+e(report.created_at)+' · Review logs before sharing; redaction is best-effort.</footer></main></html>';
}
