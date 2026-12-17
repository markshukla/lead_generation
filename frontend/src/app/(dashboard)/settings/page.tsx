import { ThemeSettingsSection } from '@/components/settings/ThemeSettingsSection';

export default function SettingsPage() {
    return (
        <div className="space-y-5 max-w-5xl">
            <div className="border-b border-[var(--border-subtle)] pb-4">
                <h1 className="text-xl font-semibold text-[var(--text-strong)]">Settings</h1>
                <p className="mt-1 text-xs sm:text-sm text-[var(--text-muted)]">
                    Configure workspace appearance, accent colors, and visual preferences.
                </p>
            </div>

            <ThemeSettingsSection />
        </div>
    );
}
