import React, { useState, useEffect, useRef } from 'react';
import { useWebSocket } from '@/hooks/useWebSocket';
import { useWhatsAppTemplatesQuery } from '@/hooks/useWhatsAppTemplates';
import { Check, CheckCheck, Clock, AlertCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { resolveMediaUrl } from '@/services/apiBaseUrl';
import { useWhatsAppUnreadCount } from '@/hooks/useWhatsAppUnreadCount';

export function ChatArea({ contact, hideHeader }: { contact: any | null; hideHeader?: boolean }) {
    const { messages, sendMessage, setMessages, loadMoreMessages, hasMore, isLoadingMore } = useWebSocket(contact?.id || null);
    const { mutate: mutateUnreadCount } = useWhatsAppUnreadCount();
    const [inputText, setInputText] = useState('');
    const [selectedTemplate, setSelectedTemplate] = useState<any>(null);
    const [variables, setVariables] = useState<Record<string, string>>({});
    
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
            const matches = Array.from(selectedTemplate.body.matchAll(/\{\{([^}]+)\}\}/g)).map((m: any) => m[1].trim());
            const uniqueVars = Array.from(new Set(matches)) as string[];
            const initialVars: Record<string, string> = {};
            uniqueVars.forEach((v, index) => {
                if (index === 0 && contact?.name) {
                    initialVars[v] = contact.name; // Smart default: populates {{1}} with contact name
                } else {
                    initialVars[v] = '';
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
        const needsMedia = ['IMAGE', 'DOCUMENT', 'VIDEO'].includes(selectedTemplate.header_type);
        if (needsMedia && !templateHeaderFile) {
            toast.error(`Please select a ${selectedTemplate.header_type.toLowerCase()} file for the template header.`);
            return;
        }

        setIsSendingTemplate(true);
        try {
            let res;
            const componentsData = Object.keys(variables).length > 0 ? [{
                type: "body",
                parameters: Object.keys(variables).map(key => ({
                    type: "text",
                    text: resolvePlaceholders(variables[key]),
                    parameter_name: key
                }))
            }] : [];

            if (templateHeaderFile) {
                const formData = new FormData();
                formData.append('templateName', selectedTemplate.name);
                formData.append('languageCode', selectedTemplate.language);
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
                    languageCode: selectedTemplate.language,
                    components: componentsData,
                };

                res = await apiClient.post(API_ROUTES.whatsapp.contactSendTemplate(contact.id), payload);
            }

            if (res.status >= 200 && res.status < 300) {
                const data = res.data;
                if (data.data) {
                    // Check if message is already in list (prevent duplicate if WebSocket was faster)
                    setMessages((prev: any[]) => {
                        const exists = prev.some(m => m.id === data.data.id);
                        return exists ? prev : [...prev, data.data];
                    });
                }
                setSelectedTemplate(null);
                setShowTemplatePicker(false);
                setTemplateHeaderFile(null);
            } else {
                toast.error('Failed to send template.');
            }
        } catch (error: any) {
            const errorMsg = error.response?.data?.error || 'Error sending template.';
            toast.warning(errorMsg);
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
            <div className={`flex-1 flex items-center justify-center bg-[#f0ece3] ${hideHeader ? '' : 'rounded-r-xl border-l border-gray-200'}`}>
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
                            setMessages((prev: any[]) => {
                                const exists = prev.some(m => m.id === data.data.id);
                                return exists ? prev : [...prev, data.data];
                            });
                        }
                    } else {
                        const errorText = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
                        toast.error(`Failed to send media: ${errorText}`);
                    }
                }
            } else if (messageText) {
                const res = await apiClient.post(API_ROUTES.whatsapp.contactSendMessage(contact.id), {
                    message: messageText,
                });
                
                if (res.status >= 200 && res.status < 300) {
                    const data = res.data;
                    if (data.data) {
                        setMessages((prev: any[]) => {
                            const exists = prev.some(m => m.id === data.data.id);
                            return exists ? prev : [...prev, data.data];
                        });
                    }
                } else {
                    toast.error('Failed to send text message.');
                }
            }
        } catch (error: any) {
            const errorMsg = error.response?.data?.error || 'Error sending message.';
            toast.warning(errorMsg);
        }
    };

    return (
        <div className={`flex min-h-0 flex-1 flex-col bg-[#f0ece3] overflow-hidden relative ${hideHeader ? '' : 'rounded-r-xl'}`}>
            {/* Header */}
            {!hideHeader && selectedFiles.length === 0 && (
                <div className="bg-white p-3 border-b border-gray-200 flex items-start justify-between shrink-0 shadow-sm z-10">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-[#046A58] flex items-center justify-center text-white font-bold text-sm uppercase shrink-0">
                            {contact.name.substring(0, 2)}
                        </div>
                        <div>
                            <h3 className="font-bold text-gray-800 text-sm leading-tight">{contact.name}</h3>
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
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    <div className="shrink-0 px-4 pt-3 pb-2 text-center">
                        <p className="text-sm font-semibold text-[#647c90]">No WhatsApp conversation exists yet.</p>
                        <p className="text-xs text-[#8e9ca8] mt-0.5">Select an approved template to start messaging this candidate.</p>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
                        <div className="mx-1 flex flex-col rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
                            <div className="mb-4 flex justify-between items-center">
                                <div className="bg-[#fff8e1] border border-[#f3c200] rounded-lg p-3 flex gap-3 flex-1">
                                    <svg className="w-5 h-5 text-[#d97706] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                    </svg>
                                    <div>
                                        <p className="text-sm font-bold text-[#8c4a00]">This candidate does not have an active WhatsApp conversation.</p>
                                        <p className="text-sm text-[#8c4a00] mt-0.5">Select an approved template to initiate the conversation.</p>
                                    </div>
                                </div>
                            </div>
                            {selectedTemplate ? (
                                <div className="space-y-3 flex flex-col min-h-0 shrink">
                                    <div className="flex items-center justify-between border-b border-gray-100 pb-2 shrink-0">
                                        <div>
                                            <span className="text-[10px] uppercase font-bold tracking-wider text-gray-400">Selected Template</span>
                                            <h3 className="text-sm font-bold text-gray-800">{selectedTemplate.name}</h3>
                                        </div>
                                        <button onClick={() => setSelectedTemplate(null)} className="text-xs text-red-500 font-semibold hover:text-red-600">
                                            Change
                                        </button>
                                    </div>

                                    <div className="overflow-y-auto space-y-3 pr-2 custom-scrollbar">
                                        {['IMAGE', 'DOCUMENT', 'VIDEO'].includes(selectedTemplate.header_type) && (
                                            <div className="space-y-2 bg-blue-50 rounded-lg p-3 border border-blue-100 shadow-inner">
                                                <p className="text-[10px] font-bold text-blue-500 uppercase tracking-wide">Header Media ({selectedTemplate.header_type})</p>
                                                <input
                                                    type="file"
                                                    accept={selectedTemplate.header_type === 'IMAGE' ? 'image/*' : selectedTemplate.header_type === 'VIDEO' ? 'video/*' : '*/*'}
                                                    onChange={e => setTemplateHeaderFile(e.target.files?.[0] || null)}
                                                    className="w-full text-xs text-gray-700 bg-white border border-gray-300 rounded cursor-pointer focus:outline-none"
                                                />
                                                {templateHeaderFile && (
                                                    <p className="text-[10px] text-green-600 font-semibold truncate">Selected: {templateHeaderFile.name}</p>
                                                )}
                                            </div>
                                        )}

                                        {Object.keys(variables).length > 0 && (
                                            <div className="space-y-2 bg-gray-50 rounded-lg p-3 border border-gray-100 shadow-inner">
                                                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1">Fill Variables</p>
                                                <p className="text-[10px] text-blue-600 mb-2">
                                                    Use static text or candidate placeholders: <code>{'{first_name}'}</code>, <code>{'{full_name}'}</code>, <code>{'{company}'}</code>, <code>{'{email}'}</code>.
                                                </p>
                                                <div className="grid grid-cols-2 gap-2">
                                                    {Object.keys(variables).map(key => (
                                                        <div key={key} className="space-y-1">
                                                            <label className="text-[10px] font-bold text-gray-500 truncate block">Variable {key}</label>
                                                            <input
                                                                type="text"
                                                                value={variables[key]}
                                                                onChange={e => setVariables({ ...variables, [key]: e.target.value })}
                                                                className="w-full rounded-md border border-gray-300 px-2 py-1 text-xs bg-white text-gray-700 focus:outline-none focus:border-sky-500"
                                                                placeholder={`Value for {{${key}}}`}
                                                            />
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        <div className="space-y-1">
                                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">Live Preview</p>
                                            <div className="rounded-lg bg-[#efeae2] border border-[#e1dbd2] p-3 text-xs text-gray-700 shadow-inner">
                                                <div className="bg-[#d9fdd3] rounded-lg rounded-tr-none px-3 py-2 shadow-sm max-w-[90%] ml-auto text-gray-800">
                                                    {selectedTemplate.header_type === 'IMAGE' && (
                                                    <div className="mb-2 border-b border-gray-100 pb-2">
                                                        {templateHeaderFile ? (
                                                            <img src={URL.createObjectURL(templateHeaderFile)} alt="Header Preview" className="w-full max-h-[150px] object-cover rounded" />
                                                        ) : selectedTemplate.header_content?.startsWith('http') ? (
                                                            <img src={selectedTemplate.header_content} alt="Header Preview" className="w-full max-h-[150px] object-cover rounded" />
                                                        ) : (
                                                            <div className="w-full h-[100px] bg-gray-200 rounded flex items-center justify-center text-gray-500 text-xs italic">[Image Attachment placeholder]</div>
                                                        )}
                                                    </div>
                                                )}
                                                {selectedTemplate.header_type === 'TEXT' && selectedTemplate.header_content && (
                                                    <p className="font-bold border-b border-gray-100 pb-1 mb-1">{selectedTemplate.header_content}</p>
                                                )}
                                                <p className="whitespace-pre-wrap">
                                                        {selectedTemplate.body.replace(/\{\{([^}]+)\}\}/g, (match: string, p1: string) => {
                                                            const val = variables[p1.trim()];
                                                            return val ? resolvePlaceholders(val) : match;
                                                        })}
                                                    </p>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex gap-2 pt-2 border-t border-gray-100 shrink-0">
                                        <button onClick={() => setSelectedTemplate(null)} className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm text-gray-600 font-semibold hover:bg-gray-50">
                                            Back
                                        </button>
                                        <button 
                                            onClick={handleSendTemplate}
                                            disabled={isSendingTemplate || Object.values(variables).some(v => !v.trim())}
                                            className="flex-1 bg-[#25d366] text-white rounded px-3 py-2 text-sm font-semibold hover:bg-[#20ba59] disabled:bg-gray-300 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
                                        >
                                            {isSendingTemplate ? "Sending..." : "Send WhatsApp"}
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <>
                                    <div className="flex gap-3 mb-4">
                                        <div className="relative flex-1">
                                            <input 
                                                type="text" 
                                                placeholder="Search templates..." 
                                                className="w-full border border-gray-300 rounded px-9 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-[#3498db] focus:border-[#3498db]"
                                            />
                                            <svg className="w-5 h-5 text-gray-400 absolute left-3 top-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                            </svg>
                                        </div>
                                        <select className="border border-gray-300 rounded px-3 py-2 text-sm bg-white text-gray-900 font-bold focus:outline-none focus:ring-1 focus:ring-[#3498db] focus:border-[#3498db] min-w-[100px]">
                                            <option className="font-semibold text-gray-900">ALL</option>
                                            <option className="font-semibold text-gray-900">MARKETING</option>
                                            <option className="font-semibold text-gray-900">UTILITY</option>
                                        </select>
                                    </div>

                                    <div className="space-y-0 border border-gray-200 rounded-lg overflow-hidden bg-white min-h-[100px]">
                                        {isLoadingTemplates && <div className="p-4 text-center text-xs text-gray-500">Loading templates...</div>}
                                        {!isLoadingTemplates && approvedTemplates.length === 0 && (
                                            <div className="p-4 text-center text-xs text-gray-500">No approved templates found.</div>
                                        )}
                                        {approvedTemplates.map((tpl: any) => (
                                            <div 
                                                key={tpl.id}
                                                onClick={() => setSelectedTemplate(tpl)}
                                                className="p-3 border-b border-gray-100 hover:bg-gray-50 cursor-pointer flex justify-between items-start transition-colors"
                                            >
                                                <div>
                                                    <h4 className="font-bold text-gray-800 text-sm">{tpl.name}</h4>
                                                    <p className="text-[11px] text-gray-400 mt-0.5">Category: {tpl.category}</p>
                                                </div>
                                                <span className="px-2 py-0.5 bg-[#e8f5e9] text-[#2e7d32] text-[10px] font-bold rounded-full">{tpl.language}</span>
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            ) : (
                <>
                    <div 
                        ref={scrollContainerRef}
                        onScroll={handleScroll}
                        className="overflow-y-auto p-4 flex flex-col flex-1 min-h-0"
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
                                        <div className={`max-w-[75%] rounded-lg p-2 shadow-sm ${msg.direction === 'outbound' ? 'bg-[#dcf8c6] text-gray-800 rounded-tr-none' : 'bg-white text-gray-800 rounded-tl-none'}`}>
                                            {(msg.type || msg.message_type) === 'image' ? (
                                                <div className="mb-2 relative group inline-block">
                                                    {msg.attachment_url ? (
                                                        <>
                                                            <img src={msg.attachment_url.startsWith('http') ? msg.attachment_url : resolveMediaUrl(msg.attachment_url)} alt="attachment" className="rounded max-w-full max-h-[250px] object-cover" />
                                                            <button 
                                                                onClick={() => handleDownload(msg.attachment_url.startsWith('http') ? msg.attachment_url : resolveMediaUrl(msg.attachment_url), msg.attachment_name || 'image.jpg')}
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
                                                            onClick={() => handleDownload(msg.attachment_url.startsWith('http') ? msg.attachment_url : resolveMediaUrl(msg.attachment_url), msg.attachment_name || 'document')}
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
                                                    <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
                                                </div>
                                            ) : (
                                                <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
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
                                                        {msg.status === 'failed' && <span title={msg.error_reason}><AlertCircle className="w-3.5 h-3.5 text-red-500" /></span>}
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
                <div className="bg-white rounded-t-xl shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] p-4 min-h-0 overflow-y-auto mx-2 mb-2 border border-gray-100 flex flex-col shrink">
                    <div className="flex justify-between items-center mb-4">
                        <h3 className="font-bold text-gray-800 text-sm">Select a Template</h3>
                        <button 
                            onClick={() => {
                                setShowTemplatePicker(false);
                                setSelectedTemplate(null);
                            }}
                            className="text-gray-400 hover:text-gray-600 p-1"
                        >
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    </div>

                    {selectedTemplate ? (
                        <div className="space-y-3 flex flex-col min-h-0 shrink">
                            <div className="flex items-center justify-between border-b border-gray-100 pb-2 shrink-0">
                                <div>
                                    <span className="text-[10px] uppercase font-bold tracking-wider text-gray-400">Selected Template</span>
                                    <h3 className="text-sm font-bold text-gray-800">{selectedTemplate.name}</h3>
                                </div>
                                <button onClick={() => setSelectedTemplate(null)} className="text-xs text-red-500 font-semibold hover:text-red-600">
                                    Change
                                </button>
                            </div>

                            <div className="overflow-y-auto space-y-3 pr-2 custom-scrollbar">
                                {['IMAGE', 'DOCUMENT', 'VIDEO'].includes(selectedTemplate.header_type) && (
                                    <div className="space-y-2 bg-blue-50 rounded-lg p-3 border border-blue-100 shadow-inner">
                                        <p className="text-[10px] font-bold text-blue-500 uppercase tracking-wide">Header Media ({selectedTemplate.header_type})</p>
                                        <input
                                            type="file"
                                            accept={selectedTemplate.header_type === 'IMAGE' ? 'image/*' : selectedTemplate.header_type === 'VIDEO' ? 'video/*' : '*/*'}
                                            onChange={e => setTemplateHeaderFile(e.target.files?.[0] || null)}
                                            className="w-full text-xs text-gray-700 bg-white border border-gray-300 rounded cursor-pointer focus:outline-none"
                                        />
                                        {templateHeaderFile && (
                                            <p className="text-[10px] text-green-600 font-semibold truncate">Selected: {templateHeaderFile.name}</p>
                                        )}
                                    </div>
                                )}

                                {Object.keys(variables).length > 0 && (
                                    <div className="space-y-2 bg-gray-50 rounded-lg p-3 border border-gray-100 shadow-inner">
                                        <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1">Fill Variables</p>
                                        <p className="text-[10px] text-blue-600 mb-2">
                                            Use static text or candidate placeholders: <code>{'{first_name}'}</code>, <code>{'{full_name}'}</code>, <code>{'{company}'}</code>, <code>{'{email}'}</code>.
                                        </p>
                                        <div className="grid grid-cols-2 gap-2">
                                            {Object.keys(variables).map(key => (
                                                <div key={key} className="space-y-1">
                                                    <label className="text-[10px] font-bold text-gray-500 truncate block">Variable {key}</label>
                                                    <input
                                                        type="text"
                                                        value={variables[key]}
                                                        onChange={e => setVariables({ ...variables, [key]: e.target.value })}
                                                        className="w-full rounded-md border border-gray-300 px-2 py-1 text-xs bg-white text-gray-700 focus:outline-none focus:border-sky-500"
                                                        placeholder={`Value for {{${key}}}`}
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                <div className="space-y-1">
                                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">Live Preview</p>
                                    <div className="rounded-lg bg-[#efeae2] border border-[#e1dbd2] p-3 text-xs text-gray-700 shadow-inner">
                                        <div className="bg-[#d9fdd3] rounded-lg rounded-tr-none px-3 py-2 shadow-sm max-w-[90%] ml-auto text-gray-800">
                                            {selectedTemplate.header_type === 'IMAGE' && (
                                            <div className="mb-2 border-b border-gray-100 pb-2">
                                                {templateHeaderFile ? (
                                                    <img src={URL.createObjectURL(templateHeaderFile)} alt="Header Preview" className="w-full max-h-[150px] object-cover rounded" />
                                                ) : selectedTemplate.header_content?.startsWith('http') ? (
                                                    <img src={selectedTemplate.header_content} alt="Header Preview" className="w-full max-h-[150px] object-cover rounded" />
                                                ) : (
                                                    <div className="w-full h-[100px] bg-gray-200 rounded flex items-center justify-center text-gray-500 text-xs italic">[Image Attachment placeholder]</div>
                                                )}
                                            </div>
                                        )}
                                        {selectedTemplate.header_type === 'TEXT' && selectedTemplate.header_content && (
                                            <p className="font-bold border-b border-gray-100 pb-1 mb-1">{selectedTemplate.header_content}</p>
                                        )}
                                        <p className="whitespace-pre-wrap">
                                                {selectedTemplate.body.replace(/\{\{([^}]+)\}\}/g, (match: string, p1: string) => {
                                                    const val = variables[p1.trim()];
                                                    return val ? resolvePlaceholders(val) : match;
                                                })}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="flex gap-2 pt-2 border-t border-gray-100 shrink-0">
                                <button onClick={() => setSelectedTemplate(null)} className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm text-gray-600 font-semibold hover:bg-gray-50">
                                    Back
                                </button>
                                <button 
                                    onClick={handleSendTemplate}
                                    disabled={isSendingTemplate || Object.values(variables).some(v => !v.trim())}
                                    className="flex-1 bg-[#25d366] text-white rounded px-3 py-2 text-sm font-semibold hover:bg-[#20ba59] disabled:bg-gray-300 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
                                >
                                    {isSendingTemplate ? "Sending..." : "Send WhatsApp"}
                                </button>
                            </div>
                        </div>
                    ) : (
                        <>
                            <div className="flex gap-3 mb-4">
                                <div className="relative flex-1">
                                    <input 
                                        type="text" 
                                        placeholder="Search templates..." 
                                        className="w-full border border-gray-300 rounded px-9 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-[#3498db] focus:border-[#3498db]"
                                    />
                                    <svg className="w-5 h-5 text-gray-400 absolute left-3 top-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                    </svg>
                                </div>
                                <select className="border border-gray-300 rounded px-3 py-2 text-sm bg-white text-gray-900 font-bold focus:outline-none focus:ring-1 focus:ring-[#3498db] focus:border-[#3498db] min-w-[100px]">
                                    <option className="font-semibold text-gray-900">ALL</option>
                                    <option className="font-semibold text-gray-900">MARKETING</option>
                                    <option className="font-semibold text-gray-900">UTILITY</option>
                                </select>
                            </div>

                            <div className="space-y-0 border border-gray-200 rounded-lg overflow-hidden bg-white min-h-[100px]">
                                {isLoadingTemplates && <div className="p-4 text-center text-xs text-gray-500">Loading templates...</div>}
                                {!isLoadingTemplates && approvedTemplates.length === 0 && (
                                    <div className="p-4 text-center text-xs text-gray-500">No approved templates found.</div>
                                )}
                                {approvedTemplates.map((tpl: any) => (
                                    <div 
                                        key={tpl.id}
                                        onClick={() => setSelectedTemplate(tpl)}
                                        className="p-3 border-b border-gray-100 hover:bg-gray-50 cursor-pointer flex justify-between items-start transition-colors"
                                    >
                                        <div>
                                            <h4 className="font-bold text-gray-800 text-sm">{tpl.name}</h4>
                                            <p className="text-[11px] text-gray-400 mt-0.5">Category: {tpl.category}</p>
                                        </div>
                                        <span className="px-2 py-0.5 bg-[#e8f5e9] text-[#2e7d32] text-[10px] font-bold rounded-full">{tpl.language}</span>
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            ) : (
            <>
                <div className="bg-white p-4 border-t border-gray-100 flex flex-col gap-2 relative z-10">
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
            </>
            )}
            </>
            )}
        </div>
    );
}
