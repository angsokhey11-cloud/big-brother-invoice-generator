const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const loader=fs.readFileSync('index.html','utf8');
const mobile=fs.readFileSync('mobile.html','utf8');
const start=loader.indexOf("      // Desktop PWA uses its actual available iframe dimensions.");
const end=loader.indexOf('      document.open();',start);
assert.ok(start>=0&&end>start);
const patch=loader.slice(start,end);
function render(hostname){
  const context={location:{hostname},html:'<html><head><style>.calculator{max-width:1540px}</style></head><body></body></html>'};
  vm.runInNewContext(patch,context);
  return context.html;
}
const cloud=render('angsokhey11-cloud.github.io');
const native=render('app.bigbrother.test');
assert.ok(cloud.includes('bbDesktopPwaViewportFitV1'));
assert.ok(cloud.includes('max-width:none!important'));
assert.ok(cloud.includes('clamp(280px,24vw,440px)'));
assert.ok(cloud.includes('grid-template-columns:repeat(3,minmax(0,1fr))'));
assert.ok(cloud.includes('max-width:900px'));
assert.ok(cloud.includes('max-height:820px'));
assert.ok(cloud.indexOf('bbDesktopPwaViewportFitV1')<cloud.indexOf('</head>'));
assert.ok(!native.includes('bbDesktopPwaViewportFitV1'));
assert.ok(!mobile.includes('bbDesktopPwaViewportFitV1'));
assert.ok(!/transform\s*:\s*scale|zoom\s*:/.test(patch));
assert.ok(!/overflow\s*:\s*hidden/.test(patch));
console.log('PASS: fluid PWA viewport, narrow and short screen breakpoints, native and mobile unaffected');
