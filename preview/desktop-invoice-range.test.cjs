const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const fields={
 batchNumber:{value:'B1'},
 invoiceNumber:{value:'INV-',dataset:{}},
 bbInvoiceRangeStart:{value:'4001'},
 bbInvoiceRangeEnd:{value:'4050'},
 bbInvoiceRangeSkip:{value:'4005, 4010, 4015',setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]}},
 bbInvoiceRangeResult:{value:''}
};
let stored={start:'4001',end:'4050',skip:'5,10,15,30'};
let src=fs.readFileSync(path.join(__dirname,'../desktop-invoice-range-v1.js'),'utf8');
assert(src.endsWith('})();')||src.trimEnd().endsWith('})();'));
src=src.trimEnd().slice(0,-5)+'globalThis.test={resolveSkipToken,migrateSaved,read,save,skipDetails,nextAllowed,updateSummary,resolveRange,scope};\n})();';
const context={document:{readyState:'loading',addEventListener(){},getElementById:id=>fields[id]},localStorage:{getItem:k=>k==='BB_SUPABASE_DEV_SESSION_V1'?JSON.stringify({user:{id:'test-user'}}):k.endsWith('_B1')?JSON.stringify(stored):null,setItem:(k,v)=>{assert.equal(k,'BB_DESKTOP_INVOICE_RANGE_V1_test-user_B1');stored=JSON.parse(v)}},window:{BBInvoiceBankRpc:async()=>({success:true,used:[4002]})}};
vm.createContext(context);vm.runInContext(src,context);
const t=context.test,b={start:4001,end:4050};
assert.equal(t.resolveSkipToken('4005',b),4005);
assert.equal(t.resolveSkipToken('5',b),null);
assert.equal(t.resolveSkipToken('4051',b),null);
assert.equal(t.read().skip,'4005, 4010, 4015, 4030');
assert.equal(t.migrateSaved({start:'4001',end:'4050',skip:'4005,10,4010,99'}).skip,'4005, 4010, 99');
assert.equal(t.migrateSaved({start:'4001',end:'4050',skipMode:'exact',skip:'5'}).skip,'5');
assert.equal(t.nextAllowed('INV-4004').value,'INV-4006');
assert.equal(t.nextAllowed('INV-04004').value,'INV-04006');
assert.equal(t.nextAllowed('INV-3999'),null);
fields.bbInvoiceRangeSkip.value='4005,4005,4010; 5,4051,abc';
t.updateSummary();
assert.equal(fields.bbInvoiceRangeResult.value,'50 total · 2 skip · 48 usable · 3 invalid');
assert.equal(fields.bbInvoiceRangeSkip['aria-invalid'],'true');
assert.equal(stored.skipMode,'exact');
fields.bbInvoiceRangeSkip.value='4049,4050';
assert.equal(t.nextAllowed('INV-4048').done,true);
t.updateSummary();
assert.equal(fields.bbInvoiceRangeResult.value,'50 total · 2 skip · 48 usable');
assert.equal(fields.bbInvoiceRangeSkip['aria-invalid'],undefined);
console.log('PASS exact invoice numbers, legacy migration, duplicates, invalid entries, sequence, range completion');

(async()=>{fields.bbInvoiceRangeStart.value='4001';fields.bbInvoiceRangeEnd.value='4005';fields.bbInvoiceRangeSkip.value='4001,4003';await t.resolveRange();assert.equal(fields.invoiceNumber.value,'INV-4004');assert.equal(t.nextAllowed('INV-4004').value,'INV-4005');fields.batchNumber.value='B2';assert.equal(t.read().start,'');fields.batchNumber.value='B1';assert.equal(t.read().start,'4001');console.log('PASS first unused number and batch-scoped persistence');})().catch(e=>{console.error(e);process.exitCode=1});
