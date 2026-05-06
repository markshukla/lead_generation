/**
 * Single source of truth for product name and tagline. Override in deployment via
 * NEXT_PUBLIC_APP_NAME / NEXT_PUBLIC_APP_TAGLINE (see .env.example).
 */
export const BRAND = {
    appName: (process.env.NEXT_PUBLIC_APP_NAME || 'Lead Management').trim(),
    tagline: (process.env.NEXT_PUBLIC_APP_TAGLINE || 'AI Powered Recruitment').trim(),
} as const;
