import fs from 'node:fs';
fs.mkdirSync('dist',{recursive:true});
fs.writeFileSync('dist/index.html','<!doctype html><title>Deployloom example</title><h1>Built locally.</h1>');
console.log('Build artifact created.');
