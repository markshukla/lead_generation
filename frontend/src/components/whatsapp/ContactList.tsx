import React from 'react';

type Contact = {
    id: string;
    phone_number: string;
    name: string;
    unread: number;
    last_interaction_at: string;
    last_message?: string;
    last_message_time?: string;
    last_message_direction?: 'inbound' | 'outbound';
    last_message_status?: string;
};

const MessageStatusIcon = ({ direction, status }: { direction?: string, status?: string }) => {
    if (direction !== 'outbound') return null;
    
    if (status === 'read') {
        return (
            <svg viewBox="0 0 16 11" width="14" height="10" className="text-[#34B7F1] fill-current shrink-0 mt-[2px]">
                <path d="M11.8 1L11 0.2C10.7-0.1 10.3-0.1 10 0.2L4.6 5.6L2.3 3.3C2-3.6 1.6-3.6 1.3 3.3L0.2 4.4C-0.1 4.7-0.1 5.1 0.2 5.4L4.1 9.3C4.4 9.6 4.8 9.6 5.1 9.3L11.8 2.6C12.1 2.3 12.1 1.9 11.8 1.6V1ZM15.8 1.6C16.1 1.3 16.1 0.9 15.8 0.6L15 0.2C14.7-0.1 14.3-0.1 14 0.2L9.2 5L10.3 6.1L15.8 1.6ZM5.1 10.8C4.8 11.1 4.4 11.1 4.1 10.8L3 9.7L4.1 8.6L5.1 9.7C5.4 10 5.4 10.4 5.1 10.8Z"></path>
            </svg>
        );
    }
    if (status === 'delivered') {
        return (
            <svg viewBox="0 0 16 11" width="14" height="10" className="text-gray-400 fill-current shrink-0 mt-[2px]">
                <path d="M11.8 1L11 0.2C10.7-0.1 10.3-0.1 10 0.2L4.6 5.6L2.3 3.3C2-3.6 1.6-3.6 1.3 3.3L0.2 4.4C-0.1 4.7-0.1 5.1 0.2 5.4L4.1 9.3C4.4 9.6 4.8 9.6 5.1 9.3L11.8 2.6C12.1 2.3 12.1 1.9 11.8 1.6V1ZM15.8 1.6C16.1 1.3 16.1 0.9 15.8 0.6L15 0.2C14.7-0.1 14.3-0.1 14 0.2L9.2 5L10.3 6.1L15.8 1.6ZM5.1 10.8C4.8 11.1 4.4 11.1 4.1 10.8L3 9.7L4.1 8.6L5.1 9.7C5.4 10 5.4 10.4 5.1 10.8Z"></path>
            </svg>
        );
    }
    if (status === 'sent') {
        return (
            <svg viewBox="0 0 11 9" width="10" height="8" className="text-gray-400 fill-current shrink-0 mt-[3px]">
                <path d="M10.8 1.6C11.1 1.3 11.1 0.9 10.8 0.6L10 0.2C9.7-0.1 9.3-0.1 9 0.2L3.6 5.6L1.3 3.3C1-3.6 0.6-3.6 0.3 3.3L-0.8 4.4C-1.1 4.7-1.1 5.1 -0.8 5.4L3.1 9.3C3.4 9.6 3.8 9.6 4.1 9.3L10.8 2.6C11.1 2.3 11.1 1.9 10.8 1.6V1Z"></path>
            </svg>
        );
    }
    if (status === 'failed') {
        return (
             <svg className="w-3.5 h-3.5 text-red-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
        );
    }
    return (
        <svg className="w-3 h-3 text-gray-400 shrink-0 mt-[2px]" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
    ); // queued/processing
};

export function ContactList({ 
    contacts, 
    activeContactId,
    onSelectContact,
    onAddCustomer,
    searchQuery,
    onSearchChange
}: { 
    contacts: Contact[], 
    activeContactId: string | null,
    onSelectContact: (id: string, name: string) => void,
    onAddCustomer?: () => void,
    searchQuery?: string,
    onSearchChange?: (query: string) => void
}) {
    const formatTime = (dateString?: string) => {
        if (!dateString) return '';
        const date = new Date(dateString);
        const now = new Date();
        
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
        const dateOnly = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        
        if (dateOnly.getTime() === today.getTime()) {
            return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
        } else if (dateOnly.getTime() === yesterday.getTime()) {
            return 'Yesterday';
        } else {
            return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        }
    };

    return (
        <div className="w-80 border-r border-gray-200 bg-white flex flex-col h-full shrink-0">
            {/* Header */}
            <div className="p-3 bg-[#046A58] flex items-center justify-between text-white">
                <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold">Conversations</h2>
                    <button className="p-1 hover:bg-white/10 rounded transition-colors">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                        </svg>
                    </button>
                </div>
                <button 
                    onClick={onAddCustomer}
                    className="px-3 py-1.5 bg-[#0a8670] hover:bg-[#0c9c82] rounded text-sm font-medium transition-colors flex items-center gap-1"
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Add Candidate
                </button>
            </div>
            
            {/* Search */}
            <div className="p-2 border-b border-gray-200 bg-white">
                <div className="relative">
                    <input 
                        type="text" 
                        placeholder="Search candidate..." 
                        value={searchQuery || ''}
                        onChange={(e) => onSearchChange?.(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-gray-50 border-none rounded-lg text-sm text-gray-900 font-medium placeholder:text-gray-400 placeholder:font-normal focus:ring-2 focus:ring-[#046A58]/20 focus:bg-white transition-all outline-none"
                    />
                    <svg className="w-5 h-5 text-gray-400 absolute left-3 top-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                </div>
            </div>
            
            {/* Contact List */}
            <div className="flex-1 overflow-y-auto">
                {contacts.length === 0 ? (
                    <div className="p-6 text-center text-gray-400 text-sm">
                        No contacts found
                    </div>
                ) : (
                    contacts.map(contact => (
                        <button
                            key={contact.id}
                            onClick={() => onSelectContact(contact.id, contact.name)}
                            className={`w-full text-left px-3 py-3 border-b border-gray-100 hover:bg-gray-50 transition-colors flex items-center gap-3 ${activeContactId === contact.id ? 'bg-[#eef5fa] border-l-4 border-l-[#3498db]' : 'border-l-4 border-l-transparent'}`}
                        >
                            <div className="relative shrink-0">
                                <div className="w-10 h-10 rounded-full bg-[#046A58] flex items-center justify-center text-white font-semibold text-sm uppercase">
                                    {contact.name.substring(0, 2)}
                                </div>
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="flex justify-between items-baseline mb-0.5">
                                    <h4 className="font-bold text-gray-800 text-sm truncate">{contact.name}</h4>
                                    <span className={`text-xs ${contact.unread > 0 ? 'text-[#046A58] font-medium' : 'text-gray-400'}`}>
                                        {formatTime(contact.last_message_time || contact.last_interaction_at)}
                                    </span>
                                </div>
                                <div className="flex justify-between items-center gap-2 mt-1">
                                    <div className="flex items-start gap-1 flex-1 min-w-0">
                                        <MessageStatusIcon direction={contact.last_message_direction} status={contact.last_message_status} />
                                        <p className="text-xs text-gray-500 truncate">{contact.last_message || contact.phone_number}</p>
                                    </div>
                                    {contact.unread > 0 && (
                                        <div className="w-5 h-5 rounded-full bg-[#1b9e59] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                                            {contact.unread}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </button>
                    ))
                )}
            </div>
        </div>
    );
}
