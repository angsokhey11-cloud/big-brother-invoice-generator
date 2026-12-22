const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm');
const source=fs.readFileSync(process.argv[2]||path.join(__dirname,'../desktop-product-picker-v1.js'),'utf8');
const exposed=source.slice(0,source.indexOf("  if(document.readyState==='loading')"))+'\nwindow.test={visibleRows,productKey,draftUsage,latestRow,setQuery:v=>searchQuery=v,setGroups:v=>useGroups=v,setDuplicates:v=>allowDuplicates=v};})();';
let batch=null,draft=[];
const rows=[
 {code:'FF-2L',name:'Farm Fresh',remainingQty:5},{code:'KIRP-Y135',name:'Plain Yogurt',remainingQty:2},
 {code:'KIR3-830',name:'Kirisu Milk',remainingQty:3},{code:'OM-2L',name:'Omore',remainingQty:0},
 {code:'SERVICE',name:'Delivery',itemType:'SERVICE'},{code:'NEG',name:'Negative',remainingQty:-1}
];
const ranks=new Map(['KIR3-830','KIRP-Y135','FF-2L','KIR-135-GRP','OTHER-GRP','SERVICE'].map((c,i)=>[c,i]));
const ctx={
 window:{BBProductOrder:{map:ranks,ready:async()=>{}},BBDirectSaleSourceV1:{balances:()=>rows.filter(r=>r.remainingQty!==undefined).map(r=>({productCode:r.code,totalAvailable:r.remainingQty}))}},
 getSelectedSimpleBatch:()=>batch,getInvoiceSearchPool:()=>rows,document:{querySelectorAll:()=>draft}
};
vm.runInNewContext(exposed,ctx);
const t=ctx.window.test,codes=()=>Array.from(t.visibleRows(),r=>r.code);
const line=(id,code,qty=1,factor=1,entryType='EXACT')=>({dataset:{lineId:id,productCode:code,product:code,entryType,productGroupCode:entryType==='GROUP'?code:'',bbSellingFactor:String(factor)},querySelector:s=>s==='.product-qty-input'?{value:String(qty)}:null});
assert.deepEqual(codes(),['KIR3-830','KIRP-Y135','FF-2L','SERVICE']);
t.setQuery('Yogurt');assert.deepEqual(codes(),['KIRP-Y135']);t.setQuery('');
// Product ordering comes from the current company map, not static arrays.
ranks.set('FF-2L',-1);assert.deepEqual(codes(),['FF-2L','KIR3-830','KIRP-Y135','SERVICE']);ranks.set('FF-2L',2);
// Code-based duplicate filter, including multiple lines and deletion.
draft=[line('first','KIR3-830',2,3)];assert.deepEqual(codes(),['KIRP-Y135','FF-2L','SERVICE']);
t.setDuplicates(true);assert.deepEqual(codes(),['KIR3-830','KIRP-Y135','FF-2L','SERVICE']);assert.equal(t.draftUsage().get('EXACT|KIR3-830'),6);
draft.push(line('second','KIR3-830'));assert.equal(t.draftUsage().get('EXACT|KIR3-830'),7);
t.setDuplicates(false);draft.shift();assert.deepEqual(codes(),['KIRP-Y135','FF-2L','SERVICE']);
draft=[];assert.deepEqual(codes(),['KIR3-830','KIRP-Y135','FF-2L','SERVICE']);
batch={batchId:'TEST',groupItems:[]};assert.deepEqual(codes(),['KIR3-830','KIRP-Y135','FF-2L','SERVICE']);
rows.push({code:'OTHER-GRP',groupCode:'OTHER-GRP',name:'Other Group',entryType:'GROUP',remainingQty:4},{code:'KIR-135-GRP',groupCode:'KIR-135-GRP',name:'Kirisu Group',entryType:'GROUP',remainingQty:3});
t.setGroups(true);
assert.deepEqual(codes().filter(c=>c.endsWith('-GRP')),['KIR-135-GRP','OTHER-GRP']);
draft=[line('g','KIR-135-GRP',1,1,'GROUP')];assert(!codes().includes('KIR-135-GRP'));assert.notEqual(t.productKey({code:'KIR-135-GRP'}),t.productKey({code:'KIR-135-GRP',entryType:'GROUP'}));
// Latest insertion remains independent of row sorting.
let a=line('a','KIR3-830'),b=line('b','KIRP-Y135');assert.equal(t.latestRow([a]).dataset.lineId,'a');assert.equal(t.latestRow([a,b]).dataset.lineId,'b');assert.equal(t.latestRow([b,a]).dataset.lineId,'b');assert.equal(t.latestRow([a]).dataset.lineId,'a');
assert.ok(source.includes("event.key==='ArrowDown'||event.key==='ArrowUp'"));assert.ok(source.includes("q('#bbInvoiceDesktopProductSearch')?.focus()"));
assert.ok(source.includes('grid-auto-rows:38px;')&&source.includes('max-height:161px;'));
console.log('PASS company product order, warehouse/batch/service eligibility, search, duplicate opt-in, base-unit draft usage, groups, latest row and four-row/keyboard guards');
