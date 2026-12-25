/* BIG BROTHER Bank V3: verified customer payments are shown to staff and can be applied without retyping.
   The server remains authoritative for customer, amount, currency, exchange rate and one-time use. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
const method=()=>String($('paymentMethod')?.value||'').trim();
const clean=s=>String(s??'').trim();
let warned=null;
let lastCustomer='';
let isChecking=false;
let availablePayments=[];
let userSelectedRegisteredId='';
let adminMayTypeManualId=false;
let availableCustomerId='';
let availableLoadSeq=0;
let availableTimer=null;
let appliedWallet=null, walletDialog=null, walletApplying=false;
window.BB_MULTI_BANK_SAVE_ENABLED=true;
window.BB_UNIFIED_BANK_SELECTOR=true;
// Invoice Generator staff restriction: receipt date must be >= sale date.
// Server trigger enforces it even if the client has a stale cached balance.
function receivedISO(row){
 const m=clean(row?.received_date).match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
 return m?m[1]+'-'+m[2]+'-'+m[3]:'';
}
function eligibleForSale(row){
 if(adminMayTypeManualId)return true;
 const sale=clean($('invoiceDate')?.value),received=receivedISO(row);
 return !!sale&&!!received&&received>=sale;
}
function refreshSaleEligibility(){
 const id=clean(window.bbGetSelectedCustomerForBank?.()?.customerId);
 const all=customerCachedRows(id);
 const selected=all.find(x=>clean(x.transaction_id)===userSelectedRegisteredId);
 if(selected&&!eligibleForSale(selected))resetPreviousBankPayment('sale-date-changed');
 availablePayments=all.filter(eligibleForSale);renderAvailablePayments();
}
function clearMethod(){
 const select=$('paymentMethod');
 if(select){select.value='';select.dispatchEvent(new Event('change',{bubbles:true}));}
 try{window.handlePaymentMethodChange?.()}catch(_){}
}
function popup(text,buttons){
 return new Promise(resolve=>{
  document.getElementById('bbBankWarningV2')?.remove();
  const overlay=document.createElement('div');
  overlay.id='bbBankWarningV2';overlay.setAttribute('role','alertdialog');overlay.setAttribute('aria-modal','true');
  overlay.style.cssText='position:fixed;inset:0;z-index:2147483600;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,24,43,.60);backdrop-filter:blur(3px)';
  const panel=document.createElement('div');
  panel.style.cssText='width:min(440px,100%);padding:25px 22px;border-radius:17px;background:#fff;color:#18324e;font-family:Arial,sans-serif;text-align:center;box-shadow:0 25px 70px #0a274555';
  const icon=document.createElement('div');icon.textContent='!';icon.style.cssText='width:50px;height:50px;display:grid;place-items:center;margin:0 auto 14px;border-radius:50%;background:#fff3df;color:#b67c12;font-size:29px;font-weight:900';
  const title=document.createElement('div');title.textContent='Payment Method Alert';title.style.cssText='font-size:20px;font-weight:900;color:#17457a;margin-bottom:12px';
  const detail=document.createElement('p');detail.textContent=text;detail.style.cssText='font-size:15px;line-height:1.5;color:#465e75;margin:0';
  const actions=document.createElement('div');actions.style.cssText='display:flex;gap:10px;justify-content:center;margin-top:23px';
  const done=value=>{overlay.remove();document.removeEventListener('keydown',onKey);resolve(value)};
  const onKey=e=>{if(e.key==='Escape'){e.preventDefault();done(false)}};
  document.addEventListener('keydown',onKey);
  buttons.forEach(([label,value,primary])=>{
   const btn=document.createElement('button');btn.type='button';btn.textContent=label;btn.style.cssText='flex:1;max-width:185px;min-height:44px;border:0;border-radius:10px;font-size:14px;font-weight:bold;cursor:pointer;background:'+(primary?'#17457a':'#edf1f7')+';color:'+(primary?'#fff':'#3d5874');
   btn.onclick=()=>done(value);actions.appendChild(btn);
  });
  panel.append(icon,title,detail,actions);overlay.appendChild(panel);document.body.appendChild(overlay);
  actions.querySelector('button')?.focus({preventScroll:true});
 });
}
function bankMoney(n,c){
 const cur=clean(c).toUpperCase()==='KHR'?'KHR':'USD';
 return (cur==='KHR'?'៛':'$')+Number(n||0).toLocaleString(undefined,{
   minimumFractionDigits:cur==='USD'?2:0,
   maximumFractionDigits:cur==='USD'?2:0
 });
}
function bankDate(v){
 const m=clean(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
 return m?m[3]+'/'+m[2]+'/'+m[1]:clean(v);
}
function exactBankOption(name){
 const select=$('paymentBank'),bank=clean(name);
 if(!select||!bank)return;
 let option=[...select.options].find(o=>clean(o.value).toLowerCase()===bank.toLowerCase());
 if(!option){
   option=new Option(bank,bank);
   select.add(option);
 }
 select.value=option.value;
 select.dispatchEvent(new Event('change',{bubbles:true}));
}
function resetPreviousBankPayment(reason){
 // Never retain a previous customer's selected transfer, manual reference
 // or calculated bank-equivalent amount in the next invoice/customer context.
 userSelectedRegisteredId='';
 const id=$('transactionId');
 if(id){id.value='';id.dispatchEvent(new Event('input',{bubbles:true}));}
 const amount=$('bbActualBankAmount');
 if(amount){amount.value='';amount.dispatchEvent(new Event('input',{bubbles:true}));}
 const currency=$('bbActualBankCurrency');
 if(currency){
  currency.value=clean($('currency')?.value).toUpperCase()==='KHR'?'KHR':'USD';
  currency.dispatchEvent(new Event('change',{bubbles:true}));
 }
 const bank=$('paymentBank');
 if(bank){bank.value='';bank.dispatchEvent(new Event('change',{bubbles:true}));}
 document.dispatchEvent(new CustomEvent('bb:registered-bank-cleared',{
  detail:{reason:reason||'customer-change',customerId:clean(window.bbGetSelectedCustomerForBank?.()?.customerId)}
 }));
}
function clearRegisteredSelection(){
 resetPreviousBankPayment('registered-selection-undo');
 renderAvailablePayments();
}
function applyRegisteredPayment(tx){
 if(!tx)return;
 if(!eligibleForSale(tx)){alert('This bank receipt is older than the invoice sale date. Staff must ask Admin to use it.');return;}
 userSelectedRegisteredId=clean(tx.transaction_id);
 const id=$('transactionId');
 if(id){
   id.value=clean(tx.transaction_id);
   id.dispatchEvent(new Event('input',{bubbles:true}));
   id.dispatchEvent(new Event('change',{bubbles:true}));
 }
 const cur=$('bbActualBankCurrency');
 if(cur){cur.value=clean(tx.currency).toUpperCase()||'USD';cur.dispatchEvent(new Event('change',{bubbles:true}))}
 const amt=$('bbActualBankAmount');
 if(amt){amt.value=String(tx.amount??'');amt.dispatchEvent(new Event('input',{bubbles:true}))}
 exactBankOption(tx.bank_name);
 document.dispatchEvent(new CustomEvent('bb:registered-bank-selected',{detail:{customer_id:availableCustomerId,transaction_id:clean(tx.transaction_id),original_amount:Number(tx.original_amount??tx.amount??0),remaining_amount:Number(tx.remaining_amount||0),approved_exchange_rate:Number(tx.approved_exchange_rate||1),currency:clean(tx.currency).toUpperCase(),invoice_currency:clean(tx.invoice_currency||tx.currency).toUpperCase()}}));
 document.querySelectorAll('[data-bb-bank-use]').forEach(b=>{
   const active=userSelectedRegisteredId===b.dataset.bbBankUse;
   b.textContent=active?'✓ Selected (Undo)':'Use';
   b.style.background=active?'#198754':'#174979';
 });
}
// Unified registered-payment selector. Draft choices never affect the invoice
// until Apply; only registered balances for the active customer are accepted.
const htmlEscape=v=>clean(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const invoiceCur=()=>clean($('currency')?.value).toUpperCase()==='KHR'?'KHR':'USD';
const multiMethod=()=>['Bank','Partially Paid in Bank'].includes(method());
function invoiceTotal(){return Math.max(0,Number(clean($('grandTotal')?.textContent).replace(/[^0-9.-]/g,''))||0)}
function bankUnits(v,c){const raw=String(v??'').trim(),m=raw.match(/^(\d+)(?:\.(\d+))?$/),p=c==='KHR'?0:2;if(!m||(m[2]||'').slice(p).replace(/0/g,''))throw Error('Enter a valid '+c+' amount.');const n=Number(m[1])*10**p+Number((m[2]||'').slice(0,p).padEnd(p,'0')||0);if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid amount.');return n}
function major(n,c){return n/(c==='KHR'?1:100)}
function fixed(n,c){return Number(n).toFixed(c==='KHR'?0:2)}
function currentContext(){return JSON.stringify([clean(window.bbGetSelectedCustomerForBank?.()?.customerId),invoiceCur(),method(),clean($('invoiceDate')?.value)])}
function sortedRows(){const customer=clean(window.bbGetSelectedCustomerForBank?.()?.customerId);if(!customer||customer!==availableCustomerId)return [];return availablePayments.filter(tx=>clean(tx.customer_id)===customer&&Number(tx.remaining_amount)>0&&eligibleForSale(tx)).slice().sort((a,b)=>{
 const ad=receivedISO(a)||'9999-99-99',bd=receivedISO(b)||'9999-99-99';
 return ad.localeCompare(bd)||clean(a.created_at).localeCompare(clean(b.created_at));
})}
// Group only the already authorized, sale-date eligible source rows. Never submit a CBG ID as a bank transaction.
function walletEntries(rows){
 const out=[],groups=new Map();
 for(const tx of rows){
  const id=clean(tx.consolidation_id),c=clean(tx.currency).toUpperCase(),inv=clean(tx.invoice_currency||c).toUpperCase();
  if(!id){out.push({tx});continue;}
  const key=JSON.stringify([id,c,inv,c===inv?1:Number(tx.approved_exchange_rate||1)]);
  if(!groups.has(key)){const group={key,id,currency:c,invoiceCurrency:inv,rows:[]};groups.set(key,group);out.push(group);}
  groups.get(key).rows.push(tx);
 }
 return out;
}
function allocateConsolidation(group,units){
 if(!Number.isSafeInteger(units)||units<0)throw Error('Invalid consolidated amount.');
 const items=new Map();let rest=units;
 for(const tx of group.rows){const cap=bankUnits(tx.remaining_amount,group.currency),take=Math.min(rest,cap);if(take>0)items.set(clean(tx.transaction_id),fixed(major(take,group.currency),group.currency));rest-=take;if(!rest)break;}
 if(rest!==0)throw Error('Amount exceeds consolidated available balance.');
 if(items.size>30)throw Error('Select no more than 30 transfers.');
 return items;
}
function displayDate(tx){const d=receivedISO(tx);return d?d.slice(8,10)+'-'+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(d.slice(5,7))-1]+'-'+d.slice(0,4):'Date unavailable'}
function closeWallet(){if(walletDialog){walletDialog.remove();walletDialog=null}}
function invalidateWallet(reason){
 if(walletApplying)return;
 const had=!!appliedWallet;
 appliedWallet=null;closeWallet();
 if(had&&reason!=='registered-bank-cleared')resetPreviousBankPayment(reason||'wallet-context-changed');
}
function walletSnapshot(){
 if(!appliedWallet)return null;
 if(appliedWallet.context!==currentContext())throw Error('Bank selection context changed. Choose the registered payments again.');
 const rows=sortedRows();
 if(availableCustomerId!==clean(window.bbGetSelectedCustomerForBank?.()?.customerId))throw Error('Customer bank selection changed. Select again.');
 for(const item of appliedWallet.items){
  const tx=rows.find(x=>clean(x.transaction_id)===item.id);
  if(!tx||clean(tx.currency).toUpperCase()!==item.currency||bankUnits(item.amount,item.currency)>bankUnits(tx.remaining_amount,item.currency))
   throw Error('A selected bank balance changed. Sync Bank and select payments again.');
 }
 return appliedWallet;
}
window.BBInvoiceAppliedMultiBank=()=>!!appliedWallet&&appliedWallet.items.length>1;
window.BBInvoiceMultiSourceSelection=function(){
 if(walletDialog?.dataset.dirty==='true')throw Error('Apply or cancel the registered bank payment changes before saving.');
 const v=walletSnapshot();if(!v||v.items.length<2)return null;
 if(!multiMethod())throw Error('Multiple bank payments require Bank or Partially Paid in Bank.');
 if(v.items.some(x=>x.currency!==invoiceCur()))throw Error('Selected bank currency does not match invoice.');
 return {settlement_sources:v.items.map(x=>({kind:'BANK_REGISTER',source_id:x.id,source_currency:x.currency,source_amount:x.amount,invoice_amount:x.amount})),selected_total:fixed(v.items.reduce((n,x)=>n+bankUnits(x.amount,x.currency),0)/(invoiceCur()==='KHR'?1:100),invoiceCur()),currency:invoiceCur(),customer_id:availableCustomerId};
};
function totalSelected(v){if(!v?.items?.length)return '';const c=v.items[0].currency;return bankMoney(major(v.items.reduce((n,x)=>n+bankUnits(x.amount,c),0),c),c)}
function updateWalletBalance(){
 const out=$('bbWalletBalance');if(!out||!appliedWallet)return;
 const cur=invoiceCur(),items=appliedWallet.items;
 if(items.some(x=>x.currency!==cur)){out.textContent='See bank currency equivalent below.';return;}
 const target=method()==='Cash + Bank'?Math.max(0,invoiceTotal()-Number($('splitCashAmount')?.value||0)):invoiceTotal();
 const gap=Math.round(target*(cur==='KHR'?1:100))-items.reduce((n,x)=>n+bankUnits(x.amount,cur),0);
 out.textContent=(gap<0?'Excess selected: ':method()==='Partially Paid in Bank'?'Remaining credit: ':'Remaining to cover: ')+bankMoney(major(Math.abs(gap),cur),cur);
 out.style.color=gap<0?'#b42318':'#61768c';
}
const previousWalletCalculate=window.calculate;
if(typeof previousWalletCalculate==='function')window.calculate=function(){const result=previousWalletCalculate.apply(this,arguments);updateWalletBalance();return result;};
function renderAvailablePayments(){
 const box=$('bbRegisteredPayments');if(!box||walletApplying)return;
 if(appliedWallet&&appliedWallet.context!==currentContext())invalidateWallet('wallet-context-changed');
 const count=walletEntries(sortedRows()).length;
 const multi=!!appliedWallet&&appliedWallet.items.length>1;
 const actual=$('bbActualBankAmount'),cur=$('bbActualBankCurrency');
 if(actual)actual.readOnly=!!appliedWallet;
 if(cur)cur.disabled=!!appliedWallet;
 const actualFields=$('bbActualBankFields');if(actualFields)actualFields.style.display=multi?'none':'';
 const equivalent=$('bbInvoiceBankEquivalentV1');if(equivalent)equivalent.style.display=multi?'none':'';
 const tx=$('transactionId');if(tx)tx.readOnly=multi||!adminMayTypeManualId;
 const txRow=$('transactionIdRow');if(txRow&&['Bank','Partially Paid in Bank','Cash + Bank'].includes(method()))txRow.style.display=multi?'none':'';
 const signature=JSON.stringify([currentContext(),adminMayTypeManualId,sortedRows(),appliedWallet]);
 if(walletDialog&&box.contains(walletDialog)&&walletDialog.dataset.signature===signature){updateWalletBalance();return;}
 closeWallet();
 box.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><b style="font-size:13px;color:#17457a">Registered bank payments</b><small style="color:#61768c">'+(!availableCustomerId?'Choose a customer':count+' available')+'</small></div>'+
 (appliedWallet?'<div style="margin-top:5px;font-size:12px;color:#17613d;font-weight:700">'+appliedWallet.items.length+' applied · '+htmlEscape(totalSelected(appliedWallet))+' <button type="button" id="bbWalletUndo" style="background:none;border:0;text-decoration:underline;color:inherit;font-size:11px">Clear</button></div><div id="bbWalletBalance" style="font-size:11px;margin-top:3px"></div>':'')+
 (!count&&availableCustomerId&&customerCachedRows(availableCustomerId).length&&!adminMayTypeManualId?'<div style="font-size:11px;margin-top:5px;color:#8a4a00">No eligible receipts for this sale date. Ask Admin to use older balances.</div>':'');
 if(count)openWallet(box,signature);
 $('bbWalletUndo')?.addEventListener('click',()=>{const field=method()==='Partially Paid in Bank'?'amountPaid':method()==='Cash + Bank'?'splitBankAmount':'';invalidateWallet('wallet-undo');if(field&&$(field)){$(field).value='0';$(field).dispatchEvent(new Event('input',{bubbles:true}));}clearRegisteredSelection();window.calculate?.();});
 updateWalletBalance();
}
function openWallet(box,signature){
 if(walletDialog)return;
 const ctx=currentContext(),rows=sortedRows(),draft=new Map(),entries=walletEntries(rows),expanded=new Set();
 if(!rows.length)return;
 if(appliedWallet?.context===ctx)for(const x of appliedWallet.items)if(rows.some(r=>clean(r.transaction_id)===x.id))draft.set(x.id,x.amount);
 const overlay=document.createElement('div');walletDialog=overlay;
 overlay.dataset.signature=signature;overlay.dataset.dirty='false';
 overlay.style.cssText='margin-top:7px;color:#173d69;min-width:0';
 overlay.innerHTML='<div data-list style="max-height:224px;overflow:auto;min-height:0;border-top:1px solid #e3ebf2"></div><div style="padding-top:6px"><div data-summary style="font-weight:800;font-size:12px"></div><div data-error style="font-size:11px;color:#b42318;margin:3px 0" aria-live="polite"></div><div data-actions style="display:none;gap:6px"><button type="button" data-close style="flex:1;padding:5px;border:1px solid #cad8e6;border-radius:6px;background:white;color:#174979">Cancel</button><button type="button" data-apply style="flex:2;padding:5px;border:0;border-radius:6px;background:#174979;color:white;font-weight:800">Apply Selection</button></div></div>';
 const initial=JSON.stringify([...draft].sort());
 const list=overlay.querySelector('[data-list]'),summary=overlay.querySelector('[data-summary]'),err=overlay.querySelector('[data-error]');
 const cur=invoiceCur(),scale=cur==='KHR'?1:100;
 function selectedItems(){
  return rows.filter(tx=>draft.has(clean(tx.transaction_id))).map(tx=>{
   const id=clean(tx.transaction_id),currency=clean(tx.currency).toUpperCase(),amount=bankUnits(draft.get(id),currency);
   if(amount<=0||amount>bankUnits(tx.remaining_amount,currency))throw Error('Amount exceeds the available balance for '+displayDate(tx)+'.');
   return {id,currency,amount:fixed(major(amount,currency),currency),tx};
  });
 }
 function check(){
  const items=selectedItems();
  if(items.length>30)throw Error('Select no more than 30 transfers.');
  if(items.length>1&&(!multiMethod()||items.some(x=>x.currency!==cur)))throw Error('Multiple transfers must match the invoice currency and use Bank or Partially Paid in Bank.');
  if(items.length&&items.every(x=>x.currency===cur)){
   const total=items.reduce((n,x)=>n+bankUnits(x.amount,cur),0),need=Math.round((method()==='Cash + Bank'?Math.max(0,invoiceTotal()-Number($('splitCashAmount')?.value||0)):invoiceTotal())*scale),gap=need-total;
   summary.textContent=items.length+' selected · '+bankMoney(major(total,cur),cur)+' · '+(gap<0?'Exceeds invoice: ':'Remaining: ')+bankMoney(major(Math.abs(gap),cur),cur);
   if(gap<0)throw Error('Selected amount exceeds invoice total.');
   if(method()==='Bank'&&gap!==0)throw Error('Bank payment must cover the whole invoice; use Partially Paid in Bank for a partial payment.');
   if(method()==='Partially Paid in Bank'&&gap<=0)throw Error('Partial payment must leave an outstanding balance.');
  }else summary.textContent=items.length?items.length+' selected · '+bankMoney(items[0].amount,items[0].currency)+' · Use the existing currency equivalent after applying.':'No transfers selected';
  return items;
 }
 function update(){const dirty=JSON.stringify([...draft].sort())!==initial;overlay.dataset.dirty=String(dirty);overlay.querySelector('[data-actions]').style.display=dirty?'flex':'none';try{check();err.textContent='';overlay.querySelector('[data-apply]').disabled=!dirty}catch(e){err.textContent=dirty?e.message:'';overlay.querySelector('[data-apply]').disabled=true}}
 function receiptMarkup(tx,i){
   const id=clean(tx.transaction_id),c=clean(tx.currency).toUpperCase(),checked=draft.has(id);
   return '<div style="display:grid;grid-template-columns:22px minmax(0,1fr) '+(checked?'104px':'0px')+';align-items:center;gap:6px;border-bottom:1px solid #e3ebf2;padding:5px 0"><input aria-label="Select receipt '+htmlEscape(displayDate(tx))+'" data-choice="'+i+'" type="checkbox" style="width:19px;height:19px;margin:0" '+(checked?'checked':'')+'><div style="min-width:0"><div style="font-size:14px;font-weight:900">'+htmlEscape(displayDate(tx))+'</div><div style="font-size:13px;font-weight:700">'+htmlEscape(bankMoney(tx.remaining_amount,c))+' · '+htmlEscape(tx.bank_name||'Bank')+'</div><div style="font-size:10px;color:#718398;overflow-wrap:anywhere">ID: '+htmlEscape(id)+'</div></div>'+(checked?'<input aria-label="Amount to use" data-amount="'+i+'" inputmode="decimal" type="text" style="box-sizing:border-box;width:104px;padding:7px;border:1px solid #c6d4e6;border-radius:6px" value="'+htmlEscape(draft.get(id))+'">':'')+'</div>';
 }
 function groupUnits(g){return g.rows.reduce((n,tx)=>n+bankUnits(tx.remaining_amount,g.currency),0);}
 function chosenUnits(g){return g.rows.reduce((n,tx)=>{const id=clean(tx.transaction_id);if(!draft.has(id))return n;try{return n+bankUnits(draft.get(id),g.currency);}catch(_){return n;}},0);}
 function autoSources(g){return g.rows.filter(tx=>clean(tx.bank_name));}
 function autoUnits(g){return autoSources(g).reduce((n,tx)=>n+bankUnits(tx.remaining_amount,g.currency),0);}
 function chooseGroup(g,units){
  const selection=allocateConsolidation({...g,rows:autoSources(g)},units),ids=new Set(g.rows.map(tx=>clean(tx.transaction_id)));
  const other=[...draft].filter(([id])=>!ids.has(id));
  if(selection.size&&other.some(([id])=>clean(rows.find(r=>clean(r.transaction_id)===id)?.currency).toUpperCase()!==cur))throw Error('Clear the other currency selection first.');
  if(selection.size+other.length>30)throw Error('Select no more than 30 transfers.');
  for(const id of ids)draft.delete(id);
  for(const [id,n] of selection)draft.set(id,n);
 }
 function redraw(){
  list.innerHTML=entries.map((entry,i)=>{
   if(entry.tx)return receiptMarkup(entry.tx,rows.indexOf(entry.tx));
   const g=entry,c=g.currency,cap=groupUnits(g),chosen=chosenUnits(g),open=expanded.has(g.key);
   const selectable=multiMethod()&&c===cur&&g.invoiceCurrency===cur&&autoUnits(g)>0;
   const date=displayDate(g.rows[0]),last=displayDate(g.rows.at(-1));
   const groupLabel='Consolidated '+g.id;
   return '<div data-consolidation-row style="padding:7px 0;border-bottom:1px solid #d7e3ef;background:#f0f6fc"><div style="display:grid;grid-template-columns:22px minmax(0,1fr) '+(chosen&&selectable?'104px':'0px')+';align-items:center;gap:6px">'+
    (selectable?'<input aria-label="Select consolidated '+htmlEscape(g.id)+'" data-group-choice="'+i+'" type="checkbox" style="width:19px;height:19px;margin:0" '+(chosen?'checked':'')+'>':'<span></span>')+
    '<div style="min-width:0"><div style="font-size:14px;font-weight:900">'+htmlEscape(bankMoney(major(cap,c),c))+'</div><div style="font-size:12px;font-weight:700">'+htmlEscape(groupLabel)+'</div><div style="font-size:10px;color:#61768c">'+htmlEscape(date+(last!==date?' – '+last:''))+' · '+g.rows.length+' eligible receipt(s)</div><button type="button" data-group-toggle="'+i+'" aria-expanded="'+open+'" style="border:0;background:none;color:#174979;text-decoration:underline;font-size:11px;padding:3px 0;cursor:pointer">'+(open?'Hide sources':'View sources ('+g.rows.length+')')+'</button>'+(autoUnits(g)<cap?'<div style="font-size:10px;color:#8a4a00">'+htmlEscape(bankMoney(major(autoUnits(g),c),c))+' has recorded bank details. Verify missing banks individually.</div>':'')+(!selectable?'<div style="font-size:10px;color:#8a4a00">Select an individual source for this payment method or currency.</div>':'')+'</div>'+
    (chosen&&selectable?'<input aria-label="Consolidated amount to use" data-group-amount="'+i+'" inputmode="decimal" type="text" style="box-sizing:border-box;width:104px;padding:7px;border:1px solid #c6d4e6;border-radius:6px" value="'+htmlEscape(fixed(major(chosen,c),c))+'">':'')+'</div>'+
    (open?'<div style="padding-left:12px;font-size:10px;color:#61768c">Original receipts included above — not additional balance.'+g.rows.map(tx=>receiptMarkup(tx,rows.indexOf(tx))).join('')+'</div>':'')+'</div>';
  }).join('');
  list.querySelectorAll('[data-group-toggle]').forEach(el=>el.onclick=()=>{const g=entries[Number(el.dataset.groupToggle)];if(expanded.has(g.key))expanded.delete(g.key);else expanded.add(g.key);redraw();});
  list.querySelectorAll('[data-group-choice]').forEach(el=>el.onchange=()=>{
   const g=entries[Number(el.dataset.groupChoice)];
   try{
    if(!el.checked){chooseGroup(g,0);redraw();return;}
    const ids=new Set(g.rows.map(tx=>clean(tx.transaction_id)));
    const other=[...draft].filter(([id])=>!ids.has(id)).reduce((n,[id,v])=>n+bankUnits(v,cur),0);
    const need=Math.max(0,Math.round(invoiceTotal()*scale)-other);
    if(!need)throw Error('Invoice is already covered. Clear another selection first.');
    chooseGroup(g,Math.min(autoUnits(g),need));redraw();
   }catch(e){el.checked=!el.checked;err.textContent=e.message;overlay.querySelector('[data-apply]').disabled=true;}
  });
  list.querySelectorAll('[data-group-amount]').forEach(el=>el.onchange=()=>{
   const g=entries[Number(el.dataset.groupAmount)];try{chooseGroup(g,bankUnits(el.value,g.currency));redraw();}catch(e){err.textContent=e.message;overlay.querySelector('[data-apply]').disabled=true;}
  });
  list.querySelectorAll('[data-choice]').forEach(el=>el.onchange=()=>{
   const tx=rows[Number(el.dataset.choice)],id=clean(tx.transaction_id),c=clean(tx.currency).toUpperCase();
   if(!el.checked){draft.delete(id);redraw();return}
   if(!multiMethod()||c!==cur||[...draft.keys()].some(key=>clean(rows.find(r=>clean(r.transaction_id)===key)?.currency).toUpperCase()!==cur))draft.clear();
   const used=[...draft.entries()].reduce((n,[key,v])=>{try{return n+bankUnits(v,cur)}catch{return n}},0);
   const cap=bankUnits(tx.remaining_amount,c),need=Math.max(0,Math.round((method()==='Cash + Bank'?Math.max(0,invoiceTotal()-Number($('splitCashAmount')?.value||0)):invoiceTotal())*scale)-used);
   draft.set(id,fixed(major(c===cur&&need>0?Math.min(cap,need):cap,c),c));redraw();
  });
  list.querySelectorAll('[data-amount]').forEach(el=>el.oninput=()=>{draft.set(clean(rows[Number(el.dataset.amount)].transaction_id),el.value);update()});update();
 }
 overlay.querySelector('[data-close]').onclick=()=>{closeWallet();renderAvailablePayments()};
 overlay.querySelector('[data-apply]').onclick=()=>{
  try{
   if(ctx!==currentContext())throw Error('Invoice context changed. Reopen the selector.');
   if(window.bbInvoiceSaving)throw Error('Invoice save is in progress.');
   const items=check(),latest=sortedRows();
   if(!items.length){$('bbWalletUndo')?.click();closeWallet();renderAvailablePayments();return;}
   for(const x of items){const live=latest.find(r=>clean(r.transaction_id)===x.id);if(!live||bankUnits(x.amount,x.currency)>bankUnits(live.remaining_amount,x.currency))throw Error('Bank balance changed. Reopen the selector.')}
   walletApplying=true;
   resetPreviousBankPayment('wallet-apply');
   // Use the existing registered-payment path for the compatibility reference
   // and single-source FX. Multi-source total never invents a transaction ID.
   applyRegisteredPayment(items[0].tx);
   const actual=$('bbActualBankAmount');
   if(actual){actual.value=items.length>1?fixed(major(items.reduce((n,x)=>n+bankUnits(x.amount,cur),0),cur),cur):items[0].amount;actual.dispatchEvent(new Event('input',{bubbles:true}))}
   if(method()==='Partially Paid in Bank'){
    if(items.length>1||items[0].currency===cur){$('amountPaid').value=actual.value;$('amountPaid').dispatchEvent(new Event('input',{bubbles:true}));}
    else $('bbBankEquivalentApply')?.click();
   }else if(method()==='Cash + Bank')$('bbBankEquivalentApply')?.click();
   appliedWallet={context:ctx,items:items.map(({id,currency,amount})=>({id,currency,amount}))};
   closeWallet();walletApplying=false;renderAvailablePayments();window.calculate?.();
  }catch(e){err.textContent=e.message}finally{walletApplying=false}
 };
 box.appendChild(overlay);redraw();
}
document.addEventListener('bb:registered-bank-cleared',()=>{if(!walletApplying){invalidateWallet('registered-bank-cleared');renderAvailablePayments()}});
document.addEventListener('change',e=>{if(['currency','paymentMethod','invoiceDate'].includes(e.target?.id)&&!walletApplying){if(appliedWallet&&appliedWallet.context!==currentContext())invalidateWallet('wallet-context-changed');closeWallet();renderAvailablePayments();}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&walletDialog?.dataset.dirty==='true'){e.preventDefault();closeWallet();renderAvailablePayments();}});
const bankCachePrefix='bb-bank-bulk-v1:';
function bankIdentity(){
 const token=window.BBInvoiceBankAuthToken?.()||'';
 if(token){try{const claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));return claims.sub||'unknown';}catch(_){}}
 return '';
}
function bulkCacheKey(){const id=bankIdentity();if(!id)throw Error('Please sign in before syncing bank balances');return bankCachePrefix+id;}
function bulkRead(){try{return JSON.parse(localStorage.getItem(bulkCacheKey())||'null');}catch(_){return null;}}
function bulkWrite(snapshot){localStorage.setItem(bulkCacheKey(),JSON.stringify(snapshot));}
function customerCachedRows(id){return (bulkRead()?.rows||[]).filter(x=>clean(x.customer_id)===clean(id)&&Number(x.remaining_amount)>0);}
function loadCachedPayments(id){
 const rows=customerCachedRows(id);
 availablePayments=rows.filter(eligibleForSale);
 renderAvailablePayments();
 return {transactions:rows};
}
function invalidateUsedBankTransaction(customerId,transactionId){
 const saved=bulkRead();if(!saved)return;
 saved.rows=(saved.rows||[]).filter(x=>!(clean(x.customer_id)===clean(customerId)&&clean(x.transaction_id)===clean(transactionId)));
 bulkWrite(saved);
 document.dispatchEvent(new CustomEvent('bb:bank-cache-invalidated',{detail:{customerId}}));
}
let bankRequest=0;
async function syncInvoiceCustomer(full=false){
 const id=clean(window.bbGetSelectedCustomerForBank?.()?.customerId),owner=bankIdentity(),request=++bankRequest;
 const valid=()=>request===bankRequest&&owner===bankIdentity()&&id===clean(window.bbGetSelectedCustomerForBank?.()?.customerId);
 if(!owner||(!full&&!id))return;
 try{
  const [base,selected]=await Promise.all([
   full?window.BBInvoiceBankRpc('bb_invoice_bank_bulk_sync',{}):null,
   id?window.BBInvoiceBankRpc('bb_invoice_selected_customer_bank_v1',{p_customer_id:id}):[]
  ]);
  if(!valid())return;
  if((full&&!Array.isArray(base))||!Array.isArray(selected)||selected.some(r=>clean(r.customer_id)!==id))throw Error('Invalid bank sync response');
  const saved=bulkRead()||{},syncedAt=Date.now();
  const rows=(base||saved.rows||[]).filter(r=>clean(r.customer_id)!==id).concat(selected);
  bulkWrite({rows,syncedAt:full?syncedAt:saved.syncedAt,customerTimes:id?{...(full?{}:saved.customerTimes),[id]:syncedAt}:{}});
  availableCustomerId=id;loadCachedPayments(id);
  document.dispatchEvent(new CustomEvent('bb:bank-cache-updated',{detail:{customerId:id,balances:selected,transactions:availablePayments,syncedAt,count:rows.length}}));
  document.dispatchEvent(new CustomEvent('bb:bank-sync-status',{detail:{customerId:id,loading:false,success:true,count:rows.length}}));
 }catch(error){
  if(valid())document.dispatchEvent(new CustomEvent('bb:bank-sync-status',{detail:{customerId:id,loading:false,error:String(error?.message||error)}}));
 }
}
document.addEventListener('bb:bank-sync-request',()=>syncInvoiceCustomer(true));
function scheduleAvailablePayments(){
 clearTimeout(availableTimer);
 const id=clean(window.bbGetSelectedCustomerForBank?.()?.customerId);
 const changed=availableCustomerId!==id;
 if(changed){
  const hadPreviousCustomer=!!availableCustomerId;
  availableCustomerId=id;availableLoadSeq++;bankRequest++;
  if(hadPreviousCustomer)resetPreviousBankPayment('customer-change');
 }
 if(id)loadCachedPayments(id);else{availablePayments=[];renderAvailablePayments();}
 if(changed){
  // Keep the multi-bank wallet aligned with this same customer's cached
  // transfers, even when the user switches customers without Sync Bank.
  // Never dispatch all-customer cache rows to the wallet.
  document.dispatchEvent(new CustomEvent('bb:bank-cache-updated',{
   detail:{customerId:id,balances:availablePayments.slice(),
    syncedAt:bulkRead()?.syncedAt||null}
  }));
 }
}
// Desktop and mobile can set the selected ID programmatically without a change event.
let observedBankCustomer='';
setInterval(()=>{
 const id=clean(window.bbGetSelectedCustomerForBank?.()?.customerId);
 if(id===observedBankCustomer)return;
 observedBankCustomer=id;
 scheduleAvailablePayments();
 if(id&&navigator.onLine!==false)void syncInvoiceCustomer();
},500);
function inputUI(){
 const anchor=$('transactionIdRow')||$('paymentBankRow');
 if(!anchor||$('bbBankV2Fields'))return;
 const fields=document.createElement('div');fields.id='bbBankV2Fields';
 fields.style.cssText='display:none;grid-column:1/-1;padding:13px;border:1px solid #c6d8ed;border-radius:10px;background:#f4f8fc;margin-top:8px';
 fields.innerHTML='<div id="bbActualBankFields"><div style="font-weight:800;color:#17457a;margin-bottom:10px">Actual bank transfer</div>'+
 '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">'+
 '<label style="font-size:13px;font-weight:700">Bank currency<select id="bbActualBankCurrency" style="width:100%;margin-top:5px;padding:9px;border:1px solid #adc4db;border-radius:8px"><option value="USD">USD</option><option value="KHR">KHR</option></select></label>'+
 '<label style="font-size:13px;font-weight:700">Actual amount<input id="bbActualBankAmount" type="number" inputmode="decimal" min="0" step="any" placeholder="Amount received" style="width:100%;margin-top:5px;padding:9px;border:1px solid #adc4db;border-radius:8px"></label></div></div>'+
 '<div id="bbRegisteredPayments" style="margin-top:11px;padding:10px;border:1px solid #d7e3ef;border-radius:9px;background:#fff"><div style="font-size:12px;color:#6a7d91">Available registered transfers (optional).</div></div>'+
 '<p style="margin:10px 0 0;font-size:12px;color:#5f748c">Choose only registered payments that belong to this sale. Staff must ask Admin to register a different bank transfer before using it; only Admin can type a new Transaction ID. Unused registered balances remain untouched.</p>';
 anchor.insertAdjacentElement('afterend',fields);
 function visibility(){
   const show=['Bank','Partially Paid in Bank','Cash + Bank'].includes(method());
   fields.style.display=show?'':'none';
   if(show)scheduleAvailablePayments();
 }
 $('paymentMethod')?.addEventListener('change',visibility);
 visibility();
 scheduleAvailablePayments();
}
async function installManualIdLock(){
 const tx=$('transactionId');
 if(!tx)return;
 // Fail closed until Supabase confirms this user is an active Admin.
 tx.readOnly=true;
 tx.setAttribute('aria-readonly','true');
 tx.placeholder='Select registered bank payments';
 let info=$('bbManualBankIdPolicy');
 if(!info){
  info=document.createElement('div');info.id='bbManualBankIdPolicy';
  info.style.cssText='font-size:11px;color:#5c7089;margin-top:4px;line-height:1.4';
  ($('transactionIdRow')||tx.parentElement)?.appendChild(info);
 }
 info.textContent='Staff: select registered bank payments. Manual Transaction ID entry is Admin-only.';
 try{
  adminMayTypeManualId=(await window.BBInvoiceBankRpc('bb_is_admin'))===true;
 }catch(err){
  adminMayTypeManualId=false;
  console.warn('Admin ID permission check unavailable; keep manual field locked.',err);
 }
 tx.readOnly=!!window.BBInvoiceAppliedMultiBank?.()||!adminMayTypeManualId;
 tx.setAttribute('aria-readonly',String(tx.readOnly));
 refreshSaleEligibility();
 if(adminMayTypeManualId){
  tx.placeholder='Enter new Transaction ID or select payments';
  info.textContent='Admin: manual Transaction ID allowed. Registered transfers are optional.';
 }
}
function bankAmountFor(payload){
 return payload.paymentMethod==='Cash + Bank'?Number(payload.splitBankAmount):Number(payload.amountPaid);
}
async function validateBank(payload){
 const actual=Number($('bbActualBankAmount')?.value);
 const curr=$('bbActualBankCurrency')?.value||payload.currency;
 const supplied=clean($('bbActualBankAmount')?.value)!=='';
 if(supplied&&(!Number.isFinite(actual)||actual<=0))throw new Error('Enter a valid actual bank amount.');
 if(!adminMayTypeManualId){
  const tx=customerCachedRows(payload.customerId).find(r=>clean(r.transaction_id).toUpperCase()===clean(payload.transactionId).toUpperCase());
  if(tx&&!eligibleForSale(tx))throw new Error('Staff cannot use a bank receipt dated before this invoice sale. Ask Admin.');
 }
 try{
  const good=await window.BBInvoiceBankRpc('bb_bank_validate_invoice_input',{
   p_customer_id:payload.customerId,p_transaction_id:payload.transactionId,
   p_actual_amount:supplied?actual:null,p_actual_currency:curr,p_invoice_currency:payload.currency,
   p_exchange_rate:Number(payload.exchangeRate),p_equivalent_amount:bankAmountFor(payload)
  });
  if(good!==true){
   throw new Error(adminMayTypeManualId?'Bank Transaction ID is unavailable or does not match a registered transfer. Check the customer and remaining balance.':'Staff must select Use on an available Admin-registered transfer. Manual bank Transaction IDs are Admin-only.');
  }
  return true;
 }catch(err){throw err;}
}
function install(){
 // Registered bank balances are optional: no Cash/Credit warning or forced selection.
 // Keep the Invoice Generator's original confirmation flow unchanged.
}
function installBankReuseDuplicateCheck(){
 // The payments table stores one payment per invoice. A previously allocated
 // registered transfer remains a valid reference while its REAL wallet still
 // has funds. Only relax the early *UI* duplicate warning for an explicit
 // customer-matched Use selection. The DB enforces locks, customer, balance,
 // currency, and manual-ID uniqueness during the actual save.
 const original=window.checkPaymentTransactionIdAvailable;
 if(typeof original!=='function'||original.__bbRegisteredBalanceReuse)return;
 const wrapped=async function(transactionId){
  const result=await original.apply(this,arguments);
  const currentCustomer=clean(window.bbGetSelectedCustomerForBank?.()?.customerId);
  const selected=clean(userSelectedRegisteredId);
  const matching=availablePayments.some(tx=>
    clean(tx.transaction_id).toLowerCase()===selected.toLowerCase()&&
    Number(tx.remaining_amount)>0&&
    clean(tx.customer_id)===currentCustomer&&eligibleForSale(tx)
  );
  if(result?.exists===true&&!result?.pending&&
     selected&&selected.toLowerCase()===clean(transactionId).toLowerCase()&&
     currentCustomer&&currentCustomer===availableCustomerId&&matching){
    return {...result,exists:false,registeredBalanceReuse:true};
  }
  return result;
 };
 wrapped.__bbRegisteredBalanceReuse=true;
 window.checkPaymentTransactionIdAvailable=wrapped;
}
async function refreshRemainingRegisteredBalances(){await syncInvoiceCustomer(true);}
function installSave(){
 if(typeof window.postSalesInvoiceBundle!=='function'||window.postSalesInvoiceBundle.__bbBankV2)return;
 const original=window.postSalesInvoiceBundle;
 window.postSalesInvoiceBundle=async function(invoice,payment){
  // The multi-bank endpoint validates every source on the server. Running
  // the legacy single-transaction check here would reject valid multi-source
  // payments; keep it unchanged for all ordinary payments.
  const selected=walletSnapshot();
  const wallet=window.BBInvoiceMultiSourceSelection?.();
  if(selected?.items.length===1){const item=selected.items[0];if(clean(invoice?.transactionId)!==item.id)throw Error('Selected transaction changed. Select again.');if(clean($('bbActualBankCurrency')?.value)!==item.currency||bankUnits($('bbActualBankAmount')?.value,item.currency)!==bankUnits(item.amount,item.currency))throw Error('Selected bank amount changed. Apply the selection again.');if(item.currency===invoiceCur()&&bankUnits(fixed(bankAmountFor(invoice),item.currency),item.currency)!==bankUnits(item.amount,item.currency))throw Error('Invoice bank amount changed. Apply the selection again.');}
  const multiBank=wallet?.settlement_sources?.length>=2;
  if(multiBank&&window.BB_MULTI_BANK_SAVE_ENABLED!==true)
    throw new Error('Multi-bank payment saving has not been enabled.');
  if(!multiBank&&['Bank','Partially Paid in Bank','Cash + Bank'].includes(clean(invoice?.paymentMethod))){
   await validateBank(invoice);
  }
  const usedRegisteredId=userSelectedRegisteredId;
  const usedCustomerId=availableCustomerId;
  const result=await original.apply(this,arguments);
  if(result!==false && multiBank){
   // Multiple sources can each retain a partial balance. Never remove one
   // selected transaction as if it were the only funding source.
   // The database save has already committed; refresh is best-effort.
   void refreshRemainingRegisteredBalances();
  } else if(usedRegisteredId&&result!==false){
   invalidateUsedBankTransaction(usedCustomerId,usedRegisteredId);
   // Preserve the existing single-bank refresh behavior.
   void refreshRemainingRegisteredBalances();
  }
  return result;
 };
 window.postSalesInvoiceBundle.__bbBankV2=true;
}
const customer=$('customerName');
customer?.addEventListener('input',()=>{
 if(lastCustomer!==customer.value){
   lastCustomer=customer.value;
   warned=null;
   scheduleAvailablePayments();
 }
});
customer?.addEventListener('change',scheduleAvailablePayments);
$('invoiceDate')?.addEventListener('change',refreshSaleEligibility);
$('invoiceDate')?.addEventListener('input',refreshSaleEligibility);
$('transactionId')?.addEventListener('input',()=>{
 if(userSelectedRegisteredId&&clean($('transactionId').value)!==userSelectedRegisteredId){
   userSelectedRegisteredId='';
   if($('bbActualBankAmount'))$('bbActualBankAmount').value='';
   document.dispatchEvent(new CustomEvent('bb:registered-bank-cleared',{
    detail:{reason:'transaction-id-edited',customerId:availableCustomerId}
   }));
 }
 document.querySelectorAll('[data-bb-bank-use]').forEach(btn=>{
   const active=!!userSelectedRegisteredId&&btn.dataset.bbBankUse===userSelectedRegisteredId;
   btn.textContent=active?'✓ Selected (Undo)':'Use';
   btn.style.background=active?'#198754':'#174979';
 });
});
const originalClear=window.clearAllAfterSuccessfulSave;
if(typeof originalClear==='function'){
 window.clearAllAfterSuccessfulSave=function(){
  const result=originalClear.apply(this,arguments);
  warned=null;availablePayments=[];availableCustomerId='';
  resetPreviousBankPayment('invoice-save-cleared');
  if($('bbRegisteredPayments'))$('bbRegisteredPayments').innerHTML='<div style="font-size:12px;color:#6a7d91">Choose a customer to see verified bank payments.</div>';
  return result;
 };
}
const originalClearAll=window.clearAll;
if(typeof originalClearAll==='function'){
 window.clearAll=function(){
  const result=originalClearAll.apply(this,arguments);
  warned=null;availablePayments=[];availableCustomerId='';
  resetPreviousBankPayment('invoice-cleared');
  if($('bbRegisteredPayments'))$('bbRegisteredPayments').innerHTML='<div style="font-size:12px;color:#6a7d91">Choose a customer to see verified bank payments.</div>';
  return result;
 };
}
install();installSave();installBankReuseDuplicateCheck();
if(document.readyState!=='loading'){inputUI();installManualIdLock();}
document.addEventListener('DOMContentLoaded',()=>{install();installSave();installBankReuseDuplicateCheck();inputUI();installManualIdLock()},{once:true});
})();

