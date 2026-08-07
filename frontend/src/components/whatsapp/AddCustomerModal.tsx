import React, { useState } from 'react';

type AddCustomerModalProps = {
    isOpen: boolean;
    onClose: () => void;
    onSave: (contactData: any) => Promise<void>;
};

export function AddCustomerModal({ isOpen, onClose, onSave }: AddCustomerModalProps) {
    const [custName, setCustName] = useState("");
    const [custPhone, setCustPhone] = useState("");
    const [countryCode, setCountryCode] = useState("+91");
    const [custNotes, setCustNotes] = useState("");
    const [isSaving, setIsSaving] = useState(false);

    if (!isOpen) return null;

    const handleSave = async () => {
        if (!custName || !custPhone) return;
        setIsSaving(true);
        try {
            await onSave({
                name: custName,
                phone_number: `${countryCode}${custPhone}`,
                notes: custNotes
            });
            onClose();
        } catch (error) {
            console.error("Failed to save customer:", error);
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-2xl border border-gray-200 flex flex-col gap-4 animate-in fade-in zoom-in duration-200">
                <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                    <h3 className="text-base font-bold text-gray-800">Add New Candidate</h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className="text-gray-400 hover:text-gray-600 transition-colors"
                    >
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                <div className="space-y-3">
                    <div className="space-y-1">
                        <label className="text-xs font-semibold text-gray-600">Candidate Name *</label>
                        <input
                            type="text"
                            placeholder="e.g. John Doe"
                            value={custName}
                            onChange={(e) => setCustName(e.target.value)}
                            className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500"
                        />
                    </div>

                    <div className="space-y-1">
                        <label className="text-xs font-semibold text-gray-600">Mobile Number *</label>
                        <div className="flex gap-2">
                            <select
                                value={countryCode}
                                onChange={(e) => setCountryCode(e.target.value)}
                                className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-700 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500"
                            >
                                <option value="+91">+91 (India)</option>
                                <option value="+1">+1 (US/Canada)</option>
                                <option value="+44">+44 (UK)</option>
                                <option value="+971">+971 (UAE)</option>
                            </select>
                            <input
                                type="text"
                                placeholder="e.g. 9900088888"
                                value={custPhone}
                                onChange={(e) => setCustPhone(e.target.value)}
                                className="flex-1 rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500"
                            />
                        </div>
                    </div>



                    <div className="space-y-1">
                        <label className="text-xs font-semibold text-gray-600">Notes (Optional)</label>
                        <textarea
                            placeholder="Add details about project or requirements..."
                            value={custNotes}
                            onChange={(e) => setCustNotes(e.target.value)}
                            rows={2}
                            className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500 resize-none"
                        />
                    </div>
                </div>

                <div className="flex justify-end gap-2 border-t border-gray-100 pt-3 mt-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-md border border-gray-300 px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 transition-colors"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        disabled={isSaving || !custName || !custPhone}
                        onClick={handleSave}
                        className="rounded-md bg-[#046A58] hover:bg-[#035244] text-white px-4 py-2 text-xs font-semibold disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
                    >
                        {isSaving ? "Saving..." : "Save & Start Conversation"}
                    </button>
                </div>
            </div>
        </div>
    );
}
