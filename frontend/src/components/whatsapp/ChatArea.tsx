import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useWebSocket } from '@/hooks/useWebSocket';
import { useWhatsAppTemplatesQuery } from '@/hooks/useWhatsAppTemplates';
import { Check, CheckCheck, Clock, AlertCircle, Loader2, ChevronDown, CornerUpLeft, Copy, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { resolveMediaUrl } from '@/services/apiBaseUrl';
import { useWhatsAppUnreadCount } from '@/hooks/useWhatsAppUnreadCount';
import { WhatsAppEmptyWorkspace, WhatsAppTemplatePicker } from '@/components/whatsapp/WhatsAppTemplatePicker';
import {
    captureTemplateVariableNames,
    getErrorMessage,
    type WhatsAppContact,
    type WhatsAppMessage,
    type WhatsAppTemplateComponent,
    type WhatsAppTemplateRecord,
} from '@/modules/whatsapp/types';

const renderWhatsAppText = (text: string | undefined | null) => {
    if (!text) return null;
    
    // Split text into lines to handle buttons at the bottom added by backend
    const lines = text.split('\n');
    const buttons: string[] = [];
    const links: string[] = [];
    
    // Parse from bottom up to find buttons
    let i = lines.length - 1;
    for (; i >= 0; i--) {
        const line = lines[i].trim();
        if (!line) continue;
        
        // Match [Button] [Button]
        if (/^(\[[^\]]+\]\s*)+$/.test(line)) {
            const btnMatches = Array.from(line.matchAll(/\[([^\]]+)\]/g));
            btnMatches.forEach(m => buttons.unshift(m[1])); 
            continue;
        }
        
        // Match 🔗 Link: url or 📞 Call: number
        if (line.startsWith('🔗') || line.startsWith('📞')) {
            links.unshift(line);
            continue;
        }
        
        break; // Stop when we hit normal text
    }
    
    // The rest is normal text
    const normalText = lines.slice(0, i + 1).join('\n');
    
    // Apply WhatsApp Markdown formatting
    const formattedText = normalText
        // Bold: *text*
        .replace(/\*([^*]+)\*/g, '<strong>$1</strong>')
        // Italic: _text_
        .replace(/_([^_]+)_/g, '<em>$1</em>')
        // Strikethrough: ~text~
        .replace(/~([^~]+)~/g, '<del>$1</del>')
        // Code: ```text```
        .replace(/```([^`]+)```/g, '<code class="bg-gray-100 p-1 rounded font-mono text-xs">$1</code>');

    return (
        <div className="flex flex-col">
            <div 
                className="text-[13px] leading-relaxed whitespace-pre-wrap"
                dangerouslySetInnerHTML={{ __html: formattedText }}
            />
            
            {(buttons.length > 0 || links.length > 0) && (
                <div className="mt-1.5 flex flex-col border-t border-black/10 pt-1">
                    {links.map((link, idx) => (
                        <div key={'link'+idx} className="text-center text-[#0284c7] font-medium py-1.5 text-[13px] border-b border-black/5 last:border-0 truncate">{link}</div>
                    ))}
                    {buttons.map((btn, idx) => (
                        <div key={'btn'+idx} className="text-center text-[#0284c7] font-medium py-1.5 text-[13px] border-b border-black/5 last:border-0 truncate">{btn}</div>
                    ))}
                </div>
            )}
        </div>
    );
};

export function ChatArea({
    contact,
    hideHeader,
    onContactUpdate,
}: {
    contact: WhatsAppContact | null;
    hideHeader?: boolean;
    onContactUpdate?: (data?: WhatsAppMessage) => void;
}) {
    const handleWebSocketMessage = useCallback(
        (msgData: WhatsAppMessage) => {
            onContactUpdate?.(msgData);
        },
        [onContactUpdate],
    );

    const { messages, setMessages, loadMoreMessages, hasMore, isLoadingMore } = useWebSocket(
        contact?.id?.toString() || null,
        handleWebSocketMessage,
    );
    const { mutate: mutateUnreadCount } = useWhatsAppUnreadCount();
    const [inputText, setInputText] = useState('');
    const [selectedTemplate, setSelectedTemplate] = useState<WhatsAppTemplateRecord | null>(null);
    const [variables, setVariables] = useState<Record<string, string>>({});
    const [openMenuMessageId, setOpenMenuMessageId] = useState<number | string | null>(null);
    const [replyingToMessage, setReplyingToMessage] = useState<WhatsAppMessage | null>(null);
    
    // Resolve placeholders in custom variable text
    const resolvePlaceholders = (text: string) => {
        if (!text || !contact) return '';
        let res = text;
        const firstName = contact.full_name?.split(' ')[0] || 'Candidate';
        res = res.replace(/\{first_name\}/g, firstName);
        res = res.replace(/\{full_name\}/g, contact.full_name || 'Candidate');
        res = res.replace(/\{company\}/g, contact.company?.name || 'your company');
        res = res.replace(/\{email\}/g, contact.email || '');
        return res;
    };
    const [isSendingTemplate, setIsSendingTemplate] = useState(false);
    const [showTemplatePicker, setShowTemplatePicker] = useState(false);
    const [templateHeaderFile, setTemplateHeaderFile] = useState<File | null>(null);
    const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
    const [previewIndex, setPreviewIndex] = useState(0);
    const [previewUrls, setPreviewUrls] = useState<Record<number, string>>({});
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [previousScrollHeight, setPreviousScrollHeight] = useState<number>(0);

    const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
        const target = e.target as HTMLDivElement;
        if (target.scrollTop === 0 && hasMore && !isLoadingMore) {
            setPreviousScrollHeight(target.scrollHeight);
            loadMoreMessages();
        }
    };
    
    // Manage object URLs for image previews to prevent memory leaks
    useEffect(() => {
        const urls: Record<number, string> = {};
        selectedFiles.forEach((file, index) => {
            if (file.type.startsWith('image/')) {
                urls[index] = URL.createObjectURL(file);
            }
        });
        setPreviewUrls(urls);
        
        // Reset preview index if out of bounds
        if (previewIndex >= selectedFiles.length && selectedFiles.length > 0) {
            setPreviewIndex(Math.max(0, selectedFiles.length - 1));
        }

        return () => {
            // Cleanup object URLs on unmount or when files change
            Object.values(urls).forEach(url => URL.revokeObjectURL(url));
        };
    }, [selectedFiles]);

    // Close message context menu when clicking anywhere outside
    useEffect(() => {
        if (openMenuMessageId === null) return;
        const handleClickOutside = () => setOpenMenuMessageId(null);
        window.addEventListener('click', handleClickOutside);
        return () => window.removeEventListener('click', handleClickOutside);
    }, [openMenuMessageId]);
    
    // Auto-scroll to bottom when messages change or preserve position on load more
    useEffect(() => {
        if (previousScrollHeight > 0 && scrollContainerRef.current) {
            const newScrollHeight = scrollContainerRef.current.scrollHeight;
            scrollContainerRef.current.scrollTop = newScrollHeight - previousScrollHeight;
            setPreviousScrollHeight(0);
        } else if (messagesEndRef.current && previousScrollHeight === 0) {
            messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
        }
        
        // If the last message is inbound, clear the unread count as it is actively being viewed
        if (messages.length > 0 && contact?.id) {
            const lastMsg = messages[messages.length - 1];
            if (lastMsg.direction === 'inbound') {
                apiClient.post(API_ROUTES.whatsapp.contactMarkRead(contact.id))
                    .then(() => mutateUnreadCount())
                    .catch(() => undefined);
            }
        }
    }, [messages, contact?.id, mutateUnreadCount]);
    
    const { data: templatesData, isLoading: isLoadingTemplates } = useWhatsAppTemplatesQuery({
        status: "Approved",
        limit: 100
    });
    const approvedTemplates = templatesData?.templates || [];

    // Auto-extract variables when template selected
    useEffect(() => {
        if (selectedTemplate) {
            const initialVars: Record<string, string> = {};
            
            if (selectedTemplate.header_type === 'TEXT' && selectedTemplate.header_content) {
                const headerMatches = captureTemplateVariableNames(selectedTemplate.header_content);
                Array.from(new Set(headerMatches)).forEach((v, index) => {
                    if (index === 0 && contact?.name) {
                        initialVars[`header_${v}`] = contact.name.split(' ')[0];
                    } else {
                        initialVars[`header_${v}`] = '';
                    }
                });
            }

            const bodyMatches = selectedTemplate.body
                ? captureTemplateVariableNames(selectedTemplate.body)
                : [];
            Array.from(new Set(bodyMatches)).forEach((v, index) => {
                if (index === 0 && contact?.name) {
                    initialVars[`body_${v}`] = contact.name;
                } else {
                    initialVars[`body_${v}`] = '';
                }
            });
            
            setVariables(initialVars);
        } else {
            setVariables({});
        }
        setTemplateHeaderFile(null); // Reset file when template changes
    }, [selectedTemplate, contact]);

    const handleSendTemplate = async () => {
        if (!selectedTemplate || !contact?.id) return;
        
        // Validation for missing header file
        const headerType = String(selectedTemplate.header_type ?? '');
        const needsMedia = ['IMAGE', 'DOCUMENT', 'VIDEO'].includes(headerType);
        if (needsMedia && !templateHeaderFile) {
            toast.error(`Please select a ${headerType.toLowerCase()} file for the template header.`);
            return;
        }

        setIsSendingTemplate(true);
        try {
            let res;
            const headerVars = Object.keys(variables).filter(k => k.startsWith('header_'));
            const bodyVars = Object.keys(variables).filter(k => k.startsWith('body_'));

            const componentsData: WhatsAppTemplateComponent[] = [];
            
            if (headerVars.length > 0) {
                componentsData.push({
                    type: "header",
                    parameters: headerVars
                        .sort((a, b) => parseInt(a.replace('header_', '')) - parseInt(b.replace('header_', '')))
                        .map(key => {
                            const val = resolvePlaceholders(variables[key]).trim();
                            return { type: "text", text: val || " " };
                        })
                });
            }

            if (bodyVars.length > 0) {
                componentsData.push({
                    type: "body",
                    parameters: bodyVars
                        .sort((a, b) => parseInt(a.replace('body_', '')) - parseInt(b.replace('body_', '')))
                        .map(key => {
                            const val = resolvePlaceholders(variables[key]).trim();
                            return { type: "text", text: val || " " };
                        })
                });
            }

            if (templateHeaderFile) {
                const formData = new FormData();
                formData.append('templateName', selectedTemplate.name);
                formData.append('languageCode', selectedTemplate.language ?? 'en');
                formData.append('components', JSON.stringify(componentsData));
                formData.append('file', templateHeaderFile);

                res = await apiClient.post(
                    API_ROUTES.whatsapp.contactSendTemplate(contact.id),
                    formData,
                    { headers: { 'Content-Type': 'multipart/form-data' } },
                );
            } else {
                const payload = {
                    templateName: selectedTemplate.name,
                    languageCode: selectedTemplate.language ?? 'en',
                    components: componentsData,
                };

                res = await apiClient.post(API_ROUTES.whatsapp.contactSendTemplate(contact.id), payload);
            }

            if (res.status >= 200 && res.status < 300) {
                const data = res.data;
                if (data.data) {
                    // Check if message is already in list (prevent duplicate if WebSocket was faster)
                    setMessages((prev) => {
                        const exists = prev.some(m => m.id === data.data.id);
                        return exists ? prev : [...prev, data.data as WhatsAppMessage];
                    });
                    onContactUpdate?.(data.data as WhatsAppMessage);
                }
                setSelectedTemplate(null);
                setShowTemplatePicker(false);
                setTemplateHeaderFile(null);
            } else {
                toast.error('Failed to send template.');
            }
        } catch (error: unknown) {
            const responseError =
                typeof error === 'object' &&
                error !== null &&
                'response' in error &&
                typeof (error as { response?: { data?: { error?: string } } }).response?.data?.error === 'string'
                    ? (error as { response: { data: { error: string } } }).response.data.error
                    : null;
            toast.warning(responseError || getErrorMessage(error) || 'Error sending template.');
        } finally {
            setIsSendingTemplate(false);
        }
    };

    const handleDownload = async (url: string, filename: string) => {
        try {
            const response = await fetch(url);
            if (!response.ok) throw new Error('Network response was not ok');
            const blob = await response.blob();
            const downloadUrl = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = downloadUrl;
            link.download = filename || 'download';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.URL.revokeObjectURL(downloadUrl);
        } catch (error) {
            console.error('Download failed, using fallback:', error);
            const link = document.createElement('a');
            link.href = url;
            link.target = '_blank';
            link.download = filename || 'download';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }
    };

    if (!contact) {
        return (
            <div className={`flex-1 flex items-center justify-center bg-[#efeae2] ${hideHeader ? '' : 'rounded-r-xl border-l border-gray-200'}`}>
                <div className="text-center text-gray-500">
                    <p className="text-sm font-medium">Select a contact to start messaging</p>
                </div>
            </div>
        );
    }

    const handleSend = async () => {
        if (!inputText.trim() && selectedFiles.length === 0) return;
        
        const messageText = inputText.trim();
        const filesToSend = [...selectedFiles];
        
        setInputText(''); // Clear input immediately for better UX
        setSelectedFiles([]); // Clear files
        
        try {
            // If there are files, send each one. We'll attach the caption to the FIRST file only.
            if (filesToSend.length > 0) {
                for (let i = 0; i < filesToSend.length; i++) {
                    const file = filesToSend[i];
                    const formData = new FormData();
                    formData.append('file', file);
                    
                    // Attach caption to first file only, if text exists
                    if (i === 0 && messageText) {
                        formData.append('message', messageText);
                    }
                    
                    const res = await apiClient.post(
                        API_ROUTES.whatsapp.contactSendMedia(contact.id),
                        formData,
                        { headers: { 'Content-Type': 'multipart/form-data' } },
                    );
                    
                    if (res.status >= 200 && res.status < 300) {
                        const data = res.data;
                        if (data.data) {
                            setMessages((prev) => {
                                const exists = prev.some(m => m.id === data.data.id);
                                return exists ? prev : [...prev, data.data as WhatsAppMessage];
                            });
                            onContactUpdate?.(data.data as WhatsAppMessage);
                        }
                    } else {
                        const errorText = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
                        toast.error(`Failed to send media: ${errorText}`);
                    }
                }
            } else if (messageText) {
                const payload: { message: string; replyToId?: number | string } = { message: messageText };
                if (replyingToMessage?.id) {
                    payload.replyToId = replyingToMessage.id;
                }
                const res = await apiClient.post(API_ROUTES.whatsapp.contactSendMessage(contact.id), payload);
                setReplyingToMessage(null);
                
                if (res.status >= 200 && res.status < 300) {
                    const data = res.data;
                    if (data.data) {
                        setMessages((prev) => {
                            const exists = prev.some(m => m.id === data.data.id);
                            return exists ? prev : [...prev, data.data as WhatsAppMessage];
                        });
                        onContactUpdate?.(data.data as WhatsAppMessage);
                    }
                } else {
                    toast.error('Failed to send text message.');
                }
            }
        } catch (error: unknown) {
            toast.warning(getErrorMessage(error) || 'Error sending message.');
        }
    };

    return (
        <div
            className={`relative flex h-0 min-h-0 flex-1 flex-col overflow-hidden bg-[#efeae2] ${hideHeader ? '' : 'rounded-r-xl'}`}
        >
            {/* Header */}
            {!hideHeader && selectedFiles.length === 0 && (
                <div className="bg-white p-3 border-b border-gray-200 flex items-start justify-between shrink-0 shadow-sm z-10">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-[#046A58] flex items-center justify-center text-white font-bold text-sm uppercase shrink-0">
                            {(contact.name ?? contact.full_name ?? '??').substring(0, 2)}
                        </div>
                        <div>
                            <h3 className="font-bold text-gray-800 text-sm leading-tight">{contact.name ?? contact.full_name ?? 'Contact'}</h3>
                            <p className="text-xs text-gray-500 leading-tight mt-0.5">{contact.phone_number}</p>
                        </div>
                    </div>
                    <button className="text-gray-400 hover:text-gray-600 p-1">
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>
            )}

            {/* Main Content Area */}
            {selectedFiles.length > 0 ? (
                /* Media Preview Overlay */
                <div className="flex-1 flex flex-col bg-[#e9edef] absolute inset-0 z-20">
                    {/* Overlay Header */}
                    <div className="bg-[#f0f2f5] px-4 py-3 flex items-center gap-4 shadow-sm shrink-0">
                        <button onClick={() => setSelectedFiles([])} className="text-[#54656f] hover:text-[#111b21] transition-colors">
                            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                        <h2 className="text-[#111b21] text-base font-semibold truncate flex-1 text-center pr-8">
                            {selectedFiles[previewIndex]?.name}
                        </h2>
                    </div>

                    {/* Overlay Main Preview */}
                    <div className="flex-1 flex flex-col items-center justify-center p-8 overflow-hidden relative">
                        {selectedFiles[previewIndex]?.type.startsWith('image/') ? (
                            <img 
                                src={previewUrls[previewIndex]} 
                                alt="Preview" 
                                className="max-w-full max-h-full object-contain drop-shadow-md"
                            />
                        ) : (
                            <div className="bg-white rounded-lg shadow-sm p-12 flex flex-col items-center gap-4 w-[300px] max-w-full">
                                <div className="w-20 h-20 bg-[#f0f2f5] rounded flex items-center justify-center">
                                    <svg className="w-10 h-10 text-[#54656f]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                    </svg>
                                </div>
                                <div className="text-center">
                                    <p className="text-[#111b21] font-medium text-lg mb-1">No preview available</p>
                                    <p className="text-[#54656f] text-sm">
                                        {Math.round(selectedFiles[previewIndex]?.size / 1024)} KB - {selectedFiles[previewIndex]?.name.split('.').pop()?.toUpperCase()}
                                    </p>
                                </div>
                            </div>
                        )}
                        
                        {/* Caption Input */}
                        <div className="absolute bottom-6 w-full max-w-2xl px-4">
                            <input
                                type="text"
                                value={inputText}
                                onChange={(e) => setInputText(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                                placeholder="Type a message (caption applies to first file)"
                                className="w-full px-5 py-3 bg-white rounded-lg shadow-md focus:outline-none focus:ring-2 focus:ring-[#00a884] text-[#111b21] placeholder-[#8696a0]"
                            />
                        </div>
                    </div>

                    {/* Overlay Footer / Thumbnails */}
                    <div className="bg-[#f0f2f5] py-4 px-6 flex items-center justify-between shrink-0 h-[100px] shadow-[0_-2px_5px_rgba(0,0,0,0.05)]">
                        <div className="flex items-center gap-3 overflow-x-auto flex-1 no-scrollbar pr-4">
                            {selectedFiles.map((file, idx) => (
                                <button 
                                    key={idx} 
                                    onClick={() => setPreviewIndex(idx)}
                                    className={`relative w-[60px] h-[60px] rounded shrink-0 overflow-hidden border-2 transition-all ${idx === previewIndex ? 'border-[#00a884] scale-105' : 'border-transparent opacity-70 hover:opacity-100'}`}
                                >
                                    {file.type.startsWith('image/') ? (
                                        <img src={previewUrls[idx]} alt="" className="w-full h-full object-cover" />
                                    ) : (
                                        <div className="w-full h-full bg-white flex items-center justify-center">
                                            <svg className="w-6 h-6 text-[#54656f]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                            </svg>
                                        </div>
                                    )}
                                    {/* Small delete badge on hover */}
                                    <div 
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedFiles(prev => prev.filter((_, i) => i !== idx));
                                        }}
                                        className="absolute top-0 right-0 bg-black/50 text-white w-4 h-4 flex items-center justify-center opacity-0 hover:bg-red-500 hover:opacity-100 transition-opacity"
                                    >
                                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                                    </div>
                                </button>
                            ))}
                            <button 
                                onClick={() => fileInputRef.current?.click()}
                                className="w-[60px] h-[60px] rounded border-2 border-dashed border-[#8696a0] flex flex-col items-center justify-center shrink-0 text-[#54656f] hover:bg-[#e9edef] transition-colors"
                            >
                                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                                </svg>
                            </button>
                        </div>
                        <button 
                            onClick={handleSend}
                            className="w-[60px] h-[60px] bg-[#00a884] hover:bg-[#008f6f] rounded-full flex items-center justify-center text-white shrink-0 shadow-lg transform transition-transform hover:scale-105"
                        >
                            <svg className="w-7 h-7 ml-1" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/>
                            </svg>
                        </button>
                    </div>
                </div>
            ) : messages.length === 0 ? (
                <WhatsAppEmptyWorkspace
                    approvedTemplates={approvedTemplates}
                    isLoadingTemplates={isLoadingTemplates}
                    selectedTemplate={selectedTemplate}
                    onSelectTemplate={setSelectedTemplate}
                    variables={variables}
                    onVariablesChange={setVariables}
                    templateHeaderFile={templateHeaderFile}
                    onTemplateHeaderFileChange={setTemplateHeaderFile}
                    isSendingTemplate={isSendingTemplate}
                    onSendTemplate={handleSendTemplate}
                    resolvePlaceholders={resolvePlaceholders}
                />
            ) : (
                <div className="flex h-0 min-h-0 flex-1 flex-col overflow-hidden">
                    <div
                        ref={scrollContainerRef}
                        onScroll={handleScroll}
                        className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 [scrollbar-gutter:stable]"
                    >
                    <div className="space-y-4">
                        {isLoadingMore && (
                            <div className="flex justify-center py-2">
                                <Loader2 className="w-5 h-5 text-gray-400 animate-spin" />
                            </div>
                        )}
                        {messages.map((msg, idx) => {
                            const currentMsgDate = new Date(msg.created_at || Date.now());
                            const prevMsgDate = idx > 0 ? new Date(messages[idx - 1].created_at || Date.now()) : null;
                            const isSameDay = prevMsgDate && 
                                currentMsgDate.getDate() === prevMsgDate.getDate() && 
                                currentMsgDate.getMonth() === prevMsgDate.getMonth() && 
                                currentMsgDate.getFullYear() === prevMsgDate.getFullYear();
                            
                            const showDateLabel = !isSameDay;
                            
                            let dateLabel = 'Today';
                            if (showDateLabel) {
                                const today = new Date();
                                const yesterday = new Date();
                                yesterday.setDate(yesterday.getDate() - 1);
                                
                                const isToday = currentMsgDate.getDate() === today.getDate() && currentMsgDate.getMonth() === today.getMonth() && currentMsgDate.getFullYear() === today.getFullYear();
                                const isYesterday = currentMsgDate.getDate() === yesterday.getDate() && currentMsgDate.getMonth() === yesterday.getMonth() && currentMsgDate.getFullYear() === yesterday.getFullYear();
                                
                                if (isToday) {
                                    dateLabel = 'Today';
                                } else if (isYesterday) {
                                    dateLabel = 'Yesterday';
                                } else {
                                    const diffTime = Math.abs(today.getTime() - currentMsgDate.getTime());
                                    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                                    if (diffDays < 7) {
                                        dateLabel = currentMsgDate.toLocaleDateString('en-US', { weekday: 'long' });
                                    } else {
                                        dateLabel = currentMsgDate.toLocaleDateString('en-GB'); // DD/MM/YYYY
                                    }
                                }
                            }

                            return (
                                <React.Fragment key={idx}>
                                    {showDateLabel && (
                                        <div className="flex justify-center my-3">
                                            <div className="bg-white/90 border border-gray-100 px-3 py-1 rounded-lg shadow-sm text-xs text-gray-500 font-medium">
                                                {dateLabel}
                                            </div>
                                        </div>
                                    )}
                                    <div className={`flex ${msg.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}>
                                        <div className={`group relative max-w-[75%] rounded-lg p-2 shadow-sm ${msg.direction === 'outbound' ? 'bg-[#dcf8c6] text-gray-800 rounded-tr-none' : 'bg-white text-gray-800 rounded-tl-none'}`}>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setOpenMenuMessageId(openMenuMessageId === msg.id ? null : msg.id);
                                                }}
                                                className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-1 right-1 p-0.5 rounded text-gray-500 hover:bg-black/10 bg-white/90 shadow-sm z-10"
                                                title="Message options"
                                            >
                                                <ChevronDown className="w-3.5 h-3.5" />
                                            </button>

                                            {openMenuMessageId === msg.id && (
                                                <div 
                                                    onClick={(e) => e.stopPropagation()}
                                                    className={`absolute z-30 min-w-[120px] bg-white rounded-lg shadow-lg border border-gray-100 py-1 text-xs animate-in fade-in duration-100 ${
                                                        msg.direction === 'outbound' ? 'right-1 top-7' : 'left-0 top-7'
                                                    }`}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setReplyingToMessage(msg);
                                                            setOpenMenuMessageId(null);
                                                        }}
                                                        className="w-full px-3 py-1.5 text-left text-gray-700 hover:bg-gray-50 flex items-center gap-2 font-medium"
                                                    >
                                                        <CornerUpLeft className="w-3.5 h-3.5 text-gray-500" />
                                                        Reply
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            navigator.clipboard.writeText(msg.content || msg.attachment_name || '');
                                                            toast.success('Message copied');
                                                            setOpenMenuMessageId(null);
                                                        }}
                                                        className="w-full px-3 py-1.5 text-left text-gray-700 hover:bg-gray-50 flex items-center gap-2 font-medium"
                                                    >
                                                        <Copy className="w-3.5 h-3.5 text-gray-500" />
                                                        Copy
                                                    </button>
                                                </div>
                                            )}

                                            {msg.quoted_message && (
                                                <div className={`mb-1.5 p-2 rounded border-l-4 text-xs ${
                                                    msg.direction === 'outbound' 
                                                        ? 'bg-[#035d4d]/10 border-[#046A58]' 
                                                        : 'bg-gray-100 border-[#3498db]'
                                                }`}>
                                                    <span className="font-bold block text-gray-800 text-[11px] truncate">
                                                        {msg.quoted_message.sender_name}
                                                    </span>
                                                    <p className="text-gray-600 truncate text-[11px] mt-0.5">
                                                        {msg.quoted_message.content}
                                                    </p>
                                                </div>
                                            )}
                                            {(msg.type || msg.message_type) === 'image' ? (
                                                <div className="mb-2 relative group inline-block">
                                                    {msg.attachment_url ? (
                                                        <>
                                                            <img src={msg.attachment_url.startsWith('http') ? msg.attachment_url : resolveMediaUrl(msg.attachment_url)} alt="attachment" className="rounded max-w-full max-h-[250px] object-cover" />
                                                            <button 
                                                                onClick={() => {
                                                                    const url = msg.attachment_url;
                                                                    if (!url) return;
                                                                    handleDownload(url.startsWith('http') ? url : resolveMediaUrl(url), msg.attachment_name || 'image.jpg');
                                                                }}
                                                                className="absolute top-2 right-2 p-1.5 bg-black/50 hover:bg-black/70 text-white rounded opacity-0 group-hover:opacity-100 transition-opacity"
                                                                title="Download image"
                                                            >
                                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                                                </svg>
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <div className="w-[200px] h-[150px] bg-gray-200 animate-pulse rounded flex items-center justify-center text-gray-500 text-xs">Downloading image...</div>
                                                    )}
                                                    {msg.content && msg.content !== `[image message]` && msg.content !== `Sent image: ${msg.attachment_name}` && <p className="text-sm mt-1">{msg.content}</p>}
                                                </div>
                                            ) : (msg.type || msg.message_type) === 'document' ? (
                                                <div className="mb-2 p-2 bg-black/5 rounded flex items-center justify-between gap-2 group">
                                                    <div className="flex items-center gap-2 overflow-hidden">
                                                        <svg className="w-5 h-5 text-gray-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                                        </svg>
                                                        {msg.attachment_url ? (
                                                            <a href={msg.attachment_url.startsWith('http') ? msg.attachment_url : resolveMediaUrl(msg.attachment_url)} target="_blank" rel="noreferrer" className="text-sm text-blue-600 hover:underline truncate">
                                                                {msg.attachment_name || 'Document'}
                                                            </a>
                                                        ) : (
                                                            <span className="text-sm text-gray-500 animate-pulse">Downloading document...</span>
                                                        )}
                                                    </div>
                                                    {msg.attachment_url && (
                                                        <button 
                                                            onClick={() => {
                                                                const url = msg.attachment_url;
                                                                if (!url) return;
                                                                handleDownload(url.startsWith('http') ? url : resolveMediaUrl(url), msg.attachment_name || 'document');
                                                            }}
                                                            className="p-1.5 text-gray-500 hover:bg-black/10 hover:text-gray-700 rounded transition-colors opacity-0 group-hover:opacity-100 shrink-0"
                                                            title="Download document"
                                                        >
                                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                                            </svg>
                                                        </button>
                                                    )}
                                                </div>
                                            ) : (msg.type || msg.message_type) === 'template' ? (
                                                <div className="flex flex-col">
                                                    {msg.attachment_url && (
                                                        <div className="mb-2 relative group inline-block">
                                                            <img src={msg.attachment_url.startsWith('http') ? msg.attachment_url : resolveMediaUrl(msg.attachment_url)} alt="Template Media" className="rounded max-w-full max-h-[250px] object-cover" />
                                                        </div>
                                                    )}
                                                    {renderWhatsAppText(msg.content)}
                                                </div>
                                            ) : (
                                                renderWhatsAppText(msg.content)
                                            )}
                                            <div className="text-[10px] mt-1 flex justify-end items-center gap-1 text-gray-500">
                                                <span>
                                                    {new Date(msg.created_at || Date.now()).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true })}
                                                </span>
                                                {msg.direction === 'outbound' && (
                                                    <span className="ml-1">
                                                        {msg.status === 'queued' && <Clock className="w-3 h-3 text-gray-400" />}
                                                        {msg.status === 'sent' && <Check className="w-3.5 h-3.5 text-gray-400" />}
                                                        {msg.status === 'delivered' && <CheckCheck className="w-3.5 h-3.5 text-gray-400" />}
                                                        {msg.status === 'read' && <CheckCheck className="w-3.5 h-3.5 text-[#34B7F1]" />}
                                                        {msg.status === 'failed' && <span title={msg.error_reason ?? undefined}><AlertCircle className="w-3.5 h-3.5 text-red-500" /></span>}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </React.Fragment>
                            );
                        })}
                        <div ref={messagesEndRef} />
                    </div>
            </div>

            {showTemplatePicker ? (
                <div className="mx-2 mb-2 flex max-h-[min(420px,55vh)] min-h-0 shrink-0 flex-col overflow-hidden rounded-t-xl border border-gray-100 bg-white p-4 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]">
                    <div className="mb-3 flex shrink-0 items-center justify-between">
                        <h3 className="text-sm font-bold text-gray-800">Select a Template</h3>
                        <button
                            type="button"
                            onClick={() => {
                                setShowTemplatePicker(false);
                                setSelectedTemplate(null);
                            }}
                            className="p-1 text-gray-400 hover:text-gray-600"
                        >
                            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    </div>
                    <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
                        <WhatsAppTemplatePicker
                            approvedTemplates={approvedTemplates}
                            isLoadingTemplates={isLoadingTemplates}
                            selectedTemplate={selectedTemplate}
                            onSelectTemplate={setSelectedTemplate}
                            variables={variables}
                            onVariablesChange={setVariables}
                            templateHeaderFile={templateHeaderFile}
                            onTemplateHeaderFileChange={setTemplateHeaderFile}
                            isSendingTemplate={isSendingTemplate}
                            onSendTemplate={handleSendTemplate}
                            resolvePlaceholders={resolvePlaceholders}
                        />
                    </div>
                </div>
            ) : (
                <div className="relative z-10 flex shrink-0 flex-col gap-2 border-t border-gray-100 bg-white p-4">
                    {replyingToMessage && (
                        <div className="flex items-center justify-between rounded-r-lg border-l-4 border-[#046A58] bg-[#f0f2f5] p-2.5 text-xs shadow-sm">
                            <div className="min-w-0 flex-1 pr-2">
                                <span className="block font-bold text-[#046A58] truncate">
                                    {replyingToMessage.direction === 'outbound' ? 'You' : (contact?.name || 'Contact')}
                                </span>
                                <p className="mt-0.5 text-gray-600 truncate">
                                    {replyingToMessage.content || replyingToMessage.attachment_name || 'Media'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setReplyingToMessage(null)}
                                className="shrink-0 rounded-full p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-600"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                    )}
                    <div className="flex items-center gap-2">
                        <input 
                            type="file" 
                            multiple
                            ref={fileInputRef} 
                            onChange={(e) => {
                                if (e.target.files && e.target.files.length > 0) {
                                    const newFiles = Array.from(e.target.files);
                                    setSelectedFiles(prev => [...prev, ...newFiles]);
                                }
                                // Reset input value so same files can be selected again
                                if (fileInputRef.current) {
                                    fileInputRef.current.value = '';
                                }
                            }} 
                            className="hidden" 
                        />
                        <button 
                            onClick={() => fileInputRef.current?.click()}
                            className="p-2 text-gray-400 hover:text-gray-600 transition-colors"
                        >
                            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                            </svg>
                        </button>
                        <button 
                            onClick={() => setShowTemplatePicker(true)}
                            className="p-2 text-[#046A58] hover:text-[#035244] hover:bg-[#046A58]/10 rounded-full transition-colors flex items-center justify-center group relative"
                            title="Send Template"
                        >
                            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                        </button>
                        <input
                            type="text"
                            value={inputText}
                            onChange={(e) => setInputText(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                            placeholder="Type a message..."
                            className="flex-1 px-4 py-2 bg-white border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-[#046A58] transition-all text-sm text-gray-800 placeholder-gray-400"
                        />
                        <button 
                            onClick={handleSend}
                            className="p-2 bg-[#046A58] hover:bg-[#035244] text-white rounded transition-colors"
                        >
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                            </svg>
                        </button>
                    </div>
                </div>
            )}
                </div>
            )}
        </div>
    );
}
