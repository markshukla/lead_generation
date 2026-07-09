/**
 * Job refer link validation — mirrors backend job_refer_link_validation.py.
 *
 * Constants mirror:
 *   backend/apps/jobs/data/job_refer_link_constants.json
 */

import sharedLimits from './job_refer_link_constants.json';

export const JOB_REFER_LINK_LIMITS = {
  maxLinks: sharedLimits.max_job_refer_links,
  maxUrlLength: sharedLimits.max_job_refer_link_length,
} as const;

const ALLOWED_SCHEMES = new Set(['http', 'https']);
const SCHEME_PREFIX_RE = /^https?:\/\//i;
const SCHEME_COLON_RE = /^([a-z][a-z0-9+.-]*):/i;

function rejectDisallowedScheme(raw: string): void {
  if (SCHEME_PREFIX_RE.test(raw)) {
    const scheme = raw.split('://', 1)[0].toLowerCase();
    if (!ALLOWED_SCHEMES.has(scheme)) {
      throw new Error(`Only http and https URLs are allowed. Unsupported scheme: ${scheme}.`);
    }
    return;
  }
  const colonMatch = raw.match(SCHEME_COLON_RE);
  if (colonMatch) {
    const scheme = colonMatch[1].toLowerCase();
    if (!ALLOWED_SCHEMES.has(scheme)) {
      throw new Error(`Only http and https URLs are allowed. Unsupported scheme: ${scheme}.`);
    }
  }
}

function canonicalDedupeKey(url: string): string {
  const u = new URL(url);
  let path = u.pathname || '';
  if (path === '/') {
    path = '';
  } else if (path.endsWith('/')) {
    path = path.slice(0, -1);
  }
  const query = u.search || '';
  return `${u.protocol}//${u.hostname.toLowerCase()}${path}${query}`;
}

function rebuildCanonicalUrl(url: string): string {
  const u = new URL(url);
  let path = u.pathname || '';
  if (path === '/') {
    path = '';
  } else if (path.endsWith('/')) {
    path = path.slice(0, -1);
  }
  const port = u.port ? `:${u.port}` : '';
  const query = u.search || '';
  const hash = u.hash || '';
  return `${u.protocol}//${u.hostname.toLowerCase()}${port}${path}${query}${hash}`;
}

export function normalizeJobReferLink(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('Each job refer link must be a URL string.');
  }

  const raw = value.trim();
  if (!raw) {
    throw new Error('Job refer links cannot contain empty values.');
  }

  rejectDisallowedScheme(raw);

  const href = SCHEME_PREFIX_RE.test(raw) ? raw : `https://${raw}`;
  if (href.length > JOB_REFER_LINK_LIMITS.maxUrlLength) {
    throw new Error(
      `Each job refer link must be ${JOB_REFER_LINK_LIMITS.maxUrlLength} characters or fewer.`,
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(href);
  } catch {
    throw new Error('Enter a valid http or https URL (e.g. https://example.com/jobs/123).');
  }

  if (!ALLOWED_SCHEMES.has(parsed.protocol.replace(':', '')) || !parsed.hostname) {
    throw new Error('Enter a valid http or https URL (e.g. https://example.com/jobs/123).');
  }

  return rebuildCanonicalUrl(parsed.toString());
}

export function validateJobReferLinksList(value: unknown): string[] {
  if (value == null) return [];
  if (!Array.isArray(value)) {
    throw new Error('job_refer_links must be a list of URL strings.');
  }

  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const link = normalizeJobReferLink(item);
    const key = canonicalDedupeKey(link);
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(link);
  }

  if (normalized.length > JOB_REFER_LINK_LIMITS.maxLinks) {
    throw new Error(`A job may have at most ${JOB_REFER_LINK_LIMITS.maxLinks} refer links.`);
  }
  return normalized;
}

export function validateJobReferLinks(value: unknown): string | null {
  try {
    validateJobReferLinksList(value);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'Invalid job refer links.';
  }
}

/** True when a stored link is safe to render as an external href. */
export function isRenderableJobReferLink(value: unknown): value is string {
  try {
    normalizeJobReferLink(value);
    return true;
  } catch {
    return false;
  }
}

/** Split pasted or typed text into candidate URLs (newline or comma separated). */
export function splitJobReferLinkInput(text: string): string[] {
  return text
    .split(/[\r\n,]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}
