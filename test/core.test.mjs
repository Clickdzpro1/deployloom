import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {inspect,rehearse,executeStep,renderHtml,redact} from '../src/core.mjs';

function fixture(t,data={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'deployloom-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const [name,value] of Object.entries(data)){
    const dest=path.join(root,name);fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,typeof value==='string'?value:JSON.stringify(value));
  }
  return root;
}
test('inspect detects missing env and conflicting lockfiles without running scripts',t=>{
  const root=fixture(t,{'package.json':{scripts:{build:'node -e "throw Error()"'}},'package-lock.json':'{}','yarn.lock':'','#ignored':'','.env.example':'DATABASE_URL=example'});
  const state=inspect(root,{provider:'vercel',env:{}});
  assert.equal(state.env.VERCEL_ENV,'preview');
  assert(state.report.issues.some(x=>x.code==='MISSING_ENV'));
  assert(state.report.issues.some(x=>x.code==='CONFLICTING_LOCKFILES'));
  assert.equal(state.report.steps.length,0);
  assert(!JSON.stringify(state.report).includes('=example'));
});
test('catches import casing that fails on Linux',t=>{
  const root=fixture(t,{'package.json':{},'src/Widget.js':'export default 1;','index.js':"import x from './src/widget.js';"});
  assert(inspect(root).report.issues.some(x=>x.code==='IMPORT_CASE_MISMATCH'));
});
test('invalid JSON becomes an actionable blocking finding',t=>{
  const root=fixture(t,{'package.json':'{bad'});
  assert(inspect(root).report.issues.some(x=>x.code==='INVALID_JSON'&&x.severity==='error'));
});
test('runs real custom build/test commands and checks output',async t=>{
  const root=fixture(t,{'deployloom.json':{provider:'github',outputDir:'dist',steps:[
    {name:'build',command:[process.execPath,'-e',"const fs=require('fs');fs.mkdirSync('dist');fs.writeFileSync('dist/index.html','ok');if(process.env.CI!=='true')process.exit(2)"]},
    {name:'test',command:[process.execPath,'-e',"if(require('fs').readFileSync('dist/index.html','utf8')!=='ok')process.exit(3)"]}
  ]}});
  const report=await rehearse(inspect(root));
  assert.deepEqual(report.steps.map(x=>x.status),['passed','passed']);
  assert(report.issues.some(x=>x.code==='OUTPUT_PRESENT'));
  assert.equal(report.parity.find(x=>x.area==='Build and tests').status,'checked');
  assert(report.parity.some(x=>x.status==='unverified'));
});
test('failed build stops later steps and redacts known secret values',async t=>{
  const secret='private-token-for-test-only';
  const root=fixture(t,{'deployloom.json':{steps:[
    {name:'broken build',command:[process.execPath,'-e',"console.error('Cannot find module '+process.env.API_TOKEN);process.exit(4)"]},
    {name:'must not run',command:[process.execPath,'-e',"require('fs').writeFileSync('unwanted','bad')"]}
  ]}});
  const report=await rehearse(inspect(root,{env:{...process.env,API_TOKEN:secret}}));
  assert.equal(report.steps.length,1);
  assert.equal(report.steps[0].exit_code,4);
  assert(!JSON.stringify(report).includes(secret));
  assert(report.steps[0].log.includes('[REDACTED]'));
  assert(report.issues.some(x=>x.code==='MODULE_NOT_FOUND'));
  assert(!fs.existsSync(path.join(root,'unwanted')));
});
test('timeout terminates the command',async t=>{
  const root=fixture(t);
  const result=await executeStep({name:'stalled',command:[process.execPath,'-e','setInterval(()=>{},1000)']},{root,env:process.env,timeout:.2});
  assert.equal(result.status,'timeout');
  assert(result.duration_seconds<10);
});
test('missing build artifact blocks a passing command',async t=>{
  const root=fixture(t,{'deployloom.json':{outputDir:'missing',steps:[{name:'build',command:[process.execPath,'-e','process.exit(0)']}]}});
  const report=await rehearse(inspect(root));
  assert(report.issues.some(x=>x.code==='MISSING_BUILD_OUTPUT'));
});
test('invalid command config is blocked before execution',async t=>{
  const root=fixture(t,{'deployloom.json':{steps:[{name:'bad',command:'npm run build'}]}});
  const state=inspect(root);
  assert(state.report.issues.some(x=>x.code==='INVALID_STEPS'));
  assert.equal((await rehearse(state)).steps.length,0);
});
test('HTML escapes project-controlled content',t=>{
  const root=fixture(t);const state=inspect(root);state.report.project='<script>alert(1)</script>';
  const page=renderHtml(state.report);
  assert(!page.includes(state.report.project));assert(page.includes('&lt;script&gt;'));
});
test('redaction handles credentials and token prefixes',()=>{
  assert.equal(redact('Bearer a-secret-value',{AUTH_TOKEN:'a-secret-value'}),'Bearer [REDACTED]');
  assert(!redact('https://alice:password@example.org').includes('password'));
});
test('CLI rejects overwrite before any build can run',t=>{
  const root=fixture(t,{'deployloom.json':{steps:[{name:'build',command:[process.execPath,'-e',"require('fs').writeFileSync('should-not-run','bad')"]}]},'report.json':'keep'});
  const cli=path.resolve('bin/deployloom.mjs');
  const r=spawnSync(process.execPath,[cli,'rehearse',root,'--output',path.join(root,'report')],{encoding:'utf8'});
  assert.equal(r.status,2);assert(!fs.existsSync(path.join(root,'should-not-run')));
  assert.equal(fs.readFileSync(path.join(root,'report.json'),'utf8'),'keep');
});
