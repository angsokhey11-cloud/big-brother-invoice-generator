/* BIG BROTHER — Invoice Generator Supabase Backend Adapter V1 */
(function () {
  'use strict';

  const BB_SUPABASE_URL = 'https://sjfhlaclgmkwwofzstok.supabase.co';
  const BB_SUPABASE_KEY = 'sb_publishable_w762jR65CWwlO30fKQsYOw_6L9grx8S';
  const BB_SESSION_KEY = 'BB_SUPABASE_DEV_SESSION_V1';

  let bbSession = null;
  let bbSelectedCustomerId = '';
  let bbSelectedCustomerLocationCode = '';
  let bbBootstrapPromise = null;
  let bbLocationCustomers = [];
  let bbGlobalCustomers = [];
  let bbOtherSearchQuery = '';
  let bbOtherSearchStatus = '';
  let bbAuthorizedLocations = new Set();
  let bbCustomerSearchToken = 0;

  function bbReadSession() {
    try {
      return JSON.parse(localStorage.getItem(BB_SESSION_KEY) || 'null');
    } catch (_) {
      return null;
    }
  }

  function bbSaveSession(session) {
    bbSession = session || null;
    try {
      if (!session) {
        localStorage.removeItem(BB_SESSION_KEY);
        return;
      }
      if (!session.expires_at && session.expires_in) {
        session.expires_at = Math.floor(Date.now() / 1000) + Number(session.expires_in);
      }
      localStorage.setItem(BB_SESSION_KEY, JSON.stringify(session));
    } catch (_) {}
  }

  async function bbParseResponse(response) {
    const text = await response.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch (_) {
      data = { message: text };
    }
    if (!response.ok) {
      const error=new Error(
        data.message || data.error_description || data.error ||
        ('Database request failed (' + response.status + ')')
      );
      error.httpStatus=response.status;
      throw error;
    }
    return data;
  }

  // Coalesce refreshes in this view and coordinate same-origin dashboard/modules.
  let bbAuthRefresh = null;
  let bbRefreshCooldownUntil = 0;
  const BB_REFRESH_LOCK = 'BB_SUPABASE_DEV_SESSION_REFRESH_V1';
  const BB_REFRESH_COOLDOWN = 'BB_SUPABASE_DEV_SESSION_REFRESH_COOLDOWN_V1';

  function bbAuthRateError() {
    const error = new Error('Sign-in refresh temporarily rate-limited. Reopen Invoice Generator after a short pause.');
    error.httpStatus = 429;
    return error;
  }

  async function bbRefreshSession() {
    if (bbAuthRefresh) return bbAuthRefresh;
    const requested = bbReadSession();
    const rotate = async () => {
      const current = bbReadSession();
      if (!current?.refresh_token || !requested?.refresh_token ||
          current.user?.id !== requested.user?.id) {
        throw new Error('Please sign in to BIG BROTHER again.');
      }
      if (Number(current.expires_at || 0) > Math.floor(Date.now() / 1000) + 30) {
        bbSession = current;
        return current;
      }
      let sharedUntil = 0;
      try { sharedUntil = Number(localStorage.getItem(BB_REFRESH_COOLDOWN)) || 0; } catch (_) {}
      if (Date.now() < Math.max(bbRefreshCooldownUntil, sharedUntil)) throw bbAuthRateError();
      const response = await fetch(
        BB_SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token',
        {
          method: 'POST',
          headers: { apikey: BB_SUPABASE_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: current.refresh_token }),
          cache: 'no-store'
        }
      );
      if (response.status === 429) {
        const header = response.headers.get('Retry-After');
        const seconds = header && Number.isFinite(Number(header)) ? Number(header) * 1000 : 0;
        const dateDelay = header ? Date.parse(header) - Date.now() : 0;
        bbRefreshCooldownUntil = Date.now() + Math.max(30000, seconds, dateDelay || 0);
        try { localStorage.setItem(BB_REFRESH_COOLDOWN, String(bbRefreshCooldownUntil)); } catch (_) {}
      }
      const newest = bbReadSession();
      if (!newest?.access_token || newest.user?.id !== current.user?.id) {
        throw new Error('Sign-in session changed. Reopen Invoice Generator.');
      }
      if (newest.refresh_token !== current.refresh_token) {
        if (Number(newest.expires_at || 0) > Math.floor(Date.now() / 1000) + 30) {
          bbSession = newest;
          return newest;
        }
        throw new Error('Sign-in session changed. Reopen Invoice Generator.');
      }
      if (response.status === 429) throw bbAuthRateError();
      const next = await bbParseResponse(response);
      const latest = bbReadSession();
      if (!latest || latest.refresh_token !== current.refresh_token) {
        throw new Error('Sign-in session changed. Reopen Invoice Generator.');
      }
      bbSaveSession(next);
      bbRefreshCooldownUntil = 0;
      try { localStorage.removeItem(BB_REFRESH_COOLDOWN); } catch (_) {}
      return next;
    };
    bbAuthRefresh = Promise.resolve().then(() => navigator.locks?.request
      ? navigator.locks.request(BB_REFRESH_LOCK, rotate)
      : rotate());
    try { return await bbAuthRefresh; } finally { bbAuthRefresh = null; }
  }

  async function bbEnsureSession() {
    bbSession = bbReadSession();
    if (!bbSession?.access_token) {
      throw new Error('Please sign in to BIG BROTHER first from the Clients Editor.');
    }

    if (
      bbSession.expires_at &&
      Number(bbSession.expires_at) < Math.floor(Date.now() / 1000) + 30
    ) {
      await bbRefreshSession();
    }

    return bbSession;
  }

  async function bbRpc(functionName, args = {}) {
    await bbEnsureSession();

    const response = await fetch(
      BB_SUPABASE_URL + '/rest/v1/rpc/' + functionName,
      {
        method: 'POST',
        headers: {
          apikey: BB_SUPABASE_KEY,
          Authorization: 'Bearer ' + bbSession.access_token,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(args || {}),
        cache: 'no-store'
      }
    );

    return bbParseResponse(response);
  }

  function bbShowDatabaseError(error) {
    console.error('BIG BROTHER Supabase:', error);
    const status = document.getElementById('customerStatus');
    if (status) {
      status.textContent = error?.message || 'Could not connect to BIG BROTHER Database.';
      status.style.color = '#b42318';
    }
  }

  function bbNormalizeCustomer(row, fallbackLocationCode = '') {
    const locationCode = String(row?.locationCode || fallbackLocationCode || '').trim();
    const location = locations.find(item => item.locationCode === locationCode);

    return {
      customerId: String(row?.customerId || '').trim(),
      name: String(row?.name || '').trim(),
      phone: String(row?.phone || '').trim(),
      address: String(row?.address || '').trim(),
      locationCode,
      locationName: String(row?.locationName || location?.locationName || locationCode || '').trim(),
      googleMapsLink: String(row?.googleMapsLink || '').trim(),
      latitude: row?.latitude ?? null,
      longitude: row?.longitude ?? null,
      deliveryLocationNote: String(row?.deliveryLocationNote || '').trim(),
      creditTermType: String(row?.creditTermType || 'DAYS').trim().toUpperCase(),
      creditTermValue: Number.isFinite(Number(row?.creditTermValue)) ? Number(row.creditTermValue) : 4
    };
  }

  window.bbGetSelectedCustomerCreditTerm = function bbGetSelectedCustomerCreditTerm() {
    const selected = bbSelectedCustomerId
      ? customers.find(item => item.customerId === bbSelectedCustomerId)
      : null;
    return {
      type: String(selected?.creditTermType || 'DAYS').toUpperCase(),
      value: Number.isFinite(Number(selected?.creditTermValue))
        ? Number(selected.creditTermValue)
        : 4
    };
  };

  function bbMergeCustomerIntoPool(customer) {
    if (!customer?.customerId) return;
    const index = customers.findIndex(item => item.customerId === customer.customerId);
    if (index >= 0) customers[index] = customer;
    else customers.push(customer);
  }

  function bbCurrentBatchLocationCode() {
    return String(
      currentLocationCode ||
      document.getElementById('mainLocation')?.value ||
      ''
    ).trim();
  }

  function bbCustomerLocationMismatch(customer) {
    const batchLocation = bbCurrentBatchLocationCode();
    const customerLocation = String(customer?.locationCode || '').trim();

    if (!batchLocation || !customerLocation || batchLocation === customerLocation) return '';

    const customerLabel =
      String(customer?.locationName || customerLocation).trim() ||
      customerLocation;

    return ' • Customer location: ' + customerLabel + ' (' + customerLocation + ')' +
      ' • Batch location: ' + batchLocation;
  }

  let bbLastCustomerLocationAlertKey = '';
  let bbLastCustomerLocationAlertAt = 0;
  // A successful Complete must never reopen the location advisory during
  // the saved-invoice reset or through delayed customer selection callbacks.
  // The next genuine customer selection re-enables the normal pre-save alert.
  let bbPostSaveLocationAlertSuppressed = false;

  // Never persist this convenience preference across Generator visits.
  // Also clear it when a suspended page is restored from browser back/forward cache.
  function bbResetVisitLocationAlertChoice() {
    const checkbox = document.getElementById('bbInvoiceSkipOtherLocationAlert');
    if (checkbox) checkbox.checked = false;
    bbLastCustomerLocationAlertKey = '';
    bbLastCustomerLocationAlertAt = 0;
    bbPostSaveLocationAlertSuppressed = false;
  }
  bbResetVisitLocationAlertChoice();

  // COMPLETE INTENT MUST BE CAPTURED BEFORE BLUR/CHANGE ON CUSTOMER NAME.
  // The Complete button may validate an incomplete form and focus/open the
  // Payment Method picker. That focus change can trigger the old customer
  // change handler before bbInvoiceSaving is set. Location alerts belong to
  // customer selection only, never the Complete action (checked or unchecked).
  function bbSuppressLocationAlertOnCompleteIntent(event) {
    if (!event?.target?.closest?.('.complete-btn')) return;
    bbPostSaveLocationAlertSuppressed = true;
    bbLastCustomerLocationAlertKey = '';
    bbLastCustomerLocationAlertAt = 0;
    const oldAlert = document.getElementById('bbCustomerLocationAlert');
    if (oldAlert) oldAlert.hidden = true;
  }
  // Capture before the browser moves focus and dispatches change/blur.
  document.addEventListener('pointerdown', bbSuppressLocationAlertOnCompleteIntent, true);
  document.addEventListener('mousedown', bbSuppressLocationAlertOnCompleteIntent, true);
  document.addEventListener('touchstart', bbSuppressLocationAlertOnCompleteIntent, {capture:true,passive:true});
  // Keyboard activation and programmatic click fallbacks.
  document.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      bbSuppressLocationAlertOnCompleteIntent(event);
    }
  }, true);
  document.addEventListener('click', bbSuppressLocationAlertOnCompleteIntent, true);

  window.addEventListener('pagehide', bbResetVisitLocationAlertChoice);
  window.addEventListener('pageshow', event => {
    if (event.persisted) bbResetVisitLocationAlertChoice();
  });
  // Only genuine customer entry re-arms the location advisory for the next invoice.
  // Programmatic input events emitted while resetting a saved form cannot do that.
  document.getElementById('customerName')?.addEventListener('input', event => {
    if (event.isTrusted && String(event.currentTarget?.value || '').trim()) {
      bbPostSaveLocationAlertSuppressed = false;
    }
  }, true);
  document.getElementById('customerOptions')?.addEventListener('pointerdown', event => {
    if (event.isTrusted) bbPostSaveLocationAlertSuppressed = false;
  }, true);

  function bbLocationLabel(code, fallbackName = '') {
    const wanted = String(code || '').trim();
    const match = locations.find(item =>
      String(item?.locationCode || '').trim() === wanted
    );
    const name = String(
      fallbackName ||
      match?.locationName ||
      wanted
    ).trim();

    if (!wanted) return name || 'Unknown location';
    if (!name || name === wanted) return wanted;
    return name + ' [' + wanted + ']';
  }


  function bbEnsureCustomerLocationAlert() {
    let overlay = document.getElementById('bbCustomerLocationAlert');
    if (overlay) return overlay;

    const style = document.createElement('style');
    style.id = 'bbCustomerLocationAlertStyle';
    style.textContent = [
      '#bbCustomerLocationAlert{position:fixed;inset:0;z-index:1000000;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(13,31,52,.50);backdrop-filter:blur(2px)}',
      '#bbCustomerLocationAlert[hidden]{display:none!important}',
      '#bbCustomerLocationAlert .bb-location-alert-card{width:min(460px,calc(100vw - 28px));background:#fff;border:1px solid #efc56f;border-radius:17px;box-shadow:0 24px 65px rgba(16,42,72,.28);overflow:hidden;font-family:Arial,"Noto Sans Khmer","Khmer OS System",sans-serif;color:#17324d}',
      '#bbCustomerLocationAlert .bb-location-alert-head{display:flex;align-items:center;justify-content:center;gap:9px;padding:14px 16px 10px;background:#fff8e9;color:#9a5a00}',
      '#bbCustomerLocationAlert .bb-location-alert-icon{font-size:25px;line-height:1}',
      '#bbCustomerLocationAlert .bb-location-alert-head strong{font-size:14px;font-weight:900}',
      '#bbCustomerLocationAlert .bb-location-alert-body{padding:18px 20px 16px;text-align:center}',
      '#bbCustomerLocationAlert .bb-location-alert-message{margin:0;font-size:16px;line-height:1.75;color:#263b53;font-weight:800}',
      '#bbCustomerLocationAlert .bb-location-alert-actions{display:grid;grid-template-columns:1fr 1fr;gap:9px;padding:0 16px 16px}',
      '#bbCustomerLocationAlert .bb-location-alert-btn{min-height:44px;border-radius:10px;padding:8px 12px;font-size:12px;font-weight:900;cursor:pointer}',
      '#bbCustomerLocationAlert .bb-location-alert-no{border:1px solid #d4dde8;background:#fff;color:#53667b}',
      '#bbCustomerLocationAlert .bb-location-alert-yes{border:0;background:#17457a;color:#fff}',
      '#bbCustomerLocationAlert .bb-location-alert-btn small{display:block;margin-top:2px;font-size:8px;font-weight:800;opacity:.78}',
      '@media(max-width:640px){#bbCustomerLocationAlert{align-items:center!important;justify-content:center!important;padding:14px!important}#bbCustomerLocationAlert .bb-location-alert-card{width:min(420px,100%);border-radius:15px}#bbCustomerLocationAlert .bb-location-alert-body{padding:17px 16px 14px}#bbCustomerLocationAlert .bb-location-alert-message{font-size:15px;line-height:1.8}#bbCustomerLocationAlert .bb-location-alert-actions{grid-template-columns:1fr 1fr;padding:0 12px 13px}#bbCustomerLocationAlert .bb-location-alert-btn{min-height:46px}}'
    ].join('');
    document.head.appendChild(style);

    overlay = document.createElement('div');
    overlay.id = 'bbCustomerLocationAlert';
    overlay.hidden = true;
    overlay.innerHTML =
      '<div class="bb-location-alert-card" role="alertdialog" aria-modal="true" aria-labelledby="bbLocationAlertTitle" aria-describedby="bbLocationAlertMessage">' +
        '<div class="bb-location-alert-head">' +
          '<div class="bb-location-alert-icon">⚠️</div>' +
          '<strong id="bbLocationAlertTitle">Location Alert</strong>' +
        '</div>' +
        '<div class="bb-location-alert-body">' +
          '<p id="bbLocationAlertMessage" class="bb-location-alert-message">អ្នកបានជ្រើសរើសឈ្មោះអតិថិជនដែលខុសពី ទីតាំងស្តុក។ តើអ្នកគិតច្បាស់រឺនៅ?</p>' +
        '</div>' +
        '<div class="bb-location-alert-actions">' +
          '<button type="button" class="bb-location-alert-btn bb-location-alert-no" id="bbLocationAlertNo">No<small>Choose customer again</small></button>' +
          '<button type="button" class="bb-location-alert-btn bb-location-alert-yes" id="bbLocationAlertYes">Yes<small>Continue invoice</small></button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(overlay);

    const continueInvoice = () => {
      overlay.hidden = true;
      setTimeout(() => {
        try {
          document.getElementById('productSearch')?.focus({ preventScroll: true });
        } catch (_) {
          document.getElementById('productSearch')?.focus();
        }
      }, 40);
    };

    const chooseCustomerAgain = () => {
      overlay.hidden = true;
      bbLastCustomerLocationAlertKey = '';
      bbLastCustomerLocationAlertAt = 0;
      bbSelectedCustomerId = '';
      bbSelectedCustomerLocationCode = '';

      const name = document.getElementById('customerName');
      const phone = document.getElementById('customerPhone');
      const address = document.getElementById('customerAddress');
      const options = document.getElementById('customerOptions');
      const status = document.getElementById('customerStatus');

      if (name) name.value = '';
      if (phone) phone.value = '';
      if (address) address.value = '';
      if (options) options.style.display = 'none';

      try {
        loadCustomerPrices('');
      } catch (_) {}

      if (status) {
        status.textContent = 'Choose the customer name again.';
        status.style.color = '#b7791f';
      }

      setTimeout(() => {
        try {
          name?.focus({ preventScroll: true });
        } catch (_) {
          name?.focus();
        }
      }, 40);
    };

    document.getElementById('bbLocationAlertYes')?.addEventListener('click', continueInvoice);
    document.getElementById('bbLocationAlertNo')?.addEventListener('click', chooseCustomerAgain);

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !overlay.hidden) {
        event.preventDefault();
        chooseCustomerAgain();
      }
    });

    return overlay;
  }

  function bbShowCustomerLocationAlert(customer) {
    // This is a pre-save customer-selection hint ONLY. Never show it while
    // completing a saved invoice or resetting the form for the next invoice.
    // Independent of the "don't repeat" checkbox.
    if (window.bbInvoiceSaving === true ||
        window.bbInvoiceResettingAfterSave === true ||
        bbPostSaveLocationAlertSuppressed) {
      return false;
    }
    const batchLocationCode = bbCurrentBatchLocationCode();
    const customerLocationCode = String(customer?.locationCode || '').trim();
    const batchId = String(document.getElementById('batchNumber')?.value || '').trim();

    if (
      !batchId ||
      !batchLocationCode ||
      !customerLocationCode ||
      batchLocationCode === customerLocationCode
    ) {
      return false;
    }

    // User opt-out is limited to THIS loaded Invoice Generator document.
    // Never use localStorage/sessionStorage: exiting/reopening resets it.
    // Only the advisory location popup is suppressed; authoritative
    // customer IDs, batch stock sources and all invoice validations remain.
    if (document.getElementById('bbInvoiceSkipOtherLocationAlert')?.checked === true) {
      bbLastCustomerLocationAlertKey = '';
      bbLastCustomerLocationAlertAt = 0;
      return false;
    }

    const key = [
      batchId,
      String(customer?.customerId || customer?.name || '').trim(),
      customerLocationCode,
      batchLocationCode
    ].join('|');

    const now = Date.now();
    if (
      key === bbLastCustomerLocationAlertKey &&
      now - bbLastCustomerLocationAlertAt < 1200
    ) {
      return true;
    }

    bbLastCustomerLocationAlertKey = key;
    bbLastCustomerLocationAlertAt = now;

    const overlay = bbEnsureCustomerLocationAlert();
    overlay.hidden = false;

    setTimeout(() => {
      document.getElementById('bbLocationAlertYes')?.focus();
    }, 30);

    return true;
  }

  function bbFindSelectedCustomer() {
    const typed = String(document.getElementById('customerName')?.value || '').trim();
    if (!typed) return null;

    if (bbSelectedCustomerId) {
      const selected = customers.find(c => c.customerId === bbSelectedCustomerId);
      if (selected && selected.name.toLowerCase() === typed.toLowerCase()) return selected;
    }

    const matches = customers.filter(
      c => String(c.name || '').trim().toLowerCase() === typed.toLowerCase()
    );
    return matches.length === 1 ? matches[0] : null;
  }

  function bbSalespersonStaffId() {
    const batchId = String(document.getElementById('batchNumber')?.value || '').trim();
    if (batchId) {
      // Do not silently assign batch invoices to the permanent location owner.
      const assigned = typeof getSelectedSimpleBatch === 'function'
        ? getSelectedSimpleBatch() : null;
      return assigned?.batchId === batchId
        ? String(assigned.salesmanStaffId || '').trim() : '';
    }
    const code = String(
      currentLocationCode || document.getElementById('mainLocation')?.value || ''
    ).trim();
    const typed = String(document.getElementById('salesName')?.value || '').trim();
    const location = locations.find(l => l.locationCode === code);

    if (
      location &&
      location.salespersonStaffId &&
      typed &&
      typed.toLowerCase() === String(location.salespersonName || '').trim().toLowerCase()
    ) {
      return location.salespersonStaffId;
    }
    return '';
  }

  /* -----------------------------
     Invoice number sequence
     - Direct Sale: fetch the highest saved direct invoice + 1 on entry/reset.
       Manual paper numbers do not become a local automatic sequence.
     - Batch Sale: existing batch sequence and paper-range rules remain.
     - Duplicate rule: invoice number + customer ID across all sale types.
  ----------------------------- */
  const BB_INVOICE_SEQUENCE_PREFIX = 'BB_INVOICE_SEQUENCE_V1_';

  function bbInvoiceSequenceKey() {
    const session = bbReadSession();
    const account = String(
      session?.user?.id ||
      session?.user?.email ||
      'shared'
    ).trim();
    return BB_INVOICE_SEQUENCE_PREFIX + account;
  }

  function bbReadInvoiceSequence() { return null; }
  function bbWriteManualInvoiceSequence() {}
  function bbManualInvoiceSequenceNo() {
    try { localStorage.removeItem(bbInvoiceSequenceKey()); } catch (_) {}
    return '';
  }

  window.bbClearManualInvoiceSequence = function bbClearManualInvoiceSequence() {
    try{
      localStorage.removeItem(bbInvoiceSequenceKey());
    }catch(_){}
  };

  function bbTrackManualInvoiceNumber() {
    const input = document.getElementById('invoiceNumber');
    if (!input || input.dataset.bbInvoiceSequenceBound === '1') return;

    input.dataset.bbInvoiceSequenceBound = '1';

    input.addEventListener('input', function () {
      const value = String(input.value || '').trim();
      if (
        value &&
        value !== 'Loading...' &&
        value !== 'Unavailable'
      ) {
        bbWriteManualInvoiceSequence(value);
      }
    });
  }

  /* -----------------------------
     Invoice number
  ----------------------------- */
  let bbDirectSequenceRequest = 0;
  window.loadNextInvoiceNumber = async function loadNextInvoiceNumberSupabase() {
    const input = document.getElementById('invoiceNumber');
    const batchAtRequest=document.getElementById('batchNumber')?.value||'';
    const request = ++bbDirectSequenceRequest;
    const manualInvoiceNo = bbManualInvoiceSequenceNo();

    if (manualInvoiceNo) {
      setInvoiceNumber(manualInvoiceNo);
      return manualInvoiceNo;
    }

    if (input) input.value = 'Loading...';
    const stillCurrent = () => request===bbDirectSequenceRequest &&
      (document.getElementById('batchNumber')?.value||'')===batchAtRequest &&
      (!input || input.value==='Loading...');

    try {
      const data = await bbRpc('bb_sales_next_invoice_no');
      if (!data?.success || !data.invoiceNo) throw new Error('Could not get the next Invoice No.');
      if(!stillCurrent())return;
      setInvoiceNumber(data.invoiceNo);
      return data.invoiceNo;
    } catch (error) {
      if(!stillCurrent())return;
      if (input) input.value = 'Unavailable';
      bbShowDatabaseError(error);
      throw error;
    }
  };

  /* -----------------------------
     Master bootstrap
  ----------------------------- */
  window.loadInvoiceBootstrapFast = async function loadInvoiceBootstrapFastSupabase() {
    if (bbBootstrapPromise) return bbBootstrapPromise;

    const searchInput = document.getElementById('productSearch');
    const noteSelect = document.getElementById('noteTemplate');
    const bankSelect = document.getElementById('bankingDetails');

    if (searchInput) {
      searchInput.disabled = true;
      searchInput.placeholder = 'Loading invoice data...';
    }
    if (noteSelect) {
      noteSelect.disabled = true;
      noteSelect.innerHTML = '<option value="">Loading notes...</option>';
    }
    if (bankSelect) {
      bankSelect.disabled = true;
      bankSelect.innerHTML = '<option value="">Loading banking details...</option>';
    }

    bbBootstrapPromise = (async () => {
      try {
        const data = await bbRpc('bb_sales_invoice_bootstrap');
        if (!data?.success) throw new Error('Invoice database bootstrap failed.');

        const rawLocationMap = new Map(
          (Array.isArray(data.locations) ? data.locations : []).map(row => [
            String(row.locationCode || '').trim(),
            String(row.salespersonStaffId || '').trim()
          ])
        );

        // Bootstrap already includes all current selling-unit definitions.
        // An empty array is authoritative: do not query one product at a time.
        window.BB_INVOICE_SELLING_UNITS_BOOTSTRAP_COMPLETE =
          Array.isArray(data.sellingUnits);
        window.BB_INVOICE_SELLING_UNITS =
          Array.isArray(data.sellingUnits)
            ? data.sellingUnits.map(row => ({
                sellingUnitId: Number(row.sellingUnitId || 0),
                targetType: String(row.targetType || '').trim().toUpperCase(),
                targetCode: String(row.targetCode || '').trim(),
                sellingUnitName: String(row.sellingUnitName || '').trim(),
                baseUnitName: String(row.baseUnitName || '').trim(),
                baseQty: Number(row.baseQty || 0),
                sortOrder: Number(row.sortOrder || 10)
              })).filter(row =>
                row.targetType &&
                row.targetCode &&
                row.sellingUnitName &&
                row.baseQty > 0
              )
            : [];

        bbAuthorizedLocations = new Set((data.locations || []).filter(row=>row.active===true || String(row.active).toLowerCase()==='true').map(row=>String(row.locationCode||'').trim()));
        if (!applyInvoiceBootstrapFast(data)) {
          throw new Error('Could not apply invoice database data.');
        }

        locations.forEach(location => {
          location.salespersonStaffId = rawLocationMap.get(location.locationCode) || '';
        });

        const status = document.getElementById('customerStatus');
        if (status && !currentLocationCode) {
          status.textContent = 'Supabase ready • select a Main Location.';
          status.style.color = '#2f855a';
        }

        return data;
      } catch (error) {
        if (searchInput) {
          searchInput.disabled = true;
          searchInput.placeholder = 'Database unavailable';
        }
        bbShowDatabaseError(error);
        throw error;
      } finally {
        bbBootstrapPromise = null;
      }
    })();

    return bbBootstrapPromise;
  };

  /* Legacy fallback names now point to the same Supabase bootstrap. */
  window.loadLocations = function () { return loadInvoiceBootstrapFast(); };
  window.loadNoteTemplates = function () { return loadInvoiceBootstrapFast(); };
  window.loadBankingDetails = function () { return loadInvoiceBootstrapFast(); };
  window.loadProducts = function () { return loadInvoiceBootstrapFast(); };

  /* -----------------------------
     Customers by Location + Global Search Fallback
  ----------------------------- */
  /* Smart customer suggestions, using only the currently authorized/loaded rows.
     Normalized matching is deliberately NOT used for customer identity or pricing. */
  function bbCustomerSearchText(value) {
    return String(value ?? '').normalize('NFKC').toLowerCase()
      .replace(/[០-៩]/g, d => String(d.charCodeAt(0) - 0x17e0))
      .replace(/\p{Cf}/gu, '')
      .replace(/[\p{P}\p{S}\s\p{Z}]+/gu, ' ').trim();
  }

  function bbCustomerSearchParts(value) {
    const text = bbCustomerSearchText(value);
    return {compact:text.replace(/ /g,''), words:text ? text.split(' ') : []};
  }

  // Bounded optimal-string-alignment edit distance: insertion, deletion,
  // substitution or adjacent transposition. Unicode code points retain Khmer marks.
  function bbCustomerEditDistance(a, b, limit) {
    const x = Array.from(a), y = Array.from(b);
    if (Math.abs(x.length-y.length)>limit) return limit+1;
    let prev2 = null, prev = Array.from({length:y.length+1}, (_,j)=>j);
    for (let i=1;i<=x.length;i++) {
      const row = [i];
      let min = i;
      for (let j=1;j<=y.length;j++) {
        row[j]=Math.min(prev[j]+1,row[j-1]+1,prev[j-1]+(x[i-1]===y[j-1]?0:1));
        if (i>1 && j>1 && x[i-1]===y[j-2] && x[i-2]===y[j-1]) {
          row[j]=Math.min(row[j],prev2[j-2]+1);
        }
        min=Math.min(min,row[j]);
      }
      if (min>limit) return limit+1;
      prev2=prev;prev=row;
    }
    return prev[y.length];
  }

  function bbCustomerFuzzyQuality(a,b) {
    const n=Array.from(a).length, m=Array.from(b).length;
    // No fuzzy matching for short input or identifiers/phone numbers.
    if(n<5 || !/\p{L}/u.test(a) || /\p{N}/u.test(a)) return 0;
    const limit=n>=8?2:1;
    const d=bbCustomerEditDistance(a,b,limit);
    const similarity=1-d/Math.max(n,m);
    return d<=limit && similarity>=0.72 ? similarity : 0;
  }

  function bbCustomerRank(customer, query) {
    const q=query.compact;
    if(!q)return null;
    const name=bbCustomerSearchParts(customer?.name);
    const code=bbCustomerSearchParts(customer?.customerId).compact;
    const phone=bbCustomerSearchParts(customer?.phone).compact;
    const address=bbCustomerSearchParts(customer?.address).compact;
    if(name.compact===q)return {score:1000,kind:'name'};
    if(name.compact.startsWith(q))return {score:950,kind:'name'};
    if(name.words.some(w=>w.startsWith(q)))return {score:900,kind:'name'};
    if(name.compact.includes(q))return {score:850,kind:'name'};
    if(query.words.length>1 && query.words.every(w=>name.words.some(n=>n.startsWith(w))))
      return {score:875,kind:'name'};
    if(code===q || phone===q)return {score:800,kind:'detail'};
    if(code.startsWith(q) || phone.startsWith(q))return {score:780,kind:'detail'};
    if(code.includes(q) || phone.includes(q))return {score:760,kind:'detail'};

    let quality=bbCustomerFuzzyQuality(q,name.compact);
    if(query.words.length===1){
      for(const word of name.words)quality=Math.max(quality,bbCustomerFuzzyQuality(q,word));
    }else{
      // Reordered multi-word misspellings can match when each word has a
      // separate plausible counterpart. Exact/prefix words anchor the match.
      const available=name.words.slice();let total=0,matched=true,anchor=false;
      for(const word of query.words){
        let best=0,bestIndex=-1;
        for(let i=0;i<available.length;i++){
          const value=available[i];
          const score=value===word?1:value.startsWith(word)?0.99:bbCustomerFuzzyQuality(word,value);
          if(score>best){best=score;bestIndex=i;}
        }
        if(bestIndex<0){matched=false;break;}
        if(best>=0.99)anchor=true;
        total+=best;available.splice(bestIndex,1);
      }
      if(matched&&anchor)quality=Math.max(quality,total/query.words.length);
    }
    if(quality>0)return {score:600+Math.round(quality*100),kind:'fuzzy'};
    if(address.includes(q))return {score:400,kind:'address'};
    return null;
  }

  function bbRankCustomerMatches(rows, query) {
    return rows.map((customer,index)=>({customer,index,match:bbCustomerRank(customer,query)}))
      .filter(row=>row.match)
      .sort((a,b)=>b.match.score-a.match.score || a.index-b.index);
  }

  // Highlight literal/normalized fragments with text nodes only (no HTML input).
  function bbHighlightCustomerName(element, value, query, kind) {
    const original=String(value ?? '');
    if(kind!=='name'){element.textContent=original;return;}
    let compact='', offset=0;const map=[];
    for(const char of original){
      const normalized=bbCustomerSearchParts(char).compact;
      for(let i=0;i<normalized.length;i++)map.push([offset,offset+char.length]);
      compact+=normalized;offset+=char.length;
    }
    const ranges=[];
    const add=word=>{
      const index=compact.indexOf(word);
      if(index>=0&&word.length&&map[index+word.length-1])
        ranges.push([map[index][0],map[index+word.length-1][1]]);
    };
    if(compact.includes(query.compact))add(query.compact);
    else for(const word of query.words)add(word);
    if(!ranges.length){element.textContent=original;return;}
    ranges.sort((a,b)=>a[0]-b[0]);
    const merged=[];
    for(const range of ranges){
      const last=merged[merged.length-1];
      if(last&&range[0]<=last[1])last[1]=Math.max(last[1],range[1]);
      else merged.push(range);
    }
    let cursor=0;
    for(const [start,end] of merged){
      element.appendChild(document.createTextNode(original.slice(cursor,start)));
      const mark=document.createElement('mark');
      mark.style.cssText='background:#fff0b6;color:inherit;padding:0;border-radius:2px';
      mark.textContent=original.slice(start,end);element.appendChild(mark);cursor=end;
    }
    element.appendChild(document.createTextNode(original.slice(cursor)));
  }

  function bbRenderCustomerMatches(query) {
    const list = document.getElementById('customerOptions');
    if (!list) return;

    const search = bbCustomerSearchParts(query);
    const q = search.compact;
    // Never show old/local customer suggestions when the next invoice field is blank.
    if (!q) {
      list.innerHTML = '';
      list.style.display = 'none';
      bbCustomerSearchToken++;
      bbGlobalCustomers = [];
      return;
    }

    const localMatches = bbRankCustomerMatches(bbLocationCustomers,search);
    const localIds = new Set(localMatches.map(row => row.customer.customerId));
    const globalMatches = bbRankCustomerMatches(bbGlobalCustomers.filter(customer =>
      customer.locationCode !== currentLocationCode && !localIds.has(customer.customerId)
    ),search);

    const matches = [...localMatches.slice(0,12), ...globalMatches.slice(0,12)];

    list.innerHTML = '';

    matches.forEach(({customer,match}) => {
      const option = document.createElement('div');
      option.className = 'customer-option';

      const name = document.createElement('div');
      name.className = 'customer-option-name';
      bbHighlightCustomerName(name,customer.name,search,match.kind);
      if(match.kind==='fuzzy')option.dataset.bbSuggestedCustomer='1';

      const details = document.createElement('div');
      details.className = 'customer-option-details';

      const locationText = customer.locationCode
        ? ((customer.locationName || customer.locationCode) + ' [' + customer.locationCode + ']')
        : '';

      details.textContent = [
        customer.customerId,
        customer.phone,
        locationText,
        customer.address
      ].filter(Boolean).join(' • ') || 'No customer details';
      if(match.kind==='fuzzy')details.textContent='Suggested match • '+details.textContent;

      option.appendChild(name);
      option.appendChild(details);

      option.addEventListener('mousedown', event => {
        event.preventDefault();
        window.selectCustomer(customer);
      });

      list.appendChild(option);
    });

    const action=document.createElement('button');
    action.type='button';action.className='customer-option bb-other-location-search';
    action.style.cssText='width:100%;text-align:left;border:0;border-top:1px solid #d5e2ef;background:#eef5ff;color:#18518c;padding:10px;font-weight:700;cursor:pointer';
    action.textContent=bbOtherSearchStatus==='loading'?'Searching other locations…':bbOtherSearchStatus==='error'?'Retry Search Other Locations':bbOtherSearchStatus==='done'?(globalMatches.length?'Search Other Locations again':'No other-location matches · Search again'):'Search Other Locations';
    action.disabled=q.length<2||bbOtherSearchStatus==='loading'||!bbAuthorizedLocations.has(currentLocationCode);
    action.addEventListener('mousedown',event=>{event.preventDefault();if(!action.disabled)action.click()});
    action.addEventListener('click',()=>{
      if(action.disabled)return;
      const typed=String(document.getElementById('customerName')?.value||'').trim();
      if(typed.length<2)return;
      bbOtherSearchStatus='loading';
      bbGlobalCustomers=[];
      const token=++bbCustomerSearchToken;
      bbRenderCustomerMatches(typed);
      void bbSearchCustomersGlobally(typed,token);
    });
    list.appendChild(action);
    list.style.display='block';
  }

  async function bbSearchCustomersGlobally(query, token) {
    try {
      const locationCode=currentLocationCode;
      if(!bbAuthorizedLocations.has(locationCode))throw Error('Select an assigned location first.');
      let data;
      try{
        data=await bbRpc('bb_sales_search_other_location_customers_v2',{p_query:query,p_location_code:locationCode,p_limit:12});
      }catch(error){
        // Older Local Brain installations can retain the existing explicit
        // global search until their matching read-only SQL upgrade arrives.
        if(error?.httpStatus!==404)throw error;
        data=await bbRpc('bb_sales_search_customers',{p_query:query,p_limit:20});
      }
      if(locationCode!==currentLocationCode)return;

      if (token !== bbCustomerSearchToken) return;

      const inputValue = String(document.getElementById('customerName')?.value || '').trim();
      if (inputValue.toLowerCase() !== String(query || '').trim().toLowerCase()) return;

      bbGlobalCustomers = (Array.isArray(data?.customers) ? data.customers : [])
        .map(row => bbNormalizeCustomer(row))
        .filter(row => row.customerId && row.name);

      bbGlobalCustomers=bbGlobalCustomers.filter(row=>row.locationCode!==currentLocationCode);
      bbOtherSearchStatus='done';
      if(document.activeElement===document.getElementById('customerName'))bbRenderCustomerMatches(query);
    } catch (error) {
      if (token !== bbCustomerSearchToken) return;
      bbOtherSearchStatus='error';
      if(document.activeElement===document.getElementById('customerName'))bbRenderCustomerMatches(query);
      console.warn('BIG BROTHER customer global search:', error);
    }
  }

  window.showCustomerOptions = function showCustomerOptionsSupabase() {
    const input = document.getElementById('customerName');
    const list = document.getElementById('customerOptions');
    if (!input || !list) return;

    const query = String(input.value || '').trim();
    if(query.toLowerCase()!==bbOtherSearchQuery){
      bbCustomerSearchToken++;
      bbGlobalCustomers=[];
      bbOtherSearchStatus='';
      bbOtherSearchQuery=query.toLowerCase();
    }
    bbRenderCustomerMatches(query);
  };

  window.loadCustomersByLocation = async function loadCustomersByLocationSupabase(locationCode) {
    const status = document.getElementById('customerStatus');
    const list = document.getElementById('customerOptions');
    const code = String(locationCode || '').trim();
    const token = ++locationRequestToken;

    bbLocationCustomers=[];
    customers=[];
    locationCustomersLoaded=false;
    bbSelectedCustomerId = '';
    bbSelectedCustomerLocationCode = '';
    bbGlobalCustomers = [];
    bbCustomerSearchToken++;
    bbOtherSearchQuery='';
    bbOtherSearchStatus='';
    if(!code||!bbAuthorizedLocations.has(code))return;

    if (status) {
      status.textContent = 'Loading customers...';
      status.style.color = '#718096';
    }
    if (list) {
      list.innerHTML = '';
      list.style.display = 'none';
    }

    try {
      const scope=bbPriceIdentity();
      const rows=await bbCustomerListForLocation(code,scope);
      if (token !== locationRequestToken || scope!==bbPriceIdentity() ||
          !bbAuthorizedLocations.has(code)) return;
      bbLocationCustomers=rows.slice();

      customers = bbLocationCustomers.slice();

      locationCustomersLoaded = true;
      renderCustomerOptionsBase();
      if(document.activeElement===document.getElementById('customerName')&&document.getElementById('customerName')?.value.trim())window.showCustomerOptions();

      if (status) {
        status.textContent = bbLocationCustomers.length
          ? bbLocationCustomers.length + ' customers loaded for ' + code +
            ' • Search Other Locations on demand.'
          : 'No customers found here • Search Other Locations on demand.';
        status.style.color = bbLocationCustomers.length ? '#2f855a' : '#b7791f';
      }
    } catch (error) {
      if (token !== locationRequestToken) return;
      locationCustomersLoaded = false;
      bbShowDatabaseError(error);
    }
  };

  // Customer names and identity metadata are master data, not transactional
  // balances. Cache once per authorized location for this authenticated page.
  // Never reuse persisted rows across a page reload or user/project change.
  const bbCustomerLists=new Map();
  let bbCustomerListScope='';
  async function bbCustomerListForLocation(code,scope){
    if(!scope||!bbAuthorizedLocations.has(code))throw Error('Select an assigned location while signed in.');
    if(scope!==bbCustomerListScope){bbCustomerLists.clear();bbCustomerListScope=scope;}
    if(bbCustomerLists.has(code))return bbCustomerLists.get(code);
    const pending=(async()=>{
      const data=await bbRpc('bb_sales_customers_by_location',{p_location_code: code});
      if(!Array.isArray(data?.customers))throw Error('Customer list unavailable.');
      return data.customers.map(row=>bbNormalizeCustomer(row,code))
        .filter(row=>row.customerId&&row.name&&row.locationCode===code);
    })();
    bbCustomerLists.set(code,pending);
    try{return await pending;}
    catch(error){if(bbCustomerLists.get(code)===pending)bbCustomerLists.delete(code);throw error;}
  }
  window.bbInvalidateCustomerList=function(locationCode){
    bbCustomerLists.delete(String(locationCode||'').trim());
  };

  window.fillCustomerInformation = function fillCustomerInformationSupabase() {
    const input = document.getElementById('customerName');
    const typed = String(input?.value || '').trim();

    if (!typed) {
      bbSelectedCustomerId = '';
      bbSelectedCustomerLocationCode = '';
      return;
    }

    const matches = customers.filter(
      item => String(item.name || '').toLowerCase() === typed.toLowerCase()
    );

    const customer = matches.length === 1
      ? matches[0]
      : (bbSelectedCustomerId
          ? customers.find(item =>
              item.customerId === bbSelectedCustomerId &&
              item.name.toLowerCase() === typed.toLowerCase()
            )
          : null);

    if (!customer) {
      bbSelectedCustomerId = '';
      bbSelectedCustomerLocationCode = '';
      return;
    }

    bbSelectedCustomerId = customer.customerId;
    bbSelectedCustomerLocationCode = customer.locationCode || '';
    document.getElementById('customerPhone').value = customer.phone || '';
    document.getElementById('customerAddress').value = customer.address || '';
    bbShowCustomerLocationAlert(customer);
    loadCustomerPrices(customer.name);
    if (typeof window.setDueDateFromInvoiceDate === 'function') {
      window.setDueDateFromInvoiceDate();
    }
  };

  window.selectCustomer = function selectCustomerSupabase(customer) {
    if (!customer) return;

    const normalized = bbNormalizeCustomer(customer);
    bbMergeCustomerIntoPool(normalized);

    bbCustomerSearchToken++;
    bbOtherSearchStatus='';
    bbGlobalCustomers=[];
    bbSelectedCustomerId = normalized.customerId;
    bbSelectedCustomerLocationCode = normalized.locationCode || '';

    document.getElementById('customerName').value = normalized.name || '';
    document.getElementById('customerPhone').value = normalized.phone || '';
    document.getElementById('customerAddress').value = normalized.address || '';
    document.getElementById('customerOptions').style.display = 'none';

    const status = document.getElementById('customerStatus');
    const mismatch = bbCustomerLocationMismatch(normalized);

    if (status && mismatch) {
      status.textContent = 'Existing customer selected' + mismatch;
      status.style.color = '#b7791f';
    }

    const locationAlertShown = bbShowCustomerLocationAlert(normalized);
    loadCustomerPrices(normalized.name);
    if (typeof window.setDueDateFromInvoiceDate === 'function') {
      window.setDueDateFromInvoiceDate();
    }

    if (!locationAlertShown) {
      setTimeout(() => {
        document.getElementById('productSearch')?.focus();
      }, 40);
    }
  };

  /* Manual-only customer pricing. IndexedDB is scoped to the authenticated user
     and Supabase project. No price RPC occurs on customer selection. */
  const bbPriceDbName = 'BB_INVOICE_CUSTOMER_PRICE_CACHE_V1';
  function bbPriceIdentity() {
    const session = bbReadSession();
    try {
      const payload = JSON.parse(atob(String(session?.access_token || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (!payload.sub) return '';
      return BB_SUPABASE_URL + ':' + payload.sub;
    } catch (_) { return ''; }
  }
  function bbPriceStore(mode, operation) {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('Device price storage is unavailable.'));
      const request = indexedDB.open(bbPriceDbName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('prices');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('prices', mode);
        const store = tx.objectStore('prices');
        const task = operation(store);
        task.onsuccess = () => resolve(task.result || null);
        task.onerror = () => reject(task.error);
        tx.oncomplete = () => db.close();
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }
  function bbPriceKey(customerId) {
    const identity = bbPriceIdentity();
    if (!identity) throw new Error('Sign in before using customer prices.');
    return identity + ':' + String(customerId);
  }
  function bbPriceButton() {
    let button = document.getElementById('bbManualPriceSync');
    if (button) return button;
    const status = document.getElementById('customerStatus');
    if (!status?.parentNode) return null;
    button = document.createElement('button');
    button.id = 'bbManualPriceSync';
    button.type = 'button';
    button.textContent = 'Sync Prices';
    button.style.cssText = 'margin:6px 0 6px 8px;padding:7px 12px;border-radius:8px;border:1px solid #2b65a2;background:#edf5ff;color:#174678;font-weight:700;cursor:pointer;';
    button.title = 'Download prices for the selected customer only';
    status.insertAdjacentElement('afterend', button);
    button.addEventListener('click', async () => {
      const customer = bbFindSelectedCustomer();
      if (!customer?.customerId) {
        status.textContent = 'Select a customer before syncing prices.';
        return;
      }
      const selectedId = customer.customerId;
      button.disabled = true;
      status.textContent = 'Syncing customer prices manually...';
      try {
        const data = await bbRpc('bb_sales_customer_prices', { p_customer_id: selectedId });
        const prices = {};
        const rows = data?.prices && typeof data.prices === 'object' ? data.prices : {};
        Object.keys(rows).forEach(key => {
          const row = rows[key] || {};
          const code = String(row.productCode || key || '').trim();
          const price = Number(row.priceUSD);
          if (code && Number.isFinite(price)) prices[code] = price;
        });
        await bbPriceStore('readwrite', store => store.put({ prices, rows, syncedAt: Date.now() }, bbPriceKey(selectedId)));
        if (bbFindSelectedCustomer()?.customerId === selectedId) {
          await window.loadCustomerPrices(customer.name);
        }
      } catch (error) {
        bbShowDatabaseError(error);
      } finally {
        button.disabled = false;
      }
    });
    return button;
  }
  window.loadCustomerPrices = async function loadCustomerPricesLocal(customerName) {
    const name = String(customerName || '').trim();
    const status = document.getElementById('customerStatus');
    const token = ++customerPriceRequestToken;
    customerPrices = {};
    customerPriceCustomer = name;
    customerPriceLoaded = false;
    bbPriceButton();
    if (!name) {
      bbSelectedCustomerId = '';
      applyCustomerPricesToProducts();
      return;
    }
    const customer = bbFindSelectedCustomer();
    if (!customer?.customerId) {
      if (status) status.textContent = 'Select a customer from the list.';
      applyCustomerPricesToProducts();
      return;
    }
    bbSelectedCustomerId = customer.customerId;
    try {
      const saved = await bbPriceStore('readonly', store => store.get(bbPriceKey(customer.customerId)));
      if (token !== customerPriceRequestToken) return;
      customerPrices = saved?.prices || {};
      window.BB_INVOICE_DUAL_PRICES = {};
      Object.entries(saved?.rows || {}).forEach(([key, row]) => {
        const code = String(row?.productCode || key || '').trim();
        if (!code) return;
        window.BB_INVOICE_DUAL_PRICES[code] = {
          priceUSD: Number(row.priceUSD) || 0,
          priceKHR: Number(row.priceKHR) || 0,
          defaultPriceUSD: Number(row.defaultPriceUSD) || 0,
          defaultPriceKHR: Number(row.defaultPriceKHR) || 0,
          isCustomPriceUSD: row.isCustomPriceUSD === true,
          isCustomPriceKHR: row.isCustomPriceKHR === true,
          isCustomPrice: row.isCustomPrice === true
        };
      });
      customerPriceLoaded = !!saved;
      if (status) {
        const count = Object.keys(customerPrices).length;
        status.textContent = saved
          ? 'Customer selected • ' + count + ' cached special prices • Last sync: ' + new Date(saved.syncedAt).toLocaleString()
          : 'Customer prices NOT synced on this device • Standard prices only';
        status.style.color = saved ? '#2f855a' : '#b7791f';
      }
    } catch (error) {
      if (token !== customerPriceRequestToken) return;
      if (status) {
        status.textContent = 'Price storage unavailable • Standard prices only. ' + (error.message || '');
        status.style.color = '#b42318';
      }
    }
    applyCustomerPricesToProducts();
  };

  /* -----------------------------
     Fresh selling units for newly-added products/groups
  ----------------------------- */
  window.loadInvoiceSellingUnitsForTarget = async function loadInvoiceSellingUnitsForTarget(productCode = '', groupCode = '') {
    const pCode = String(productCode || '').trim();
    const gCode = String(groupCode || '').trim();

    const data = await bbRpc('bb_sales_product_selling_units', {
      p_product_code: pCode || null,
      p_group_code: gCode || null
    });

    const fresh = (Array.isArray(data?.units) ? data.units : []).map(row => ({
      sellingUnitId: Number(row.sellingUnitId || 0),
      targetType: String(row.targetType || '').trim().toUpperCase(),
      targetCode: String(row.targetCode || '').trim(),
      sellingUnitName: String(row.sellingUnitName || '').trim(),
      baseUnitName: String(row.baseUnitName || '').trim(),
      baseQty: Number(row.baseQty || 0),
      sortOrder: Number(row.sortOrder || 10)
    })).filter(row =>
      row.targetType &&
      row.targetCode &&
      row.sellingUnitName &&
      row.baseQty > 0
    );

    const existing = Array.isArray(window.BB_INVOICE_SELLING_UNITS)
      ? window.BB_INVOICE_SELLING_UNITS
      : [];

    const requested = new Set(
      fresh.map(row => row.targetType + '|' + row.targetCode)
    );

    if (pCode) requested.add('PRODUCT|' + pCode);
    if (gCode) requested.add('GROUP|' + gCode);

    window.BB_INVOICE_SELLING_UNITS = existing
      .filter(row => !requested.has(
        String(row.targetType || '').trim().toUpperCase() + '|' +
        String(row.targetCode || '').trim()
      ))
      .concat(fresh);

    return fresh;
  };

  /* -----------------------------
     Batch picker
  ----------------------------- */
  window.readSimpleBatchCache=()=>[];
  window.writeSimpleBatchCache=()=>{};
  window.requestSimpleBatchList = async function requestSimpleBatchListSupabase() {
    const data=await bbRpc('bb_sales_open_batches');
    if(!data?.success)throw Error('Could not load authorized batches.');
    return {...data,batches:(Array.isArray(data?.batches)?data.batches:[]).filter(batch=>bbAuthorizedLocations.has(String(batch.locationCode||'').trim()))};
  };

  /* -----------------------------
     Duplicate checks
  ----------------------------- */
  window.checkInvoiceNumberAvailable = async function checkInvoiceNumberAvailableSupabase(invoiceNo) {
    const requested = String(invoiceNo || '').trim();
    if (!/^INV-[0-9]+$/.test(requested)) {
      throw new Error('Invoice number is not ready yet.');
    }

    const customer = bbFindSelectedCustomer();
    const customerId = String(
      customer?.customerId ||
      bbSelectedCustomerId ||
      ''
    ).trim();

    if (!customerId) throw new Error('Please select an exact Customer from the Customer list before completing the invoice.');
    return bbRpc(
      'bb_sales_check_invoice_customer',
      {
        p_invoice_no: requested,
        p_customer_id: customerId || null
      }
    );
  };

  // The legacy Complete handler still reads one transactionId. During the
  // admin-only multi-bank pilot, expose the first REAL selected source as its
  // compatibility reference. All selected sources are still passed to the
  // atomic multi-bank endpoint and checked again by the database.
  function bbPilotMultiBankSelection(customerId, currency, method) {
    if(window.BB_MULTI_BANK_SAVE_ENABLED!==true ||
       !['Bank','Partially Paid in Bank'].includes(method))return null;
    const selection=window.BBInvoiceMultiSourceSelection?.()||null;
    if(!selection || !Array.isArray(selection.settlement_sources) ||
       selection.settlement_sources.length<2)return null;
    if(selection.customer_id!==customerId ||
       selection.currency!==String(currency||'').toUpperCase())return null;
    if(selection.settlement_sources.some(s=>s.kind!=='BANK_REGISTER'||
       !String(s.source_id||'').trim()))return null;
    return selection;
  }

  window.checkPaymentTransactionIdAvailable = async function checkPaymentTransactionIdAvailableSupabase(transactionId) {
    const requested = String(transactionId || '').trim();
    if (!requested) throw new Error('Transaction ID is required for Bank payment.');
    const customerId=String(bbFindSelectedCustomer()?.customerId||bbSelectedCustomerId||'').trim();
    const currency=String(document.getElementById('currency')?.value||'');
    const method=String(document.getElementById('paymentMethod')?.value||'');
    const wallet=bbPilotMultiBankSelection(customerId,currency,method);
    // This one-ID duplicate preflight is invalid for a reused registered
    // wallet transfer. Server atomically verifies every source and balance.
    if(wallet && requested===String(wallet.settlement_sources[0].source_id))
      return {success:true,exists:false,pending:false,multiBankVerifiedByServer:true};
    return bbRpc('bb_sales_check_transaction_id', { p_transaction_id: requested });
  };

  /* -----------------------------
     Payload augmentation
  ----------------------------- */
  const bbOriginalBuildSalesInvoicePayload = window.buildSalesInvoicePayload;
  window.buildSalesInvoicePayload = function buildSalesInvoicePayloadSupabase() {
    const payload = bbOriginalBuildSalesInvoicePayload();
    const customer = bbFindSelectedCustomer();
    payload.customerId = customer?.customerId || bbSelectedCustomerId || '';
    payload.salespersonStaffId = bbSalespersonStaffId();
    // The Complete handler and save wrapper validate the applied wallet again.
    // Keep payload construction safe when a stale selection must be reported
    // by the existing user-visible validation handler.
    let wallet=null;
    try {
      wallet=bbPilotMultiBankSelection(
        String(payload.customerId||'').trim(), payload.currency,
        String(payload.paymentMethod||'').trim()
      );
    } catch (_) { /* Fail closed during Complete/save validation. */ }
    if(wallet && String(payload.paymentBank||'').trim() &&
       Number(wallet.selected_total)===Number(payload.amountPaid)){
      // Satisfies any still-cached single-ID UI validator without changing
      // the form or creating a manual bank transaction.
      payload.transactionId=String(wallet.settlement_sources[0].source_id);
      payload.bankReference=payload.transactionId;
    }
    return payload;
  };

  /* Save uncertainty guard: invoice IDs remain the existing authoritative
     duplicate key. The pending ID survives a temporary disconnect or reload.
     Never automatically replay a transaction when its outcome is unknown. */
  const BB_PENDING_INVOICE_PREFIX='bb_invoice_uncertain_v1_';
  function bbInvoicePendingKey(){
    const s=bbReadSession();
    const account=String(s?.user?.id||'no-account').trim();
    return BB_PENDING_INVOICE_PREFIX+account;
  }
  function bbReadPendingInvoice(){
    try{return JSON.parse(localStorage.getItem(bbInvoicePendingKey())||'null')}
    catch(_){return null}
  }
  function bbWritePendingInvoice(record){
    try{
      if(record)localStorage.setItem(bbInvoicePendingKey(),JSON.stringify(record));
      else localStorage.removeItem(bbInvoicePendingKey());
    }catch(error){
      throw new Error('Invoice recovery storage is unavailable. Do not save until device storage works.');
    }
  }
  function bbInvoiceFingerprint(p){
    return JSON.stringify({
      invoiceNo:p.invoiceNo,invoiceDate:p.invoiceDate,locationCode:p.locationCode,
      customerId:p.customerId,customer:p.customer,salesperson:p.salesperson,
      paymentMethod:p.paymentMethod,transactionId:p.transactionId,
      grandTotal:p.grandTotal,currency:p.currency,
      items:(p.items||[]).map(i=>[
        i.productCode,i.productGroupCode,i.entryType,i.qty,i.unitPrice,i.amount
      ])
    });
  }
  async function bbVerifyInvoiceId(id){
    return bbRpc('bb_sales_verify_invoice_save',{p_invoice_id:id});
  }
  function bbUncertainInvoiceMessage(pending,found){
    return found
      ? 'This invoice WAS SAVED in the database (Invoice No. '+(pending.invoiceNo||'')+
        '). Do not save it again. Check Invoice History; if an image or Telegram step was interrupted, handle it separately.'
      : 'INVOICE VERIFICATION REQUIRED. The last save response was interrupted. '+
        'The app cannot confirm whether the database finished processing Invoice No. '+
        (pending.invoiceNo||'')+'. Keep this form and reconnect, then press Complete '+
        'to verify the ORIGINAL attempt. Do not create another invoice for this sale.';
  }

  /* -----------------------------
     Atomic writes
  ----------------------------- */
  // Optional, explicit pilot URL switch: ?bbMultiBankPilot=1.
  // This is only a UI route selector, NEVER a security boundary.
  // The server SQL remains admin-only and must be explicitly deployed/granted.
  if(new URLSearchParams(window.location.search).get('bbMultiBankPilot')==='1'){
    window.BB_MULTI_BANK_SAVE_ENABLED=true;
  }

  // crypto.randomUUID() is unavailable on non-secure HTTP LAN hosts (Local Brain).
  // getRandomValues() still provides cryptographic randomness in these contexts.
  // Never fall back to Math.random for a financial idempotency identifier.
  function bbNewSettlementRequestId(){
    const secureCrypto=window.crypto;
    if(typeof secureCrypto?.randomUUID==='function')return secureCrypto.randomUUID();
    if(typeof secureCrypto?.getRandomValues!=='function')
      throw new Error('Secure random generation unavailable. Cannot save multi-bank invoice.');
    const bytes=new Uint8Array(16);
    secureCrypto.getRandomValues(bytes);
    bytes[6]=(bytes[6]&15)|0x40;
    bytes[8]=(bytes[8]&0x3f)|0x80;
    const hex=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
    return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+
           hex.slice(16,20)+'-'+hex.slice(20);
  }

  window.postSalesInvoiceBundle = async function postSalesInvoiceBundleSupabase(invoicePayload, paymentPayload) {
    const selectedLocation=String(invoicePayload?.locationCode||'').trim();
    const selectedBatch=String(invoicePayload?.batchNumber||'').trim();
    if(!bbAuthorizedLocations.has(selectedLocation))throw new Error('Invoice location access denied');
    if(selectedBatch&&!simpleBatchRows.some(b=>b.batchId===selectedBatch&&b.locationCode===selectedLocation&&bbAuthorizedLocations.has(b.locationCode)))throw new Error('Batch location access denied; refresh the invoice generator.');
    // Read the visible multi-source picker; never quietly ignore a selection.
    const selectedWallet=window.BBInvoiceMultiSourceSelection?.()||null;
    if(selectedWallet){
      if(String(invoicePayload?.customerId||'').trim()!==selectedWallet.customer_id)
        throw new Error('Selected bank balance belongs to another customer');
      if(String(invoicePayload?.currency||'').trim().toUpperCase()!==selectedWallet.currency)
        throw new Error('Selected bank balance currency does not match invoice');
      if(!paymentPayload||typeof paymentPayload!=='object')
        paymentPayload={};
      if(Array.isArray(paymentPayload.settlement_sources) && paymentPayload.settlement_sources.length)
        throw new Error('Conflicting multi-source payment allocations');
      paymentPayload={...paymentPayload,
        settlement_sources:selectedWallet.settlement_sources};
      // The amount paid used by the SQL must be consistent with sources.
      // This branch does not rewrite the user-entered invoice amount.
      const selected=Number(selectedWallet.selected_total);
      const paid=Number(invoicePayload.amountPaid);
      if(!Number.isFinite(paid)||Math.abs(paid-selected)>0.000001)
        throw new Error('Invoice amount paid must equal the selected bank balance total');
    }
    const earlyMultiSources=paymentPayload?.settlement_sources;
    if(Array.isArray(earlyMultiSources)&&earlyMultiSources.length>=2){
      if(window.BB_MULTI_BANK_SAVE_ENABLED!==true)
        throw new Error('Multi-source invoice saving is not enabled yet.');
      if(!['Bank','Partially Paid in Bank'].includes(String(invoicePayload?.paymentMethod||'').trim()))
        throw new Error('Multi-source Cash + Bank is not enabled yet.');
      if(earlyMultiSources.some(x=>x?.kind!=='BANK_REGISTER'))
        throw new Error('Customer Credit allocations are not enabled yet.');
    }
    // Include selected allocations in the recovery fingerprint. The legacy
    // invoice fingerprint alone cannot distinguish changes to wallet sources.
    const fingerprint=bbInvoiceFingerprint(invoicePayload)+
      (Array.isArray(paymentPayload?.settlement_sources)&&paymentPayload.settlement_sources.length>=2
        ? '|MULTI_BANK:'+JSON.stringify(paymentPayload.settlement_sources.map(x=>[
            x.kind,x.source_id,x.source_currency,String(x.source_amount),String(x.invoice_amount)
          ])) : '');
    let pending=bbReadPendingInvoice();
    if(pending){
      let verification;
      try{verification=await bbVerifyInvoiceId(pending.invoiceId)}
      catch(error){throw new Error(bbUncertainInvoiceMessage(pending,false)+' Verification error: '+(error?.message||error))}
      if(verification?.found){
        pending.confirmedSaved=true;
        bbWritePendingInvoice(pending);
        if(pending.fingerprint===fingerprint)throw new Error(bbUncertainInvoiceMessage(pending,true));
        // A different draft may proceed after the previous save was verified.
        bbWritePendingInvoice(null);
        pending=null;
      }else if(pending.fingerprint!==fingerprint){
        throw new Error(bbUncertainInvoiceMessage(pending,false)+
          ' The original draft has changed. Reopen the original invoice or have an admin reconcile it first.');
      }
    }
    if(!pending)await window.BBInvoiceRangeDetectorV1?.verifyNewSave?.(invoicePayload);
    const invoiceId=pending?.invoiceId||invoicePayload.invoiceId;
    if(!invoiceId)throw new Error('Missing invoice ID. Invoice not sent.');
    invoicePayload.invoiceId=invoiceId;
    if(Array.isArray(paymentPayload?.settlement_sources)&&paymentPayload.settlement_sources.length>=2){
      const requestKey='bb-multi-bank-request:'+invoiceId;
      let requestId=sessionStorage.getItem(requestKey);
      if(!requestId){
        requestId=bbNewSettlementRequestId();
        sessionStorage.setItem(requestKey,requestId);
      }
      paymentPayload={...paymentPayload,settlement_request_id:requestId};
    }
    if(!pending){
      pending={invoiceId,invoiceNo:invoicePayload.invoiceNo,fingerprint,
        createdAt:Date.now(),confirmedSaved:false};
      bbWritePendingInvoice(pending);
    }
    const splitPayment=
      String(invoicePayload?.paymentMethod||'').trim()==='Cash + Bank';
    const multiSources=paymentPayload?.settlement_sources;
    const multiBank=Array.isArray(multiSources)&&multiSources.length>=2;
    if(multiBank){
      // Fail closed: the new endpoint must be deployed AND explicitly enabled.
      // Never silently send a multi-source request to the legacy one-bank save.
      if(window.BB_MULTI_BANK_SAVE_ENABLED!==true){
        throw new Error('Multi-source invoice saving is not enabled yet. Do not submit these sources individually.');
      }
      if(!['Bank','Partially Paid in Bank'].includes(String(invoicePayload?.paymentMethod||'').trim())){
        throw new Error('Multi-source Bank + Cash is not available in this version.');
      }
      if(multiSources.some(x=>x?.kind!=='BANK_REGISTER')){
        throw new Error('Customer credit sources are not enabled yet.');
      }
    }
    try{
      const result=await bbRpc(
        multiBank?'bb_sales_save_invoice_multi_bank_v1':
          splitPayment?'bb_sales_save_invoice_split_payment':'bb_sales_save_invoice_bundle',
        {p_invoice:invoicePayload,p_payment:paymentPayload||null}
      );
      // Keep the saved ID until the whole invoice-completion flow clears the form.
      // If a later image/Telegram step fails, a second Complete cannot resave it.
      pending.confirmedSaved=true;
      bbWritePendingInvoice(pending);
      return result;
    }catch(error){
      // A network error can happen AFTER a committed invoice. Verify before
      // showing a failure; never generate a new ID for an uncertain retry.
      try{
        const verified=await bbVerifyInvoiceId(invoiceId);
        if(verified?.found){
          pending.confirmedSaved=true;
          bbWritePendingInvoice(pending);
          throw new Error(bbUncertainInvoiceMessage(pending,true));
        }
      }catch(checkError){
        if(pending.confirmedSaved)throw checkError;
        throw new Error(bbUncertainInvoiceMessage(pending,false)+
          ' Original error: '+(error?.message||error));
      }
      // A definite server-side rejection rolls back the DB transaction.
      // Allow staff to correct validation errors; uncertain network results
      // remain locked to their original ID until database verification.
      if(error.httpStatus>=400&&error.httpStatus<500&&
         error.httpStatus!==408&&error.httpStatus!==429){
        // This is a confirmed server rejection, with no matching invoice in
        // the database. Staff may correct the wallet amounts and retry.
        // Keep the request UUID for uncertain/network failures instead.
        if(multiBank)sessionStorage.removeItem('bb-multi-bank-request:'+invoiceId);
        bbWritePendingInvoice(null);
        throw error;
      }
      throw new Error(bbUncertainInvoiceMessage(pending,false)+
        ' Original error: '+(error?.message||error));
    }
  };

  window.postSalesInvoice = async function postSalesInvoiceSupabase(payload) {
    return bbRpc('bb_sales_save_invoice', { p_invoice: payload });
  };

  window.postSalesPayment = async function postSalesPaymentSupabase(payload) {
    return bbRpc('bb_sales_save_payment', { p_payment: payload });
  };

  /* -----------------------------
     Keep invoice number authoritative after clear/save
  ----------------------------- */
  // Both legacy reset paths call incrementInvoiceNumber then fall back to
  // loadNextInvoiceNumber when it returns empty. Preserve batch increments;
  // direct sales always reload the server's highest saved number.
  const bbOriginalInvoiceIncrement = window.incrementInvoiceNumber;
  window.incrementInvoiceNumber = function(invoiceNo) {
    if (!document.getElementById('batchNumber')?.value) return '';
    return bbOriginalInvoiceIncrement.apply(this,arguments);
  };
  const bbOriginalClearAfterSave = window.clearAllAfterSuccessfulSave;
  window.clearAllAfterSuccessfulSave = function clearAllAfterSuccessfulSaveSupabase() {
    const manualSequence = bbReadInvoiceSequence();

    // A saved invoice has already been committed. Dismiss the old customer's
    // advisory immediately and suppress callbacks until new customer entry.
    window.bbInvoiceResettingAfterSave = true;
    bbPostSaveLocationAlertSuppressed = true;
    const locationOverlay = document.getElementById('bbCustomerLocationAlert');
    if (locationOverlay) locationOverlay.hidden = true;

    bbSelectedCustomerId = '';
    bbSelectedCustomerLocationCode = '';
    bbGlobalCustomers = [];

    /*
     * The direct reset uses the server sequence, even after a lower manual
     * paper number. Batch mode keeps the existing local/range increment.
     */
    try {
      bbOriginalClearAfterSave();
      // Clear the recovery guard only after completion clears the saved form.
      // Manual Clear never removes an uncertain attempt.
      if(bbReadPendingInvoice()?.confirmedSaved)bbWritePendingInvoice(null);

      if (manualSequence?.mode === 'manual') {
        bbWriteManualInvoiceSequence(
          document.getElementById('invoiceNumber')?.value || ''
        );
      }
    } finally {
      // No late Location Alert from the invoice we already saved.
      const oldLocationOverlay = document.getElementById('bbCustomerLocationAlert');
      if (oldLocationOverlay) oldLocationOverlay.hidden = true;
      window.bbInvoiceResettingAfterSave = false;
    }
  };

  const bbOriginalClearAll = window.clearAll;
  window.clearAll = function clearAllSupabase() {
    const manualSequence = bbReadInvoiceSequence();

    bbOriginalClearAll();
    bbSelectedCustomerId = '';
    bbSelectedCustomerLocationCode = '';
    bbGlobalCustomers = [];

    if (manualSequence?.mode === 'manual') {
      bbWriteManualInvoiceSequence(
        document.getElementById('invoiceNumber')?.value || ''
      );
    }
  };

  /* Fix GROUP keyboard selection: use the full exact+group search pool. */
  const productSearchInput = document.getElementById('productSearch');
  if (productSearchInput) {
    productSearchInput.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter') return;
      const firstOption = document.querySelector('#productSearchOptions .bb-product-option');
      if (!firstOption) return;
      const code = String(firstOption.dataset.productCode || '').trim();
      const product = findInvoiceSearchProductByCode(code);
      if (!product || String(product.entryType || '').toUpperCase() !== 'GROUP') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      selectInvoiceProduct(product);
    }, true);
  }

  /* BB Khmer keyboard invoice input — display ASCII digits without changing math. */
  const bbNumericSelector = [
    '#invoiceQtyInput', '#invoicePriceInput', '#amountPaid',
    '.product-qty-input', '.product-price-input'
  ].join(', ');
  function bbEnglishDigits(value) {
    return String(value).replace(/[\u17e0-\u17e9]/g, digit =>
      String(digit.charCodeAt(0) - 0x17e0)
    ).replace(/[\u0660-\u0669]/g, digit =>
      String(digit.charCodeAt(0) - 0x0660)
    ).replace(/[។．]/g, '.').replace(/\u200b(?=\.)|(?<=\.)\u200b/g, '');
  }
  function bbPrepareNumericFields(root) {
    const fields = [];
    if (root?.matches?.(bbNumericSelector)) fields.push(root);
    root?.querySelectorAll?.(bbNumericSelector).forEach(el => fields.push(el));
    fields.forEach(input => {
      // Number inputs reject Khmer digits in some browsers before 'input' fires.
      if (input.type === 'number') input.type = 'text';
      input.setAttribute('inputmode', 'decimal');
      const clean = bbEnglishDigits(input.value);
      if (clean !== input.value) input.value = clean;
    });
  }
  function bbNormalizeNumericInput(input) {
    if (!input?.matches?.(bbNumericSelector)) return;
    if (input.dataset.bbKhmerComposing === '1') return;
    const oldValue = input.value;
    const value = bbEnglishDigits(oldValue);
    if (value === oldValue) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    input.value = value;
    if (start !== null && end !== null) {
      const convertedStart = bbEnglishDigits(oldValue.slice(0, start)).length;
      const convertedEnd = bbEnglishDigits(oldValue.slice(0, end)).length;
      input.setSelectionRange(convertedStart, convertedEnd);
    }
  }
  bbPrepareNumericFields(document);
  new MutationObserver(records => {
    for (const record of records) {
      record.addedNodes.forEach(node => {
        if (node.nodeType === 1) bbPrepareNumericFields(node);
      });
    }
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('input', event => {
    bbNormalizeNumericInput(event.target);
  }, true);
  document.addEventListener('compositionstart', event => {
    if (event.target?.matches?.(bbNumericSelector))
      event.target.dataset.bbKhmerComposing = '1';
  }, true);
  document.addEventListener('compositionend', event => {
    if (!event.target?.matches?.(bbNumericSelector)) return;
    delete event.target.dataset.bbKhmerComposing;
    bbNormalizeNumericInput(event.target);
    event.target.dispatchEvent(new Event('input', { bubbles: true }));
  }, true);

  /* Keep arrow selection stable during Khmer IME input and async search redraws. */
  let bbActiveCustomerOption = -1;
  let bbActiveCustomerKey = '';
  const bbCustomerInput = document.getElementById('customerName');
  const bbCustomerList = document.getElementById('customerOptions');
  function bbCustomerOptions() {
    return [...(bbCustomerList?.querySelectorAll('.customer-option') || [])];
  }
  function bbHighlightCustomerOption(options, index) {
    bbActiveCustomerOption = index;
    options.forEach((option, i) => {
      const active = i === index;
      option.style.backgroundColor = active ? '#e6f0ff' : '';
      option.setAttribute('aria-selected', String(active));
    });
    const chosen = options[index];
    bbActiveCustomerKey = chosen?.textContent || '';
    chosen?.scrollIntoView({ block: 'nearest' });
  }
  function bbSyncCustomerHighlight() {
    const options = bbCustomerOptions();
    if (!options.length || bbActiveCustomerOption < 0) return;
    const preserved = options.findIndex(option => option.textContent === bbActiveCustomerKey);
    bbHighlightCustomerOption(options, preserved >= 0
      ? preserved : Math.min(bbActiveCustomerOption, options.length - 1));
  }
  if (bbCustomerList) {
    new MutationObserver(bbSyncCustomerHighlight)
      .observe(bbCustomerList, { childList: true });
  }
  // Capture so a legacy document handler cannot swallow the arrow or Enter.
  bbCustomerInput?.addEventListener('keydown', event => {
    const key = event.key === 'Down' ? 'ArrowDown' :
      event.key === 'Up' ? 'ArrowUp' : event.key;
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(key)) return;
    // Enter during an unfinished Khmer composition must confirm the IME,
    // not prematurely select a customer. Arrow navigation remains available.
    if (key === 'Enter' && (event.isComposing || event.keyCode === 229)) return;
    let options = bbCustomerOptions();
    if ((!options.length || bbCustomerList.style.display === 'none') &&
        key !== 'Enter') {
      window.showCustomerOptions?.();
      options = bbCustomerOptions();
    }
    if (!options.length || bbCustomerList?.style.display === 'none') return;
    if (key !== 'Enter') {
      event.preventDefault();
      event.stopImmediatePropagation();
      const direction = key === 'ArrowDown' ? 1 : -1;
      const current = bbActiveCustomerOption >= 0 &&
        bbActiveCustomerOption < options.length
        ? bbActiveCustomerOption : (direction > 0 ? -1 : 0);
      bbHighlightCustomerOption(options,
        (current + direction + options.length) % options.length);
    } else {
      if (bbActiveCustomerOption < 0 || bbActiveCustomerOption >= options.length) {
        bbHighlightCustomerOption(options, 0);
        // A fuzzy suggestion needs an explicit arrow/click or second Enter.
        if(options[0]?.dataset.bbSuggestedCustomer==='1'){
          event.preventDefault();event.stopImmediatePropagation();return;
        }
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      options[bbActiveCustomerOption]?.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      );
      bbActiveCustomerOption = -1;
      bbActiveCustomerKey = '';
    }
  }, true);
  bbCustomerInput?.addEventListener('input', () => {
    bbActiveCustomerOption = -1;
    bbActiveCustomerKey = '';
  });
  bbCustomerInput?.addEventListener('blur', () => {
    bbActiveCustomerOption = -1;
    bbActiveCustomerKey = '';
  });

  /* Prevent a stale Google-era Batch cache from appearing before live Supabase data. */
  try {
    localStorage.removeItem(SIMPLE_BATCH_LIST_CACHE_KEY);
  } catch (_) {}

  /* -----------------------------
     Boot real page from Supabase
  ----------------------------- */
  async function bbStartSupabaseInvoice() {
    try {
      await bbEnsureSession();
      await loadInvoiceBootstrapFast();
      // Never render a saved batch list from another login or revoked scope.
      simpleBatchRows=[];
      renderSimpleBatchPicker('');
      try{localStorage.removeItem(SIMPLE_BATCH_LIST_CACHE_KEY)}catch(_){}
      await loadSimpleBatchPicker();
      if(!getSelectedSimpleBatch())bbDefaultDirectSaleLocation();

      // The saved Batch selection is restored by loadSimpleBatchPicker() without
      // a native "change" event. Run the existing Batch invoice-number loader
      // exactly as if the user selected that Batch again (rather than leaving
      // Invoice No. stuck at "Loading..."). Do not bypass its Supabase guard.
      const restoredBatchSelect = document.getElementById('batchNumber');
      const restoredBatchId = String(restoredBatchSelect?.value || '').trim();
      const restoredBatch = typeof getSelectedSimpleBatch === 'function'
        ? getSelectedSimpleBatch() : null;
      if (restoredBatchId && restoredBatch?.batchId === restoredBatchId) {
        restoredBatchSelect.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        await window.loadNextInvoiceNumber();
      }
    } catch (error) {
      bbShowDatabaseError(error);
      const button = document.querySelector('.complete-btn');
      if (button) {
        button.disabled = true;
        button.title = error?.message || 'Sign in required';
      }
    }
  }

  function bbDefaultDirectSaleLocation(){
    const select=document.getElementById('mainLocation');
    if(!select||getSelectedSimpleBatch())return;
    const code=bbAuthorizedLocations.has('PP-01')?'PP-01':(bbAuthorizedLocations.has(select.value)?select.value:(bbAuthorizedLocations.size===1?[...bbAuthorizedLocations][0]:''));
    if(select.value!==code||currentLocationCode!==code){select.value=code;handleLocationChange(false)}
  }
  document.getElementById('batchNumber')?.addEventListener('change',()=>{
    if(!getSelectedSimpleBatch())bbDefaultDirectSaleLocation();
  });
  const seqInput=document.getElementById('invoiceNumber');
  const seqBatch=document.getElementById('batchNumber');
  function lockSequence(){
    if(!seqInput)return;
    const locked=false; // Direct Sale and Batch Sale numbers are editable.
    seqInput.readOnly=locked;
    seqInput.tabIndex=locked?-1:0;
    seqInput.style.pointerEvents=locked?'none':'';
    seqInput.style.backgroundColor=locked?'#eef2f7':'';
    seqInput.style.userSelect=locked?'none':'';
    seqInput.setAttribute('aria-disabled',String(locked));
    if(locked&&document.activeElement===seqInput)seqInput.blur();
  }
  lockSequence();
  let seqRequest=0;
  seqBatch?.addEventListener('change',async()=>{
    lockSequence();
    ++bbDirectSequenceRequest; // Ignore suggestions from a previous sale mode.
    const batch=seqBatch.value, request=++seqRequest;
    if(!batch){setTodayDate();updateInvoiceDate(false);await window.loadNextInvoiceNumber().catch(()=>{});return;}
    seqInput.value='Loading...';seqInput.readOnly=true;
    try{
      const data=await bbRpc('bb_sales_batch_next_invoice_no',{p_batch_id:batch});
      if(request!==seqRequest||seqBatch.value!==batch)return;
      if(!data?.success||!data.invoiceNo)throw Error('Batch invoice number unavailable');
      if(!window.BBInvoiceRangeDetectorV1?.hasActiveRange())seqInput.value=data.invoiceNo;lockSequence();
      const datePicker=document.getElementById('invoiceDate');
      if(datePicker&&data.invoiceDate){datePicker.value=data.invoiceDate;updateInvoiceDate(false);}
    }catch(e){if(request===seqRequest){seqInput.value='Unavailable';bbShowDatabaseError(e);}}
  });
  seqInput?.addEventListener('input',()=>{
    ++bbDirectSequenceRequest; // A user edit wins over an outstanding suggestion.
    const raw=seqInput.value.replace(/^INV-/i,'');
    seqInput.value='INV-'+raw.replace(/[๐-๙០-៩]/g,d=>String(d.charCodeAt(0)-(d.charCodeAt(0)>=0x17e0?0x17e0:0x0e50))).replace(/[^0-9]/g,'');
  });
  bbTrackManualInvoiceNumber();
  bbStartSupabaseInvoice();
  // Narrow authenticated RPC bridge for bank verification V2.
  window.bbGetSelectedCustomerForBank = function(){
    const customer=bbFindSelectedCustomer();
    if(!customer)return null;
    return {
      customerId:String(customer.customerId||bbSelectedCustomerId||'').trim(),
      name:String(customer.name||'').trim(),
      locationCode:String(customer.locationCode||'').trim()
    };
  };
  window.bbInvoiceHasPendingSave=()=>!!bbReadPendingInvoice();
  window.BBInvoiceBankRpc = bbRpc;
  window.BBInvoiceBankAuthToken = () => String(bbReadSession()?.access_token || '');
})();
