#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspect,rehearse,renderHtml,redact} from '../src/core.mjs';

const args=process.argv.slice(2);
if(!args.length||args.includes('--help')||args.includes('-h')){
  console.log(`Deployloom — local deployment rehearsal, by Clickdz.ai

Usage:
  deployloom inspect [project] [--provider auto|vercel|github|generic]
  deployloom rehearse [project] [--timeout 120] [--skip-tests]
  deployloom install-skill --directory .agents/skills

Options:
  --output PREFIX    Write PREFIX.json and PREFIX.html (default deployloom-report)
  --strict           Warnings also cause exit code 1
  --force            Replace existing reports or skill
  --provider NAME    Select simulated CI flags and project checks

inspect runs static checks; rehearse also executes your build/test scripts.
No install, deployment, cloud credentials or network access is performed by
Deployloom itself. Project commands are real programs and may use the network,
spend money or modify files. Use trusted projects only.
`);process.exit(0);
}
const action=args.shift(),opts={provider:'auto',output:'deployloom-report',timeout:120};
let project='.';
try{
  for(let i=0;i<args.length;i++){
    const arg=args[i];
    if(['--provider','--output','--timeout','--directory'].includes(arg)){
      if(!args[i+1]||args[i+1].startsWith('--'))throw Error('Missing value for '+arg);
      opts[arg.slice(2)]=args[++i];
    }else if(arg==='--strict'||arg==='--force'||arg==='--skip-tests')opts[arg.slice(2)]=true;
    else if(arg.startsWith('-'))throw Error('Unknown option '+arg);
    else if(project!=='.')throw Error('Provide only one project directory.');
    else project=arg;
  }
  if(action==='install-skill'){
    if(!opts.directory)throw Error('Provide --directory for skill installation.');
    const target=path.resolve(opts.directory,'deployloom','SKILL.md');
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,fs.readFileSync(fileURLToPath(new URL('../skill/SKILL.md',import.meta.url)),'utf8'),{flag:opts.force?'w':'wx'});
    console.log('Installed skill: '+target);process.exit(0);
  }
  if(!['inspect','rehearse'].includes(action))throw Error('Choose inspect or rehearse.');
  const timeout=Number(opts.timeout);if(!Number.isFinite(timeout)||timeout<=0)throw Error('Timeout must be a positive number.');
  const jsonPath=path.resolve(opts.output+'.json'),htmlPath=path.resolve(opts.output+'.html');
  if(!opts.force&&(fs.existsSync(jsonPath)||fs.existsSync(htmlPath)))throw Error('Report exists. Choose --output or use --force.');
  const state=inspect(path.resolve(project),{provider:opts.provider});
  const report=action==='rehearse'?await rehearse(state,{timeout,skipTests:opts['skip-tests']}):state.report;
  // Redact environment values from all report fields, including project-controlled names.
  const clean=JSON.parse(redact(JSON.stringify(report)));
  fs.mkdirSync(path.dirname(jsonPath),{recursive:true});
  fs.writeFileSync(jsonPath,JSON.stringify(clean,null,2)+'\n',{flag:opts.force?'w':'wx'});
  fs.writeFileSync(htmlPath,renderHtml(clean),{flag:opts.force?'w':'wx'});
  console.log('Deployloom / '+clean.project+' / '+clean.provider);
  for(const item of clean.issues)console.log(item.severity.toUpperCase()+' '+item.code+': '+item.message+'\n  '+item.fix);
  console.log('Report: '+htmlPath+'\nJSON: '+jsonPath);
  process.exitCode=clean.issues.some(x=>x.severity==='error'||opts.strict&&x.severity==='warning')?1:0;
}catch(error){console.error('deployloom: '+redact(error.message));process.exitCode=2;}
