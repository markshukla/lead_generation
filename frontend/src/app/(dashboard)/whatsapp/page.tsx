'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ContactList } from '@/components/whatsapp/ContactList';
import { ChatArea } from '@/components/whatsapp/ChatArea';
import { AddCustomerModal } from '@/components/whatsapp/AddCustomerModal';
import { useWhatsAppUnreadCount } from '@/hooks/useWhatsAppUnreadCount';
import { useWhatsAppEnabled } from '@/hooks/useWhatsAppEnabled';
import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import type { WhatsAppContact, WhatsAppMessage } from '@/modules/whatsapp/types';

function WhatsAppPlaceholder() {
    return (
        <div className="flex flex-col gap-2 max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-strong)]">WhatsApp</h1>
            <p className="text-sm text-[var(--text-muted)]">
                Messaging and templates will be available here. This screen is a placeholder.
            </p>
        </div>
    );
}

function WhatsAppPageEnabled() {
    const [contacts, setContacts] = useState<WhatsAppContact[]>([]);
    const [activeContact, setActiveContact] = useState<WhatsAppContact | null>(null);
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const { mutate: mutateUnreadCount } = useWhatsAppUnreadCount();

    const fetchContacts = useCallback(async (search: string = '') => {
        try {
            const response = await apiClient.get(API_ROUTES.whatsapp.contacts, {
                params: search ? { search } : undefined,
            });
            const data = response.data;
            setContacts(data.results !== undefined ? data.results : data);
        } catch {
            // WhatsApp list degrades gracefully when API is unavailable.
        }
    }, []);

    useEffect(() => {
        const timeoutId = setTimeout(() => {
            void fetchContacts(searchQuery);
        }, 300);
        return () => clearTimeout(timeoutId);
    }, [fetchContacts, searchQuery]);

    const handleSaveCustomer = async (contactData: Record<string, unknown>) => {
        try {
            const response = await apiClient.post(API_ROUTES.whatsapp.contactGetOrCreateByPhone, contactData);
            const newContact = response.data;
            setContacts((prev) => {
                const exists = prev.some(c => c.id === newContact.id);
                if (exists) {
                    return prev.map(c => c.id === newContact.id ? newContact : c);
                }
                return [newContact, ...prev];
            });
            setActiveContact(newContact);
        } catch {
            // Caller UI remains unchanged on failure.
        }
    };

    const handleSelectContact = async (id: string, name: string) => {
        const contact = contacts.find((c) => c.id.toString() === id.toString());
        if (contact) {
            setActiveContact(contact);

            if ((contact.unread ?? 0) > 0) {
                setContacts((prev) =>
                    prev.map((c) => (c.id.toString() === id.toString() ? { ...c, unread: 0 } : c)),
                );
                try {
                    await apiClient.post(API_ROUTES.whatsapp.contactMarkRead(id));
                    mutateUnreadCount();
                } catch {
                    // Unread badge refresh is best-effort.
                }
            }
        } else {
            setActiveContact({ id, name, phone_number: '' });
        }
    };

    const handleContactMessageUpdate = useCallback((message?: WhatsAppMessage) => {
        if (!message) return;
        const targetContactId = typeof message.contact === 'object' ? message.contact?.id : message.contact;

        setContacts((prev) => {
            const index = prev.findIndex((c) => {
                if (targetContactId !== undefined && targetContactId !== null) {
                    return c.id.toString() === targetContactId.toString();
                }
                return activeContact && c.id.toString() === activeContact.id.toString();
            });

            if (index < 0) {
                void fetchContacts(searchQuery);
                return prev;
            }

            const existing = prev[index];
            const isStatusOnlyUpdate = message.status && message.content === undefined;

            const updatedContact = isStatusOnlyUpdate
                ? { ...existing, last_message_status: message.status }
                : {
                    ...existing,
                    last_message: message.content || existing.last_message,
                    last_message_time: message.created_at || new Date().toISOString(),
                    last_message_direction: message.direction || existing.last_message_direction,
                    last_message_status: message.status || existing.last_message_status,
                    last_interaction_at: message.created_at || new Date().toISOString(),
                };

            const nextContacts = [...prev];
            nextContacts.splice(index, 1);
            return [updatedContact, ...nextContacts];
        });

        void fetchContacts(searchQuery);
    }, [activeContact, fetchContacts, searchQuery]);

    return (
        <div className="h-[calc(100vh-3.5rem)] -m-4 sm:-m-6 lg:-m-8 flex overflow-hidden bg-white">
            <ContactList
                contacts={contacts}
                activeContactId={activeContact?.id?.toString() || null}
                onSelectContact={handleSelectContact}
                onAddCustomer={() => setIsAddModalOpen(true)}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
            />
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                <ChatArea contact={activeContact} onContactUpdate={handleContactMessageUpdate} />
            </div>
            <AddCustomerModal
                isOpen={isAddModalOpen}
                onClose={() => setIsAddModalOpen(false)}
                onSave={handleSaveCustomer}
            />
        </div>
    );
}

export default function WhatsAppPage() {
    const { data: enabled, isLoading } = useWhatsAppEnabled();

    if (isLoading || !enabled) {
        return <WhatsAppPlaceholder />;
    }

    return <WhatsAppPageEnabled />;
}
