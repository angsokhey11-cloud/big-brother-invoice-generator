/* BIG BROTHER · Invoice Generator Batch Selling-Date Protection V1 (PC + Mobile) */
(function(){
'use strict';
if(window.BBBatchSellingWindowInvoiceV1)return;window.BBBatchSellingWindowInvoiceV1=true;
const $=id=>document.getElementById(id);
const iso=x=>String(x??'').trim().match(/^\d{4}-\d{2}-\d{2}$/)?.[0]||'';
let admin=false,checked=false,hint=null,lastBatchId='';
// Retain the last staff-approved selling date for each Batch within this generator session.
const lastValidDates=new Map();
function selected(){
 try{return typeof window.getSelectedSimpleBatch==='function'?window.getSelectedSimpleBatch():null}
 catch(_){return null}
}
function currentRange(){
 const batch=selected();
 if(!batch)return null;
 const start=iso(batch.sellingDateFrom),end=iso(batch.sellingDateTo);
 return {batchId:String(batch.batchId||''),from:start,to:end,legacy:!start&&!end};
}
function pretty(d){
 const m=iso(d).match(/^(\d{4})-(\d{2})-(\d{2})$/);
 return m?m[3]+'-'+(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(m[2])-1]||m[2])+'-'+m[1]:String(d||'');
}
function show(message,warning=false){
 if(!hint)return;
 hint.textContent=message;
 hint.style.color=warning?'#b53839':'#1b6b4b';
 hint.style.background=warning?'#fff0f0':'#eaf8ef';
 hint.hidden=!message;
}
function allowed(date,limit){
 return !!(limit?.batchId&&limit.from&&limit.to&&limit.from<=limit.to&&date&&date>=limit.from&&date<=limit.to);
}
function rememberValidDate(){
 const range=currentRange(),date=iso($('invoiceDate')?.value);
 if(allowed(date,range))lastValidDates.set(range.batchId,date);
}
function restoreAfterCompletedInvoice(){
 const original=window.clearAllAfterSuccessfulSave;
 if(typeof original!=='function'||original.__bbBatchDateStickyV2)return;
 const wrapped=function(...args){
  const before=currentRange(),date=iso($('invoiceDate')?.value);
  const validForBatch=allowed(date,before);
  // Remember only dates that fall inside this Batch's configured selling window.
  if(validForBatch)lastValidDates.set(before.batchId,date);
  const result=original.apply(this,args);
  const after=currentRange();
  const input=$('invoiceDate');
  // Original reset calls setTodayDate(), which may replace the last valid Batch date
  // with today's date. Restore it for the NEXT invoice without touching saved invoices.
  if(input&&validForBatch&&after?.batchId===before.batchId&&
     (admin||allowed(date,after))){
   if(input.value!==date)input.value=date;
   if(typeof window.updateInvoiceDate==='function')window.updateInvoiceDate(false);
  }
  // Direct Sale reset changes the native date value without firing change.
  // Keep the visible DD-Mon-YYYY control and credit term synchronized.
  if(input&&!after&&typeof window.updateInvoiceDate==='function')window.updateInvoiceDate(false);
  onBatchChange();
  return result;
 };
 wrapped.__bbBatchDateStickyV2=true;
 window.clearAllAfterSuccessfulSave=wrapped;
}
function onBatchChange(){
 const limit=currentRange();
 const dateInput=$('invoiceDate');
 if(!dateInput)return;
 const id=limit?.batchId||'';
 const changed=id!==lastBatchId;lastBatchId=id;
 dateInput.removeAttribute('min');dateInput.removeAttribute('max');
 if(!limit){show('');return}
 if(limit.legacy){show('Existing Batch · No selling-date window configured.');return}
 if(!limit.from||!limit.to||limit.from>limit.to){
  show('Batch '+id+' has incomplete allowed selling dates; ask Admin.',true);return;
 }
 if(!admin){
  dateInput.min=limit.from;dateInput.max=limit.to;
  const chosen=iso(dateInput.value);
  if(changed){
   const saved=lastValidDates.get(id);
   const nextDate=allowed(saved,limit)?saved:
     (allowed(chosen,limit)?chosen:limit.from);
   if(nextDate!==chosen){
    dateInput.value=nextDate;
    if(typeof window.updateInvoiceDate==='function')window.updateInvoiceDate(false);
   }
  }
 }
 const chosen=iso(dateInput.value),out=!admin&&chosen&&(chosen<limit.from||chosen>limit.to);
 show((admin?'Admin may correct dates. ':'Staff allowed selling dates: ')+
   pretty(limit.from)+(limit.from===limit.to?'':' → '+pretty(limit.to))+
   (out?' · Selected selling date is OUTSIDE the allowed range.':''),!!out);
}
function checkPayload(payload){
 const batchId=String(payload?.batchNumber||payload?.batchId||'').trim();
 if(!batchId||admin)return;
 const batch=selected();
 if(!batch||String(batch.batchId||'')!==batchId)
   throw Error('Refresh the Batch list before saving. The selected Batch dates could not be verified.');
 const from=iso(batch.sellingDateFrom),to=iso(batch.sellingDateTo),date=iso(payload?.invoiceDate);
 if(!from&&!to)return; // Historical batches retain the existing workflow.
 if(!from||!to||from>to)
   throw Error('Selected Batch has incomplete selling-date limits. Ask Admin.');
 if(!date||date<from||date>to){
  const message='Batch '+batchId+' permits selling dates '+pretty(from)+' to '+pretty(to)+
    '. Staff cannot save this invoice dated '+pretty(date)+'.';
  show(message,true);
  throw Error(message);
 }
}
function protectSave(name){
 const original=window[name];
 if(typeof original!=='function'||original.__bbBatchSellingDateV1)return;
 const wrapped=async function(invoice,...args){
  checkPayload(invoice);
  return original.call(this,invoice,...args);
 };
 wrapped.__bbBatchSellingDateV1=true;window[name]=wrapped;
}
function install(){
 const batch=$('batchNumber'),date=$('invoiceDate');
 if(!batch||!date)return;
 if(!$('bbInvoiceBatchSellingDateHint')){
  hint=document.createElement('div');
  hint.id='bbInvoiceBatchSellingDateHint';hint.hidden=true;
  hint.style.cssText='font-size:11px;font-weight:700;line-height:1.55;padding:7px 9px;margin-top:5px;border-radius:7px;';
  const place=batch.closest('.field')||batch.parentElement;
  place?.append(hint);
 }else hint=$('bbInvoiceBatchSellingDateHint');
 batch.addEventListener('change',onBatchChange);
 date.addEventListener('change',()=>{rememberValidDate();onBatchChange()});
 date.addEventListener('input',()=>{
  if(!currentRange()&&typeof window.updateInvoiceDate==='function')window.updateInvoiceDate(false);
  rememberValidDate();onBatchChange();
 });
 // Also synchronize after a manual Clear or switching back to Direct Sale.
 const originalToday=window.setTodayDate;
 if(typeof originalToday==='function'&&!originalToday.__bbDateDisplaySync){
  const wrapped=function(...args){
   const result=originalToday.apply(this,args);
   const display=$('invoiceDateDisplay');
   if(display&&date.value)display.value=pretty(date.value);
   return result;
  };
  wrapped.__bbDateDisplaySync=true;window.setTodayDate=wrapped;
 }
 const oldChange=window.handleSimpleBatchChange;
 if(typeof oldChange==='function'&&!oldChange.__bbBatchDates){
  const patched=function(...args){const out=oldChange.apply(this,args);onBatchChange();return out};
  patched.__bbBatchDates=true;window.handleSimpleBatchChange=patched;
 }
 const oldLoader=window.loadSimpleBatchPicker;
 if(typeof oldLoader==='function'&&!oldLoader.__bbBatchDates){
  const patched=async function(...args){const out=await oldLoader.apply(this,args);onBatchChange();return out};
  patched.__bbBatchDates=true;window.loadSimpleBatchPicker=patched;
 }
 const observer=new MutationObserver(()=>onBatchChange());
 observer.observe(batch,{childList:true,subtree:false});
 protectSave('postSalesInvoiceBundle');
 protectSave('postSalesInvoice');
 restoreAfterCompletedInvoice();
 onBatchChange();
 rememberValidDate();
 if(typeof window.BBInvoiceBankRpc==='function'){
  window.BBInvoiceBankRpc('bb_is_admin').then(value=>{
   admin=value===true;checked=true;onBatchChange();
  }).catch(()=>{admin=false;checked=true;onBatchChange()});
 }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});
else install();
})();

/* Invoice selected-line ordering. Reuse the Prefill grip, but move the actual
   line nodes (not copies) so repeated products, notes, units and input state survive. */
(function(){
'use strict';
function install(){
 const list=document.getElementById('productList');
 if(!list||list.dataset.bbInvoiceRowOrder)return;
 list.dataset.bbInvoiceRowOrder='1';
 const css=document.createElement('style');
 css.textContent=`
 #productList .bb-invoice-order-grip{flex:0 0 auto;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;width:26px;min-width:26px;min-height:42px;margin:0;padding:3px 1px;border:1px solid #c7d5e3;border-radius:6px;background:#f3f7fb;color:#536b85;font:600 11px/1.1 system-ui,sans-serif;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;box-shadow:none}
 #productList .bb-invoice-order-grip:hover,#productList .bb-invoice-order-grip:focus-visible{background:#e2edfc;color:#184f97;outline:2px solid #74a3e5;outline-offset:1px}
 #productList .bb-invoice-order-grip .bb-invoice-grip-icon{font-size:17px;font-weight:400;line-height:1}
 #productList .bb-invoice-row-number{font-variant-numeric:tabular-nums}
 #productList .product.bb-invoice-row-moving{background:#eaf2ff!important;outline:2px solid #7da9e8;outline-offset:-2px}
 #productList .product.bb-invoice-row-moving .bb-invoice-order-grip{cursor:grabbing;background:#dbeafe}
 @media(max-width:600px){#productList .bb-invoice-order-grip{width:24px;min-width:24px;min-height:44px}#productList .product-name-wrap .product-name{white-space:normal;overflow-wrap:anywhere}}
 @media print{#productList .bb-invoice-order-grip{display:none!important}}
 `;
 document.head.append(css);
 const rows=()=>Array.from(list.children).filter(el=>el.classList.contains('product'));
 function refresh(){
  rows().forEach((row,i)=>{
   const cell=row.querySelector('.product-name-cell');
   if(!cell)return;
   let grip=cell.querySelector('.bb-invoice-order-grip');
   if(!grip){
    grip=document.createElement('button');grip.type='button';grip.className='bb-invoice-order-grip no-print';
    grip.innerHTML='<span class="bb-invoice-grip-icon" aria-hidden="true">⠿</span><span class="bb-invoice-row-number" aria-hidden="true"></span>';
    grip.title='Drag to reorder (or use Up/Down arrows)';
    cell.prepend(grip);
   }
   const label='Move row '+(i+1)+': '+(row.dataset.product||'Product');
   grip.setAttribute('aria-label',label);
   grip.querySelector('.bb-invoice-row-number').textContent=String(i+1);
  });
 }
 function sync(){
  refresh();
  // The final invoice and payload already use list DOM order; keep its metadata
  // array aligned too, using unique line IDs rather than product codes.
  if(typeof selectedProducts!=='undefined'&&Array.isArray(selectedProducts)){
   const byId=new Map(selectedProducts.map(item=>[String(item.id),item]));
   const ordered=rows().map(row=>byId.get(row.dataset.lineId)).filter(Boolean);
   if(ordered.length===selectedProducts.length&&new Set(ordered).size===ordered.length){
    selectedProducts.splice(0,selectedProducts.length,...ordered);
   }
  }
 }
 let drag=null,frame=0;
 function scrollTick(){
  if(!drag)return;
  const edge=72;
  const delta=drag.y<edge?-12:drag.y>window.innerHeight-edge?12:0;
  if(delta)window.scrollBy(0,delta);
  place();
  frame=requestAnimationFrame(scrollTick);
 }
 function place(){
  if(!drag||!drag.row.isConnected)return;
  const others=rows().filter(row=>row!==drag.row);
  const before=others.find(row=>drag.y<row.getBoundingClientRect().top+row.getBoundingClientRect().height/2)||null;
  if(drag.row.nextElementSibling!==before){
   list.insertBefore(drag.row,before);
   refresh();
  }
 }
 function finish(cancel=false){
  if(!drag)return;
  const d=drag;drag=null;cancelAnimationFrame(frame);
  d.row.classList.remove('bb-invoice-row-moving');
  try{if(list.hasPointerCapture(d.id))list.releasePointerCapture(d.id)}catch(_){}
  if(cancel&&d.row.parentElement===list){
   const before=d.originalNext?.parentElement===list?d.originalNext:null;
   list.insertBefore(d.row,before);
  }
  sync();
 }
 list.addEventListener('pointerdown',event=>{
  const grip=event.target.closest('.bb-invoice-order-grip');
  if(!grip||drag||!event.isPrimary||(event.pointerType==='mouse'&&event.button!==0))return;
  event.preventDefault();
  if(list.contains(document.activeElement)&&document.activeElement.matches('input,textarea'))document.activeElement.blur();
  const row=grip.closest('.product');if(!row||row.parentElement!==list)return;
  drag={id:event.pointerId,row,y:event.clientY,originalNext:row.nextElementSibling};
  row.classList.add('bb-invoice-row-moving');
  // Capture on the stable list, not the moving button: DOM relocation may
  // release capture from a moving node in the Android WebView.
  try{list.setPointerCapture(event.pointerId)}catch(_){}
  frame=requestAnimationFrame(scrollTick);
 });
 list.addEventListener('pointermove',event=>{if(drag&&event.pointerId===drag.id){drag.y=event.clientY;place()}});
 list.addEventListener('pointerup',event=>{if(drag&&event.pointerId===drag.id)finish()});
 list.addEventListener('pointercancel',event=>{if(drag&&event.pointerId===drag.id)finish(true)});
 list.addEventListener('lostpointercapture',event=>{if(drag&&event.pointerId===drag.id)finish(true)});
 list.addEventListener('keydown',event=>{
  const grip=event.target.closest('.bb-invoice-order-grip');
  if(!grip||!['ArrowUp','ArrowDown'].includes(event.key)||drag)return;
  event.preventDefault();event.stopPropagation();
  const row=grip.closest('.product'),all=rows(),i=all.indexOf(row);
  const next=i+(event.key==='ArrowUp'?-1:1);
  if(i<0||next<0||next>=all.length)return;
  list.insertBefore(row,next<i?all[next]:all[next].nextElementSibling);
  sync();grip.focus({preventScroll:true});row.scrollIntoView({block:'nearest'});
 });
 new MutationObserver(()=>{if(drag&&!drag.row.isConnected)finish(true);refresh()}).observe(list,{childList:true});
 refresh();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
})();
