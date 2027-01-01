const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {webcrypto} = require('node:crypto');
const {execFileSync, spawnSync} = require('node:child_process');
const os = require('node:os');
const output = path.resolve(process.env.PAGES_OUTPUT || '_site');
const production = path.resolve(process.env.PRODUCTION_SOURCE || '.');
const betaSource = path.resolve(process.env.BETA_SOURCE || 'beta-source');
const releasePin = path.resolve(process.env.RELEASE_PIN || path.join(production,'release-rings.json'));
const dexieSource = path.resolve(process.env.DEXIE_SOURCE || path.join(betaSource,'node_modules/dexie'));
const pinScript = path.resolve(__dirname,'../scripts/release_pin.py');
const buildScript = path.resolve(__dirname,'../scripts/build_pages.py');
const file = p => fs.readFileSync(path.join(output,p),'utf8');
const staticFiles = [
  'index.html','manifest.json','css/styles.css','js/joints.js','js/db.js','js/app.js',
  'favicon.ico','favicon-16x16.png','favicon-32x32.png','apple-touch-icon.png',
  'icon-192.png','icon-512.png','img/Base-Hand.png'
];

test('Production static files are byte-for-byte the chosen main release; beta provenance and identity separate',()=>{
  for (const name of staticFiles)
    assert.deepEqual(fs.readFileSync(path.join(output,name)),fs.readFileSync(path.join(production,name)),name);
  assert.equal(JSON.parse(file('build-info.json')).ring,'production');
  const provenance = JSON.parse(file('beta/build-info.json'));
  assert.equal(provenance.ring,'beta');
  assert.equal(provenance.source_commit,execFileSync('python3',[pinScript,releasePin],{encoding:'utf8'}).trim());
  const manifest=JSON.parse(file('beta/manifest.json'));
  assert.equal(manifest.id,'/raapp/beta/');
  assert.equal(manifest.scope,'./');
  assert.equal(manifest.start_url,'./index.html');
  const html=file('beta/index.html');
  assert.match(html,/RAapp Beta/);
  assert.match(html,/Storage is separate from your regular RAapp/);
  assert.doesNotMatch(html,/(?:src|href)="https?:/i);
  assert.match(html,/vendor\/dexie\.min\.js/);
  assert.match(html,/navigator.serviceWorker.register\('\.\/sw.js', \{scope: '\.\/'/);
  assert.notDeepEqual(fs.readFileSync(path.join(output,'beta/apple-touch-icon.png')),fs.readFileSync(path.join(output,'apple-touch-icon.png')));
  assert.equal(fs.existsSync(path.join(output,'beta/node_modules')),false);
  assert.equal(fs.existsSync(path.join(output,'beta/.git')),false);
  assert.match(file('beta/js/app.js'),/raapp-beta-export-/);
  // Only test-CSV filename changes; all date-load and CSV parsing logic remains upstream.
  assert.equal(file('beta/js/app.js').replace("'raapp-beta-export-'","'raapp-export-'"),fs.readFileSync(path.join(betaSource,'js/app.js'),'utf8'));
});

test('actual production and beta DB layers keep same-date synthetic records separate on one origin',async()=>{
  const opened=[], all=new Map();
  function Dexie(name) {
    opened.push(name);
    if (!all.has(name)) all.set(name,new Map());
    const table=all.get(name);
    this.version=()=>({stores(){}});
    this.days={put:async row=>table.set(row.date,row),get:async k=>table.get(k),orderBy:()=>({toArray:async()=>[...table.values()]})};
    this.settings={get:async()=>null,put:async()=>{}};
  }
  const ctx=vm.createContext({RAapp:{},Dexie,Date});
  vm.runInContext(file('js/db.js'),ctx);
  const prod=ctx.RAapp;
  await prod.saveDay('2026-12-01',{joints:{},notes:'prod'});
  const betaCtx=vm.createContext({RAapp:{},Dexie,Date});
  vm.runInContext(file('beta/js/db.js'),betaCtx);
  assert.equal(await betaCtx.RAapp.getDay('2026-12-01'),undefined);
  await betaCtx.RAapp.saveDay('2026-12-01',{joints:{},notes:'beta'});
  assert.equal((await prod.getDay('2026-12-01')).notes,'prod');
  assert.equal((await betaCtx.RAapp.getDay('2026-12-01')).notes,'beta');
  assert.deepEqual(opened,['RAapp','RAapp-beta']);
});

test('same-origin workers verify install/refill bytes, preserve other caches and intercept only own URLs',async()=>{
  const cacheNames=new Map([
    ['raapp-v2',new Map()],['raapp-prod-0000000000000000',new Map()],
    ['raapp-beta-1111111111111111',new Map()],['unrelated',new Map()],
  ]);
  const removed=[], network=[], puts=[], updates=[];
  let corruptURL=null;
  const caches = {
    open: async name => {
      if (!cacheNames.has(name)) cacheNames.set(name,new Map());
      const items=cacheNames.get(name);
      const key = req => typeof req==='string' ? req : req.url;
      return {
        match: async req => items.get(key(req)),
        put: async (req,res) => {puts.push([name,key(req)]); items.set(key(req),res.clone());}
      };
    },
    keys: async()=>[...cacheNames.keys()],
    delete: async name=>{removed.push(name); return cacheNames.delete(name);}
  };
  function responseFor(url, bytes) {
    const response=new Response(bytes);
    Object.defineProperty(response,'url',{value:url});
    // Node Response.clone has an empty url for constructed responses; expose it for this mock.
    const originalClone=response.clone.bind(response);
    response.clone=()=>{const clone=originalClone(); Object.defineProperty(clone,'url',{value:url}); return clone;};
    return response;
  }
  const mockFetch=async req=>{
    network.push(req.url);
    assert.equal(req.cache,'reload');
    const url=new URL(req.url);
    const relative=url.pathname.replace(/^\/raapp\//,'');
    const local=relative.endsWith('/') || !relative ? relative+'index.html' : relative;
    assert.ok(fs.existsSync(path.join(output,local)),url.href);
    return responseFor(req.url,req.url===corruptURL?Buffer.from('different release bytes'):fs.readFileSync(path.join(output,local)));
  };
  async function worker(prefix,{expectInstallFailure=false}={}) {
    const scope='https://raappup.github.io/raapp/'+prefix;
    const handlers=new Map();
    let skipped=0;
    const context=vm.createContext({
      self:{registration:{scope,update:async()=>{updates.push(scope);}},addEventListener:(name,fn)=>handlers.set(name,fn),skipWaiting:async()=>{skipped++;},clients:{claim:async()=>{}}},
      caches,URL,Request,Response,crypto:webcrypto,fetch:mockFetch
    });
    vm.runInContext(file(prefix+'sw.js'),context);
    let install;
    handlers.get('install')({waitUntil:p=>install=p});
    if (expectInstallFailure) {
      await assert.rejects(install,/Release asset mismatch/);
      assert.equal(skipped,0);
      return;
    }
    await install;
    assert.equal(skipped,1);
    let activate;
    handlers.get('activate')({waitUntil:p=>activate=p});
    await activate;
    return async (url,method='GET')=>{
      let response;
      const pending=[];
      handlers.get('fetch')({request:{url,method},respondWith:p=>response=p,waitUntil:p=>pending.push(p)});
      const result=response?await response:undefined;
      await Promise.all(pending);
      return result;
    };
  }
  const p='https://raappup.github.io/raapp/', b=p+'beta/';
  // A partially propagated beta deployment must not install or populate a cache.
  corruptURL=b+'js/app.js';
  await worker('beta/',{expectInstallFailure:true});
  assert.equal(puts.length,0);
  assert.ok(cacheNames.has('raapp-beta-1111111111111111'));
  corruptURL=null;
  const prod=await worker('');
  assert.deepEqual(removed.sort(),['raapp-prod-0000000000000000','raapp-v2']);
  assert.ok(cacheNames.has('raapp-beta-1111111111111111'));
  assert.ok(cacheNames.has('unrelated'));
  const beta=await worker('beta/');
  const prodName=[...cacheNames.keys()].find(x=>x.startsWith('raapp-prod-'));
  const betaName=[...cacheNames.keys()].find(x=>x.startsWith('raapp-beta-'));
  assert.ok(prodName && betaName);
  assert.ok(cacheNames.has('unrelated'));
  assert.ok(!cacheNames.has('raapp-beta-1111111111111111'));
  // Initial install populated distinct namespaces with verified bytes.
  assert.ok(cacheNames.get(prodName).has(p+'js/app.js'));
  assert.ok(!cacheNames.get(prodName).has(b+'js/app.js'));
  assert.ok(cacheNames.get(betaName).has(b+'js/app.js'));
  assert.ok(!cacheNames.get(betaName).has(p+'js/app.js'));
  network.length=0;
  puts.length=0;
  assert.equal(await (await prod(p+'js/app.js')).text(),file('js/app.js'));
  assert.equal(await (await beta(b+'js/app.js')).text(),file('beta/js/app.js'));
  assert.equal(await prod(b+'js/app.js'),undefined);
  assert.equal(await beta(p+'js/app.js'),undefined);
  assert.equal(await beta(b+'js/app.js','POST'),undefined);
  assert.equal(await beta(b+'private-data'),undefined);
  assert.equal(network.length,0);
  // A missing beta cache after legacy production activation may be repaired only with matching bytes.
  cacheNames.delete(betaName);
  corruptURL=b+'js/app.js';
  const mismatch=await beta(b+'js/app.js');
  assert.equal(mismatch.status,503);
  assert.match(await mismatch.text(),/Reopen the app online/);
  assert.equal(puts.length,0);
  assert.deepEqual(updates,[b]);
  corruptURL=null;
  const recovered=await beta(b+'js/app.js');
  assert.equal(await recovered.text(),file('beta/js/app.js'));
  assert.deepEqual(puts,[[betaName,b+'js/app.js']]);
  assert.ok(cacheNames.has(prodName));
  // The same rule applies to production, including the root navigation document.
  cacheNames.delete(prodName);
  corruptURL=p;
  const oldRoot=await prod(p);
  assert.equal(oldRoot.status,503);
  assert.deepEqual(updates,[b,p]);
  assert.equal(puts.length,1);
  corruptURL=null;
  assert.equal(await (await prod(p)).text(),file('index.html'));
  assert.deepEqual(puts,[[betaName,b+'js/app.js'],[prodName,p]]);
  assert.equal(await beta(b+'private-data'),undefined);
});

test('release pin validation fails closed before creating output',()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'raapp-pin-'));
  try {
    const pin=path.join(temp,'pin.json');
    const actual=JSON.parse(fs.readFileSync(releasePin,'utf8')).beta_commit;
    for (const invalid of [
      '{}', '{"beta_commit":"beta"}', '{"beta_commit":"'+actual.slice(0,7)+'"}',
      '{"beta_commit":null}', '{"beta_commit":"'+actual+'","extra":"x"}',
      '{"beta_commit":"'+actual+'","beta_commit":"'+actual+'"}',
      '{"beta_commit":"'+'0'.repeat(40)+'"}'
    ]) {
      fs.writeFileSync(pin,invalid);
      assert.notEqual(spawnSync('python3',[pinScript,pin]).status,0,invalid);
    }
    fs.writeFileSync(pin,JSON.stringify({beta_commit:actual}));
    assert.equal(execFileSync('python3',[pinScript,pin],{encoding:'utf8'}).trim(),actual);
    const out=path.join(temp,'rejected-output');
    const wrong=actual==='1'.repeat(40)?'2'.repeat(40):'1'.repeat(40);
    const attempted=spawnSync('python3',[buildScript,'--production',production,'--production-commit',
      JSON.parse(file('build-info.json')).source_commit,'--beta',betaSource,'--beta-commit',wrong,
      '--release-pin',pin,'--dexie',dexieSource,'--out',out],{encoding:'utf8'});
    assert.notEqual(attempted.status,0);
    assert.match(attempted.stderr,/Beta checkout SHA must match reviewed release pin/);
    assert.equal(fs.existsSync(out),false);
  } finally {fs.rmSync(temp,{recursive:true,force:true});}
});

test('moving a candidate branch does not change an artifact built from the reviewed pin',()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'raapp-release-'));
  try {
    const repo=path.join(temp,'candidate');
    fs.mkdirSync(repo);
    for (const name of [...staticFiles,'sw.js','package-lock.json']) {
      const dest=path.join(repo,name);
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.copyFileSync(path.join(betaSource,name),dest);
    }
    const git=(...args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8'}).trim();
    git('init','-q','-b','beta');
    git('config','user.name','Synthetic Release Fixture');
    git('config','user.email','fixture@example.invalid');
    git('add','.');
    git('commit','-qm','approved synthetic beta');
    const approved=git('rev-parse','HEAD');
    const pin=path.join(temp,'pin.json');
    fs.writeFileSync(pin,JSON.stringify({beta_commit:approved}));
    const checkoutPinned=()=>{
      const sha=execFileSync('python3',[pinScript,pin],{encoding:'utf8'}).trim();
      git('checkout','-q','--detach',sha);
      assert.equal(execFileSync('python3',[pinScript,pin,'--checkout',repo],{encoding:'utf8'}).trim(),approved);
      return sha;
    };
    const build=(out)=>{
      const sha=checkoutPinned();
      execFileSync('python3',[buildScript,'--production',production,'--production-commit',
        JSON.parse(file('build-info.json')).source_commit,'--beta',repo,'--beta-commit',sha,
        '--release-pin',pin,'--dexie',dexieSource,'--out',out]);
    };
    const first=path.join(temp,'first'),second=path.join(temp,'second');
    build(first);
    fs.writeFileSync(path.join(repo,'js/db.js'),'dirty approved checkout');
    assert.notEqual(spawnSync('python3',[pinScript,pin,'--checkout',repo]).status,0);
    git('restore','js/db.js');
    assert.notEqual(spawnSync('python3',[pinScript,pin,'--checkout',path.join(repo,'js')]).status,0);
    // Candidate tip is deliberately incompatible; checkout verification must reject it.
    git('checkout','-q','beta');
    fs.writeFileSync(path.join(repo,'js/db.js'),'broken candidate');
    git('add','js/db.js');
    git('commit','-qm','unapproved broken candidate');
    assert.notEqual(git('rev-parse','HEAD'),approved);
    assert.notEqual(spawnSync('python3',[pinScript,pin,'--checkout',repo]).status,0);
    build(second);
    const snapshot=(dir)=>{
      const walk=(base,prefix='')=>fs.readdirSync(base,{withFileTypes:true}).flatMap(e=>
        e.isDirectory()?walk(path.join(base,e.name),prefix+e.name+'/'):[prefix+e.name]);
      return new Map(walk(dir).sort().map(name=>[name,fs.readFileSync(path.join(dir,name))]));
    };
    assert.deepEqual(snapshot(first),snapshot(second));
    assert.equal(JSON.parse(fs.readFileSync(path.join(second,'beta/build-info.json'),'utf8')).source_commit,approved);
  } finally {fs.rmSync(temp,{recursive:true,force:true});}
});
