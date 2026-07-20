/**
 * Verifies POST /emails/bulk-email/send/ is attempted after fix on non-secure HTTP.
 * Run: node scripts/runtime-verify-bulk-email-network.mjs
 */
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = dirname(fileURLToPath(import.meta.url));
const frontendRoot = join(__dirname, '..');

const HOST = '0.0.0.0';
const ACCESS_HOST = '192.168.1.7';
const PORT = 4174;
const SEND_PATH = '/emails/bulk-email/send/';

const GENERATE_REQUEST_KEY_JS = `
function uuidFromRandomBytes(bytes) {
  const normalized = bytes.slice();
  normalized[6] = (normalized[6] & 0x0f) | 0x40;
  normalized[8] = (normalized[8] & 0x3f) | 0x80;
  const hex = Array.from(normalized, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
}
function fallbackRequestKey() {
  const cryptoObj = globalThis.crypto;
  if (typeof cryptoObj?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    return uuidFromRandomBytes(bytes);
  }
  return 'req-' + Date.now() + '-' + Math.random().toString(36).slice(2, 11);
}
function generateRequestKey() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return fallbackRequestKey();
}
`;

function buildNetworkHarnessHtml() {
    return `<!doctype html>
<html><body><pre id="out"></pre>
<script>
${GENERATE_REQUEST_KEY_JS}

const out = document.getElementById('out');
function log(msg) { out.textContent += msg + '\\n'; console.log(msg); }

async function sendBulkEmail(payload) {
  const response = await fetch('${SEND_PATH}', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return response.status;
}

(async function main() {
  log('isSecureContext=' + window.isSecureContext);
  log('hasRandomUuid=' + (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'));
  try {
    const requestKey = generateRequestKey();
    const status = await sendBulkEmail({
      job_id: null,
      subject: 'runtime network verify',
      body_html: '<p>test</p>',
      merge_mode: 'per_candidate',
      merge_coordinator_id: null,
      attachment_types: [],
      custom_attachment_ids: [],
      request_key: requestKey,
      recipients: [{ candidate_id: 1, coordinator_id: null }],
      cc_addresses: [],
      bcc_addresses: [],
    });
    log('POST completed status=' + status + ' request_key=' + requestKey);
  } catch (error) {
    log('POST failed: ' + error.message);
    log(error.stack);
  }
})();
</script></body></html>`;
}

function startHttpServer(html) {
    return new Promise((resolve) => {
        const server = createServer((req, res) => {
            if (req.method === 'POST' && req.url === SEND_PATH) {
                let body = '';
                req.on('data', (chunk) => { body += chunk; });
                req.on('end', () => {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: true, data: { id: 1, status: 'queued' } }));
                });
                return;
            }
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(html);
        });
        server.listen(PORT, HOST, () => resolve(server));
    });
}

async function main() {
    const server = await startHttpServer(buildNetworkHarnessHtml());
    const url = `http://${ACCESS_HOST}:${PORT}/`;

    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();

    const requests = [];
    page.on('request', (req) => {
        if (req.method() === 'POST' && req.url().includes('bulk-email/send')) {
            requests.push({
                method: req.method(),
                url: req.url(),
                postData: req.postData(),
            });
        }
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    const pageText = await page.locator('#out').innerText();

    const screenshotPath = join(frontendRoot, 'scripts/runtime-verify-bulk-email-network.png');
    await page.screenshot({ path: screenshotPath, fullPage: true });

    await browser.close();
    server.close();

    console.log('\n=== NETWORK VERIFICATION (non-secure HTTP) ===');
    console.log(`URL: ${url}`);
    console.log('\n--- Captured POST requests ---');
    console.log(JSON.stringify(requests, null, 2));
    console.log('\n--- Page output ---');
    console.log(pageText);
    console.log(`\nScreenshot: ${screenshotPath}`);

    if (requests.length !== 1) {
        process.exitCode = 1;
        console.error('\nFAIL: Expected exactly 1 POST to bulk-email/send/');
    } else {
        console.log('\nPASS: POST /emails/bulk-email/send/ observed after fix');
    }
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
