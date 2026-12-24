const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const hash=crypto.createHash('sha256').update(fs.readFileSync('index.html')).digest('hex');
const sw=fs.readFileSync('sw.js','utf8');
assert.equal(sw.match(/const INDEX_SHA256 = '([a-f0-9]{64})'/)?.[1],hash);
assert.ok(sw.includes(hash.slice(0,12)),'cache version must reflect shell digest');
console.log('PASS shell digest',hash);
