export type ColumnFilterOption = {
    value: string;
    label: string;
    /** Status dot class from existing design tokens (e.g. CANDIDATE_STATUS_CONFIG). */
    dot?: string;
    /** Status background class from existing design tokens. */
    bg?: string;
    /** Status text class from existing design tokens. */
    text?: string;
};

export type ColumnFilterPopoverProps = {
    title: string;
    options: ColumnFilterOption[];
    selectedValues: string[];
    onChange: (values: string[]) => void;
    multiSelect?: boolean;
    searchable?: boolean;
    align?: 'left' | 'center' | 'right';
    className?: string;
    clearLabel?: string;
    searchPlaceholder?: string;
    panelId?: string;
};
