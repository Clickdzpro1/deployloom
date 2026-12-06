import fs from 'node:fs';
if(!fs.readFileSync('dist/index.html','utf8').includes('Built locally.'))process.exit(1);
console.log('Artifact verified.');
