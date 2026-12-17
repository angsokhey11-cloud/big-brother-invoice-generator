/* BIG BROTHER — Invoice Generator Split Payment V1
   Shared mobile + desktop payment extension.
   Payment Method: Cash + Bank
   One fully-paid invoice -> two Supabase payment rows. */
(function(){
  'use strict';

  const METHOD='Cash + Bank';
  const BUILD='20261217-payment-balance1';
  const $=id=>document.getElementById(id);
  const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0};
  const clean=v=>String(v==null?'':v).trim();

  function isSplit(){
    return clean($('paymentMethod')?.value)===METHOD;
  }

  function grandTotal(){
    const text=clean($('grandTotal')?.textContent);
    return num(text.replace(/[^0-9.-]/g,''));
  }

  function currency(){
    try{return clean(window.getCurrency?.()||$('currency')?.value||'USD').toUpperCase()}catch(_){return 'USD'}
  }

  function tolerance(){
    return currency()==='KHR'?0.5:0.005;
  }

  function ensureOption(){
    const select=$('paymentMethod');
    if(!select)return;
    if([...select.options].some(o=>o.value===METHOD))return;
    const option=document.createElement('option');
    option.value=METHOD;
    option.textContent=METHOD;
    const credit=[...select.options].find(o=>o.value==='Credit');
    if(credit)credit.insertAdjacentElement('beforebegin',option);
    else select.appendChild(option);
  }

  function field(id,label){
    const row=document.createElement('div');
    row.id=id+'Row';
    row.style.display='none';
    row.innerHTML=
      '<label for="'+id+'">'+label+'</label>'+
      '<input id="'+id+'" type="number" inputmode="decimal" min="0" step="0.01" value="" autocomplete="off">';
    return row;
  }

  function ensureFields(){
    const grid=document.querySelector('.transaction-details .grid-2');
    if(!grid)return;

    if(!$('splitCashAmount')){
      const cash=field('splitCashAmount','Cash Amount');
      const bank=field('splitBankAmount','Bank Amount');
      const bankRow=$('paymentBankRow');
      grid.insertBefore(cash,bankRow||null);
      grid.insertBefore(bank,bankRow||null);

      const help=document.createElement('div');
      help.id='splitPaymentHelpRow';
      help.style.cssText='display:none;grid-column:1/-1;font-size:12px;font-weight:700;color:#60758b;margin-top:-2px';
      help.innerHTML='<span id="splitPaymentHelp" aria-live="polite">Cash + Bank must equal Grand Total.</span>';
      grid.insertBefore(help,bankRow||null);

      for(const id of ['splitCashAmount','splitBankAmount']){
        $(id)?.addEventListener('input',()=>{
          updateStatus();
          forcePaidTotal();
        });
      }
    }
    const help=$('splitPaymentHelpRow');
    if(help&&!$('bbPaymentBalanceActions')){
      const actions=document.createElement('div');
      actions.id='bbPaymentBalanceActions';
      actions.style.cssText='display:flex;flex-wrap:wrap;gap:6px;margin-top:6px';
      for(const [id,field] of [['bbApplyCashRemainder','splitCashAmount'],['bbApplyBankRemainder','splitBankAmount']]){
        const button=document.createElement('button');
        button.id=id;button.type='button';
        button.style.cssText='display:none;max-width:100%;white-space:normal;text-align:left;padding:6px 10px;border:1px solid #bfd6ed;border-radius:7px;background:#eef6ff;color:#18558f;font:inherit;cursor:pointer';
        button.addEventListener('click',()=>applyRemainder(field));
        actions.appendChild(button);
      }
      help.appendChild(actions);
      const note=document.createElement('div');
      note.id='bbPaymentBalanceNote';
      note.style.cssText='font-size:11px;font-weight:500;color:#60758b;margin-top:4px';
      help.appendChild(note);
    }
    if(!$('bbPartialPaymentBalance')){
      const panel=document.createElement('div');
      panel.id='bbPartialPaymentBalance';
      panel.style.cssText='display:none;grid-column:1/-1;padding:8px 10px;border:1px solid #d3e3f2;border-radius:8px;background:#f2f7fc;color:#173d69;font-size:12px;line-height:1.5';
      panel.setAttribute('aria-live','polite');
      grid.insertBefore(panel,$('paymentBankRow')||null);
    }
  }

  function setVisible(el,show){
    if(el)el.style.display=show?'':'none';
  }

  function forcePaidTotal(){
    if(!isSplit())return;
    const paid=$('amountPaid');
    if(!paid)return;
    const total=grandTotal();
    if(Math.abs(num(paid.value)-total)>tolerance())paid.value=total;
    paid.readOnly=true;
    paid.setAttribute('aria-readonly','true');
  }

  function splitValues(){
    return {
      cash:Math.max(0,num($('splitCashAmount')?.value)),
      bank:Math.max(0,num($('splitBankAmount')?.value))
    };
  }

  // Calculate suggestions in the displayed invoice currency's smallest unit.
  // Existing payment validation, payload and settlement rules stay intact.
  function minor(value){return Math.round(value*(currency()==='KHR'?1:100));}
  function major(value){return value/(currency()==='KHR'?1:100);}
  function money(value){return (currency()==='KHR'?'៛':'$')+value.toLocaleString(undefined,{minimumFractionDigits:currency()==='KHR'?0:2,maximumFractionDigits:currency()==='KHR'?0:2});}
  function candidate(field){
    if(!isSplit())return null;
    const total=minor(grandTotal()),{cash,bank}=splitValues();
    const target=field==='splitCashAmount'?cash:bank;
    const other=field==='splitCashAmount'?bank:cash;
    const otherInput=$(field==='splitCashAmount'?'splitBankAmount':'splitCashAmount');
    const targetInput=$(field);
    if(!otherInput||!targetInput||otherInput.value===''||Number(otherInput.value)<=0||Number(targetInput.value)<0||total<=0)return null;
    const result=total-minor(other);
    if(result<=0||minor(target)===result)return null;
    const amount=major(result);
    if(field==='splitBankAmount'){
      const check=window.BBInvoiceBankBalanceSuggestionV1?.(amount);
      if(!check?.allowed)return null;
      return {amount,unconfirmed:check.unconfirmed===true};
    }
    return {amount};
  }
  function applyRemainder(field){
    const choice=candidate(field);
    const input=$(field);
    if(!choice||!input)return;
    input.value=choice.amount.toFixed(currency()==='KHR'?0:2);
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
    updateStatus();
  }
  function updateStatus(){
    const partial=$('bbPartialPaymentBalance');
    const method=clean($('paymentMethod')?.value);
    const total=grandTotal();
    if(partial){
      const show=method==='Partially Paid in Cash'||method==='Partially Paid in Bank';
      setVisible(partial,show);
      if(show){
        const paid=Math.max(0,num($('amountPaid')?.value));
        const diff=minor(total)-minor(paid);
        partial.textContent='Amount Paid: '+money(paid)+' · '+(diff<0?'Exceeds invoice by: '+money(major(-diff)):'Remaining credit: '+money(major(diff)));
        partial.style.color=diff<0?'#b42318':'#173d69';
      }
    }
    const help=$('splitPaymentHelp');
    if(!help)return;
    const {cash,bank}=splitValues();
    const remaining=minor(total)-minor(cash)-minor(bank);
    const invalid=Number($('splitCashAmount')?.value)<0||Number($('splitBankAmount')?.value)<0;
    if(!isSplit()){
      help.textContent='Cash + Bank must equal Grand Total.';
      help.style.color='#60758b';
    }else if(invalid){
      help.textContent='Enter non-negative payment amounts.';
      help.style.color='#b42318';
    }else if(total<=0){
      help.textContent='Add invoice products to calculate the payment balance.';
      help.style.color='#60758b';
    }else if(cash>0&&bank>0&&Math.abs(total-cash-bank)<=tolerance()){
      help.textContent='✓ Split total matches Grand Total: '+money(total);
      help.style.color='#198754';
    }else if(remaining===0){
      help.textContent='Both Cash and Bank must be greater than zero.';
      help.style.color='#b66a00';
    }else{
      help.textContent=(remaining>0?'Remaining: ':'Overpayment: ')+money(major(Math.abs(remaining)))+
        (cash<=0&&bank<=0?' · Enter Cash or Bank first.':'');
      help.style.color=remaining>0?'#b66a00':'#b42318';
    }
    let unconfirmed=false;
    for(const [id,field,label] of [['bbApplyCashRemainder','splitCashAmount','Set Cash to '],['bbApplyBankRemainder','splitBankAmount','Set Bank to ']]){
      const button=$(id);
      if(!button)continue;
      const choice=!invalid?candidate(field):null;
      setVisible(button,!!choice);
      if(choice){button.textContent=label+money(choice.amount);unconfirmed=unconfirmed||!!choice.unconfirmed;}
    }
    const note=$('bbPaymentBalanceNote');
    if(note){
      note.textContent=unconfirmed?'Suggested bank amount only; actual transfer and transaction ID must still be verified.':'';
      setVisible(note,unconfirmed);
    }
  }
  window.BBInvoicePaymentBalanceRefreshV1=updateStatus;

  function applyUI(){
    ensureOption();
    ensureFields();

    const split=isSplit();
    setVisible($('splitCashAmountRow'),split);
    setVisible($('splitBankAmountRow'),split);
    setVisible($('splitPaymentHelpRow'),split);

    if(split){
      setVisible($('paymentBankRow'),true);
      setVisible($('transactionIdRow'),true);
      forcePaidTotal();
    }else{
      const paid=$('amountPaid');
      if(paid){
        paid.readOnly=false;
        paid.removeAttribute('aria-readonly');
      }
    }
    updateStatus();
  }

  function validateSplit(showAlert){
    if(!isSplit())return true;
    const total=grandTotal();
    const {cash,bank}=splitValues();
    const bankName=clean($('paymentBank')?.value);
    const tx=clean($('transactionId')?.value);

    let message='';
    if(total<=0)message='Grand Total must be greater than 0.';
    else if(cash<=0)message='Please enter the Cash Amount.';
    else if(bank<=0)message='Please enter the Bank Amount.';
    else if(Math.abs((cash+bank)-total)>tolerance()){
      message='Cash Amount + Bank Amount must equal the Grand Total.\n\nGrand Total: '+total+'\nCash: '+cash+'\nBank: '+bank;
    }else if(!bankName)message='Please select a Payment Bank.';
    else if(!tx)message='Transaction ID is required for the Bank portion.';

    if(message&&showAlert)alert(message);
    return !message;
  }

  function installLogic(){
    if(window.__bbCashBankInstalled)return;
    window.__bbCashBankInstalled=true;

    ensureOption();
    ensureFields();

    const originalCalculate=window.calculate;
    if(typeof originalCalculate==='function'){
      window.calculate=function bbSplitCalculate(){
        const result=originalCalculate.apply(this,arguments);
        if(isSplit()){
          const paid=$('amountPaid');
          const total=grandTotal();
          if(paid&&Math.abs(num(paid.value)-total)>tolerance()){
            paid.value=total;
            originalCalculate.apply(this,arguments);
          }
          if(paid){
            paid.readOnly=true;
            paid.setAttribute('aria-readonly','true');
          }
        }
        updateStatus();
        return result;
      };
    }

    const originalHandle=window.handlePaymentMethodChange;
    if(typeof originalHandle==='function'){
      window.handlePaymentMethodChange=function bbSplitPaymentMethodChange(){
        const result=originalHandle.apply(this,arguments);
        applyUI();
        if(isSplit()&&typeof window.calculate==='function')window.calculate();
        return result;
      };
    }

    const originalState=window.getFinalInvoiceState;
    if(typeof originalState==='function'){
      window.getFinalInvoiceState=function bbSplitFinalInvoiceState(){
        const state=originalState.apply(this,arguments);
        if(isSplit()){
          const {cash,bank}=splitValues();
          state.amountPaid=state.grandTotal;
          state.creditAmount=0;
          state.outstanding=0;
          state.invoiceHasCredit=false;
          state.splitCashAmount=cash;
          state.splitBankAmount=bank;
        }
        return state;
      };
    }

    const originalBuildInvoice=window.buildSalesInvoicePayload;
    if(typeof originalBuildInvoice==='function'){
      window.buildSalesInvoicePayload=function bbSplitBuildInvoicePayload(){
        const payload=originalBuildInvoice.apply(this,arguments);
        if(isSplit()){
          const {cash,bank}=splitValues();
          payload.paymentMethod=METHOD;
          payload.amountPaid=payload.grandTotal;
          payload.creditAmount=0;
          payload.outstanding=0;
          payload.status='Paid';
          payload.splitCashAmount=cash;
          payload.splitBankAmount=bank;
          payload.bankReference=payload.transactionId||'';
        }
        return payload;
      };
    }

    const originalShould=window.shouldCreatePaymentRecord;
    window.shouldCreatePaymentRecord=function bbSplitShouldCreatePaymentRecord(payload){
      if(clean(payload?.paymentMethod)===METHOD)return true;
      return typeof originalShould==='function'?originalShould(payload):false;
    };

    const originalBuildPayment=window.buildPaymentPayload;
    window.buildPaymentPayload=function bbSplitBuildPaymentPayload(payload){
      if(clean(payload?.paymentMethod)===METHOD){
        return {
          invoiceId:payload.invoiceId,
          invoiceNo:payload.invoiceNo,
          paymentDate:payload.invoiceDate,
          customer:payload.customer,
          locationCode:payload.locationCode,
          salesperson:payload.salesperson,
          paymentMethod:METHOD,
          bankPayment:payload.paymentBank||'',
          transactionId:payload.transactionId||'',
          bankReference:payload.transactionId||'',
          currency:payload.currency,
          exchangeRate:payload.exchangeRate,
          amount:Number(payload.grandTotal)||0,
          cashAmount:Number(payload.splitCashAmount)||0,
          bankAmount:Number(payload.splitBankAmount)||0,
          note:'Initial split invoice payment'
        };
      }
      return typeof originalBuildPayment==='function'?originalBuildPayment(payload):null;
    };

    for(const fnName of ['clearAllAfterSuccessfulSave','clearAll']){
      const original=window[fnName];
      if(typeof original!=='function')continue;
      window[fnName]=function bbSplitClear(){
        const result=original.apply(this,arguments);
        if($('splitCashAmount'))$('splitCashAmount').value='';
        if($('splitBankAmount'))$('splitBankAmount').value='';
        applyUI();
        return result;
      };
    }

    /* Capture before the legacy/desktop Complete handler.
       Supabase remains the final authoritative validation too. */
    document.addEventListener('click',event=>{
      const button=event.target?.closest?.('.complete-btn');
      if(!button||!isSplit())return;
      if(!validateSplit(true)){
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
      }
    },true);

    $('paymentMethod')?.addEventListener('change',()=>setTimeout(applyUI,0));
    document.addEventListener('input',event=>{
      if(['amountPaid','splitCashAmount','splitBankAmount','bbActualBankAmount','exchangeRate','exchangeRateInput'].includes(event.target?.id))updateStatus();
    });
    document.addEventListener('change',event=>{
      if(['currency','bbActualBankCurrency','transactionId'].includes(event.target?.id))updateStatus();
    });
    window.addEventListener('pageshow',()=>setTimeout(applyUI,0));

    applyUI();
    if(typeof window.calculate==='function')window.calculate();
  }

  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',installLogic,{once:true});
  }else{
    installLogic();
  }

  window.BB_INVOICE_SPLIT_PAYMENT_BUILD=BUILD;
})();