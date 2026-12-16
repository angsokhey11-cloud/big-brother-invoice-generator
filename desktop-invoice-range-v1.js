/* BIG BROTHER — Desktop Invoice Range Detector V1
   Desktop only. Injected by desktop index.html, never mobile.
   Start | End | Skip | Invoice Range
*/
(function(){
'use strict';

const BUILD='20261217-batch-reset2';
const STORAGE_KEY='BB_DESKTOP_INVOICE_RANGE_V1';
const $=id=>document.getElementById(id);
const batch=()=>String($('batchNumber')?.value||'').trim();
const account=()=>{try{return String(JSON.parse(localStorage.getItem('BB_SUPABASE_DEV_SESSION_V1')||'null')?.user?.id||'')}catch(_){return ''}};
const scope=()=>account()&&batch()?STORAGE_KEY+'_'+account()+'_'+batch():null;
let activeScope=null,used=new Set(),serial=0,ready=false,timer=0;
function pendingSave(){return window.bbInvoiceSaving===true||window.bbInvoiceHasPendingSave?.()===true}
function hasDraftRange(){return ['bbInvoiceRangeStart','bbInvoiceRangeEnd','bbInvoiceRangeSkip'].some(id=>String($(id)?.value||'').trim())}
function fields(v){for(const [id,key] of [['bbInvoiceRangeStart','start'],['bbInvoiceRangeEnd','end'],['bbInvoiceRangeSkip','skip']])if($(id))$(id).value=v[key]||''}
function numberValue(n){return 'INV-'+String(n).padStart(cleanDigits($('bbInvoiceRangeStart')?.value).length,'0')}
function setRangeNumber(n){const input=$('invoiceNumber');if(!input)return;input.dataset.bbInvoiceRangeComplete=n==null?'1':'';input.value=n==null?'Range Complete':numberValue(n);input.title=n==null?'Invoice range completed. Set a new paper invoice range.':'';}
function invalidate(){serial++;ready=false;used=new Set();clearTimeout(timer)}
function firstAvailable(b,from=b.start){const skips=skippedSet(b);for(let n=from;n<=b.end;n++)if(!skips.has(n)&&!used.has(n))return n;return null}
async function resolveRange(){
 if(pendingSave())return;
 const b=bounds(),key=scope(),input=$('invoiceNumber'),token=++serial;
 ready=false;
 if(!key||!b||skipDetails(b).invalid.length||b.end-b.start>100000){if(input&&key&&hasDraftRange())input.value='Unavailable';return;}
 if(!input)return;
 input.dataset.bbInvoiceRangeComplete='';input.value='Loading...';
 try{
  const data=await window.BBInvoiceBankRpc('bb_invoice_range_used_v2',{p_batch_id:batch(),p_start:b.start,p_end:b.end});
  if(token!==serial||key!==scope())return;
  if(!data?.success||!Array.isArray(data.used))throw Error('Range verification unavailable');
  used=new Set(data.used.map(Number));ready=true;setRangeNumber(firstAvailable(b));
 }catch(error){if(token===serial&&key===scope()){input.value='Unavailable';$('bbInvoiceRangeResult').title=String(error?.message||error);}}
}
function scheduleRange(){if(pendingSave()){fields(read());updateSummary();return;}invalidate();updateSummary();if(scope()&&hasDraftRange()){const input=$('invoiceNumber');if(input){input.dataset.bbInvoiceRangeComplete='';input.value='Loading...';}timer=setTimeout(resolveRange,220)}}
function syncBatch(){
 const key=scope();for(const id of ['bbInvoiceRangeStart','bbInvoiceRangeEnd','bbInvoiceRangeSkip','bbInvoiceRangeReset'])if($(id))$(id).disabled=!key;
 if(key===activeScope)return;
 invalidate();activeScope=key;fields(key?read():{});const input=$('invoiceNumber');if(input)input.dataset.bbInvoiceRangeComplete='';updateSummary();
 if(key&&bounds()&&!pendingSave()){if(input)input.value='Loading...';timer=setTimeout(resolveRange,220);}
}
async function resetRange(){
 if(pendingSave()){alert('Complete or verify the pending invoice before resetting its range.');return;}
 invalidate();fields({});const key=scope();if(key)try{localStorage.removeItem(key)}catch(_){}
 const input=$('invoiceNumber');if(input){input.dataset.bbInvoiceRangeComplete='';input.title='';}
 window.bbClearManualInvoiceSequence?.();updateSummary();
 if(batch()&&account()){
  const token=serial,id=batch();if(input)input.value='Loading...';
  try{const d=await window.BBInvoiceBankRpc('bb_sales_batch_next_invoice_no',{p_batch_id:id});if(token===serial&&id===batch()&&input)input.value=d?.success&&d.invoiceNo?d.invoiceNo:'Unavailable';}
  catch(_){if(token===serial&&input)input.value='Unavailable';}
 }
 $('bbInvoiceRangeStart')?.focus();
}

function cleanDigits(v){return String(v??'').replace(/\D/g,'')}

function read(){
  try{
    const v=JSON.parse(localStorage.getItem(scope()||STORAGE_KEY)||'null');
    return v&&typeof v==='object'?migrateSaved(v):{start:'',end:'',skip:'',skipMode:'exact'};
  }catch(_){return {start:'',end:'',skip:''}}
}
function save(){
  try{
    localStorage.setItem(scope()||STORAGE_KEY,JSON.stringify({
      start:$('bbInvoiceRangeStart')?.value||'',
      end:$('bbInvoiceRangeEnd')?.value||'',
      skip:$('bbInvoiceRangeSkip')?.value||'',
      skipMode:'exact'
    }));
  }catch(_){}
}

function bounds(){
  const start=Number(cleanDigits($('bbInvoiceRangeStart')?.value));
  const end=Number(cleanDigits($('bbInvoiceRangeEnd')?.value));
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<=0||end<start)return null;
  return {start,end};
}

function tokens(raw){
  return String(raw??'').split(/[\s,;]+/).map(v=>v.trim()).filter(Boolean);
}

function resolveSkipToken(raw,b){
  const text=String(raw??'').trim();
  if(!/^\d+$/.test(text))return null;
  const n=Number(text);
  return Number.isSafeInteger(n)&&n>=b.start&&n<=b.end?n:null;
}

// V1 stored both full invoice numbers and 1-based positions under the
// same key. Convert once using the OLD saved bounds, never a newly typed
// range. Exact numbers take precedence, as they did in the original V1.
function migrateSaved(v){
  if(v.skipMode==='exact')return v;
  const start=Number(cleanDigits(v.start)),end=Number(cleanDigits(v.end));
  const valid=Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>0&&end>=start;
  const skip=tokens(v.skip).map(token=>{
    if(!valid||!/^\d+$/.test(token))return token;
    const n=Number(token);
    if(!Number.isSafeInteger(n)||n<=0)return token;
    if(n>=start&&n<=end)return String(n);
    if(n<=end-start+1)return String(start+n-1);
    return token;
  });
  return {...v,skip:[...new Set(skip)].join(', '),skipMode:'exact'};
}

function skipDetails(b){
  const set=new Set(),invalid=[];
  for(const token of tokens($('bbInvoiceRangeSkip')?.value)){
    const n=resolveSkipToken(token,b);
    if(n==null)invalid.push(token);
    else set.add(n);
  }
  return {set,invalid};
}

function skippedSet(b){return skipDetails(b).set;}

function updateSummary(){
  const out=$('bbInvoiceRangeResult');
  if(!out)return;
  const b=bounds();
  const skipInput=$('bbInvoiceRangeSkip');
  if(!b){
    skipInput?.removeAttribute('aria-invalid');
    if(skipInput)skipInput.title='Enter actual invoice numbers separated by commas.';
    out.value=scope()?(hasDraftRange()?'Enter a valid range':'Set range'):'Select batch';
    out.title='Enter Start Invoice and End Invoice';
    if(scope())save();

    const invoiceInput=$('invoiceNumber');
    if(!batch() && invoiceInput && String(invoiceInput.value||'').trim()==='Range Complete'){
      invoiceInput.dataset.bbInvoiceRangeComplete='';
      invoiceInput.title='';
      try{
        if(typeof window.bbClearManualInvoiceSequence==='function'){
          window.bbClearManualInvoiceSequence();
        }
      }catch(_){}
      try{
        if(typeof window.loadNextInvoiceNumber==='function'){
          window.loadNextInvoiceNumber();
        }
      }catch(_){}
    }
    return;
  }
  const {set:skips,invalid}=skipDetails(b);
  if(skipInput){
    if(invalid.length)skipInput.setAttribute('aria-invalid','true');
    else skipInput.removeAttribute('aria-invalid');
    skipInput.title=invalid.length?'Invalid or outside range: '+invalid.join(', ')+' · Enter actual invoice numbers '+b.start+'–'+b.end:'Enter actual invoice numbers separated by commas.';
  }
  const total=b.end-b.start+1;
  const usable=Math.max(0,total-skips.size);
  out.value=total+' total · '+skips.size+' skip · '+usable+' usable'+(invalid.length?' · '+invalid.length+' invalid':'');
  out.title=b.start+'–'+b.end+' · '+usable+' usable invoice'+(usable===1?'':'s')+(invalid.length?' · Invalid: '+invalid.join(', '):'');
  if(scope())save();
}

function numericPart(invoiceNo){
  const text=String(invoiceNo||'').trim();
  const m=text.match(/^(.*?)(\d+)$/);
  if(!m)return null;
  return {prefix:m[1],digits:m[2],number:Number(m[2])};
}

function nextAllowed(invoiceNo){
  const p=numericPart(invoiceNo);
  const b=bounds();
  if(!p||!b)return null;

  const skips=skippedSet(b);
  let n=p.number+1;

  // Only take over numbering when current invoice belongs to this paper range.
  if(p.number<b.start||p.number>b.end)return null;

  while(n<=b.end&&(skips.has(n)||used.has(n)))n++;
  if(n>b.end)return {done:true};

  return {
    done:false,
    value:p.prefix+String(n).padStart(p.digits.length,'0')
  };
}

function warnCurrent(){
  const input=$('invoiceNumber');
  const b=bounds();
  if(!input||!b)return;
  const p=numericPart(input.value);
  if(!p)return;

  const skips=skippedSet(b);
  input.classList.toggle('bb-invoice-number-skipped',skips.has(p.number));
  input.title=skips.has(p.number)
    ? 'This invoice number is marked as skipped in the active invoice range.'
    : '';
}

function installIncrementGuard(){
  const original=window.incrementInvoiceNumber;
  if(typeof original!=='function'||original.__bbInvoiceRangeWrapped)return;

  const wrapped=function bbInvoiceRangeIncrement(invoiceNo){
    const next=scope()&&bounds()?(!ready?{done:true}:nextAllowed(invoiceNo)):null;
    if(next?.done){
      const input=$('invoiceNumber');
      if(input)input.dataset.bbInvoiceRangeComplete='1';
      try{
        if(typeof window.bbClearManualInvoiceSequence==='function'){
          window.bbClearManualInvoiceSequence();
        }
      }catch(_){}
      return '';
    }
    if(next?.value)return next.value;
    return original.apply(this,arguments);
  };
  wrapped.__bbInvoiceRangeWrapped=true;
  window.incrementInvoiceNumber=wrapped;
}

function installSetGuard(){
  const original=window.setInvoiceNumber;
  if(typeof original!=='function'||original.__bbInvoiceRangeWrapped)return;

  const wrapped=function bbInvoiceRangeSet(number){
    let nextNumber=number;
    const b=bounds();
    const p=numericPart(number);
    if(scope()&&b&&ready&&p&&p.number>=b.start&&p.number<=b.end&&(skippedSet(b).has(p.number)||used.has(p.number))){
      let n=p.number;
      const skips=skippedSet(b);
      while(n<=b.end&&(skips.has(n)||used.has(n)))n++;
      if(n<=b.end)nextNumber=p.prefix+String(n).padStart(p.digits.length,'0');
      else nextNumber='Range Complete';
    }
    const result=original.call(this,nextNumber);
    setTimeout(warnCurrent,0);
    return result;
  };
  wrapped.__bbInvoiceRangeWrapped=true;
  window.setInvoiceNumber=wrapped;
}

function installLoadNextGuard(){
  const original=window.loadNextInvoiceNumber;
  if(typeof original!=='function'||original.__bbInvoiceRangeWrapped)return;

  const wrapped=function bbInvoiceRangeLoadNext(){
    const input=$('invoiceNumber');
    const b=bounds();
    const p=numericPart(input?.value||'');
    if(scope()&&b){if(ready){if(input?.dataset.bbInvoiceRangeComplete==='1')setRangeNumber(null);return;}return resolveRange();}

    return original.apply(this,arguments);
  };
  wrapped.__bbInvoiceRangeWrapped=true;
  window.loadNextInvoiceNumber=wrapped;
}

function installCompleteRangeGuard(){
  const original=window.completeInvoice;
  if(typeof original!=='function'||original.__bbInvoiceRangeCompleteGuard)return;

  const wrapped=async function bbInvoiceRangeCompleteGuard(event){
    const input=$('invoiceNumber');
    const value=String(input?.value||'').trim();

    if(pendingSave())return original.apply(this,arguments);
    const b=bounds(),p=numericPart(value);
    if(scope()&&hasDraftRange()&&(!b||!ready||skipDetails(b).invalid.length||!p||p.number<b.start||p.number>b.end||skippedSet(b).has(p.number)||used.has(p.number))){
      event?.preventDefault?.();event?.stopPropagation?.();alert('Please wait for range verification and use an available invoice number.');return;
    }
    if(value==='Range Complete'||input?.dataset.bbInvoiceRangeComplete==='1'){
      if(event){
        event.preventDefault?.();
        event.stopPropagation?.();
      }

      alert('Invoice range is complete. Please set a new invoice range or clear the range before saving another invoice.');

      const start=$('bbInvoiceRangeStart');
      if(start){
        try{start.scrollIntoView({behavior:'smooth',block:'center',inline:'nearest'})}catch(_){}
        try{start.focus({preventScroll:true})}catch(_){start.focus()}
        try{start.select()}catch(_){}
      }
      return;
    }

    return original.apply(this,arguments);
  };

  wrapped.__bbInvoiceRangeCompleteGuard=true;
  window.completeInvoice=wrapped;
}

function installUi(){
  const header=document.querySelector('.header-main');
  const title=header?.querySelector('h1');
  const currency=header?.querySelector('.header-currency');
  if(!header||!title||!currency||$('bbInvoiceRangeDetector'))return !!$('bbInvoiceRangeDetector');

  const saved=scope()?read():{start:'',end:'',skip:''};
  const box=document.createElement('div');
  box.id='bbInvoiceRangeDetector';
  box.className='no-print';
  box.innerHTML=
    '<div class="bb-range-field"><label for="bbInvoiceRangeStart">Start</label><input id="bbInvoiceRangeStart" inputmode="numeric" placeholder="4001" value="'+escapeHtml(saved.start)+'"></div>'+
    '<div class="bb-range-field"><label for="bbInvoiceRangeEnd">End</label><input id="bbInvoiceRangeEnd" inputmode="numeric" placeholder="4050" value="'+escapeHtml(saved.end)+'"></div>'+
    '<div class="bb-range-field bb-range-skip"><label for="bbInvoiceRangeSkip">Skip Invoice No.</label><input id="bbInvoiceRangeSkip" inputmode="text" placeholder="4005, 4010, 4015" value="'+escapeHtml(saved.skip)+'"></div>'+
    '<div class="bb-range-field bb-range-result"><label for="bbInvoiceRangeResult">Invoice Range</label><input id="bbInvoiceRangeResult" readonly value="Set range"></div><button type="button" id="bbInvoiceRangeReset">↻ Reset Range</button>';

  header.insertBefore(box,currency);

  ['bbInvoiceRangeStart','bbInvoiceRangeEnd','bbInvoiceRangeSkip'].forEach(id=>{
    $(id)?.addEventListener('input',()=>{
      scheduleRange();
      warnCurrent();
    });
    $(id)?.addEventListener('change',()=>{
      scheduleRange();
      warnCurrent();
    });
  });

  $('bbInvoiceRangeReset').addEventListener('click',resetRange);
  $('batchNumber')?.addEventListener('change',syncBatch);
  activeScope=null;syncBatch();
  $('invoiceNumber')?.addEventListener('input',warnCurrent);
  updateSummary();
  warnCurrent();
  return true;
}

function escapeHtml(v){
  return String(v??'').replace(/[&<>"']/g,ch=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'
  }[ch]));
}

function installStyle(){
  if($('bbInvoiceRangeDetectorStyle'))return;
  const style=document.createElement('style');
  style.id='bbInvoiceRangeDetectorStyle';
  style.textContent=`
    #bbInvoiceRangeReset{border:1px solid #c5d3e2;border-radius:8px;background:#fff;color:#174a91;font-size:11px;font-weight:700;min-height:34px;padding:4px 8px;white-space:nowrap}
    #bbInvoiceRangeDetector{display:flex;flex-wrap:wrap;gap:7px;align-items:end}
    #bbInvoiceRangeDetector .bb-range-field{flex:1 1 88px;min-width:0}
    #bbInvoiceRangeDetector .bb-range-result{flex:1 1 150px}
    @media (min-width:901px){
      .header-main{
        display:grid!important;
        grid-template-columns:minmax(0,auto) minmax(0,1fr) auto!important;
        gap:14px!important;
        align-items:end!important;
      }
      .header-main h1{min-width:190px!important;align-self:center!important}
      #bbInvoiceRangeDetector{
        display:flex;
        flex-wrap:wrap;
        gap:7px;
        align-items:end;
        min-width:0;
      }
      #bbInvoiceRangeDetector .bb-range-field{min-width:0}
      #bbInvoiceRangeDetector label{
        margin:0 0 3px!important;
        color:#31516f!important;
        font-size:10px!important;
        font-weight:800!important;
        line-height:1!important;
        white-space:nowrap;
      }
      #bbInvoiceRangeDetector input{
        width:100%!important;
        min-width:0!important;
        height:34px!important;
        min-height:34px!important;
        padding:5px 8px!important;
        border:1px solid #c5d3e2!important;
        border-radius:8px!important;
        font-size:11.5px!important;
        font-weight:700!important;
        box-shadow:none!important;
      }
      #bbInvoiceRangeSkip[aria-invalid="true"]{
        border-color:#b45309!important;
        background:#fff8eb!important;
      }
      #bbInvoiceRangeResult{
        background:#f4f8fd!important;
        color:#174a91!important;
        cursor:default!important;
      }
      #invoiceNumber.bb-invoice-number-skipped{
        border-color:#d97706!important;
        box-shadow:0 0 0 2px rgba(217,119,6,.12)!important;
        background:#fff8eb!important;
      }
    }
  `;
  document.head.appendChild(style);
}

function boot(){
  installStyle();
  installIncrementGuard();
  installSetGuard();
  installLoadNextGuard();
  installCompleteRangeGuard();
  if(!installUi()){
    setTimeout(boot,100);
    return;
  }

  let tries=0;
  const timer=setInterval(()=>{
    tries++;
    installIncrementGuard();
    installSetGuard();
    installLoadNextGuard();
    installCompleteRangeGuard();
    syncBatch();warnCurrent();
    if(tries>=40)clearInterval(timer);
  },250);

  window.BB_INVOICE_RANGE_DETECTOR_BUILD=BUILD;
  window.BBInvoiceRangeDetectorV1={
    update:updateSummary,nextAllowed,hasActiveRange:()=>!!scope()&&!!bounds(),
    async verifyNewSave(payload){
      if(!scope()||!hasDraftRange())return;
      const b=bounds(),p=numericPart(payload.invoiceNo),id=batch(),key=scope(),token=serial;
      if(!b||!ready||!p||String(payload.batchNumber||'')!==id||p.number<b.start||p.number>b.end||skipDetails(b).invalid.length||skippedSet(b).has(p.number))throw Error('Verify the active invoice range before saving.');
      const data=await window.BBInvoiceBankRpc('bb_invoice_range_used_v2',{p_batch_id:id,p_start:b.start,p_end:b.end});
      if(token!==serial||key!==scope())throw Error('Batch or range changed before saving. Review the invoice.');
      if(!data?.success||!Array.isArray(data.used))throw Error('Range verification unavailable.');
      used=new Set(data.used.map(Number));
      if(used.has(p.number))throw Error('Invoice number is already used in this batch. Re-enter or refresh the range before saving.');
    }
  };
  window.addEventListener('storage',syncBatch);
}

if(document.readyState==='loading'){
  document.addEventListener('DOMContentLoaded',boot,{once:true});
}else{
  boot();
}
})();