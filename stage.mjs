import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {Script} from 'node:vm'
import {installMove} from './transition.mjs'

const read=p=>readFileSync(p,'utf8')
const hash=s=>createHash('sha256').update(s).digest('hex')
const original=read('_site/index.html'),sw=read('_site/sw.js')
const before=hash(original)
if(!sw.includes("INDEX_SHA256 = '"+before+"'")||!sw.includes('rc8-mobile-'+before.slice(0,12)))throw Error('Unexpected original shell')
const updated=installMove(original,read('move.js'))
const after=hash(updated)
const worker=sw.replace(before,after).replace('rc8-mobile-'+before.slice(0,12),'rc8-mobile-'+after.slice(0,12))
const scripts=Array.from(updated.matchAll(/<script>([\s\S]*?)<\/script>/gi))
if(!scripts.some(s=>s[1].includes('const ksMove=')))throw Error('Missing transfer helper')
for(const s of scripts)new Script(s[1])
new Script(worker)
writeFileSync('_site/index.html',updated)
writeFileSync('_site/sw.js',worker)
console.log('Verified opt-in migration, RC8 shell',after)
