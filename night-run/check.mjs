/** Is the port free, and does the test browser open? Exit 0: yes. Exit 3: only Chrome opens. Exit 4: the port is taken. Exit 1: no browser. */
import { chromium } from 'playwright';
import { freePort, url } from './server.mjs';

if (!await freePort()) { console.log(`Something else answers at ${url}`); process.exit(4); }

for (const [channel, code] of [[undefined, 0], ['chrome', 3]]) {
  try {
    const browser = await chromium.launch({ headless: true, channel });
    await browser.close();
    process.exit(code);
  } catch (error) { console.log(`${channel ?? 'test browser'}: ${error.message.split('\n')[0]}`); }
}
process.exit(1);
