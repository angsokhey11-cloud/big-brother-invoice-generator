const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../supabase-adapter.js'),'utf8');
new vm.Script(src);
const pick=(start,end)=>src.slice(src.indexOf(start),src.indexOf(end,src.indexOf(start)));
const calls=[],nodes={customerName:{value:'srey'},customerOptions:{style:{},children:[],set innerHTML(v){this.children=[]},appendChild(x){this.children.push(x)}},mainLocation:{value:'SR-01'}};
function node(){return {style:{},dataset:{},children:[],events:{},appendChild(x){this.children.push(x)},addEventListener(k,f){this.events[k]=f},click(){this.events.click?.()}}}
const context={window:{},document:{getElementById:id=>nodes[id],createElement:node,createTextNode:textContent=>({textContent}),activeElement:nodes.customerName},currentLocationCode:'SR-01',getSelectedSimpleBatch:()=>null,handleLocationChange:()=>{context.currentLocationCode=nodes.mainLocation.value},bbRpc:async(name,args)=>{calls.push({name,args});return {success:true,customers:[{customerId:'C2',name:'Srey Other',locationCode:'PP-01'}],batches:[{batchId:'B1',locationCode:'SR-01'},{batchId:'B2',locationCode:'BTB-01'}]}},bbNormalizeCustomer:r=>r,console};
vm.createContext(context);
vm.runInContext("let bbLocationCustomers=[{customerId:'C1',name:'Srey Local',locationCode:'SR-01'}],bbGlobalCustomers=[],bbOtherSearchQuery='',bbOtherSearchStatus='',bbCustomerSearchToken=0,bbAuthorizedLocations=new Set(['SR-01','PP-01']);"+pick('  function bbCustomerSearchText(', '  window.loadCustomersByLocation =')+pick('  window.readSimpleBatchCache=', '  /* -----------------------------\n     Duplicate checks')+pick('  function bbDefaultDirectSaleLocation(', "  document.getElementById('batchNumber')?.addEventListener('change'")+"globalThis.setAllowed=x=>bbAuthorizedLocations=new Set(x);",context);
(async()=>{
 context.window.showCustomerOptions();
 assert.equal(calls.length,0);
 assert.equal(nodes.customerOptions.children.length,2);
 assert.equal(nodes.customerOptions.children.at(-1).textContent,'Search Other Locations');
 nodes.customerOptions.children.at(-1).click();
 await new Promise(r=>setImmediate(r));
 assert.equal(calls.length,1);
 assert.equal(calls[0].name,'bb_sales_search_other_location_customers_v2');
 assert.equal(calls[0].args.p_location_code,'SR-01');
 assert.equal(nodes.customerOptions.children.length,3);
 nodes.customerName.value='new search';context.window.showCustomerOptions();
 assert.equal(calls.length,1);
 assert.equal(nodes.customerOptions.children.length,1);
 assert.equal((await context.window.requestSimpleBatchList()).batches.length,1);
 context.bbDefaultDirectSaleLocation();assert.equal(nodes.mainLocation.value,'PP-01');
 context.setAllowed(['SR-01']);context.bbDefaultDirectSaleLocation();assert.equal(nodes.mainLocation.value,'SR-01');
 assert.equal(context.window.readSimpleBatchCache().length,0);
 console.log('PASS explicit other-location RPC, local priority, stale query reset, batch scope, Direct Sale default');
})().catch(e=>{console.error(e);process.exitCode=1});
