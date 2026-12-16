/* BIG BROTHER — Desktop Invoice Product Button Picker V1
   Desktop only.
   Replaces the search box with:
   - Add Product button
   - Calculator-style Use Product Groups checkbox
   - scrollable vertical list with keyboard navigation
   - live Batch remaining-product filtering
*/
(function(){
  'use strict';

  const BUILD='20261216-product-list2';
  const PAGE_SIZE=Number.MAX_SAFE_INTEGER; // All matching rows in one scrollable list.
  const EPS=0.000001;

  const PRODUCT_ORDER=[
    'KIR3-2L','KIRB-2L','KIR0-830','KIR3-830',
    'KIRP-Y135','KIRS-Y135','KIRV-Y135',
    'FF-2L','AF-2L','VP-2L','OM-2L',
    'GF-190','GF-1L','GFJ-1L',
    'CH-O220','CHM-220','CHP-220','CHS-220','CHT-220'
  ];
  const GROUP_ORDER=[
    'KIR-2L-GRP','KIR-830-GRP','KIR-135-GRP',
    'FF-2L','AF-2L','VP-2L','OM-2L',
    'GF-190','GF-1L','GFJ-1L',
    'CMP-220ML-GRP'
  ];

  const PRODUCT_RANK=new Map(PRODUCT_ORDER.map((code,index)=>[code,index]));
  const GROUP_RANK=new Map(GROUP_ORDER.map((code,index)=>[code,index]));

  const clean=value=>String(value==null?'':value).trim();
  const num=value=>{
    const n=Number(value);
    return Number.isFinite(n)?n:0;
  };
  const q=selector=>document.querySelector(selector);

  let page=0; // Sliding window start index, not page number.
  let activeIndex=0;
  let useGroups=false;
  let open=false;
  let refreshing=false;
  let lastBatchStockKey='';
  let directStockDirty=false;
  let searchQuery='';

  function codeOf(product){
    return clean(product?.code||product?.productCode).toUpperCase();
  }

  function nameOf(product){
    return clean(product?.name||product?.productName)||codeOf(product)||'Product';
  }

  function isGroup(product){
    return clean(product?.entryType).toUpperCase()==='GROUP';
  }

  function isService(product){
    return clean(product?.itemType).toUpperCase()==='SERVICE' ||
      product?.trackStock===false ||
      clean(product?.trackStock).toLowerCase()==='false';
  }

  function remainingOf(product){
    return num(
      product?.remainingQty!==undefined
        ? product.remainingQty
        : product?.pendingQty
    );
  }

  function accountId(){
    try{
      const session=JSON.parse(
        localStorage.getItem('BB_SUPABASE_DEV_SESSION_V1')||'null'
      );
      return clean(session?.user?.id||session?.user?.email)||'anonymous';
    }catch(_){
      return 'anonymous';
    }
  }

  function groupPreferenceKey(){
    return 'bb_invoice_desktop_use_groups_v1_'+accountId();
  }

  function readGroupPreference(){
    try{
      return localStorage.getItem(groupPreferenceKey())==='1';
    }catch(_){
      return false;
    }
  }

  function saveGroupPreference(){
    try{
      localStorage.setItem(
        groupPreferenceKey(),
        useGroups?'1':'0'
      );
    }catch(_){}
  }

  function productCompare(a,b){
    const ac=codeOf(a);
    const bc=codeOf(b);
    const ar=PRODUCT_RANK.has(ac)?PRODUCT_RANK.get(ac):9999;
    const br=PRODUCT_RANK.has(bc)?PRODUCT_RANK.get(bc):9999;
    if(ar!==br)return ar-br;
    return nameOf(a).localeCompare(nameOf(b),undefined,{sensitivity:'base'});
  }

  function groupCompare(a,b){
    const ac=codeOf(a);
    const bc=codeOf(b);
    const ar=GROUP_RANK.has(ac)?GROUP_RANK.get(ac):9999;
    const br=GROUP_RANK.has(bc)?GROUP_RANK.get(bc):9999;
    if(ar!==br)return ar-br;
    return productCompare(a,b);
  }

  function selectedBatch(){
    try{
      return typeof getSelectedSimpleBatch==='function'
        ? getSelectedSimpleBatch()
        : null;
    }catch(_){
      return null;
    }
  }

  function rawPool(){
    try{
      return typeof getInvoiceSearchPool==='function'
        ? getInvoiceSearchPool()
        : [];
    }catch(_){
      return [];
    }
  }

  function groupedBatchRows(batch,pool){
    const groups=pool.filter(row=>isGroup(row)&&remainingOf(row)>EPS);
    const memberCodes=new Set();

    (Array.isArray(batch?.groupItems)?batch.groupItems:[])
      .filter(group=>remainingOf(group)>EPS)
      .forEach(group=>{
        (Array.isArray(group?.members)?group.members:[])
          .forEach(member=>{
            if(remainingOf(member)>EPS){
              const code=clean(member?.productCode).toUpperCase();
              if(code)memberCodes.add(code);
            }
          });
      });

    const unmatchedExact=pool.filter(row=>
      !isGroup(row) &&
      remainingOf(row)>EPS &&
      !memberCodes.has(codeOf(row))
    );

    const services=pool.filter(row=>!isGroup(row)&&isService(row));
    return [...groups,...unmatchedExact,...services].sort(groupCompare);
  }

  function directSaleBalanceMap(){
    const map=new Map();

    try{
      const rows=
        window.BBDirectSaleSourceV1?.balances?.()||[];

      (Array.isArray(rows)?rows:[])
        .forEach(row=>{
          const code=clean(row?.productCode).toUpperCase();
          if(code)map.set(code,row);
        });
    }catch(_){}

    return map;
  }

  function directSaleStock(product){
    const row=directSaleBalanceMap().get(codeOf(product));
    return num(row?.totalAvailable);
  }

  function searchMatches(product){
    const wanted=clean(searchQuery).toLowerCase();
    if(!wanted)return true;

    return [
      nameOf(product),
      codeOf(product),
      product?.barcode,
      product?.productBarcode,
      product?.category,
      product?.unit
    ].some(value=>
      clean(value).toLowerCase().includes(wanted)
    );
  }

  function searchRank(product){
    const wanted=clean(searchQuery).toLowerCase();
    if(!wanted)return 2;

    const name=nameOf(product).toLowerCase();
    const code=codeOf(product).toLowerCase();

    if(name.startsWith(wanted)||code.startsWith(wanted))return 0;
    if(name.includes(wanted)||code.includes(wanted))return 1;
    return 2;
  }

  function applySearch(rows,compare){
    if(!clean(searchQuery))return rows;

    return rows
      .filter(searchMatches)
      .sort((a,b)=>{
        const ar=searchRank(a);
        const br=searchRank(b);
        if(ar!==br)return ar-br;
        return compare(a,b);
      });
  }

  function visibleRows(){
    const batch=selectedBatch();
    const pool=rawPool();

    if(!batch){
      const balances=directSaleBalanceMap();
      const rows=pool
        .filter(row=>!isGroup(row)&&(isService(row)||num(balances.get(codeOf(row))?.totalAvailable)>EPS))
        .slice()
        .sort(productCompare);

      return applySearch(rows,productCompare);
    }

    if(useGroups){
      return applySearch(
        groupedBatchRows(batch,pool),
        groupCompare
      );
    }

    const rows=pool
      .filter(row=>!isGroup(row)&&(isService(row)||remainingOf(row)>EPS))
      .slice()
      .sort(productCompare);

    return applySearch(rows,productCompare);
  }

  function maxWindowStart(rows){
    return Math.max(0,rows.length-PAGE_SIZE);
  }

  function normalizedPage(rows){
    const max=maxWindowStart(rows);
    if(page>max)page=max;
    if(page<0)page=0;
    return page;
  }

  function clampActiveIndex(rows){
    if(!rows.length){activeIndex=0;return 0}
    if(activeIndex>=rows.length)activeIndex=rows.length-1;
    if(activeIndex<0)activeIndex=0;
    return activeIndex;
  }

  function ensureActiveVisible(rows){
    clampActiveIndex(rows);
    if(activeIndex<page)page=activeIndex;
    if(activeIndex>=page+PAGE_SIZE)page=activeIndex-PAGE_SIZE+1;
    normalizedPage(rows);
  }

  function focusActiveProduct(){
    const rows=visibleRows();
    if(!rows.length)return;
    ensureActiveVisible(rows);
    const button=q('#bbInvoiceDesktopProductButtons .bb-invoice-product-name-button[data-row-index="'+activeIndex+'"]');
    if(button){
      button.scrollIntoView({block:'nearest'});
      try{button.focus({preventScroll:true})}catch(_){button.focus()}
    }
  }

  function moveActive(delta){
    const rows=visibleRows();
    if(!rows.length)return;

    if(delta<0 && activeIndex<=0){
      activeIndex=rows.length-1;
    }else if(delta>0 && activeIndex>=rows.length-1){
      activeIndex=0;
    }else{
      activeIndex=Math.max(0,Math.min(rows.length-1,activeIndex+delta));
    }

    ensureActiveVisible(rows);
    render();
    const active=q('#bbInvoiceDesktopProductButtons [data-row-index="'+activeIndex+'"]');
    active?.scrollIntoView({block:'nearest'});
    if(document.activeElement!==q('#bbInvoiceDesktopProductSearch'))requestAnimationFrame(focusActiveProduct);
  }

  function pickerContextText(rows){
    const batch=selectedBatch();
    if(batch){
      return clean(batch.batchId)+' · Remaining products + services · '+rows.length+' item'+(rows.length===1?'':'s');
    }
    return 'Direct Sale · Products + Services · '+rows.length+' item'+(rows.length===1?'':'s');
  }

  function syncToggle(){
    const toggle=q('#bbInvoiceDesktopUseGroups');
    const label=q('#bbInvoiceDesktopGroupLabel');
    const batch=selectedBatch();

    if(!toggle)return;

    toggle.checked=batch?useGroups:false;
    toggle.disabled=!batch;

    if(label){
      label.classList.toggle('disabled',!batch);
      label.title=batch
        ? 'Show Product Groups like Calculator.'
        : 'Product Groups are available when a Batch is selected.';
    }
  }

  function addProductInline(product){
    if(!product)return;

    try{
      if(
        typeof getPriceForProduct!=='function' ||
        typeof createProduct!=='function'
      ){
        throw new Error('Invoice product line flow is not ready.');
      }

      const effectiveUsdPrice=
        Number(getPriceForProduct(product))||0;

      const lineId=
        'LINE-'+Date.now()+'-'+
        Math.random().toString(36).slice(2,8);

      if(Array.isArray(window.selectedProducts)){
        window.selectedProducts.push({
          id:lineId,
          productName:product.name,
          productCode:product.code,
          usdPrice:effectiveUsdPrice,
          manualPrice:false,
          entryType:clean(product.entryType||'EXACT').toUpperCase(),
          productGroupCode:product.groupCode||'',
          productGroupName:product.groupName||''
        });
      }else if(typeof selectedProducts!=='undefined'&&Array.isArray(selectedProducts)){
        selectedProducts.push({
          id:lineId,
          productName:product.name,
          productCode:product.code,
          usdPrice:effectiveUsdPrice,
          manualPrice:false,
          entryType:clean(product.entryType||'EXACT').toUpperCase(),
          productGroupCode:product.groupCode||'',
          productGroupName:product.groupName||''
        });
      }

      createProduct(
        product.name,
        effectiveUsdPrice,
        lineId,
        '',
        product
      );

      if(typeof calculate==='function'){
        calculate();
      }

      setTimeout(()=>{
        const row=
          Array.from(
            document.querySelectorAll('#productList .product')
          ).find(node=>clean(node.dataset.lineId)===lineId);

        const qtyInput=
          row?.querySelector('.product-qty-input');

        if(qtyInput){
          qtyInput.focus();
          qtyInput.select();
        }
      },0);
    }catch(error){
      console.error('Invoice inline Product add:',error);
      alert(
        'Could not add this product.\n\n'+
        (error?.message||String(error))
      );
    }
  }

  function render(){
    const wrap=q('#bbInvoiceDesktopPicker');
    const panel=q('#bbInvoiceDesktopProductPanel');
    const buttons=q('#bbInvoiceDesktopProductButtons');
    const meta=q('#bbInvoiceDesktopProductMeta');
    const pageText=q('#bbInvoiceDesktopProductPage');
    const prev=q('#bbInvoiceDesktopProductPrev');
    const next=q('#bbInvoiceDesktopProductNext');
    const add=q('#bbInvoiceDesktopProductAdd');
    const search=q('#bbInvoiceDesktopProductSearch');

    if(!wrap||!panel||!buttons||!meta||!pageText||!prev||!next||!add)return;

    if(search&&search.value!==searchQuery){
      search.value=searchQuery;
    }

    const hadProductFocus=
      document.activeElement?.classList?.contains('bb-invoice-product-name-button')===true;
    const rows=visibleRows();
    clampActiveIndex(rows);
    const start=normalizedPage(rows);
    const pageRows=rows.slice(start,start+PAGE_SIZE);

    syncToggle();

    meta.textContent=pickerContextText(rows);
    pageText.textContent=rows.length+' product'+(rows.length===1?'':'s');
    prev.disabled=start<=0;
    next.disabled=start>=maxWindowStart(rows) || !rows.length;

    add.textContent=refreshing?'Refreshing Stock…':(open?'Close Products':'+ Add Product');
    add.disabled=refreshing;

    panel.hidden=!open;

    buttons.innerHTML='';

    if(!open)return;

    if(refreshing){const notice=document.createElement('div');notice.className='bb-invoice-product-empty';notice.textContent='Loading stock…';buttons.appendChild(notice);return;}
    if(!rows.length){
      const empty=document.createElement('div');
      empty.className='bb-invoice-product-empty';
      empty.textContent=selectedBatch()
        ? 'No remaining products in this Batch.'
        : 'No matching available products.';
      buttons.appendChild(empty);
      return;
    }

    pageRows.forEach((product,offset)=>{
      const button=document.createElement('button');
      button.type='button';
      button.className='bb-invoice-product-name-button';
      const rowIndex=start+offset;
      button.dataset.rowIndex=String(rowIndex);
      button.tabIndex=rowIndex===activeIndex?0:-1;
      if(rowIndex===activeIndex)button.classList.add('is-active');

      const remaining=remainingOf(product);
      const batch=selectedBatch();

      const nameSpan=document.createElement('span');
      nameSpan.className='bb-invoice-product-button-name';
      nameSpan.textContent=nameOf(product);
      button.appendChild(nameSpan);

      const qtySpan=document.createElement('span');
      qtySpan.className='bb-invoice-product-button-stock';

      if(isService(product)){
        qtySpan.textContent='SERVICE';
        button.title='Service · No stock deduction';
      }else if(batch){
        const stock=Math.max(0,remaining);
        qtySpan.textContent=
          'Batch: '+
          stock.toLocaleString(undefined,{maximumFractionDigits:3});
        button.title=
          'Live Batch Stock: '+
          stock.toLocaleString(undefined,{maximumFractionDigits:3});
      }else{
        const stock=Math.max(0,directSaleStock(product));
        qtySpan.textContent=
          'WH: '+
          stock.toLocaleString(undefined,{maximumFractionDigits:3});
        button.title=
          'Live Warehouse Stock: '+
          stock.toLocaleString(undefined,{maximumFractionDigits:3});
      }

      button.appendChild(qtySpan);

      button.addEventListener('focus',()=>{
        activeIndex=rowIndex;
      });

      button.addEventListener('keydown',event=>{
        if(event.key==='ArrowUp'){
          event.preventDefault();
          moveActive(-1);
          return;
        }
        if(event.key==='ArrowDown'){
          event.preventDefault();
          moveActive(1);
          return;
        }
        if(event.key.length===1&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&event.key!==' '){const search=q('#bbInvoiceDesktopProductSearch');if(search){event.preventDefault();search.focus();search.value=event.key;search.dispatchEvent(new Event('input',{bubbles:true}));}}
      });

      button.addEventListener('click',()=>{
        if(refreshing||!visibleRows().some(row=>codeOf(row)===codeOf(product)))return;
        activeIndex=rowIndex;
        open=false;
        render();
        addProductInline(product);
      });

      buttons.appendChild(button);
    });

    if(hadProductFocus){
      requestAnimationFrame(focusActiveProduct);
    }
  }

  async function refreshDirectSaleBeforeOpen(force=false){
    if(selectedBatch()||refreshing)return;
    const direct=window.BBDirectSaleSourceV1;
    if(!force && direct?.isLoaded?.())return;

    refreshing=true;
    render();

    try{
      const refresh=force ? direct?.refresh : (direct?.ensure || direct?.refresh);

      if(typeof refresh==='function'){
        await refresh();directStockDirty=false;
      }
    }catch(error){
      console.warn('Invoice Direct Sale stock refresh:',error);
    }finally{
      refreshing=false;
      page=0;
      render();
    }
  }

  async function refreshBatchBeforeOpen(){
    const batch=selectedBatch();
    if(!batch||refreshing)return;

    refreshing=true;
    render();

    const wanted=clean(batch.batchId);

    try{
      if(typeof requestSimpleBatchList!=='function')return;

      const data=await requestSimpleBatchList();

      if(
        data?.success &&
        Array.isArray(data.batches) &&
        typeof normalizeSimpleBatchRows==='function'
      ){
        const nextRows=normalizeSimpleBatchRows(data.batches);

        try{
          simpleBatchRows=nextRows;
        }catch(_){}

        try{
          if(typeof writeSimpleBatchCache==='function'){
            writeSimpleBatchCache(nextRows);
          }
        }catch(_){}

        try{
          if(typeof renderSimpleBatchPicker==='function'){
            renderSimpleBatchPicker(wanted);
          }
        }catch(_){}

        try{
          if(typeof applySimpleBatchLocation==='function'&&selectedBatch()){
            applySimpleBatchLocation();
          }
        }catch(_){}

        try{
          if(typeof updateSimpleBatchStatus==='function'){
            updateSimpleBatchStatus();
          }
        }catch(_){}
        if(clean(selectedBatch()?.batchId)===wanted)lastBatchStockKey=wanted;
      }
    }catch(error){
      console.warn('Invoice Batch product refresh:',error);
    }finally{
      refreshing=false;
      page=0;
      render();
    }
  }

  async function toggleOpen(){
    if(refreshing)return;

    if(open){
      open=false;
      render();
      return;
    }

    open=true;
    page=0;
    searchQuery='';
    render();

    const batch=selectedBatch();
    if(batch){
      if(lastBatchStockKey!==clean(batch.batchId))await refreshBatchBeforeOpen();
    }else{
      await refreshDirectSaleBeforeOpen(directStockDirty);
    }

    setTimeout(()=>{
      if(open){
        activeIndex=0;
        page=0;
        activeIndex=0;
        render();
        q('#bbInvoiceDesktopProductSearch')?.focus();
      }
    },0);
  }

  function installStyles(){
    if(q('#bbInvoiceDesktopProductPickerStyle'))return;

    const style=document.createElement('style');
    style.id='bbInvoiceDesktopProductPickerStyle';
    style.textContent=`
      /* Desktop Invoice Generator Product Picker V1 */
      .bb-product-search-wrap#productSelector{
        display:none !important;
      }

      .desktop-product-toolbar.bb-fast-product-toolbar{
        display:none !important;
      }

      #bbInvoiceDesktopPicker{
        position:relative;
        z-index:5200;
        margin:0 0 10px;
      }

      .bb-invoice-product-picker-bar{
        display:grid;
        grid-template-columns:minmax(0,1fr) auto auto;
        gap:10px;
        align-items:center;
        min-height:48px;
        padding:7px 8px 7px 12px;
        border:1px solid #c9d6e5;
        border-radius:10px;
        background:#f8fbff;
      }

      .bb-invoice-product-picker-label{
        min-width:0;
      }

      .bb-invoice-product-picker-label strong{
        display:block;
        color:#173f77;
        font-size:13px;
        line-height:1.2;
      }

      #bbInvoiceDesktopProductMeta{
        display:block;
        margin-top:3px;
        color:#718298;
        font-size:10px;
        line-height:1.2;
        white-space:nowrap;
        overflow:hidden;
        text-overflow:ellipsis;
      }

      #bbInvoiceDesktopGroupLabel{
        display:flex;
        align-items:center;
        gap:6px;
        min-height:34px;
        padding:0 8px;
        border-radius:8px;
        color:#31516f;
        font-size:11px;
        font-weight:800;
        white-space:nowrap;
        cursor:pointer;
        user-select:none;
      }

      #bbInvoiceDesktopGroupLabel.disabled{
        opacity:.48;
        cursor:not-allowed;
      }

      #bbInvoiceDesktopUseGroups{
        width:16px;
        height:16px;
        margin:0;
        accent-color:#245fae;
      }

      #bbInvoiceDesktopProductAdd{
        min-width:128px;
        min-height:36px;
        border:0;
        border-radius:8px;
        padding:0 13px;
        background:#1f548d;
        color:#fff;
        font-size:12px;
        font-weight:900;
        cursor:pointer;
      }

      #bbInvoiceDesktopProductAdd:hover:not(:disabled){
        background:#194878;
      }

      #bbInvoiceDesktopProductAdd:disabled{
        opacity:.62;
        cursor:wait;
      }

      #bbInvoiceDesktopProductPanel{
        position:absolute;
        left:0;
        right:0;
        top:calc(100% + 6px);
        padding:8px;
        border:1px solid #c8d7e7;
        border-radius:11px;
        background:#fff;
        box-shadow:0 16px 38px rgba(24,55,91,.20);
      }

      #bbInvoiceDesktopProductPanel[hidden]{
        display:none !important;
      }

      .bb-invoice-product-search-wrap{
        margin-bottom:8px;
      }

      #bbInvoiceDesktopProductSearch{
        width:100%;
        min-height:36px;
        padding:7px 10px 7px 34px;
        border:1px solid #c9d6e5;
        border-radius:8px;
        background:#fff;
        color:#173f77;
        font-size:12px;
        font-weight:700;
        outline:none;
      }

      #bbInvoiceDesktopProductSearch:focus{
        border-color:#6c9bd0;
        box-shadow:0 0 0 2px rgba(108,155,208,.14);
      }

      .bb-invoice-product-search-box{
        position:relative;
      }

      .bb-invoice-product-search-box::before{
        content:'⌕';
        position:absolute;
        left:11px;
        top:50%;
        transform:translateY(-50%);
        color:#7890aa;
        font-size:14px;
        pointer-events:none;
      }

      .bb-invoice-product-panel-head{
        display:flex;
        align-items:center;
        justify-content:flex-end;
        gap:6px;
        min-height:26px;
        margin-bottom:7px;
      }

      .bb-invoice-product-page{
        min-width:40px;
        color:#718298;
        font-size:10px;
        font-weight:800;
        text-align:center;
      }

      #bbInvoiceDesktopProductPrev,#bbInvoiceDesktopProductNext{display:none!important}
      .bb-invoice-product-page-button{
        width:28px;
        height:26px;
        border:1px solid #d1dce8;
        border-radius:7px;
        background:#f5f8fc;
        color:#24517f;
        font-size:17px;
        font-weight:900;
        line-height:1;
        cursor:pointer;
      }

      .bb-invoice-product-page-button:disabled{
        opacity:.35;
        cursor:default;
      }

      #bbInvoiceDesktopProductButtons{
        display:grid;
        grid-template-columns:minmax(0,1fr);
        gap:3px;
        align-items:stretch;
        max-height:min(48vh,360px);
        overflow-y:auto;
        overscroll-behavior:contain;
      }

      .bb-invoice-product-name-button{
        min-width:0;
        min-height:38px;
        border:1px solid #c9d8e8;
        border-radius:9px;
        padding:8px 12px;
        background:#f7fbff;
        color:#153f70;
        font-size:11px;
        font-weight:900;
        line-height:1.22;
        text-align:left;
        cursor:pointer;
        overflow:hidden;
        display:flex;
      }

      .bb-invoice-product-name-button{
        flex-direction:row;
        align-items:center;
        justify-content:space-between;
        gap:12px;
      }

      .bb-invoice-product-button-name{
        display:block;
        flex:1;
        min-width:0;
        overflow:hidden;
        text-overflow:ellipsis;
      }

      .bb-invoice-product-button-stock{
        display:block;
        width:auto;
        white-space:nowrap;
        text-align:right;
        color:#2f6b46;
        font-size:10px;
        font-weight:900;
        line-height:1.1;
      }

      .bb-invoice-product-name-button:hover,
      .bb-invoice-product-name-button.is-active{
        border-color:#3e78b7;
        box-shadow:0 0 0 2px rgba(62,120,183,.13);
      }

      .bb-invoice-product-name-button:focus-visible{
        border-color:#6c9bd0;
        background:#eaf4ff;
        outline:none;
      }

      .bb-invoice-product-empty{
        grid-column:1 / -1;
        min-height:54px;
        display:flex;
        align-items:center;
        justify-content:center;
        border:1px dashed #cad6e4;
        border-radius:9px;
        color:#718298;
        font-size:11px;
        font-weight:700;
      }

    `;
    document.head.appendChild(style);
  }

  function installUi(){
    const oldSelector=q('#productSelector');
    if(!oldSelector||q('#bbInvoiceDesktopPicker'))return !!q('#bbInvoiceDesktopPicker');

    const wrap=document.createElement('div');
    wrap.id='bbInvoiceDesktopPicker';
    wrap.className='no-print';
    wrap.innerHTML=
      '<div class="bb-invoice-product-picker-bar">'+
        '<div class="bb-invoice-product-picker-label">'+
          '<strong>Product Name</strong>'+
          '<span id="bbInvoiceDesktopProductMeta">Loading products…</span>'+
        '</div>'+
        '<label id="bbInvoiceDesktopGroupLabel">'+
          '<input type="checkbox" id="bbInvoiceDesktopUseGroups">'+
          '<span>Use Product Groups</span>'+
        '</label>'+
        '<button type="button" id="bbInvoiceDesktopProductAdd">+ Add Product</button>'+
      '</div>'+
      '<div id="bbInvoiceDesktopProductPanel" hidden>'+
        '<div class="bb-invoice-product-search-wrap">'+
          '<div class="bb-invoice-product-search-box">'+
            '<input type="search" id="bbInvoiceDesktopProductSearch" autocomplete="off" placeholder="Search product name or code...">'+
          '</div>'+
        '</div>'+
        '<div class="bb-invoice-product-panel-head">'+
          '<button type="button" class="bb-invoice-product-page-button" id="bbInvoiceDesktopProductPrev" aria-label="Previous products">‹</button>'+
          '<span class="bb-invoice-product-page" id="bbInvoiceDesktopProductPage">0 / 0</span>'+
          '<button type="button" class="bb-invoice-product-page-button" id="bbInvoiceDesktopProductNext" aria-label="Next products">›</button>'+
        '</div>'+
        '<div id="bbInvoiceDesktopProductButtons"></div>'+
      '</div>';

    oldSelector.insertAdjacentElement('beforebegin',wrap);

    q('#bbInvoiceDesktopProductAdd')?.addEventListener('click',toggleOpen);

    q('#bbInvoiceDesktopProductPrev')?.addEventListener('click',()=>{
      const rows=visibleRows();
      page=Math.max(0,page-1);
      activeIndex=Math.max(page,Math.min(activeIndex,page+PAGE_SIZE-1));
      render();
    });

    q('#bbInvoiceDesktopProductNext')?.addEventListener('click',()=>{
      const rows=visibleRows();
      page=Math.min(maxWindowStart(rows),page+1);
      activeIndex=Math.max(page,Math.min(activeIndex,page+PAGE_SIZE-1));
      render();
    });

    const search=q('#bbInvoiceDesktopProductSearch');
    if(search){
      search.addEventListener('input',()=>{
        searchQuery=search.value||'';
        page=0;
        activeIndex=0;
        render();
      });

      search.addEventListener('keydown',event=>{
        if(event.key==='ArrowDown'||event.key==='ArrowUp'){
          event.preventDefault();moveActive(event.key==='ArrowDown'?1:-1);return;
        }
        if(event.key==='Enter'){
          const active=q('#bbInvoiceDesktopProductButtons .bb-invoice-product-name-button[data-row-index="'+activeIndex+'"]') ||
            q('#bbInvoiceDesktopProductButtons .bb-invoice-product-name-button');
          if(active){
            event.preventDefault();
            active.click();
          }
        }
      });
    }

    const toggle=q('#bbInvoiceDesktopUseGroups');
    if(toggle){
      toggle.addEventListener('change',()=>{
        if(!selectedBatch()){
          toggle.checked=false;
          return;
        }
        useGroups=toggle.checked===true;
        saveGroupPreference();
        page=0;
        activeIndex=0;
        render();
      });
    }

    document.addEventListener('click',event=>{
      const picker=q('#bbInvoiceDesktopPicker');
      if(!open||!picker||picker.contains(event.target))return;
      open=false;
      render();
    });

    /*
     * Desktop keyboard flow:
     * Product -> QTY -> Enter -> Price -> Enter -> reopen Add Product list.
     * Capture phase prevents the hidden legacy Search box from taking focus.
     */
    document.addEventListener('keydown',event=>{
      if(
        event.key==='Enter' &&
        event.target?.classList?.contains('product-price-input')
      ){
        event.preventDefault();
        event.stopImmediatePropagation();

        try{
          if(typeof calculate==='function'){
            calculate();
          }
        }catch(_){}

        open=false;
        page=0;

        setTimeout(()=>{
          void toggleOpen();
        },0);

        return;
      }

      if(event.key!=='Escape'||!open)return;
      open=false;
      render();
      q('#bbInvoiceDesktopProductAdd')?.focus();
    },true);

    return true;
  }

  function wrapBatchChange(){
    const original=window.handleSimpleBatchChange;
    if(typeof original!=='function'||original.__bbDesktopProductPickerWrapped)return;

    const wrapped=function(){
      const result=original.apply(this,arguments);
      lastBatchStockKey='';
      page=0;
      activeIndex=0;
      searchQuery='';
      open=false;
      setTimeout(render,0);
      return result;
    };
    wrapped.__bbDesktopProductPickerWrapped=true;
    window.handleSimpleBatchChange=wrapped;
  }

  function wrapClearFunctions(){
    const after=window.clearAllAfterSuccessfulSave;
    if(typeof after==='function'&&!after.__bbDesktopProductPickerWrapped){
      const wrapped=function(){
        const result=after.apply(this,arguments);
        lastBatchStockKey='';
        page=0;
        open=false;
        setTimeout(render,0);
        return result;
      };
      wrapped.__bbDesktopProductPickerWrapped=true;
      window.clearAllAfterSuccessfulSave=wrapped;
    }

    const clear=window.clearAll;
    if(typeof clear==='function'&&!clear.__bbDesktopProductPickerWrapped){
      const wrapped=function(){
        const result=clear.apply(this,arguments);
        lastBatchStockKey='';
        page=0;
        open=false;
        setTimeout(render,0);
        return result;
      };
      wrapped.__bbDesktopProductPickerWrapped=true;
      window.clearAll=wrapped;
    }
  }

  function boot(){
    installStyles();

    if(!installUi()){
      setTimeout(boot,100);
      return;
    }

    useGroups=readGroupPreference();
    wrapBatchChange();
    wrapClearFunctions();
    render();

    /*
     * Bootstrap data can arrive after the picker mounts. Watch for changes
     * without repeatedly rebuilding the product buttons every 250ms.
     * All stock updates and saves keep their existing accounting guards.
     */
    let tries=0;
    let lastProductSignature='';
    const timer=setInterval(()=>{
      tries+=1;
      wrapBatchChange();
      wrapClearFunctions();
      const batch=selectedBatch();
      const pool=rawPool();
      const signature=(batch?clean(batch.batchId):'DIRECT')+'|'+
        pool.map(row=>codeOf(row)+':'+remainingOf(row)).join('|')+'|'+(!batch?Array.from(directSaleBalanceMap()).map(([code,row])=>code+':'+num(row.totalAvailable)).join('|'):'');
      if(signature!==lastProductSignature){
        lastProductSignature=signature;
        render();
      }
      if(tries>=80)clearInterval(timer);
    },250);

    window.BB_INVOICE_GENERATOR_BUILD=BUILD;
    window.BBInvoiceDesktopProductPickerV1={
      build:BUILD,
      render,
      refreshBatch:refreshBatchBeforeOpen,
      refreshWarehouse:refreshDirectSaleBeforeOpen,
      invalidateStock:()=>{lastBatchStockKey='';directStockDirty=true;}
    };
  }

  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',boot,{once:true});
  }else{
    boot();
  }
})();
