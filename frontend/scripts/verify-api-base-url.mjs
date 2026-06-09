/**
 * Senior verification: apiBaseUrl resolution matrix (no browser required).
 * Run: node scripts/verify-api-base-url.mjs
 */

const LOCAL = 'http://localhost:8000';

function normalizeBaseUrl(url) {
    return url.replace(/\/$/, '');
}

function isLocalHostname(hostname) {
    return hostname === 'localhost' || hostname === '127.0.0.1';
}

function tryParseHttpUrl(url) {
    if (!url) return null;
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        return parsed;
    } catch {
        return null;
    }
}

function resolveApiBaseUrl(envUrl, windowHostname, windowOrigin) {
    const env = normalizeBaseUrl(envUrl || '');
    const parsedEnv = tryParseHttpUrl(env);

    if (windowHostname !== undefined) {
        const hostname = windowHostname;
        const origin = windowOrigin;

        if (isLocalHostname(hostname)) {
            if (parsedEnv) return normalizeBaseUrl(parsedEnv.href);
            return LOCAL;
        }

        if (env) {
            if (!parsedEnv) return origin;
            const configuredHost = parsedEnv.hostname;
            if (!isLocalHostname(configuredHost) && configuredHost !== hostname) {
                return normalizeBaseUrl(parsedEnv.href);
            }
        }

        return origin;
    }

    if (parsedEnv) return normalizeBaseUrl(parsedEnv.href);
    return LOCAL;
}

const cases = [
    {
        name: 'local dev default',
        env: '',
        host: 'localhost',
        origin: 'http://localhost:3000',
        expect: LOCAL,
    },
    {
        name: 'EC2 with baked localhost env (production bug scenario)',
        env: 'http://localhost:8000',
        host: '13.127.171.230',
        origin: 'http://13.127.171.230',
        expect: 'http://13.127.171.230',
    },
    {
        name: 'EC2 with correct env',
        env: 'http://13.127.171.230',
        host: '13.127.171.230',
        origin: 'http://13.127.171.230',
        expect: 'http://13.127.171.230',
    },
    {
        name: 'invalid env on EC2',
        env: 'abcxyz',
        host: '13.127.171.230',
        origin: 'http://13.127.171.230',
        expect: 'http://13.127.171.230',
    },
    {
        name: 'separate API subdomain',
        env: 'https://api.example.com',
        host: 'app.example.com',
        origin: 'https://app.example.com',
        expect: 'https://api.example.com',
    },
];

let failed = 0;
for (const c of cases) {
    const got = resolveApiBaseUrl(c.env, c.host, c.origin);
    const ok = got === c.expect;
    if (!ok) failed += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${c.name}: got=${got} expect=${c.expect}`);
}

if (failed > 0) {
    process.exit(1);
}
console.log('\nAll apiBaseUrl cases passed.');
