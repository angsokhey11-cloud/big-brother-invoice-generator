const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');const s=fs.readFileSync(path.join(__dirname,'../invoice-workspace-v1.js'),'utf8');new Function(s);assert.ok(s.includes("bb_invoice_workspace_my_list_v2"));assert.ok(s.includes("bb_invoice_workspace_customer_ar_v1"));assert.ok(s.includes("event.source!==frame.el.contentWindow"));assert.ok(s.includes("row.canEdit===true"));assert.ok(s.includes("row.canReceive===true"));assert.ok(s.includes("if(!reset&&(busy||!hasMore))return"));assert.ok(!s.includes("clearAll("));assert.ok(!s.includes("selectedProducts"));assert.ok(!s.includes("bb_ar_list_all"));assert.ok(s.includes('p_pending:scanMode'));assert.ok(s.includes('data.pendingCount'));assert.ok(s.includes('row.pendingScan===true'));console.log('PASS workspace scope, lazy cursor paging, protected actions and draft isolation markers');
assert.ok(s.includes("['Created','Invoice / Customer','Invoice date','Payment','Total','Scan','Actions']"));
assert.ok(s.indexOf("line.append(node('td',created(row.createdAt)")<s.indexOf("line.append(id);"));
assert.ok(!s.includes("window.addEventListener('focus'"));
assert.ok(s.includes("if(!scanMode)return;scanMode=false"));
assert.ok(s.includes("if(scanMode)return;scanMode=true"));
assert.ok(s.includes("if(!busy){clearTimeout(searchTimer);void load(true);}"));
console.log('PASS Created first, no focus reload, duplicate tab and refresh guards');

assert.ok(s.includes("button('Upload Invoice',()=>openChild(row,'upload')"));
assert.ok(s.includes("kind==='recent'&&scanMode&&row.pendingScan===true"));
assert.ok(s.includes("path='/big-brother-real-invoice/index.html';params.set('workspaceInvoiceId',invoiceId)"));
assert.ok(s.includes("dirty=true;setChildBusy(false);showList()"));
console.log('PASS targeted Pending Scan upload and one post-success refresh');
