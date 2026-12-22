#!/usr/bin/env node
/* Writes in sw.js the digest of the app files (code, style, libraries). The browser installs
   a new version only when sw.js changes: run it after every change to those files
   (tests/smoke.test.cjs fails when it is missing).
     node scripts/build_sw.cjs [--check] */
'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const root=path.join(__dirname,'..'),file=path.join(root,'sw.js');
const sw=fs.readFileSync(file,'utf8'),core=JSON.parse(/const CORE=(\[[^\]]*\])/.exec(sw)[1].replace(/'/g,'"'));
const h=crypto.createHash('sha256');
for(const f of core)if(f!=='./')h.update(f+'\0').update(fs.readFileSync(path.join(root,f)));
const build=h.digest('hex').slice(0,12),now=/const BUILD='([^']*)'/.exec(sw)[1];
if(process.argv.includes('--check')){if(now!==build){console.error('sw.js non aggiornato: node scripts/build_sw.cjs');process.exit(1)}}
else fs.writeFileSync(file,sw.replace(/const BUILD='[^']*'/,`const BUILD='${build}'`));
console.log('sw.js',build);
