import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const res=await build({stdin:{contents:"export * from './src/lib/sketches';export * from './src/lib/studio';export * from './src/lib/workspace';",resolveDir:process.cwd()},bundle:true,platform:'browser',format:'esm',write:false});
const api=await import('data:text/javascript;base64,'+Buffer.from(res.outputFiles[0].contents).toString('base64'));
const cases=[];
assert.equal(api.artFor('pass').length,0);
assert.equal(api.artFor('controls("a","b")').length,2);
assert.ok(api.styleBrief('森林').includes('backdrop(1,t)'));
for(let i=0;i<5;i++)for(let level=1;level<=3;level++)for(const alt of [false,true]){
 const code=api.link(api.sketch(i,level,alt));
 assert.ok(Buffer.byteLength(code)<32768);
 assert.equal((code.match(/def caption\(/g)||[]).length,1);
 cases.push({i,level,alt,code});
}
writeFileSync('../wasm/build/matrix.json',JSON.stringify(cases));
