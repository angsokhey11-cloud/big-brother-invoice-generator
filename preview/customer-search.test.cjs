const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const file=process.argv[2]||path.join(__dirname,'../supabase-adapter.js');
const source=fs.readFileSync(file,'utf8');
const get=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start+1);assert(start>=0&&end>start);return source.slice(start,end);};
class El {
  constructor(tag='div'){this.tag=tag;this.children=[];this.style={};this.dataset={};this.handlers={};this._text='';}
  set textContent(v){this._text=String(v);this.children=[];}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}
  set innerHTML(v){assert.equal(v,'');this.children=[];this._text='';}
  appendChild(c){this.children.push(c);return c;}
  addEventListener(n,f){(this.handlers[n]??=[]).push(f);}
  dispatchEvent(e){for(const f of this.handlers[e.type]||[])f(e);}
  click(){this.dispatchEvent({type:'click'});}
  scrollIntoView(){}
  setAttribute(){}
  querySelectorAll(sel){return this.children.filter(c=>c.className?.includes('customer-option'));}
}
const list=new El(),input=new El('input');input.value='';
const selected=[],rpcs=[];
const context=vm.createContext({
  document:{getElementById:id=>id==='customerOptions'?list:id==='customerName'?input:null,createElement:t=>new El(t),createTextNode:t=>({textContent:t}),activeElement:input},
  window:{selectCustomer:c=>selected.push(c)},
  MutationObserver:class{observe(){}},
  MouseEvent:class{constructor(type){this.type=type;}preventDefault(){}},
  console,
  bbRpc:async(name,args)=>{rpcs.push([name,args]);return {customers:[]};},
  bbNormalizeCustomer:c=>c,
  bbLocationCustomers:[],bbGlobalCustomers:[],bbOtherSearchStatus:'',bbOtherSearchQuery:'',bbCustomerSearchToken:0,
  bbAuthorizedLocations:new Set(['PP-01']),currentLocationCode:'PP-01',
});
vm.runInContext(get('  function bbCustomerSearchText(', '  window.loadCustomersByLocation =')+
  get('  let bbActiveCustomerOption = -1;', '  /* Prevent a stale Google-era Batch cache')+
  '\nthis.api={rank:bbRankCustomerMatches,parts:bbCustomerSearchParts,render:bbRenderCustomerMatches};',context);
const c=(customerId,name,phone='',address='',locationCode='PP-01')=>({customerId,name,phone,address,locationCode});
const rows=[c('CUS-1','CPFM Dairy & Food'),c('CUS-2','Laykong Retail','','Da street'),c('CUS-3','Dalis Coffee','010 226 556'),c('CUS-4','Day Cha'),c('CUS-5','បង ណាក់'),c('CUS-6','បង សុខ'),c('CUS-7','Other Customer')];
const rank=(q,items=rows)=>Array.from(context.api.rank(items,context.api.parts(q)),r=>[r.customer.customerId,r.match.kind]);
const first=q=>rank(q)[0];
assert.deepEqual(rank('da').map(r=>r[0]),['CUS-3','CUS-4','CUS-1','CUS-2']);
assert.deepEqual(first('បងណាក់'),['CUS-5','name']);
assert.deepEqual(first('បង\u200bណាក់'),['CUS-5','name']);
assert.deepEqual(first('ណាក់'),['CUS-5','name']);
assert.deepEqual(first('បង ណាក់'),['CUS-5','name']);
assert.deepEqual(first('dalis coffee'),['CUS-3','name']);
assert.deepEqual(first('dalisCOFFEE'),['CUS-3','name']);
assert.deepEqual(first('Dalis-Coffee'),['CUS-3','name']);
assert.deepEqual(first('coffee dalis'),['CUS-3','name']);
assert.deepEqual(first('dairy cpfm'),['CUS-1','name']);
assert.deepEqual(first('dalis cofe'),['CUS-3','fuzzy']);
assert.deepEqual(first('dails'),['CUS-3','fuzzy']);
assert.deepEqual(first('010226556'),['CUS-3','detail']);
assert.deepEqual(first('០១០២២៦៥៥៦'),['CUS-3','detail']);
assert.deepEqual(first('cus 3'),['CUS-3','detail']);
assert.deepEqual(rank('xyz'),[]);
assert.deepEqual(rank('010226557'),[]);
assert.deepEqual(rank(''),[]);
assert.deepEqual(rank('---'),[]);
assert(!rank('da').some(r=>r[1]==='fuzzy'));
assert.equal(rank('dalis',Array.from({length:30},(_,i)=>c('X'+i,'Unrelated','','Dalis avenue')).concat(rows))[0][0],'CUS-3');
context.bbLocationCustomers=rows;
function type(q){input.value=q;input.dispatchEvent({type:'input'});context.window.showCustomerOptions();}
function key(k,composing=false){input.dispatchEvent({type:'keydown',key:k,isComposing:composing,preventDefault(){},stopImmediatePropagation(){}});}
type('បងណាក់');assert.equal(list.children[0].children[0].textContent,'បង ណាក់');
assert(list.children[0].children[0].children.some(ch=>ch.tag==='mark'));
key('Enter',true);assert.equal(selected.length,0);
key('ArrowDown');key('Enter');assert.equal(selected.at(-1).customerId,'CUS-5');
type('dalis cofe');assert.equal(list.children[0].dataset.bbSuggestedCustomer,'1');
assert.match(list.children[0].children[1].textContent,/Suggested match/);
const before=selected.length;key('Enter');assert.equal(selected.length,before);key('Enter');assert.equal(selected.at(-1).customerId,'CUS-3');
type('dails');key('ArrowDown');key('Enter');assert.equal(selected.at(-1).customerId,'CUS-3');
type('da');assert.equal(rpcs.length,0);assert.match(list.children.at(-1).textContent,/Search Other Locations/);
context.bbGlobalCustomers=[c('CUS-3','Dalis Coffee','','','SR-01'),c('G1','Da','','','SR-01'),c('G2','Da','','','PP-01')];
context.api.render('da');
assert(list.children[0].textContent.includes('Dalis Coffee'));
assert(list.children.some(e=>e.textContent.includes('G1')));
assert(!list.children.some(e=>e.textContent.includes('G2')));
assert.equal(list.children.filter(e=>e.textContent.includes('CUS-3')).length,1);
type('');assert.equal(list.style.display,'none');assert.equal(list.children.length,0);
type('da');context.bbAuthorizedLocations.clear();context.api.render('da');assert.equal(list.children.at(-1).disabled,true);
context.bbAuthorizedLocations.add('PP-01');context.api.render('da');list.children.at(-1).click();assert.equal(rpcs.length,1);assert.equal(rpcs[0][0],'bb_sales_search_other_location_customers_v2');assert.equal(rpcs[0][1].p_query,'da');
assert(source.includes("p_location_code: code"));
assert(source.includes("if(!code||!bbAuthorizedLocations.has(code))return"));
assert(source.includes("Please select an exact Customer from the Customer list before completing the invoice."));
assert(source.includes("item.name.toLowerCase() === typed.toLowerCase()"));
console.log('Smart customer search: normalization, ranking, typo and keyboard safety, location-first rendering, exact identity, explicit RPC passed.');
