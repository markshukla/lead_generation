/**
 * Case/whitespace-insensitive deduplication for filter dropdown labels.
 * Mirrors backend core.filters.filter_options.dedupe_filter_options.
 */

function normalizeFilterOptionKey(value: string): string {
    return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function cleanFilterOption(value: string): string {
    return value.trim().replace(/\s+/g, ' ');
}

/**
 * Return sorted unique filter labels.
 * Values that differ only by case or whitespace collapse to one entry.
 * The canonical label is the most frequent raw variant; ties break alphabetically.
 */
export function dedupeFilterOptions(rawValues: Iterable<string | null | undefined>): string[] {
    const groups = new Map<string, Map<string, number>>();

    for (const raw of rawValues) {
        if (raw == null) continue;
        const cleaned = cleanFilterOption(String(raw));
        if (!cleaned) continue;
        const key = normalizeFilterOptionKey(cleaned);
        let variants = groups.get(key);
        if (!variants) {
            variants = new Map();
            groups.set(key, variants);
        }
        variants.set(cleaned, (variants.get(cleaned) ?? 0) + 1);
    }

    const canonical: string[] = [];
    for (const key of [...groups.keys()].sort()) {
        const variants = groups.get(key)!;
        const label = [...variants.entries()].sort(
            (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }),
        )[0][0];
        canonical.push(label);
    }

    return canonical.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}
