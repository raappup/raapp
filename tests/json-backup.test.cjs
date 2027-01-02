const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const root = path.join(__dirname, '..');

function start() {
  const listeners={}, els=new Map();
  const data = new Map(), settings = new Map();
  let fail = false, blob, confirms=[], confirmTexts=[];
  function el() {
    return {style:{}, dataset:{}, classList:{add(){},remove(){}}, appendChild(){},
      click(){}, addEventListener(type, callback){this[type]=callback;}};
  }
  function table(map, key) {
    return {
      get: async id=>map.get(id), put: async row=>map.set(row[key],row),
      orderBy: ()=>({toArray:async()=>[...map.values()].sort((a,b)=>a[key].localeCompare(b[key]))}),
      clear: async()=>map.clear(),
      bulkAdd: async (rows)=> {
        for (let i=0;i<rows.length;i++) {
          map.set(rows[i][key],rows[i]);
          if (fail && i===0) throw new Error('Synthetic write failure');
        }
      }
    };
  }
  class Dexie {
    constructor(name){this.name=name;this.days=table(data,'date');this.settings=table(settings,'key');}
    version(){return {stores(){}};}
    async transaction(mode, ...args) {
      const oldDays=new Map(data), oldSettings=new Map(settings);
      try {return await args.at(-1)();}
      catch(e){data.clear();settings.clear();for(const [k,v] of oldDays)data.set(k,v);for(const [k,v] of oldSettings)settings.set(k,v);throw e;}
    }
  }
  const ctx=vm.createContext({window:{},Dexie,Blob,
    document:{addEventListener(type,fn){listeners[type]=fn;},getElementById(id){if(!els.has(id))els.set(id,el());return els.get(id);},createElement:el,querySelector(){return null;}},
    console:{error(){}},URL:{createObjectURL(value){blob=value;return'blob:backup';},revokeObjectURL(){}},
    setTimeout(){},confirm(text){confirmTexts.push(text);return confirms.shift()??false;}
  });
  for (const file of ['joints.js','db.js','app.js']) vm.runInContext(fs.readFileSync(path.join(root,'js',file),'utf8'),ctx);
  const api=ctx.window.RAapp;
  const clone=value=>vm.runInContext('JSON.parse('+JSON.stringify(JSON.stringify(value))+')',ctx);
  const safe=value=>JSON.parse(JSON.stringify(value));
  const open=async()=>{listeners.DOMContentLoaded();await new Promise(resolve=>setImmediate(resolve));};
  return {api,data,settings,clone,safe,open,confirmTexts,els,
    setFail(value){fail=value;}, confirmAnswers(...values){confirms=values;},
    async download(){await els.get('backup-btn').click();return JSON.parse(await blob.text());},
    async restore(value){const target={files:[new Blob([typeof value==='string'?value:JSON.stringify(value)])],value:'backup.json'};await els.get('backup-file').change({target});assert.equal(target.value,'');return els.get('backup-status').textContent;}
  };
}
function row(date='2026-01-01'){
  return {date,joints:{left_knee:{swollen:2,painful:-1},right_knee:{swollen:0,painful:3}},
    notes:'line one\r\nline two, "quoted" 🐈',medications:'synthetic\rtext',updatedAt:'2026-01-01T23:59:59.123Z'};
}
test('native export preserves raw records, metadata and settings with honest historical unknown',async()=>{
  const a=start();a.data.set('2026-01-01',a.clone(row()));
  a.settings.set('synthetic',a.clone({key:'synthetic',value:{x:[1,null,true]}}));
  await a.open();const doc=await a.download();
  assert.deepEqual(doc,{version:1,data:[{...row(),ratingModel:'swollen-painful-v1',provenance:'unknown'}],
    settings:[{key:'synthetic',value:{x:[1,null,true]}}]});
  const b=start();await b.open();b.confirmAnswers(true);
  assert.match(await b.restore(doc),/Restored 1 day/);
  assert.deepEqual(await b.download(),doc);
});
test('unsupported version, rating model, duplicate date and invalid fields fail before write',async()=>{
  const a=start();a.data.set('2026-01-01',a.clone(row()));await a.open();
  const base=await a.download();
  const cases=[
    {...base,version:2},
    {...base,data:[{...base.data[0],ratingModel:'severity-3-v1'}]},
    {...base,data:[base.data[0],base.data[0]]},
    {...base,data:[{...base.data[0],date:'2026-02-30'}]},
    {...base,data:[{...base.data[0],joints:{left_knee:{swollen:0,painful:1.5}}}]},
    {...base,data:[{...base.data[0],provenance:'assumed'}]},
    {...base,data:[{...base.data[0],updatedAt:'not a date'}]},
    {...base,data:[{...base.data[0],unexpected:'do not silently drop'}]},
    {...base,settings:[{key:'x',value:1},{key:'x',value:2}]},
    '{"version":'
  ];
  for(const c of cases){
    assert.match(await a.restore(c),/Restore failed/);
    assert.deepEqual(await a.download(),base);
  }
  assert.equal(a.confirmTexts.length,0);
});
test('cancelled replacement does not change data; accepted replacement removes old days',async()=>{
  const a=start();a.data.set('2026-01-01',a.clone(row()));await a.open();const old=await a.download();
  const incoming={...old,data:[{...old.data[0],date:'2026-01-02'}]};
  a.confirmAnswers(false,false);assert.match(await a.restore(incoming),/cancelled/);
  assert.deepEqual(await a.download(),old);
  a.confirmAnswers(false,true);assert.match(await a.restore(incoming),/Restored/);
  assert.deepEqual(await a.download(),incoming);
});
test('write failure rolls back days and settings in transaction harness',async()=>{
  const a=start();a.data.set('2026-01-01',a.clone(row()));a.settings.set('old',a.clone({key:'old',value:1}));
  await a.open();const old=await a.download();
  const incoming={...old,data:[{...old.data[0],date:'2026-01-02'}],settings:[{key:'new',value:false}]};
  a.setFail(true);a.confirmAnswers(false,true);assert.match(await a.restore(incoming),/Synthetic write failure/);
  assert.deepEqual(await a.download(),old);
});
test('restore snapshot mismatch aborts without overwriting concurrent edits',async()=>{
  const a=start();a.data.set('2026-01-01',a.clone(row()));
  const before=await a.api.getBackupSnapshot();const doc=a.api.backup.create(before);
  a.data.set('2026-01-02',a.clone(row('2026-01-02')));
  await assert.rejects(a.api.restoreBackupSnapshot(doc,before),/Data changed/);
  assert.equal(a.data.size,2);
});
test('nonrecorded day defaults unknown and navigation alone creates no record',async()=>{
  const a=start();await a.open();assert.equal(a.data.size,0);
  assert.deepEqual(a.safe(a.api.defaultJointStatus()),{swollen:-1,painful:-1});
  await a.els.get('save-btn').click();
  const doc=await a.download();assert.equal(doc.data.length,1);
  assert.ok(Object.values(doc.data[0].joints).every(j=>j.swollen===-1&&j.painful===-1));
  assert.equal(doc.data[0].provenance,'recorded');
});
test('published schema and rating model match runtime keys and categories',()=>{
  const a=start(), schema=JSON.parse(fs.readFileSync(path.join(root,'schemas/backup-v1.schema.json')));
  const model=JSON.parse(fs.readFileSync(path.join(root,'schemas/rating-models/swollen-painful-v1.json')));
  const joint=schema.properties.data.items.properties.joints;
  assert.deepEqual(joint.propertyNames.enum,[...a.api.JOINT_KEYS].sort());
  assert.deepEqual(joint.additionalProperties.properties.painful.enum,Object.keys(model.values).map(Number).sort((a,b)=>a-b));
  assert.equal(schema.properties.version.const,1);
  assert.equal(schema.properties.data.items.properties.ratingModel.const,model.id);
});
test('malformed historical data can be recovered and does not lock out a valid restore',async()=>{
  const a=start();
  const bad={...row('2026-02-30'),joints:{left_knee:{swollen:4,painful:1}}};
  a.data.set(bad.date,a.clone(bad));await a.open();
  a.confirmAnswers(true);
  assert.deepEqual(await a.download(),{format:'raapp-raw-recovery-v1',days:[bad],settings:[]});
  const incoming={version:1,data:[{...row(),ratingModel:'swollen-painful-v1',provenance:'unknown'}],settings:[]};
  a.confirmAnswers(true,true);
  assert.match(await a.restore(incoming),/Restored 1 day/);
  assert.deepEqual(await a.download(),incoming);
});
test('legacy CSV cannot introduce impossible dates or out-of-range ratings; missing stays unknown',async()=>{
  const a=start();await a.open();
  async function importCSV(contents) {
    const target={files:[new Blob([contents])],value:'old.csv'};
    await a.els.get('import-file').change({target});
    return a.els.get('import-status').textContent;
  }
  assert.match(await importCSV('date,left_knee_painful\n2026-01-01,1\n2026-02-30,2'),/invalid date/);
  assert.equal(a.data.size,0);
  assert.match(await importCSV('date,left_knee_painful\n2026-01-01,1\n2026-01-02,4'),/invalid joint rating/);
  assert.equal(a.data.size,0);
  assert.match(await importCSV('date,left_knee_painful\n2026-01-01,0'),/Imported 1 day/);
  const backup=await a.download();
  assert.equal(backup.data[0].joints.left_knee.swollen,-1);
  assert.equal(backup.data[0].joints.left_knee.painful,0);
});
test('legacy infinite rating has explicit typed raw recovery and cannot lock out restore',async()=>{
  const a=start(); const bad=a.clone(row());
  bad.joints.left_knee.painful=Infinity;
  a.data.set(bad.date,bad);await a.open();
  a.confirmAnswers(true);
  const raw=await a.download();
  assert.equal(raw.days[0].joints.left_knee.painful,null);
  assert.deepEqual(raw.specialValues,[{path:['days',0,'joints','left_knee','painful'],type:'Infinity'}]);
  const valid={version:1,data:[{...row(),ratingModel:'swollen-painful-v1',provenance:'unknown'}],settings:[]};
  a.confirmAnswers(true,true);assert.match(await a.restore(valid),/Restored 1 day/);
  assert.deepEqual(await a.download(),valid);
});
