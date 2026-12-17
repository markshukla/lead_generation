'use client';

import { useEffect, useState } from 'react';
import {
    Palette,
    Check,
    Sun,
    Moon,
    MoonStar,
    Layers,
    BookOpen,
} from 'lucide-react';
import { SCHEME_STORAGE_KEY, THEME_STORAGE_KEY } from '@/components/providers/ThemeInit';

const themes = [
    { key: 'teal', label: 'Ocean Teal', className: 'theme-dot-teal' },
    { key: 'sapphire', label: 'Sapphire', className: 'theme-dot-sapphire' },
    { key: 'indigo', label: 'Royal Indigo', className: 'theme-dot-indigo' },
    { key: 'emerald', label: 'Emerald', className: 'theme-dot-emerald' },
    { key: 'coral', label: 'Coral', className: 'theme-dot-coral' },
    { key: 'amber', label: 'Amber', className: 'theme-dot-amber' },
    { key: 'cyan', label: 'Cyan', className: 'theme-dot-cyan' },
    { key: 'slate', label: 'Slate', className: 'theme-dot-slate' },
    { key: 'plum', label: 'Plum', className: 'theme-dot-plum' },
    { key: 'crimson', label: 'Crimson', className: 'theme-dot-crimson' },
] as const;

const colorSchemes = [
    { key: 'light', label: 'Light Canvas', icon: Sun, desc: 'Alabaster & crisp white' },
    { key: 'dark', label: 'Deep Slate', icon: Moon, desc: 'Low-glare dark mode' },
    { key: 'midnight', label: 'Midnight OLED', icon: MoonStar, desc: 'High-contrast obsidian' },
    { key: 'slate-dusk', label: 'Slate Dusk', icon: Layers, desc: 'Soft twilight navy' },
    { key: 'warm-paper', label: 'Warm Paper', icon: BookOpen, desc: 'Soft cream reading mode' },
] as const;

type ThemeKey = (typeof themes)[number]['key'];
type SchemeKey = (typeof colorSchemes)[number]['key'];

function getStoredTheme(): ThemeKey {
    if (typeof window === 'undefined') return 'teal';
    const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    return storedTheme && themes.some((t) => t.key === storedTheme) ? (storedTheme as ThemeKey) : 'teal';
}

function getStoredScheme(): SchemeKey {
    if (typeof window === 'undefined') return 'light';
    const storedScheme = window.localStorage.getItem(SCHEME_STORAGE_KEY);
    return storedScheme && colorSchemes.some((s) => s.key === storedScheme) ? (storedScheme as SchemeKey) : 'light';
}

export function ThemeSettingsSection() {
    const [activeTheme, setActiveTheme] = useState<ThemeKey>('teal');
    const [activeScheme, setActiveScheme] = useState<SchemeKey>('light');

    useEffect(() => {
        setActiveTheme(getStoredTheme());
        setActiveScheme(getStoredScheme());
    }, []);

    useEffect(() => {
        document.documentElement.dataset.theme = activeTheme;
        document.documentElement.setAttribute('data-color-scheme', activeScheme);
        if (activeScheme === 'dark') {
            document.documentElement.classList.add('dark');
        } else {
            document.documentElement.classList.remove('dark');
        }
    }, [activeScheme, activeTheme]);

    const updateTheme = (theme: ThemeKey) => {
        setActiveTheme(theme);
        window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    };

    const updateScheme = (scheme: SchemeKey) => {
        setActiveScheme(scheme);
        window.localStorage.setItem(SCHEME_STORAGE_KEY, scheme);
    };

    return (
        <div className="rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)] overflow-hidden">
            <div className="border-b border-[var(--border-subtle)] p-4 sm:px-6 sm:py-5 bg-[var(--surface-muted)]/70">
                <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-md)] bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
                        <Palette className="h-5 w-5" />
                    </div>
                    <div>
                        <h3 className="text-base sm:text-lg font-semibold text-[var(--text-strong)]">
                            Appearance &amp; Theme
                        </h3>
                        <p className="text-xs sm:text-sm font-medium text-[var(--text-muted)]">
                            Choose your primary brand accent and background surface mode.
                        </p>
                    </div>
                </div>
            </div>

            <div className="p-4 sm:p-6 space-y-5 sm:space-y-6">
                <div className="space-y-3">
                    <label className="block text-xs font-bold text-[var(--text-strong)] uppercase tracking-wider">
                        Accent Color
                    </label>
                    <div className="flex flex-wrap gap-3">
                        {themes.map((item) => {
                            const isActive = activeTheme === item.key;
                            return (
                                <button
                                    key={item.key}
                                    type="button"
                                    onClick={() => updateTheme(item.key)}
                                    className={`relative flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] hover:scale-105 active:scale-95 transition ${
                                        isActive
                                            ? 'ring-2 ring-[var(--accent)] ring-offset-2 scale-105 border-[var(--border-strong)]'
                                            : ''
                                    }`}
                                    title={item.label}
                                    aria-label={item.label}
                                >
                                    <span
                                        className={`h-7 w-7 rounded-full ${item.className} flex items-center justify-center text-white shadow-xs`}
                                    >
                                        {isActive && <Check className="w-4 h-4 text-white font-bold" />}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="space-y-3 pt-1">
                    <label className="block text-xs font-bold text-[var(--text-strong)] uppercase tracking-wider">
                        Surface Mode
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                        {colorSchemes.map((scheme) => {
                            const isActive = activeScheme === scheme.key;
                            const SchemeIcon = scheme.icon;
                            return (
                                <button
                                    key={scheme.key}
                                    type="button"
                                    onClick={() => updateScheme(scheme.key)}
                                    className={`flex flex-col items-start p-3 rounded-[var(--radius-md)] border text-left transition hover:scale-[1.01] active:scale-[0.99] ${
                                        isActive
                                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-strong)] shadow-xs'
                                            : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] text-[var(--text-muted)]'
                                    }`}
                                >
                                    <div className="flex items-center gap-2">
                                        <SchemeIcon className="w-4 h-4 shrink-0" />
                                        <span className="text-xs font-bold text-[var(--text-strong)]">{scheme.label}</span>
                                    </div>
                                    <span className="text-[11px] text-[var(--text-subtle)] block mt-1 font-normal">
                                        {scheme.desc}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
}
