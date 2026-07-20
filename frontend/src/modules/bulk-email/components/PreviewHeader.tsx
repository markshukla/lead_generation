'use client';

type Props = {
    fromLabel: string;
    toLabel: string;
    subject: string;
    companyName?: string;
    ccAddresses?: string[];
    bccAddresses?: string[];
};

export function PreviewHeader({
    fromLabel,
    toLabel,
    subject,
    companyName,
    ccAddresses = [],
    bccAddresses = [],
}: Props) {
    const initials = (companyName || 'Company')
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0])
        .join('')
        .toUpperCase();

    return (
        <div className="shrink-0 border-b border-gray-100 bg-white">
            <div className="flex items-center gap-2.5 border-b border-gray-50 px-4 py-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-purple-600 to-purple-700 text-xs font-bold text-white shadow-sm">
                    {initials}
                </div>
                <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-gray-900">{companyName || 'Company'}</p>
                    <p className="text-[10px] text-gray-500">Email preview</p>
                </div>
            </div>
            <div className="space-y-2 px-4 py-3 text-xs text-gray-600">
                <div className="flex gap-2">
                    <span className="w-12 shrink-0 font-semibold text-gray-500">From</span>
                    <span className="truncate text-gray-800">{fromLabel}</span>
                </div>
                <div className="flex gap-2">
                    <span className="w-12 shrink-0 font-semibold text-gray-500">To</span>
                    <span className="truncate text-gray-800">{toLabel}</span>
                </div>
                <div className="flex gap-2">
                    <span className="w-12 shrink-0 font-semibold text-gray-500">CC</span>
                    <span className={ccAddresses.length > 0 ? 'truncate text-gray-800' : 'text-gray-400'}>
                        {ccAddresses.length > 0 ? ccAddresses.join(', ') : '—'}
                    </span>
                </div>
                <div className="flex gap-2">
                    <span className="w-12 shrink-0 font-semibold text-gray-500">BCC</span>
                    <span className={bccAddresses.length > 0 ? 'truncate text-gray-800' : 'text-gray-400'}>
                        {bccAddresses.length > 0 ? bccAddresses.join(', ') : '—'}
                    </span>
                </div>
                <div className="flex gap-2">
                    <span className="w-12 shrink-0 font-semibold text-gray-500">Subject</span>
                    <span className="font-medium text-gray-900">{subject || '(No subject)'}</span>
                </div>
            </div>
        </div>
    );
}
