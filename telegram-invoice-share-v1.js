/* BIG BROTHER — Mobile Customer Telegram Invoice Share V1
   Mobile Invoice Generator only.
   The saved Supabase invoice is authoritative for eligibility/payment status.
   Telegram remains notification-only. */
(function(){
  'use strict';

  const SUPABASE_URL='https://sjfhlaclgmkwwofzstok.supabase.co';
  const SUPABASE_KEY='sb_publishable_w762jR65CWwlO30fKQsYOw_6L9grx8S';
  const SESSION_KEY='BB_SUPABASE_DEV_SESSION_V1';
  const SEND_URL=SUPABASE_URL+'/functions/v1/bb-telegram-invoice-send';

  const ARCHIVE_URL=SUPABASE_URL+'/functions/v1/bb-invoice-png-archive';
  let session=null;

  function clean(value){
    return String(value==null?'':value).trim();
  }

  function esc(value){
    return clean(value).replace(/[&<>"']/g,c=>({
      '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'
    }[c]));
  }

  function readSession(){
    try{return JSON.parse(localStorage.getItem(SESSION_KEY)||'null')}catch(_){return null}
  }

  function saveSession(value){
    session=value||null;
    try{
      if(!value){localStorage.removeItem(SESSION_KEY);return}
      if(!value.expires_at&&value.expires_in){
        value.expires_at=Math.floor(Date.now()/1000)+Number(value.expires_in);
      }
      localStorage.setItem(SESSION_KEY,JSON.stringify(value));
    }catch(_){}
  }

  async function parse(response){
    const text=await response.text();
    let data={};
    try{data=text?JSON.parse(text):{}}catch(_){data={message:text}}
    if(!response.ok||data.success===false){
      const error=new Error(data.message||data.error||('Request failed ('+response.status+')'));
      error.status=response.status;
      error.data=data;
      throw error;
    }
    return data;
  }

  async function refreshSession(){
    const current=readSession();
    if(!current?.refresh_token)throw new Error('Please sign in to BIG BROTHER.');
    const response=await fetch(SUPABASE_URL+'/auth/v1/token?grant_type=refresh_token',{
      method:'POST',
      headers:{apikey:SUPABASE_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({refresh_token:current.refresh_token}),
      cache:'no-store'
    });
    const next=await parse(response);
    saveSession(next);
    return next;
  }

  async function ensureSession(){
    session=readSession();
    if(!session?.access_token)throw new Error('Please sign in to BIG BROTHER.');
    const now=Math.floor(Date.now()/1000);
    if(session.expires_at&&Number(session.expires_at)<now+45){
      await refreshSession();
    }
    return session;
  }

  async function requestJson(payload,retry=true){
    await ensureSession();
    const doRequest=()=>fetch(SEND_URL,{
      method:'POST',
      headers:{
        apikey:SUPABASE_KEY,
        Authorization:'Bearer '+session.access_token,
        'Content-Type':'application/json'
      },
      body:JSON.stringify(payload||{}),
      cache:'no-store'
    });
    let response=await doRequest();
    if(response.status===401&&retry){
      await refreshSession();
      response=await doRequest();
    }
    return parse(response);
  }

  async function sendImage(invoiceId,blob,retry=true){
    await ensureSession();
    const form=new FormData();
    form.append('invoice_id',invoiceId);
    form.append('image',blob,'big-brother-invoice.png');

    const doRequest=()=>fetch(SEND_URL,{
      method:'POST',
      headers:{
        apikey:SUPABASE_KEY,
        Authorization:'Bearer '+session.access_token
      },
      body:form,
      cache:'no-store'
    });

    let response=await doRequest();
    if(response.status===401&&retry){
      await refreshSession();
      return sendImage(invoiceId,blob,false);
    }
    return parse(response);
  }

  function money(value,currency){
    const n=Number(value)||0;
    const cur=clean(currency).toUpperCase()||'USD';
    if(cur==='KHR')return 'KHR '+Math.round(n).toLocaleString('en-US');
    return '$'+n.toLocaleString('en-US',{
      minimumFractionDigits:2,
      maximumFractionDigits:2
    });
  }

  function statusMeta(status){
    const key=clean(status).toUpperCase();
    if(key==='PAID')return {icon:'✅',label:'PAID',cls:'paid'};
    if(key==='PARTIAL')return {icon:'🟡',label:'PARTIAL PAYMENT',cls:'partial'};
    return {icon:'🟠',label:'CREDIT',cls:'credit'};
  }

  function closeModal(){
    document.getElementById('bbTelegramInvoiceModal')?.remove();
  }

  function askToSend(data){
    closeModal();

    return new Promise(resolve=>{
      const invoice=data?.invoice||{};
      const customer=data?.customer||{};
      const destination=data?.destination||{};
      const status=statusMeta(invoice.payment_status);

      const modal=document.createElement('div');
      modal.id='bbTelegramInvoiceModal';
      modal.className='bb-tg-invoice-backdrop';
      modal.innerHTML=`
        <div class="bb-tg-invoice-card" role="dialog" aria-modal="true" aria-labelledby="bbTgInvoiceTitle">
          <div class="bb-tg-invoice-head">
            <div>
              <div class="bb-tg-invoice-kicker">TELEGRAM CUSTOMER INVOICE</div>
              <h2 id="bbTgInvoiceTitle">Send Invoice to Telegram?</h2>
            </div>
            <button type="button" class="bb-tg-invoice-x" aria-label="Close">×</button>
          </div>

          <div class="bb-tg-invoice-status ${status.cls}">
            <span>${status.icon}</span>
            <strong>${esc(status.label)}</strong>
          </div>

          <div class="bb-tg-invoice-details">
            <div><span>Customer</span><strong>${esc(customer.customer_name||customer.customer_id||'Customer')}</strong></div>
            <div><span>Invoice</span><strong>${esc(invoice.invoice_no||'')}</strong></div>
            <div><span>Total</span><strong>${esc(money(invoice.grand_total,invoice.currency))}</strong></div>
            <div><span>Paid</span><strong>${esc(money(invoice.amount_paid,invoice.currency))}</strong></div>
            <div><span>Outstanding</span><strong>${esc(money(invoice.outstanding,invoice.currency))}</strong></div>
            <div><span>Destination</span><strong>${esc(destination.label||'Telegram')}</strong></div>
          </div>

          ${destination.verified===false?'<div class="bb-tg-invoice-warning">⚠️ This customer route has not been Test Topic verified yet.</div>':''}

          <div class="bb-tg-invoice-note">
            BIG BROTHER will send this exact saved invoice picture to the configured customer group/topic.
          </div>

          <div class="bb-tg-invoice-actions">
            <button type="button" class="bb-tg-invoice-cancel">Not Now</button>
            <button type="button" class="bb-tg-invoice-send">✈ Send Invoice</button>
          </div>
        </div>`;

      document.body.appendChild(modal);

      let settled=false;
      const finish=value=>{
        if(settled)return;
        settled=true;
        closeModal();
        resolve(value);
      };

      modal.querySelector('.bb-tg-invoice-x')?.addEventListener('click',()=>finish(false));
      modal.querySelector('.bb-tg-invoice-cancel')?.addEventListener('click',()=>finish(false));
      modal.querySelector('.bb-tg-invoice-send')?.addEventListener('click',()=>finish(true));
      modal.addEventListener('click',event=>{
        if(event.target===modal)finish(false);
      });
    });
  }

  function showSending(data){
    closeModal();
    const modal=document.createElement('div');
    modal.id='bbTelegramInvoiceModal';
    modal.className='bb-tg-invoice-backdrop';
    const invoice=data?.invoice||{};
    modal.innerHTML=`
      <div class="bb-tg-invoice-card bb-tg-invoice-progress">
        <div class="bb-tg-invoice-spinner" aria-hidden="true"></div>
        <h2>Sending Invoice…</h2>
        <p>${esc(invoice.invoice_no||'Invoice')} is being delivered to the customer's Telegram topic.</p>
      </div>`;
    document.body.appendChild(modal);
  }

  function showResult(title,message,kind='success'){
    closeModal();
    return new Promise(resolve=>{
      const modal=document.createElement('div');
      modal.id='bbTelegramInvoiceModal';
      modal.className='bb-tg-invoice-backdrop';
      modal.innerHTML=`
        <div class="bb-tg-invoice-card bb-tg-invoice-result ${esc(kind)}">
          <div class="bb-tg-invoice-result-icon">${kind==='success'?'✅':'⚠️'}</div>
          <h2>${esc(title)}</h2>
          <p>${esc(message)}</p>
          <button type="button" class="bb-tg-invoice-done">Done</button>
        </div>`;
      document.body.appendChild(modal);
      modal.querySelector('.bb-tg-invoice-done')?.addEventListener('click',()=>{
        closeModal();
        resolve();
      });
    });
  }

  async function archiveRequest(invoiceId,metadata,action,image,revision,retry=true){
    await ensureSession();
    const form=new FormData();
    form.append('invoice_id',invoiceId);form.append('source','generator');form.append('action',action);
    form.append('metadata',JSON.stringify(metadata));
    if(revision)form.append('revision',revision);
    if(image)form.append('image',image,'invoice.png');
    const response=await fetch(ARCHIVE_URL,{method:'POST',headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+session.access_token},body:form,signal:AbortSignal.timeout(20000)});
    if(response.status===401&&retry){await refreshSession();return archiveRequest(invoiceId,metadata,action,image,revision,false);}
    return parse(response);
  }
  // Capture the approved browser template, not a separate server design.
  async function archiveSavedImage(invoiceId,payload,image){
    const metadata={invoiceNo:payload.invoiceNo,invoiceDate:payload.invoiceDate,customer:payload.customer,currency:payload.currency,grandTotal:payload.grandTotal,amountPaid:payload.amountPaid,outstanding:payload.outstanding};
    const prepared=await archiveRequest(invoiceId,metadata,'prepare');
    if(!prepared?.revision)throw Error('Archive revision unavailable');
    await archiveRequest(invoiceId,metadata,'archive',image,prepared.revision);
  }
  function captureSavedForm(payload){
    if(typeof window.createInvoiceImage!=='function'||typeof window.getFinalInvoiceState!=='function')throw Error('Invoice capture unavailable');
    const state=window.getFinalInvoiceState();
    const sameMoney=(a,b)=>Number.isFinite(Number(a))&&Number.isFinite(Number(b))&&Math.abs(Number(a)-Number(b))<=0.0001;
    if(clean(state.invoiceNo)!==clean(payload.invoiceNo)||clean(state.customer)!==clean(payload.customer)||
       clean(document.getElementById('invoiceDate')?.value)!==clean(payload.invoiceDate)||
       clean(state.currency)!==clean(payload.currency)||!sameMoney(state.grandTotal,payload.grandTotal)||
       !sameMoney(state.amountPaid,payload.amountPaid)||!sameMoney(state.outstanding,payload.outstanding)||
       !Array.isArray(state.items)||!Array.isArray(payload.items)||state.items.length!==payload.items.length||
       !state.items.every((x,j)=>clean(x.productName||x.name)===clean(payload.items[j].productName)&&sameMoney(x.qty,payload.items[j].qty)&&sameMoney(x.price,payload.items[j].unitPrice)&&sameMoney(x.total,payload.items[j].amount))){
      throw Error('Saved invoice form changed before capture');
    }
    return window.createInvoiceImage();
  }
  async function afterComplete(payload,saveResult){
    const invoiceId=clean(saveResult?.invoiceId||payload?.invoiceId);
    if(!invoiceId)return;
    // Capture synchronously before the legacy desktop clear/focus changes the form.
    let image=null;
    try{
      image=await captureSavedForm(payload);
      if(!(image instanceof Blob)||image.type!=='image/png'||!image.size)throw Error('Invalid invoice PNG');
      await archiveSavedImage(invoiceId,payload,image);
    }catch(error){console.warn('Invoice PNG archive unavailable:',error?.message||'capture failed');}
    let eligibility;
    try{
      eligibility=await requestJson({
        action:'eligibility',
        invoice_id:invoiceId
      });
    }catch(error){
      console.warn('Telegram invoice eligibility check failed:',error);
      return;
    }

    if(!eligibility?.eligible)return;

    const shouldSend=await askToSend(eligibility);
    if(!shouldSend)return;

    showSending(eligibility);

    try{
      if(!image)throw new Error('Saved invoice picture unavailable. Reopen the saved invoice in Invoice History.');
      const result=await sendImage(invoiceId,image);

      await showResult(
        'Invoice Sent',
        (result?.invoice_no||eligibility.invoice?.invoice_no||'Invoice')+
        ' was sent to '+(result?.destination_label||eligibility.destination?.label||'the customer Telegram topic')+'.',
        'success'
      );
    }catch(error){
      console.error('Telegram invoice send failed:',error);
      const retryAvailable=error?.data?.retry_available===true;
      await showResult(
        'Telegram Send Failed',
        (error?.message||'Could not send the invoice.')+
        (retryAvailable?' The invoice picture was saved safely and can be retried from Telegram Bot Manager.':''),
        'error'
      );
    }
  }

  function ensureShareStyles(){
    if(document.querySelector('link[data-bb-telegram-invoice-share]'))return;
    const link=document.createElement('link');
    link.rel='stylesheet';
    link.href='telegram-invoice-share-v1.css?v=20260920-telegraminvoice3';
    link.dataset.bbTelegramInvoiceShare='1';
    document.head.appendChild(link);
  }

  function installDesktopPostSaveHook(){
    /*
     * Mobile has its own explicit post-save hook.
     * Desktop uses this non-invasive wrapper so the core Invoice Generator
     * loader/startup source is never rewritten.
     */
    if(document.querySelector('link[href*="mobile-invoice.css"]'))return;
    if(window.__bbTelegramInvoiceDesktopHookInstalled)return;

    const originalSave=window.postSalesInvoiceBundle;
    const originalClear=window.clearAllAfterSuccessfulSave;

    if(
      typeof originalSave!=='function' ||
      typeof originalClear!=='function'
    ){
      setTimeout(installDesktopPostSaveHook,60);
      return;
    }

    window.__bbTelegramInvoiceDesktopHookInstalled=true;

    let lastCompletedInvoice=null;

    window.postSalesInvoiceBundle=async function(invoicePayload,paymentPayload){
      const result=await originalSave.apply(this,arguments);
      lastCompletedInvoice={
        payload:invoicePayload,
        result
      };
      return result;
    };

    window.clearAllAfterSuccessfulSave=function(){
      const args=arguments;
      const context=this;
      const completed=lastCompletedInvoice;
      lastCompletedInvoice=null;

      if(!completed){
        return originalClear.apply(context,args);
      }

      Promise
        .resolve(afterComplete(completed.payload,completed.result))
        .catch(error=>{
          console.warn('Telegram invoice post-save hook:',error);
        })
        .finally(()=>{
          originalClear.apply(context,args);
        });
    };
  }

  window.BBTelegramInvoiceShare={
    afterComplete,
    eligibility:invoiceId=>requestJson({action:'eligibility',invoice_id:invoiceId})
  };

  ensureShareStyles();
  installDesktopPostSaveHook();
})();