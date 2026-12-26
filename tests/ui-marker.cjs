const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const source=html.split('// ACTIVE PAGES MARKER MODEL BEGIN')[1].split('// ACTIVE PAGES MARKER MODEL END')[0];
const {observe,counter}=vm.runInNewContext(source+';({observe:pagesMarkerObservation,counter:pagesMarkerCounter})');
const W=160,H=120;
function frame(xs){let a=new Uint8ClampedArray(W*H*4);for(const x of xs)for(let i=48;i<68;i++)for(let j=x-10;j<x+10;j++){let k=(i*W+j)*4;a[k]=240;a[k+1]=100;a[k+2]=15;a[k+3]=255}return observe(a,W,H)}
assert.equal(frame([]).kind,'empty');assert.equal(frame([40]).kind,'marker');assert.equal(frame([40,110]).kind,'uncertain');
const c=counter();let time=0;function feed(arr){for(const x of arr)c.feed(frame(x===null?[]:Array.isArray(x)?x:[x]),time+=120);return c.snapshot()}
let q=feed([null,null,32,32,55,80,105,128,128,128]);assert.equal(q.ab,1);assert.equal(q.ba,0);
q=feed([null,null,128,128,101,80,55,32,32]);assert.equal(q.ab,1);assert.equal(q.ba,1);
q=feed([null,null,32,32,55,32,32,null,null,32,32,128,128,null,null]);assert.equal(q.ab,1);assert.equal(q.ba,1);assert(q.uncertain>=2);
q=feed([32,32,[32,128],128,128]);assert.equal(q.ab,1);assert.equal(q.ba,1);
console.log('PASS marker detection, both directions, duplicate suppression, reverse, gap, ambiguity');