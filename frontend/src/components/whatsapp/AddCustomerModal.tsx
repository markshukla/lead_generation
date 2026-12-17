import React, { useState, useEffect } from 'react';
import { candidateService, Candidate } from '@/modules/candidates/services/candidateService';
import { Search, Loader2 } from 'lucide-react';

type AddCustomerModalProps = {
    isOpen: boolean;
    onClose: () => void;
    onSave: (contactData: Record<string, unknown>) => Promise<void>;
};

export function AddCustomerModal({ isOpen, onClose, onSave }: AddCustomerModalProps) {
    const [tab, setTab] = useState<'existing' | 'new'>('existing');

    // Add New state
    const [custName, setCustName] = useState("");
    const [custPhone, setCustPhone] = useState("");
    const [countryCode, setCountryCode] = useState("+91");
    const [custNotes, setCustNotes] = useState("");
    
    // Existing Candidate state
    const [searchTerm, setSearchTerm] = useState("");
    const [searchResults, setSearchResults] = useState<Candidate[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [selectedCandidate, setSelectedCandidate] = useState<Candidate | null>(null);

    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        if (!isOpen) {
            // Reset state when closed
            setTab('existing');
            setCustName("");
            setCustPhone("");
            setCountryCode("+91");
            setCustNotes("");
            setSearchTerm("");
            setSearchResults([]);
            setSelectedCandidate(null);
            setIsSaving(false);
        }
    }, [isOpen]);

    useEffect(() => {
        if (tab !== 'existing') return;
        
        const delayDebounceFn = setTimeout(async () => {
            if (searchTerm.trim().length < 2) {
                setSearchResults([]);
                return;
            }
            setIsSearching(true);
            try {
                const res = await candidateService.getCandidates({ search: searchTerm });
                if (Array.isArray(res)) {
                    setSearchResults(res);
                } else if (res.results) {
                    setSearchResults(res.results);
                }
            } catch (error) {
                console.error("Failed to search candidates:", error);
            } finally {
                setIsSearching(false);
            }
        }, 500);

        return () => clearTimeout(delayDebounceFn);
    }, [searchTerm, tab]);

    if (!isOpen) return null;

    const handleSaveNew = async () => {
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

    const handleSaveExisting = async () => {
        if (!selectedCandidate) return;
        setIsSaving(true);
        try {
            await onSave({
                candidate: selectedCandidate.id,
                name: selectedCandidate.full_name,
                phone_number: selectedCandidate.phone || '', // May be empty
                notes: `Linked from ATS Candidate: ${selectedCandidate.full_name}`
            });
            onClose();
        } catch (error) {
            console.error("Failed to save customer:", error);
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-2xl border border-gray-200 flex flex-col gap-4 animate-in fade-in zoom-in duration-200">
                <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                    <h3 className="text-base font-bold text-gray-800">Add Candidate</h3>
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

                <div className="flex rounded-md bg-gray-100 p-1">
                    <button
                        type="button"
                        onClick={() => setTab('existing')}
                        className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors ${
                            tab === 'existing'
                                ? 'bg-white text-gray-800 shadow-sm'
                                : 'text-gray-500 hover:text-gray-700'
                        }`}
                    >
                        Existing
                    </button>
                    <button
                        type="button"
                        onClick={() => setTab('new')}
                        className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors ${
                            tab === 'new'
                                ? 'bg-white text-gray-800 shadow-sm'
                                : 'text-gray-500 hover:text-gray-700'
                        }`}
                    >
                        Add New
                    </button>
                </div>

                <div className="min-h-[220px]">
                    {tab === 'existing' ? (
                        <div className="space-y-4">
                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                                <input
                                    type="text"
                                    placeholder="Search by name, email, or phone..."
                                    value={searchTerm}
                                    onChange={(e) => {
                                        setSearchTerm(e.target.value);
                                        setSelectedCandidate(null);
                                    }}
                                    className="w-full rounded-md border border-gray-300 pl-9 pr-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500"
                                />
                                {isSearching && (
                                    <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 animate-spin" />
                                )}
                            </div>

                            {searchTerm.length >= 2 && !selectedCandidate && (
                                <div className="border border-gray-200 rounded-md max-h-48 overflow-y-auto bg-white shadow-sm">
                                    {searchResults.length === 0 && !isSearching ? (
                                        <div className="p-3 text-center text-xs text-gray-500">No candidates found.</div>
                                    ) : (
                                        searchResults.map(candidate => (
                                            <div 
                                                key={candidate.id}
                                                onClick={() => setSelectedCandidate(candidate)}
                                                className="p-3 border-b border-gray-100 last:border-0 hover:bg-gray-50 cursor-pointer transition-colors"
                                            >
                                                <div className="font-semibold text-sm text-gray-800">{candidate.full_name}</div>
                                                <div className="text-xs text-gray-500 flex gap-2 mt-0.5">
                                                    {candidate.primary_email && <span>{candidate.primary_email}</span>}
                                                    {candidate.phone && <span>• {candidate.phone}</span>}
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}

                            {selectedCandidate && (
                                <div className="rounded-md bg-sky-50 border border-sky-100 p-4 relative">
                                    <button 
                                        onClick={() => setSelectedCandidate(null)}
                                        className="absolute top-2 right-2 text-sky-400 hover:text-sky-600"
                                    >
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                                    </button>
                                    <h4 className="text-sm font-bold text-sky-900 mb-1">Selected Candidate</h4>
                                    <div className="text-sm text-sky-800">{selectedCandidate.full_name}</div>
                                    <div className="text-xs text-sky-700 mt-1">{selectedCandidate.primary_email} {selectedCandidate.phone ? `| ${selectedCandidate.phone}` : ''}</div>
                                    {!selectedCandidate.phone && (
                                        <div className="text-xs text-red-500 mt-2 font-semibold">
                                            Warning: This candidate does not have a phone number. Adding them to WhatsApp may fail.
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ) : (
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
                    )}
                </div>

                <div className="flex justify-end gap-2 border-t border-gray-100 pt-3 mt-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-md border border-gray-300 px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 transition-colors"
                    >
                        Cancel
                    </button>
                    {tab === 'existing' ? (
                        <button
                            type="button"
                            disabled={isSaving || !selectedCandidate}
                            onClick={handleSaveExisting}
                            className="rounded-md bg-[#046A58] hover:bg-[#035244] text-white px-4 py-2 text-xs font-semibold disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
                        >
                            {isSaving ? "Saving..." : "Save & Start Conversation"}
                        </button>
                    ) : (
                        <button
                            type="button"
                            disabled={isSaving || !custName || !custPhone}
                            onClick={handleSaveNew}
                            className="rounded-md bg-[#046A58] hover:bg-[#035244] text-white px-4 py-2 text-xs font-semibold disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
                        >
                            {isSaving ? "Saving..." : "Save & Start Conversation"}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
