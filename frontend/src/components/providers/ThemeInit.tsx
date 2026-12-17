'use client';

import { useEffect } from 'react';

export const THEME_STORAGE_KEY = 'recruit-theme';
export const SCHEME_STORAGE_KEY = 'recruit-color-scheme';

export function ThemeInit() {
    useEffect(() => {
        try {
            const theme = localStorage.getItem(THEME_STORAGE_KEY) || 'teal';
            const scheme = localStorage.getItem(SCHEME_STORAGE_KEY) || 'light';
            document.documentElement.setAttribute('data-theme', theme);
            document.documentElement.setAttribute('data-color-scheme', scheme);
            if (scheme === 'dark') {
                document.documentElement.classList.add('dark');
            } else {
                document.documentElement.classList.remove('dark');
            }
        } catch {
            // Ignore storage access failures in restricted contexts
        }
    }, []);

    return null;
}
