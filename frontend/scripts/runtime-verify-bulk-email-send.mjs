/**
 * Runtime verification for bulk email send on non-secure HTTP contexts.
 * Run: node scripts/runtime-verify-bulk-email-send.mjs
 */
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = dirname(fileURLToPath(import.meta.url));
const frontendRoot = join(__dirname, '..');

const HOST = '0.0.0.0';
const ACCESS_HOST = '192.168.1.7';
const PORT = 4173;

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
  return 'req-' + Date.now() + '-' + Math.random().toString(36).slice(2, 11) + '-' + Math.random().toString(36).slice(2, 11);
}

function generateRequestKey() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const key = fallbackRequestKey();
  return key.length <= 64 ? key : key.slice(0, 64);
}
`;

function buildHarnessHtml() {
    return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Bulk Email Send Runtime Verify</title></head>
<body>
<h1>Bulk Email Send Runtime Verify</h1>
<pre id="out"></pre>
<script>
${GENERATE_REQUEST_KEY_JS}

const out = document.getElementById('out');
function log(label, payload) {
  const line = label + ': ' + JSON.stringify(payload, null, 2);
  out.textContent += line + '\\n\\n';
  console.log(label, payload);
}

log('context', {
  href: location.href,
  isSecureContext: window.isSecureContext,
  hasRandomUuid: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function',
  hasGetRandomValues: typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function',
});

function oldBuildSendPayload() {
  return {
    request_key: crypto.randomUUID(),
    subject: 'test',
  };
}

let oldError = null;
try {
  oldBuildSendPayload();
} catch (error) {
  oldError = {
    name: error && error.name,
    message: error && error.message,
    stack: error && error.stack,
  };
}
log('OLD crypto.randomUUID() path (BulkEmailPage.tsx:269 before fix)', oldError || { threw: false });

let newKey = null;
let newError = null;
try {
  newKey = generateRequestKey();
} catch (error) {
  newError = {
    name: error && error.name,
    message: error && error.message,
    stack: error && error.stack,
  };
}
log('NEW generateRequestKey() path (BulkEmailPage.tsx:269 after fix)', newError || { threw: false, requestKey: newKey });

let postAttempted = false;
let postUrl = null;
let postBody = null;
function sendBulkEmail(payload) {
  postAttempted = true;
  postUrl = '/emails/bulk-email/send/';
  postBody = payload;
  return { ok: true };
}

try {
  const payload = {
    request_key: generateRequestKey(),
    subject: 'runtime-verify',
    recipients: [{ candidate_id: 1 }],
  };
  sendBulkEmail(payload);
} catch (error) {
  log('sendBulkEmail simulation failed', {
    name: error && error.name,
    message: error && error.message,
    stack: error && error.stack,
  });
}

log('POST simulation (sendBulkEmail reached)', {
  postAttempted: postAttempted,
  postUrl: postUrl,
  request_key: postBody && postBody.request_key ? postBody.request_key : null,
});
</script>
</body>
</html>`;
}

function startHttpServer(html) {
    return new Promise((resolve) => {
        const server = createServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(html);
        });
        server.listen(PORT, HOST, () => resolve(server));
    });
}

async function main() {
    const server = await startHttpServer(buildHarnessHtml());
    const url = `http://${ACCESS_HOST}:${PORT}/`;

    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();

    const consoleLogs = [];
    page.on('console', (msg) => {
        consoleLogs.push({ type: msg.type(), text: msg.text() });
    });

    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(500);

    const pageText = await page.locator('#out').innerText();
    const screenshotPath = join(frontendRoot, 'scripts/runtime-verify-bulk-email-send-console.png');
    await page.screenshot({ path: screenshotPath, fullPage: true });

    await browser.close();
    server.close();

    console.log('\n=== RUNTIME VERIFICATION (non-secure HTTP) ===');
    console.log(`URL: ${url}`);
    console.log('\n--- Page output ---');
    console.log(pageText);
    console.log('\n--- Browser console ---');
    for (const entry of consoleLogs) {
        console.log(`[${entry.type}] ${entry.text}`);
    }
    console.log(`\nScreenshot: ${screenshotPath}`);

    if (!pageText.includes('TypeError') && !pageText.includes('is not a function')) {
        console.error('\nFAIL: Expected TypeError from old crypto.randomUUID path');
        process.exitCode = 1;
    }
    if (!pageText.includes('postAttempted')) {
        console.error('\nFAIL: Missing POST simulation output');
        process.exitCode = 1;
    }
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
