const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8'),manifest=JSON.parse(fs.readFileSync('manifest.json','utf8'));
const code=html.slice(html.indexOf('const RC8_RELEASE_ORIGIN'),html.indexOf('if (!RC8_RELEASE_APPROVED'));
const context={};vm.runInNewContext(code+'\nthis.check=rc8ReleaseLocation',context);
for(const path of ['/coca-stock-master/','/kora-stock-warehouse/','/kora-stock-warehouse/index.html'])assert.equal(context.check('https://abdulfet.github.io',path),true);
for(const path of ['/','/index.html'])assert.equal(context.check('https://warehouse.korastock.et',path),true);
for(const [origin,path] of [['https://master.korastock.et','/'],['https://warehouse.korastock.et.evil.test','/'],['http://warehouse.korastock.et','/'],['https://warehouse.korastock.et','/Kora-Stock-master/'],['https://abdulfet.github.io','/Kora-Stock-master/']])assert.equal(context.check(origin,path),false);
assert.equal(manifest.scope,'./');assert.equal(manifest.id,'/coca-stock-master/index.html');
console.log('PASS exact independent Warehouse old and stable host paths; cross-tenant and spoof hosts denied');
