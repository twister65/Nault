'use strict';
// Dependabot #222/#152: brace-expansion DoS; #126/#49: tmp path escape.
// Keep existing minimatch/brace-expansion majors (1/2/5), and tmp 0.2.x.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const pkg=require('../package.json');
const lock=require('../package-lock.json');
const pk=lock.packages;
function resolve(from,name){
  for(let current=from;;){
    const key=(current?current+'/':'')+'node_modules/'+name;
    if(pk[key])return {path:key,entry:pk[key]};
    if(!current)return null;
    const i=current.lastIndexOf('/node_modules/');
    current=i<0?'':current.slice(0,i);
  }
}
test('all brace-expansion versions are patched within their respective major',()=>{
  assert.equal(pkg.devDependencies['brace-expansion'],'1.1.21');
  const min={1:[1,1,21],2:[2,1,7],3:[3,0,9],5:[5,1,6]};
  const copies=Object.entries(pk).filter(([name])=>
    name==='node_modules/brace-expansion'||name.endsWith('/node_modules/brace-expansion'));
  assert.ok(copies.length>0);
  for(const [name,entry] of copies){
    const v=entry.version.split('.').map(Number);
    assert.ok(min[v[0]],'unexpected brace-expansion major at '+name);
    const m=min[v[0]];
    const okay=v[0]>m[0]||(v[0]===m[0]&&(v[1]>m[1]||(v[1]===m[1]&&v[2]>=m[2])));
    assert.ok(okay,name+' still vulnerable: '+entry.version);
    assert.match(entry.integrity||'',/^sha512-/,name);
  }
  assert.equal(resolve('node_modules/minimatch','brace-expansion')?.entry.version,'1.1.21');
  assert.equal(resolve('node_modules/filelist/node_modules/minimatch','brace-expansion')?.entry.version,'2.1.7');
});
test('tmp is patched for all test-runner consumers',()=>{
  assert.equal(pkg.overrides.tmp,'0.2.7');
  const copies=Object.entries(pk).filter(([name])=>
    name==='node_modules/tmp'||name.endsWith('/node_modules/tmp'));
  assert.ok(copies.length>0);
  for(const [name,entry] of copies){
    assert.equal(entry.version,'0.2.7',name);
    assert.match(entry.integrity||'',/^sha512-/,name);
    assert.equal(entry.dev,true,name+' must remain development-only');
  }
  assert.equal(resolve('node_modules/tmp-promise','tmp')?.entry.version,'0.2.7');
  assert.equal(pk['node_modules/karma'], undefined);
});
test('patched API keeps ordinary brace expansions and tmp creation working',()=>{
  const expand=require('brace-expansion');
  assert.deepEqual(expand('a{1,2}b'),['a1b','a2b']);
  const tmp=require('tmp');
  const file=tmp.fileSync({prefix:'nault-ci-',postfix:'.tmp'});
  try{
    // tmp 0.2.7 canonicalizes the temporary directory (e.g. /var -> /private/var on macOS).
    assert.equal(fs.realpathSync(path.dirname(file.name)),fs.realpathSync(os.tmpdir()));
    assert.ok(fs.statSync(file.name).isFile());
  }finally{file.removeCallback();}
  assert.equal(fs.existsSync(file.name),false);
});

test('ts-node diff resolves patched development-only copies',()=>{
  for(const [name,release,parent] of [
    ['diff','3.5.1','node_modules/ts-node']
  ]){
    assert.equal(pkg.overrides[name],release);
    const copies=Object.entries(pk).filter(([key])=>
      key==='node_modules/'+name||key.endsWith('/node_modules/'+name));
    assert.ok(copies.length>0,name+' missing from lockfile');
    for(const [key,entry] of copies){
      assert.equal(entry.version,release,key);
      assert.equal(entry.dev,true,key+' must remain development-only');
      assert.match(entry.integrity||'',/^sha512-/,key);
    }
    assert.equal(resolve(parent,name)?.entry.version,release,parent);
  }
});

test('patched diff preserves patch round trips used by developer tooling',()=>{
  const diff=require('diff');
  const before='first\nsecond\n';
  const after='first\nupdated\nthird\n';
  const patch=diff.createPatch('sample.txt',before,after);
  assert.equal(diff.parsePatch(patch).length,1);
  assert.equal(diff.applyPatch(before,patch),after);
});

test('retired HTTP proxy and body-parser dependencies cannot return',()=>{
  for (const name of ['http-proxy','follow-redirects','body-parser']) {
    assert.ok(!Object.keys(pk).some(key=>key.endsWith('/'+name)), name);
  }
});

test('affected minimatch 10.x and Electron universal consumers use patched v11, legacy APIs remain',()=>{
  assert.equal(pkg.overrides['minimatch@^10.0.0'],'11.0.31');
  assert.equal(pkg.overrides['minimatch@^9.0.3'],'11.0.31');
  for(const parent of [
    'node_modules/@eslint/config-array',
    'node_modules/@typescript-eslint/typescript-estree',
    'node_modules/app-builder-lib',
    'node_modules/eslint',
    'node_modules/glob',
    'node_modules/@electron/universal'
  ]){
    const dependency=resolve(parent,'minimatch');
    assert.ok(dependency,parent+' needs minimatch');
    assert.equal(dependency.entry.version,'11.0.31',parent);
    assert.equal(dependency.entry.dev,true,parent);
    assert.match(dependency.entry.integrity||'',/^sha512-/);
    assert.equal(dependency.entry.dependencies?.['@isaacs/nonrecursive-glob-match'],'^1.1.14');
    assert.equal(resolve(dependency.path,'@isaacs/nonrecursive-glob-match')?.entry.version,'1.1.14');
    assert.equal(resolve(dependency.path,'brace-expansion')?.entry.version,'5.1.6');
  }
  const copies=Object.entries(pk).filter(([key])=>key.endsWith('/minimatch'));
  assert.ok(copies.length>0,'minimatch consumers must remain covered');
  for(const [name,entry] of copies)
    assert.ok(['3.1.5','5.1.9','11.0.31'].includes(entry.version),name+' remains flagged by Dependabot: '+entry.version);
  assert.equal(resolve('node_modules/@electron/universal','minimatch')?.entry.version,'11.0.31');
  assert.equal(resolve('node_modules/@electron/asar','minimatch')?.entry.version,'3.1.5');
  assert.equal(resolve('node_modules/dir-compare','minimatch')?.entry.version,'3.1.5');
  assert.equal(resolve('node_modules/filelist','minimatch')?.entry.version,'5.1.9');
  assert.equal(pk['node_modules/@isaacs/nonrecursive-glob-match']?.version,'1.1.14');
});

test('Electron universal resolves minimatch v11 with matchBase patterns',()=>{
  const {createRequire}=require('node:module');
  const universalRequire=createRequire(path.resolve(__dirname,'../node_modules/@electron/universal/package.json'));
  const minimatch=universalRequire('minimatch');
  assert.equal(typeof minimatch.minimatch,'function','CJS named minimatch export required by universal 2.x');
  assert.equal(minimatch.minimatch('Contents/Frameworks/Helper.app','*.app',{matchBase:true}),true);
  assert.equal(minimatch.minimatch('Contents/Frameworks/Helper.app','*.asar',{matchBase:true}),false);
  assert.equal(minimatch.minimatch('Contents/Resources/app.asar','**/*.asar',{matchBase:true}),true);
});

test('all node-tar copies are patched and Electron rebuild uses the compatible node-gyp major',()=>{
  assert.equal(pkg.overrides.tar,'8.2.3');
  assert.equal(pkg.overrides['@electron/rebuild']['node-gyp'],'13.2.0');
  const copies=Object.entries(pk).filter(([key])=>key.endsWith('/node_modules/tar')||key==='node_modules/tar');
  assert.ok(copies.length>0);
  for(const [key,entry] of copies){
    assert.equal(entry.version,'8.2.3',key);
    assert.equal(entry.dev,true,key);
    assert.match(entry.integrity||'',/^sha512-/);
    assert.equal(entry.resolved,'https://registry.npmjs.org/tar/-/tar-8.2.3.tgz');
  }
  const gyp=resolve('node_modules/@electron/rebuild','node-gyp');
  assert.equal(gyp?.entry.version,'13.2.0');
  assert.equal(resolve(gyp.path,'tar')?.entry.version,'8.2.3');
  assert.equal(resolve('node_modules/app-builder-lib','tar')?.entry.version,'8.2.3');
  assert.equal(resolve(gyp.path,'undici')?.entry.version,'8.14.1');
  assert.equal(lock.dependencies.tar.version,'8.2.3');
  assert.equal(lock.dependencies['node-gyp'].version,'13.2.0');
});

test('tar 8 extracts ordinary gzip archives through both consumer APIs',async()=>{
  const {createRequire}=require('node:module');
  const builderRequire=createRequire(path.resolve(__dirname,'../node_modules/app-builder-lib/package.json'));
  const gypRequire=createRequire(path.resolve(__dirname,'../node_modules/node-gyp/package.json'));
  const builderTar=builderRequire('tar');
  const gypTar=gypRequire('tar');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nault-tar-'));
  try{
    const src=path.join(dir,'src'),out=path.join(dir,'out'),out2=path.join(dir,'out2');
    fs.mkdirSync(path.join(src,'package'),{recursive:true});fs.mkdirSync(out);fs.mkdirSync(out2);
    fs.writeFileSync(path.join(src,'package','header.h'),'fixture');
    const archive=path.join(dir,'fixture.tar.gz');
    await builderTar.create({file:archive,cwd:src,gzip:true},['package']);
    await builderTar.extract({file:archive,cwd:out,strip:1,strict:true});
    const stream=fs.createReadStream(archive);
    try{
      await gypTar.extract({input:stream.iterator({destroyOnReturn:false}),cwd:out2,strip:1,strict:true,filter:name=>name.endsWith('.h')});
      stream.resume();
      await require('node:stream/promises').finished(stream);
    }finally{stream.destroy();}
    assert.equal(fs.readFileSync(path.join(out,'header.h'),'utf8'),'fixture');
    assert.equal(fs.readFileSync(path.join(out2,'header.h'),'utf8'),'fixture');
    const gyp=require('node:child_process').spawnSync(process.execPath,
      [path.resolve(__dirname,'../node_modules/node-gyp/bin/node-gyp.js'),'--version'],{encoding:'utf8'});
    assert.equal(gyp.status,0,gyp.stderr);
    assert.match(gyp.stdout,/v13\.2\.0/);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('undici security patches preserve both consumer major lines',()=>{
  assert.equal(pkg.overrides['@electron/get'].undici,'7.30.4');
  assert.equal(pkg.overrides['node-gyp'].undici,'8.14.1');
  for(const [parent,version] of [
    ['node_modules/@electron/get','7.30.4'],
    ['node_modules/node-gyp','8.14.1']
  ]){
    const resolved=resolve(parent,'undici');
    assert.equal(resolved?.entry.version,version,parent);
    assert.equal(resolved.entry.dev,true,parent);
    assert.match(resolved.entry.integrity,/^sha512-/);
    assert.equal(resolved.entry.resolved,'https://registry.npmjs.org/undici/-/undici-'+version+'.tgz');
  }
  for(const [key,entry] of Object.entries(pk).filter(([key])=>key.endsWith('/undici'))){
    assert.ok(['7.30.4','8.14.1'].includes(entry.version),key);
  }
  assert.equal(lock.dependencies.undici.version,'7.30.4');
  assert.equal(lock.dependencies['node-gyp'].dependencies.undici.version,'8.14.1');
});

test('both undici consumers can download and read a local HTTP response',async()=>{
  const {createRequire}=require('node:module');
  const http=require('node:http');
  const server=http.createServer((req,res)=>{res.writeHead(200,{'content-type':'text/plain'});res.end('nault fixture');});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  try{
    const url='http://127.0.0.1:'+server.address().port+'/fixture';
    for(const parent of ['@electron/get','node-gyp']){
      const req=createRequire(require.resolve(parent));
      const undici=req('undici');
      const response=await undici.request(url,{headersTimeout:5000,bodyTimeout:5000});
      assert.equal(response.statusCode,200,parent);
      assert.equal(await response.body.text(),'nault fixture',parent);
      const fetched=await undici.fetch(url,{signal:AbortSignal.timeout(5000)});
      assert.equal(await fetched.text(),'nault fixture',parent);
    }
  }finally{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});

test('minimatch patched modern consumers preserve literal escaping and ordinary glob matching',()=>{
  const {createRequire}=require('node:module');
  for(const parent of ['@electron/universal','@eslint/config-array','@typescript-eslint/typescript-estree','app-builder-lib','eslint','glob']){
    const req=createRequire(path.resolve(__dirname,'../node_modules',parent,'package.json'));
    const mm=req('minimatch');
    assert.equal(typeof mm.escape,'function',parent);
    // Brace expansion is intentionally preserved by escape() unless
    // magicalBraces is requested (minimatch 11 documented API).
    for(const literal of ['file[1].js','a*b?.txt','name{one,two}.txt','a+(b).txt','!name.txt','#name.txt']){
      const options={magicalBraces:true};
      const escaped=mm.escape(literal,options);
      assert.equal(mm.minimatch(literal,escaped,options),true,parent+' literal '+literal);
      assert.equal(mm.minimatch('unrelated.txt',escaped,options),false,parent);
    }
    const braces='name{one,two}.txt';
    const literalBraces=mm.escape(braces,{magicalBraces:true});
    assert.equal(mm.minimatch('nameone.txt',literalBraces,{magicalBraces:true}),false,parent);
    assert.equal(mm.minimatch('nametwo.txt',literalBraces,{magicalBraces:true}),false,parent);
    assert.equal(mm.minimatch('nameone.txt',mm.escape(braces)),true,parent+' default brace expansion');
    assert.equal(mm.minimatch('nametwo.txt',mm.escape(braces)),true,parent+' default brace expansion');
    assert.equal(mm.minimatch('src/app/main.ts','src/**/*.ts'),true,parent);
    assert.equal(mm.minimatch('src/app/main.js','src/**/*.ts'),false,parent);
  }
});

test('css-what security patch resolves for both Angular CSS consumers',async()=>{
  assert.equal(pkg.overrides['css-what'],'8.1.0');
  const copies=Object.entries(pk).filter(([key])=>key.endsWith('/css-what'));
  assert.ok(copies.length>0);
  for(const [key,entry] of copies){
    assert.equal(entry.version,'8.1.0',key);
    assert.equal(entry.dev,true,key);
    assert.match(entry.integrity,/^sha512-/);
    assert.equal(entry.resolved,'https://registry.npmjs.org/css-what/-/css-what-8.1.0.tgz');
  }
  assert.equal(lock.dependencies['css-what'].version,'8.1.0');
  const {createRequire}=require('node:module');
  const {pathToFileURL}=require('node:url');
  for(const parent of ['beasties','css-select']){
    assert.equal(resolve('node_modules/'+parent,'css-what')?.entry.version,'8.1.0',parent);
    const req=createRequire(path.resolve(__dirname,'../node_modules',parent,'package.json'));
    const css=await import(pathToFileURL(req.resolve('css-what')).href);
    for(const selector of ['.card > a:hover','[data-mode="dark"]','main, .panel']){
      const parsed=css.parse(selector);
      assert.deepEqual(css.parse(css.stringify(parsed)),parsed,parent);
    }
    const escaped=String.raw`.name\{sample\}`;
    const parsed=css.parse(escaped);
    const serialized=css.stringify(parsed);
    assert.ok(serialized.includes(String.raw`\{`)&&serialized.includes(String.raw`\}`),parent);
    assert.deepEqual(css.parse(serialized),parsed,parent);
  }
});

test('all glob consumers resolve the patched 15.x release',()=>{
  assert.equal(pkg.overrides.glob['.'],'15.0.20');
  const copies=Object.entries(pk).filter(([key])=>key.endsWith('/glob'));
  assert.ok(copies.length>0);
  for(const [key,entry] of copies){
    assert.equal(entry.version,'15.0.20',key);
    assert.equal(entry.dev,true,key);
    assert.match(entry.integrity,/^sha512-/);
  }
  for(const parent of ['node_modules/@electron/asar']){
    assert.equal(resolve(parent,'glob')?.entry.version,'15.0.20',parent);
  }
  assert.equal(resolve('node_modules/glob','minimatch')?.entry.version,'11.0.31');
  assert.equal(resolve('node_modules/glob','path-scurry')?.entry.version,'4.1.8');
  assert.equal(lock.dependencies.glob.version,'15.0.20');
});

test('glob honors absolute ignore in a literal braced root', {skip: process.platform==='win32'}, async()=>{
  const {glob,globSync}=require('glob');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nault-glob-'));
  try{
    for(const name of ['root','root{7,8}']){
      const root=path.join(dir,name);
      fs.mkdirSync(root);
      fs.writeFileSync(path.join(root,'keep.txt'),'fixture');
      fs.writeFileSync(path.join(root,'skip.log'),'fixture');
      const options={cwd:root,root,ignore:['/skip.log'],platform:'posix'};
      assert.deepEqual(await glob('*',options),['keep.txt'],name);
      assert.deepEqual(globSync('*',options),['keep.txt'],name);
    }
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('glob subtree exclusions cover literal prefixes and literal directory names', {skip: process.platform==='win32'}, async()=>{
  const {glob,globSync}=require('glob');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nault-glob-exclusions-'));
  try{
    for(const name of ['private','a[b]','ab']){
      fs.mkdirSync(path.join(dir,name));
      fs.writeFileSync(path.join(dir,name,'fixture.txt'),'fixture');
    }
    const options={cwd:dir,ignore:{childrenIgnored:entry=>entry.name==='private'}};
    assert.deepEqual(await glob('private/*',options),[]);
    assert.deepEqual(globSync('private/*',options),[]);
    const noChildren={cwd:dir,includeChildMatches:false};
    const patterns=[String.raw`a\[b\]`,'**/fixture.txt'];
    for(const result of [await glob(patterns,noChildren),globSync(patterns,noChildren)]){
      assert.ok(result.includes('a[b]'),JSON.stringify(result));
      assert.ok(result.includes('ab/fixture.txt'),JSON.stringify(result));
      assert.ok(!result.includes('a[b]/fixture.txt'),JSON.stringify(result));
    }
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('legacy glob adapter uses patched matching',async()=>{
  const compat=require('./glob-legacy-compat.cjs');
  const {promisify}=require('node:util');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nault-glob-'));
  try{
    fs.writeFileSync(path.join(dir,'keep.txt'),'fixture');
    fs.writeFileSync(path.join(dir,'skip.log'),'fixture');
    assert.deepEqual(await promisify(compat.glob)('*',{cwd:dir,ignore:['*.log']}),['keep.txt']);
    assert.deepEqual(new compat.Glob('*.txt',{cwd:dir,sync:true,nodir:true}).found,['keep.txt']);
    assert.equal(compat.hasMagic('*.txt'),true);

  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('legacy ASAR creates an archive using patched glob',async()=>{
  const asar=require('@electron/asar');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nault-asar-'));
  try{
    const source=path.join(dir,'source'),archive=path.join(dir,'fixture.asar');
    fs.mkdirSync(source);
    fs.writeFileSync(path.join(source,'keep.txt'),'fixture');
    await asar.createPackage(source,archive);
    assert.equal(asar.extractFile(archive,'keep.txt').toString(),'fixture');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('legacy Glob provides real statCache entries for absolute and relative patterns',()=>{
  const {Glob}=require('./glob-legacy-compat.cjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nault-glob-stat-'));
  try{
    const filename=path.join(dir,'fixture.js');
    fs.writeFileSync(filename,'fixture');
    const when=new Date('2024-01-02T03:04:05Z');
    fs.utimesSync(filename,when,when);
    for(const pattern of ['*.js',path.join(dir,'*.js')]){
      const matches=new Glob(pattern,{cwd:dir,sync:true,nodir:true,follow:true});
      assert.equal(matches.found.length,1);
      const key=matches.found[0];
      assert.equal(matches.statCache[key].mtime.getTime(),fs.statSync(filename).mtime.getTime());
      assert.equal(matches.statCache[key].isFile(),true);
    }
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('retired Karma, Jasmine, and Istanbul rimraf consumers remain absent',()=>{
  for (const name of ['karma','jasmine-core','rimraf','istanbul-lib-source-maps']) {
    assert.ok(!Object.keys(pk).some(key=>key.endsWith('/'+name)), name);
  }
});

// Dependabot #335/#334/#331 and #330: keep build-time DOM and image parsers patched.
test('all domutils and probe-image-size copies use reviewed patched versions',()=>{
  for(const [name,version,parents] of [
    ['domutils','4.1.0',['css-select','htmlparser2']],
    ['probe-image-size','7.5.0',['less']]
  ]){
    assert.equal(pkg.overrides[name],version);
    const copies=Object.entries(pk).filter(([key])=>key.endsWith('/node_modules/'+name)||key==='node_modules/'+name);
    assert.ok(copies.length>0,name);
    for(const [key,entry] of copies){
      assert.equal(entry.version,version,key);
      assert.equal(entry.dev,true,key+' must remain development-only');
      assert.match(entry.integrity,/^sha512-/);
      assert.equal(entry.resolved,`https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`);
    }
    for(const parent of parents)
      assert.equal(resolve('node_modules/'+parent,name)?.entry.version,version,parent);
  }
});

test('patched DOM and image parsers retain normal build-time behavior',async()=>{
  const {parseDocument}=await import('htmlparser2');
  const {findAll,removeSubsets,compareDocumentPosition}=await import('domutils');
  const document=parseDocument('<main><div><span>one</span></div><div>two</div></main>');
  const divs=findAll(node=>node.name==='div',document.children);
  assert.equal(divs.length,2);
  const spans=findAll(node=>node.name==='span',document.children);
  assert.deepEqual(removeSubsets([divs[0],spans[0],divs[1]]),divs);
  assert.notEqual(compareDocumentPosition(divs[0],divs[1]),0);
  const probe=require('probe-image-size');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT9sAAAAASUVORK5CYII=','base64');
  const result=probe.sync(png);
  assert.equal(result.width,1);
  assert.equal(result.height,1);
  assert.equal(result.type,'png');
});
