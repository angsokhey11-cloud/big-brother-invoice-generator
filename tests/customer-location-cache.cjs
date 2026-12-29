const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(process.argv[2]||path.join(__dirname,'../supabase-adapter.js'),'utf8');
const start=source.indexOf('  window.loadCustomersByLocation ='),end=source.indexOf('  window.fillCustomerInformation =',start);
assert(start>=0&&end>start);
let requests=[],resolveQueue=[],errors=[],scope='project:user1',nextReject=false;
const statuses={customerStatus:{style:{}},customerOptions:{style:{},innerHTML:''},customerName:{value:''}};
const c=vm.createContext({
  document:{getElementById:id=>statuses[id],activeElement:statuses.customerName},
  window:{showCustomerOptions(){}},bbPriceIdentity:()=>scope,bbAuthorizedLocations:new Set(['PP-01','SR-01']),
  bbLocationCustomers:[],customers:[],locationCustomersLoaded:false,bbSelectedCustomerId:'',bbSelectedCustomerLocationCode:'',
  bbGlobalCustomers:[],bbCustomerSearchToken:0,bbOtherSearchQuery:'',bbOtherSearchStatus:'',locationRequestToken:0,
  renderCustomerOptionsBase(){},bbShowDatabaseError:e=>errors.push(e.message),
  bbNormalizeCustomer:(r,code)=>({...r,locationCode:r.locationCode||code}),
  bbRpc:(name,args)=>{
    requests.push([name,args.p_location_code]);
    if(nextReject){nextReject=false;return Promise.reject(Error('Offline'));}
    return new Promise(resolve=>resolveQueue.push(resolve));
  }
});
vm.runInContext(source.slice(start,end),c);
const load=code=>c.window.loadCustomersByLocation(code);
const flush=(rows)=>resolveQueue.shift()({customers:rows});
const row=(id,code)=>({customerId:id,name:'Customer '+id,locationCode:code});
(async()=>{
 const a=load('PP-01'),b=load('PP-01');assert.equal(requests.length,1);flush([row('1','PP-01'),row('forbidden','SR-01')]);await Promise.all([a,b]);
 assert.equal(c.customers.length,1);assert.equal(c.customers[0].customerId,'1');
 // Revisit same location after 50 local invoice resets: no request.
 for(let i=0;i<50;i++){c.customers=[];await load('PP-01');}assert.equal(requests.length,1);
 const s=load('SR-01');assert.equal(requests.length,2);flush([row('2','SR-01')]);await s;
 await load('PP-01');assert.equal(requests.length,2);assert.equal(c.customers[0].customerId,'1');
 // Quick Add invalidates only the affected location.
 c.window.bbInvalidateCustomerList('PP-01');const q=load('PP-01');assert.equal(requests.length,3);flush([row('new','PP-01')]);await q;assert.equal(c.customers[0].customerId,'new');
 await load('SR-01');assert.equal(requests.length,3);
 // A late result must not overwrite another selected location.
 c.window.bbInvalidateCustomerList('PP-01');const old=load('PP-01');await load('SR-01');flush([row('late','PP-01')]);await old;assert.equal(c.customers[0].customerId,'2');
 // Failure is not cached; a new session never reads another user's rows.
 scope='project:user2';nextReject=true;await load('SR-01');assert.equal(errors.at(-1),'Offline');assert.equal(c.customers.length,0);
 const retry=load('SR-01');flush([row('user2','SR-01')]);await retry;assert.equal(c.customers[0].customerId,'user2');
 const count=requests.length;c.bbAuthorizedLocations.delete('PP-01');await load('PP-01');assert.equal(requests.length,count);assert.equal(c.customers.length,0);
 assert(requests.every(r=>r[0]==='bb_sales_customers_by_location'));
 console.log('PASS location cache, coalesced concurrent reads, 50 reloads, quick-create invalidation, stale response guard, user separation, retry and scope');
})().catch(e=>{console.error(e);process.exit(1)});
