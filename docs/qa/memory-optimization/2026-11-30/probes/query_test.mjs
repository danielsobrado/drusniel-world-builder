// Which prototypes can Runtime.queryObjects enumerate? Blank page, known objects.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const mod = await import(pathToFileURL(createRequire('F:/Development/drusniel-world-builder/package.json').resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const cdp = await page.context().newCDPSession(page);
await page.setContent('<p>x</p>');
await page.evaluate(() => {
  window.kept = { buffers: Array.from({ length: 5 }, () => new ArrayBuffer(5000)), floats: Array.from({ length: 7 }, () => new Float32Array(3000)), things: Array.from({ length: 3 }, () => new (class Thing { constructor() { this.a = 1; } })()) };
});
for (const expression of ['ArrayBuffer.prototype', 'Float32Array.prototype', 'Object.getPrototypeOf(Float32Array.prototype)', 'Object.prototype']) {
  const prototype = await cdp.send('Runtime.evaluate', { expression });
  const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: prototype.result.objectId });
  const reply = await cdp.send('Runtime.callFunctionOn', { objectId: objects.objectId, returnByValue: true,
    functionDeclaration: `function() { const sizes = {}; for (const o of this) { const b = o instanceof ArrayBuffer ? 'AB' + o.byteLength : ArrayBuffer.isView(o) ? o.constructor.name + o.byteLength : 'other'; sizes[b] = (sizes[b] ?? 0) + 1; } return { length: this.length, isArray: Array.isArray(this), sizes }; }` });
  console.log(expression, '->', JSON.stringify(reply.result.value).slice(0, 260), reply.exceptionDetails?.text ?? '');
}
await browser.close();
