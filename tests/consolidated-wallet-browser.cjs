const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const src=fs.readFileSync('bank-payment-protection-v2.js','utf8');
const marker="document.addEventListener('bb:registered-bank-cleared'";
const i=src.indexOf(marker);if(i<0)throw Error('Test exposure anchor missing');
const script=src.slice(0,i)+`window.testWallet={seed(rows,admin=true){availableCustomerId='CUS-TEST';availablePayments=rows;adminMayTypeManualId=admin;},render:renderAvailablePayments};})();`;
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<select id="paymentMethod"><option>Bank</option><option>Partially Paid in Bank</option></select><select id="currency"><option>USD</option></select><input id="invoiceDate" value="2026-12-01"><span id="grandTotal">$50.00</span><input id="transactionId"><select id="paymentBank"><option>ABA</option></select><input id="bbActualBankAmount"><select id="bbActualBankCurrency"><option>USD</option></select><div id="bbRegisteredPayments"></div>');
  await page.evaluate(()=>{window.bbGetSelectedCustomerForBank=()=>({customerId:'CUS-TEST'});});
  await page.addScriptTag({content:script});
  await page.evaluate(()=>{window.testWallet.seed([32.5,30,30,30,27.5,30].map((amount,i)=>({customer_id:'CUS-TEST',consolidation_id:'CBG-TEST',transaction_id:'TX'+i,currency:'USD',invoice_currency:'USD',remaining_amount:amount,original_amount:amount,approved_exchange_rate:1,bank_name:'ABA',received_date:'2026-12-0'+(i+1)})));window.testWallet.render();});
  assert.equal(await page.locator('[data-consolidation-row]').count(),1);
  assert.equal(await page.locator('[data-choice]').count(),0);
  assert.match(await page.locator('[data-consolidation-row]').innerText(),/180.00/);
  await page.getByRole('button',{name:'View sources (6)'}).click();
  assert.equal(await page.locator('[data-choice]').count(),6);
  await page.getByRole('button',{name:'Hide sources'}).click();
  await page.getByLabel('Select consolidated CBG-TEST').check();
  assert.equal(await page.getByLabel('Consolidated amount to use').inputValue(),'50.00');
  await page.getByLabel('Consolidated amount to use').fill('181');
  await page.getByLabel('Consolidated amount to use').press('Tab');
  assert.equal(await page.getByRole('button',{name:'Apply Selection'}).isDisabled(),true);
  await page.getByLabel('Consolidated amount to use').fill('50');
  await page.getByLabel('Consolidated amount to use').press('Tab');
  await page.getByRole('button',{name:'Apply Selection'}).click();
  const result=await page.evaluate(()=>window.BBInvoiceMultiSourceSelection());
  assert.deepEqual(result.settlement_sources.map(x=>[x.source_id,x.source_amount]),[['TX0','32.50'],['TX1','17.50']]);
  assert.equal(result.selected_total,'50.00');
  assert.deepEqual(errors,[]);console.log('Grouped invoice wallet '+width+'px: PASS');await page.close();
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
