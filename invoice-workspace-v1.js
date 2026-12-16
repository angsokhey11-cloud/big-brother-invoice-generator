/* BIG BROTHER Invoice Generator — personal history and selected-customer A/R.
   No draft edits, no stock queries from the workspace; existing editors own all writes. */
(function(){
'use strict';
if(window.BBInvoiceWorkspaceV1)return;
const $=id=>document.getElementById(id), clean=v=>String(v??'').trim();
const account=()=>{try{return clean(JSON.parse(localStorage.getItem('BB_SUPABASE_DEV_SESSION_V1')||'null')?.user?.id)}catch(_){return ''}};
const rpc=(fn,args)=>{if(typeof window.BBInvoiceBankRpc!=='function')throw Error('Invoice database is not ready.');return window.BBInvoiceBankRpc(fn,args||{})};
const money=(amount,c)=>{const k=String(c).toUpperCase()==='KHR';return (k?'៛':'$')+Number(amount||0).toLocaleString('en-US',{minimumFractionDigits:k?0:2,maximumFractionDigits:k?0:2})};
const date=v=>{const m=clean(v).match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[3]+'-'+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(m[2])-1]+'-'+m[1]:clean(v)||'-'};
const created=v=>{const d=new Date(v);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Phnom_Penh',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}).format(d):'-'};
const node=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
const button=(txt,fn,cls)=>{const n=node('button',txt,cls||'bbws-button');n.type='button';n.addEventListener('click',fn);return n};
let scanMode=false,pendingCount=null;
let kind='',customer=null,rows=[],hasMore=false,busy=false,childBusy=false,epoch=0,owner='',search='',searchTimer=null,frame=null,dirty=false,returnFocus=null;
function valid(){return !!owner&&owner===account()}
function setStatus(t){$('bbwsStatus').textContent=t||''}
function guard(){if(valid())return true;rows=[];hasMore=false;$('bbwsRows').replaceChildren();setStatus('Account changed. Close and reopen the workspace.');return false}
function chooseCustomer(){const c=window.bbGetSelectedCustomerForBank?.();return c&&clean(c.customerId)?{id:clean(c.customerId),name:clean(c.name),location:clean(c.locationCode)}:null}
function setChildBusy(value){childBusy=!!value;$('bbwsBack').disabled=childBusy;$('bbwsClose').disabled=childBusy;if(childBusy)setStatus('Saving — keep this workspace open.');}
function close(){if(childBusy)return;clearTimeout(searchTimer);epoch++;busy=false;$('bbwsRefresh').disabled=false;rows=[];frame=null;owner='';kind='';customer=null;$('bbwsFrame').replaceChildren();$('bbwsRows').replaceChildren();$('bbwsDialog').close();returnFocus?.focus();returnFocus=null}
function showList(){if(childBusy)return;frame=null;$('bbwsFrame').replaceChildren();$('bbwsFrame').hidden=true;$('bbwsList').hidden=false;$('bbwsBack').hidden=true;$('bbwsRefresh').hidden=false;$('bbwsTitle').textContent=kind==='recent'?'My Recent Invoices':'Customer A/R';if(dirty){dirty=false;void load(true);}else render();}
function openChild(row,mode){
 if(!guard()||childBusy)return;
 const invoiceId=clean(row.invoiceId);if(!invoiceId)return;
 if(mode==='upload'&&!(kind==='recent'&&scanMode&&row.pendingScan===true))return;
 if(mode==='edit'&&!(kind==='recent'&&row.canEdit===true))return;
 if(mode==='pay'&&!(kind==='ar'&&row.canReceive===true&&customer?.id===row.customerId))return;
 const params=new URLSearchParams({workspace:'1'});
 let path;
 if(mode==='upload'){
   path='/big-brother-real-invoice/index.html';params.set('workspaceInvoiceId',invoiceId);
 }else if(mode==='pay'){
   path='/big-brother-ar/index.html';params.set('view','all');params.set('workspaceCustomerId',customer.id);params.set('workspaceInvoiceId',invoiceId);
 }else{
   path='/invoice-history/index.html';params.set('previewInvoiceId',invoiceId);params.set('previewInvoiceNo',clean(row.invoiceNo));params.set('workspaceMode',mode);
   if(kind==='ar')params.set('workspaceCustomerId',customer.id);
 }
 const url=new URL(path,location.origin);url.search=params.toString();url.searchParams.set('v',mode==='upload'?'20261217-personal-scan-upload1':'20261216-workspace2');
 const el=node('iframe');el.title=mode==='upload'?'Upload Invoice':mode==='pay'?'Receive Payment':mode==='edit'?'Edit Invoice':'Invoice Preview';if(mode==='upload')el.allow='camera; clipboard-read';el.src=url.href;el.referrerPolicy='same-origin';
 frame={el,invoiceId,mode,customerId:customer?.id||''};$('bbwsFrame').replaceChildren(el);$('bbwsFrame').hidden=false;$('bbwsList').hidden=true;$('bbwsBack').hidden=false;$('bbwsRefresh').hidden=true;
 $('bbwsTitle').textContent=el.title+' · '+clean(row.invoiceNo);setStatus('');
}
function render(){
 if(!guard())return;
 const body=$('bbwsRows');body.replaceChildren();
 const table=node('table'),head=node('thead'),tr=node('tr');
 for(const label of (kind==='recent'?['Created','Invoice / Customer','Invoice date','Payment','Total','Scan','Actions']:['Invoice','Invoice date','Due date','Status','Outstanding','Actions']))tr.append(node('th',label));
 head.append(tr);table.append(head);const tb=node('tbody');
 for(const row of rows){
   const line=node('tr'),id=node('td');id.append(node('strong',clean(row.invoiceNo)||row.invoiceId));
   if(kind==='recent')id.append(node('small',clean(row.customer)+' · '+clean(row.locationCode),'bbws-sub'));
   if(kind==='recent')line.append(node('td',created(row.createdAt),'bbws-created'));
   line.append(id);
   for(const val of (kind==='recent'?[date(row.invoiceDate),clean(row.paymentMethod),money(row.grandTotal,row.currency)]:[date(row.invoiceDate),date(row.dueDate),clean(row.arStatus),money(row.outstanding,row.currency)]))line.append(node('td',val));
   if(kind==='recent')line.append(node('td',row.pendingScan===true?'Pending':'—'));
   const actions=node('td',null,'bbws-actions');
   if(kind==='recent'&&scanMode){
     if(row.pendingScan===true)actions.append(button('Upload Invoice',()=>openChild(row,'upload'),'bbws-button bbws-primary'));
   }else{
     actions.append(button('View',()=>openChild(row,'view')));
     if(kind==='recent'&&row.canEdit===true)actions.append(button('Edit',()=>openChild(row,'edit'),'bbws-button bbws-primary'));
   }
   if(kind==='ar'&&row.canReceive===true)actions.append(button('Receive Payment',()=>openChild(row,'pay'),'bbws-button bbws-primary'));
   line.append(actions);tb.append(line);
 }
 table.append(tb);body.append(table);
 if(!rows.length&&!busy)body.append(node('p',kind==='recent'?(scanMode?'No pending scans.':'No matching personal invoices.'):'No outstanding invoices in your authorized locations.','bbws-empty'));
 $('bbwsScanTabs').hidden=kind!=='recent';$('bbwsAll').classList.toggle('bbws-primary',!scanMode);$('bbwsPending').classList.toggle('bbws-primary',scanMode);$('bbwsPending').textContent='Pending Scan'+(pendingCount===null?'':' ('+pendingCount+')');
 $('bbwsMore').hidden=kind!=='recent'||!hasMore;$('bbwsMore').disabled=busy;
 $('bbwsCount').textContent=rows.length+(kind==='recent'?' personal invoice':' outstanding invoice')+(rows.length===1?'':'s');
}
async function load(reset=false){
 if(!$('bbwsDialog').open||!guard()||frame)return;
 if(!reset&&(busy||!hasMore))return;
 if(reset){epoch++;rows=[];hasMore=false;$('bbwsScroll').scrollTop=0;}
 const serial=epoch,scope=kind,who=owner,wanted=customer?.id||'',query=search;
 busy=true;$('bbwsRefresh').disabled=true;setStatus('Loading…');render();
 try{
   let data;
   if(scope==='recent'){
     const last=!reset?rows.at(-1):null;
     data=await rpc('bb_invoice_workspace_my_list_v2',{p_query:query,p_before:last?.createdAt||null,p_before_id:last?.invoiceId||'',p_pending:scanMode});
   }else data=await rpc('bb_invoice_workspace_customer_ar_v1',{p_customer_id:wanted});
   if(serial!==epoch||owner!==who||!valid()||kind!==scope||frame||!$('bbwsDialog').open)return;
   if(!data?.success)throw Error('Workspace data was not returned.');
   if(scope==='recent'){
     if(!Array.isArray(data.invoices))throw Error('Personal invoice data was not returned.');
     const seen=new Set(rows.map(r=>r.invoiceId));for(const row of data.invoices)if(!seen.has(row.invoiceId)){seen.add(row.invoiceId);rows.push(row);}
     hasMore=data.hasMore===true;pendingCount=Number(data.pendingCount)||0;
   }else{
     if(data.customerId!==wanted||!Array.isArray(data.receivables)||data.receivables.some(r=>r.customerId!==wanted))throw Error('Customer scope mismatch.');
     rows=data.receivables;hasMore=false;
     $('bbwsCustomer').textContent=clean(data.customer)+' · '+wanted;
     $('bbwsUSD').textContent=money(data.totals?.USD||0,'USD');$('bbwsKHR').textContent=money(data.totals?.KHR||0,'KHR');
   }
   setStatus('');
 }catch(error){if(serial===epoch&&valid()){setStatus(clean(error?.message||error));hasMore=false;}}
 finally{if(serial===epoch&&valid()){busy=false;$('bbwsRefresh').disabled=false;render();}}
}
function open(mode){
 if($('bbwsDialog').open)return;
 owner=account();if(!owner)return alert('Please sign in to BIG BROTHER.');
 customer=mode==='ar'?chooseCustomer():null;if(mode==='ar'&&!customer)return;
 kind=mode;scanMode=false;pendingCount=null;search='';rows=[];hasMore=false;dirty=false;childBusy=false;frame=null;returnFocus=document.activeElement;
 $('bbwsSearch').value='';$('bbwsSearch').hidden=mode!=='recent';$('bbwsTotals').hidden=mode!=='ar';
 $('bbwsCustomer').textContent=customer?customer.name+' · '+customer.id:'';$('bbwsUSD').textContent='$0.00';$('bbwsKHR').textContent='៛0';
 $('bbwsDialog').showModal();showList();void load(true);
}
function boot(){
 if($('bbwsDialog'))return;
 const title=document.querySelector('.bb-invoice-title-row .section-title'),autocomplete=document.querySelector('#customerName')?.closest('.customer-autocomplete');
 if(!title||!autocomplete){setTimeout(boot,100);return;}
 const recent=button('My Recent Invoices',()=>open('recent'),'bbws-entry');recent.id='bbwsRecent';recent.title='My Recent Invoices';title.insertAdjacentElement('afterend',recent);
 const ar=button('Customer A/R',()=>open('ar'),'bbws-entry');ar.id='bbwsCustomerAR';ar.disabled=true;ar.title='Customer A/R';const wrap=node('div',null,'bbws-customer-row');autocomplete.before(wrap);wrap.append(autocomplete,ar);
 const style=node('style');style.textContent=`
 .bbws-entry{font:700 12px Arial,sans-serif!important;min-height:32px!important;padding:5px 10px!important;width:auto!important;border:1px solid #9cb9d9!important;border-radius:7px!important;background:#eaf2fd!important;color:#174579!important;white-space:nowrap;cursor:pointer}
 .bbws-entry:disabled{opacity:.5;cursor:not-allowed}
 .bbws-customer-row{display:flex;align-items:center;gap:6px;min-width:0}.bbws-customer-row .customer-autocomplete{flex:1;min-width:0}.bbws-customer-row .bbws-entry{flex:none}
 .bb-invoice-title-row #bbwsRecent{margin-right:auto}
 #bbwsDialog{box-sizing:border-box;width:min(1100px,calc(100vw - 24px));height:min(780px,calc(100vh - 24px));max-width:none;max-height:none;border:1px solid #cbd9eb;border-radius:12px;padding:0;color:#173b70;background:#fff;box-shadow:0 18px 60px #163a6340}
 #bbwsDialog::backdrop{background:#12294388}#bbwsDialog [hidden]{display:none!important}
 #bbwsDialog .bbws-shell{height:100%;display:flex;flex-direction:column;min-height:0}
 #bbwsDialog .bbws-head{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid #d7e3ef;flex:none}
 #bbwsTitle{margin:0;flex:1;font:800 16px Arial,sans-serif;color:#174579}
 #bbwsStatus{font:12px Arial,sans-serif;color:#46617e;padding:0 14px;min-height:0}
 #bbwsStatus:not(:empty){padding:8px 14px;background:#edf4fc}
 #bbwsList{display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden;padding:12px;gap:10px}
 #bbwsSearch{width:100%;box-sizing:border-box;padding:9px;border:1px solid #cbd9eb;border-radius:7px;font-size:13px}
 #bbwsScroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain}
 #bbwsRows table{width:100%;border-collapse:collapse;font:13px Arial,sans-serif}
 #bbwsRows th{position:sticky;top:0;z-index:1;background:#eff5fb;color:#294a73;text-align:left;white-space:nowrap;padding:9px 8px}
 #bbwsRows td{border-bottom:1px solid #e3ebf4;padding:9px 8px;vertical-align:middle}
 #bbwsRows .bbws-sub{display:block;font-size:11px;color:#627991;margin-top:4px}
 #bbwsRows .bbws-created{white-space:nowrap;font-variant-numeric:tabular-nums}
 #bbwsRows .bbws-actions{white-space:nowrap}.bbws-actions button{margin-right:5px}
 .bbws-button{border:1px solid #b9cde4!important;border-radius:7px!important;background:#f4f8fc!important;color:#164579!important;font:700 12px Arial,sans-serif!important;padding:7px 10px!important;cursor:pointer;width:auto!important;min-height:30px}
 .bbws-primary{background:#225bc0!important;color:white!important;border-color:#225bc0!important}
 .bbws-button:disabled{opacity:.5;cursor:not-allowed}
 #bbwsTotals{display:grid;grid-template-columns:1fr 1fr;gap:8px}
 #bbwsCustomer{grid-column:1/-1;font-weight:800}
 #bbwsTotals .bbws-total{background:#f1f6fc;border-radius:8px;padding:10px;font-size:12px}
 #bbwsTotals strong{display:block;font-size:20px;margin-top:4px;color:#174579}
 #bbwsCount{font-size:12px;color:#637b92}#bbwsMore{align-self:center}
 #bbwsFrame{flex:1;min-height:0;display:flex}#bbwsFrame iframe{border:0;width:100%;height:100%;flex:1;min-height:0}
 .bbws-empty{padding:18px;text-align:center;color:#637b92}
 @media(max-width:950px){.bbws-entry{font-size:11px!important;padding:4px 7px!important}#bbwsRecent{font-size:0!important}#bbwsRecent:after{content:'My Invoices';font-size:11px}}
 @media(max-width:600px){#bbwsDialog{width:calc(100vw - 8px);height:calc(100vh - 8px)}#bbwsRows table{min-width:580px}#bbwsDialog .bbws-head{padding:8px}#bbwsTitle{font-size:14px}}
 @media print{#bbwsDialog,.bbws-entry{display:none!important}}
 `;document.head.append(style);
 const dialog=node('dialog');dialog.id='bbwsDialog';dialog.className='no-print';
 dialog.innerHTML='<div class="bbws-shell"><div class="bbws-head"><button type="button" class="bbws-button" id="bbwsBack" hidden>Back</button><h2 id="bbwsTitle"></h2><button type="button" class="bbws-button" id="bbwsRefresh">Refresh</button><button type="button" class="bbws-button" id="bbwsClose">Close</button></div><div id="bbwsStatus" role="status"></div><div id="bbwsList"><div id="bbwsScanTabs" hidden><button type="button" class="bbws-button" id="bbwsAll">All Invoices</button> <button type="button" class="bbws-button" id="bbwsPending">Pending Scan</button></div><input id="bbwsSearch" type="search" autocomplete="off" placeholder="Search my invoices by invoice number or customer"><div id="bbwsTotals" hidden><div id="bbwsCustomer"></div><div class="bbws-total">USD outstanding<strong id="bbwsUSD"></strong></div><div class="bbws-total">KHR outstanding<strong id="bbwsKHR"></strong></div></div><div id="bbwsCount"></div><div id="bbwsScroll"><div id="bbwsRows"></div></div><button class="bbws-button" id="bbwsMore" type="button" hidden>Load next 30</button></div><div id="bbwsFrame" hidden></div></div>';
 document.body.append(dialog);
 $('bbwsAll').onclick=()=>{if(!scanMode)return;scanMode=false;clearTimeout(searchTimer);void load(true);};$('bbwsPending').onclick=()=>{if(scanMode)return;scanMode=true;clearTimeout(searchTimer);void load(true);};
 $('bbwsClose').onclick=close;$('bbwsBack').onclick=showList;$('bbwsRefresh').onclick=()=>{if(!busy){clearTimeout(searchTimer);void load(true);}};$('bbwsMore').onclick=()=>load(false);
 dialog.addEventListener('cancel',e=>{e.preventDefault();if(!childBusy){if(frame)showList();else close();}});
 $('bbwsSearch').addEventListener('input',()=>{search=clean($('bbwsSearch').value).slice(0,160);clearTimeout(searchTimer);epoch++;busy=false;rows=[];hasMore=false;render();searchTimer=setTimeout(()=>load(true),220);});
 $('bbwsScroll').addEventListener('scroll',()=>{const el=$('bbwsScroll');if(kind==='recent'&&hasMore&&!busy&&el.scrollHeight-el.scrollTop-el.clientHeight<60)void load(false);});
 const syncCustomer=()=>{ar.disabled=!chooseCustomer()};for(const event of ['input','change','click','keyup'])document.addEventListener(event,()=>setTimeout(syncCustomer,0),true);syncCustomer();setInterval(()=>{syncCustomer();if(dialog.open&&!valid()){if(!childBusy)close();else{rows=[];$('bbwsRows').replaceChildren();setStatus('Account changed during save. Do not submit again.');}}},600);window.addEventListener('storage',e=>{if(e.key==='BB_SUPABASE_DEV_SESSION_V1'&&dialog.open&&!valid()&&!childBusy)close();});
 // No focus-triggered or timed database refresh. Use explicit Refresh, tab/search/page actions or a confirmed child edit/payment.
 window.addEventListener('message',event=>{
   if(event.origin!==location.origin||!frame||event.source!==frame.el.contentWindow||!valid())return;
   const msg=event.data;if(!msg||msg.invoiceId!==frame.invoiceId)return;
   if(msg.type==='bb-invoice-workspace-busy'){setChildBusy(msg.busy===true);return;}
   if(frame.mode==='upload'&&['bb-invoice-workspace-uploaded','bb-invoice-workspace-scan-changed','bb-invoice-workspace-scan-cancel'].includes(msg.type)){
     if(msg.type==='bb-invoice-workspace-uploaded'||msg.type==='bb-invoice-workspace-scan-changed'){dirty=true;setChildBusy(false);showList();}
     else if(!childBusy)showList();
     return;
   }
   if(msg.type==='bb-invoice-workspace-updated'&&frame.mode==='edit'){dirty=true;window.BBInvoiceDesktopProductPickerV1?.invalidateStock?.();setStatus('Correction saved. Return to your invoice list.');}
   if(msg.type==='bb-invoice-workspace-paid'&&frame.mode==='pay'&&msg.customerId===frame.customerId){dirty=true;setStatus('Payment saved. Return to Customer A/R to see the updated balance.');}
 });
 window.BBInvoiceWorkspaceV1={openRecent:()=>open('recent'),openCustomerAR:()=>open('ar')};
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
