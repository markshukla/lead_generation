import React from 'react';
import { Check, CheckCheck, Clock, AlertCircle, Camera, FileText, Video, Mic } from 'lucide-react';
import type { WhatsAppContact } from '@/modules/whatsapp/types';

function contactDisplayName(contact: WhatsAppContact): string {
    return contact.name ?? contact.full_name ?? contact.phone_number ?? 'Contact';
}

function contactLastMessageText(contact: WhatsAppContact): string | undefined {
    if (typeof contact.last_message === 'string') return contact.last_message;
    return undefined;
}

const MessageStatusIcon = ({ direction, status }: { direction?: string, status?: string }) => {
    if (direction !== 'outbound') return null;
    
    if (status === 'read') {
        return <CheckCheck className="w-3.5 h-3.5 text-[#34B7F1] shrink-0 mt-[2px]" />;
    }
    if (status === 'delivered') {
        return <CheckCheck className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-[2px]" />;
    }
    if (status === 'sent') {
        return <Check className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-[2px]" />;
    }
    if (status === 'failed') {
        return <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0 mt-[2px]" />;
    }
    return <Clock className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-[2px]" />;
};

const MediaSnippet = ({ contact }: { contact: WhatsAppContact }) => {
    const rawText = contactLastMessageText(contact);
    const msgType = contact.last_message_type;

    if (msgType === 'image' || rawText === 'Photo' || rawText === '[image message]' || rawText?.startsWith('Sent image:')) {
        const text = rawText === '[image message]' || rawText?.startsWith('Sent image:') ? 'Photo' : (rawText || 'Photo');
        return (
            <span className="flex items-center gap-1 min-w-0">
                <Camera className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-[2px]" />
                <span className="truncate">{text}</span>
            </span>
        );
    }
    if (msgType === 'document' || rawText === 'Document' || rawText?.startsWith('Sent document:')) {
        const text = rawText?.startsWith('Sent document:') ? rawText.replace('Sent document:', '').trim() : (rawText || 'Document');
        return (
            <span className="flex items-center gap-1 min-w-0">
                <FileText className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-[2px]" />
                <span className="truncate">{text}</span>
            </span>
        );
    }
    if (msgType === 'video' || rawText === 'Video' || rawText?.startsWith('Sent video:')) {
        return (
            <span className="flex items-center gap-1 min-w-0">
                <Video className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-[2px]" />
                <span className="truncate">{rawText || 'Video'}</span>
            </span>
        );
    }
    if (msgType === 'audio' || rawText === 'Audio' || rawText?.startsWith('Sent audio:')) {
        return (
            <span className="flex items-center gap-1 min-w-0">
                <Mic className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-[2px]" />
                <span className="truncate">{rawText || 'Audio'}</span>
            </span>
        );
    }

    return <span className="truncate">{rawText || contact.phone_number}</span>;
};

export function ContactList({ 
    contacts, 
    activeContactId,
    onSelectContact,
    onAddCustomer,
    searchQuery,
    onSearchChange
}: { 
    contacts: WhatsAppContact[], 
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
                    [...contacts]
                        .sort((a, b) => {
                            const timeA = new Date(a.last_message_time || a.last_interaction_at || 0).getTime();
                            const timeB = new Date(b.last_message_time || b.last_interaction_at || 0).getTime();
                            return timeB - timeA;
                        })
                        .map(contact => {
                            const displayName = contactDisplayName(contact);
                            const unread = contact.unread ?? 0;
                            const contactId = contact.id.toString();
                            return (
                            <button
                                key={contactId}
                                onClick={() => onSelectContact(contactId, displayName)}
                                className={`w-full text-left px-3 py-3 border-b border-gray-100 hover:bg-gray-50 transition-colors flex items-center gap-3 ${activeContactId === contactId ? 'bg-[#eef5fa] border-l-4 border-l-[#3498db]' : 'border-l-4 border-l-transparent'}`}
                            >
                                <div className="relative shrink-0">
                                    <div className="w-10 h-10 rounded-full bg-[#046A58] flex items-center justify-center text-white font-semibold text-sm uppercase">
                                        {displayName.substring(0, 2)}
                                    </div>
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex justify-between items-baseline mb-0.5">
                                        <h4 className="font-bold text-gray-800 text-sm truncate">{displayName}</h4>
                                        <span className={`text-xs ${unread > 0 ? 'text-[#046A58] font-medium' : 'text-gray-400'}`}>
                                            {formatTime(contact.last_message_time || contact.last_interaction_at)}
                                        </span>
                                    </div>
                                    <div className="flex justify-between items-center gap-2 mt-1">
                                        <div className="flex items-center gap-1 flex-1 min-w-0">
                                            <MessageStatusIcon direction={contact.last_message_direction} status={contact.last_message_status} />
                                            <div className="text-xs text-gray-500 truncate min-w-0 flex-1 flex items-center">
                                                <MediaSnippet contact={contact} />
                                            </div>
                                        </div>
                                        {unread > 0 && (
                                            <div className="w-5 h-5 rounded-full bg-[#1b9e59] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                                                {unread}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </button>
                            );
                        })
                )}
            </div>
        </div>
    );
}
