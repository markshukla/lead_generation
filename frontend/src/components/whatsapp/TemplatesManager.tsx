"use client";

import React, { useState, useMemo } from "react";
import { Plus, Search, Edit, Trash2, X, AlertCircle, AlertTriangle, RefreshCw, UploadCloud, File as FileIcon, Sparkles, Eye, Undo2, ExternalLink, Phone, Copy, List, ChevronDown, Ban } from "lucide-react";
import { toast } from "sonner";
import {
  useWhatsAppTemplatesQuery,
  useCreateWhatsAppTemplateMutation,
  useUpdateWhatsAppTemplateMutation,
  useDeleteWhatsAppTemplateMutation,
  useSyncWhatsAppTemplatesMutation,
  type WhatsAppTemplate,
  type WhatsAppTemplateButton
} from "@/hooks/useWhatsAppTemplates";
import { getErrorMessage } from "@/modules/whatsapp/types";

type EditableHeaderType = "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT" | "LOCATION";

function toEditableHeaderType(value: WhatsAppTemplate["header_type"]): EditableHeaderType {
  if (value === "TEXT" || value === "IMAGE" || value === "VIDEO" || value === "DOCUMENT" || value === "LOCATION") {
    return value;
  }
  return "TEXT";
}

// Supported Meta Languages mapping
const LANGUAGES = [
  { code: "en_US", name: "English (US)" },
  { code: "en_GB", name: "English (UK)" },
  { code: "hi_IN", name: "Hindi" },
  { code: 'te_IN', name: 'Telugu' }
];

const COUNTRIES = [
  { code: "+1", iso: "US", name: "United States" },
  { code: "+91", iso: "IN", name: "India" },
  { code: "+44", iso: "GB", name: "United Kingdom" },
  { code: "+61", iso: "AU", name: "Australia" },
  { code: "+86", iso: "CN", name: "China" },
  { code: "+81", iso: "JP", name: "Japan" },
  { code: "+49", iso: "DE", name: "Germany" },
  { code: "+33", iso: "FR", name: "France" },
  { code: "+55", iso: "BR", name: "Brazil" },
  { code: "+7", iso: "RU", name: "Russia" },
  { code: "+27", iso: "ZA", name: "South Africa" },
  { code: "+971", iso: "AE", name: "United Arab Emirates" }
];

function CountrySelect({ value, onChange }: { value: string, onChange: (val: string) => void }) {
  const [isOpen, setIsOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const filtered = COUNTRIES.filter(c => c.name.toLowerCase().includes(search.toLowerCase()) || c.code.includes(search));
  const selected = COUNTRIES.find(c => c.code === value) || COUNTRIES[0];

  return (
    <div className="relative w-full">
      <button type="button" onClick={() => setIsOpen(!isOpen)} className="flex items-center gap-1 bg-white border border-slate-300 rounded px-2 py-1.5 text-xs text-slate-700 w-full justify-between focus:border-sky-500 outline-none hover:bg-slate-50 transition-colors h-[30px]">
        <span>{selected.iso} <span className="font-bold">{selected.code}</span></span>
        <ChevronDown className="h-3 w-3 text-slate-400" />
      </button>
      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)}></div>
          <div className="absolute top-full left-0 mt-1 w-48 bg-white border border-slate-200 shadow-xl rounded-md z-50 overflow-hidden">
            <div className="p-2 border-b border-slate-100 flex items-center gap-2">
              <Search className="h-3 w-3 text-slate-400" />
              <input type="text" autoFocus value={search} onChange={e => setSearch(e.target.value)} className="text-xs outline-none w-full" placeholder="Search..." />
            </div>
            <div className="max-h-40 overflow-y-auto">
              {filtered.map(c => (
                <div key={c.code} onClick={() => { onChange(c.code); setIsOpen(false); setSearch(""); }} className="px-3 py-2 hover:bg-sky-50 cursor-pointer text-xs flex flex-col">
                  <span className="text-slate-700">{c.iso} <span className="font-bold text-sky-700">{c.code}</span></span>
                  <span className="text-[10px] text-slate-400">{c.name}</span>
                </div>
              ))}
              {filtered.length === 0 && <div className="p-3 text-center text-[10px] text-slate-400">No countries found</div>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function TemplatesManager() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [language, setLanguage] = useState("all");

  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const limit = 10;

  // React Query Hooks
  const { data, isLoading, refetch } = useWhatsAppTemplatesQuery({
    search,
    category,
    status,
    language,
    sortBy,
    sortOrder,
    page,
    limit
  });

  const createMutation = useCreateWhatsAppTemplateMutation();
  const updateMutation = useUpdateWhatsAppTemplateMutation();
  const deleteMutation = useDeleteWhatsAppTemplateMutation();
  const syncMutation = useSyncWhatsAppTemplatesMutation();

  const handleSyncFromMeta = async () => {
    try {
      const res = await syncMutation.mutateAsync();
      toast.success(`Successfully synced ${res.syncedCount} templates from Meta!`);
      refetch();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err) || "Failed to sync templates from Meta.");
    }
  };

  // Active Modals / Actions state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<WhatsAppTemplate | null>(null);
  const [viewingTemplate, setViewingTemplate] = useState<WhatsAppTemplate | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Form Fields State
  const [formName, setFormName] = useState("");
  const [formCategory, setFormCategory] = useState<"MARKETING" | "UTILITY" | "AUTHENTICATION">("MARKETING");
  const [formLang, setFormLang] = useState("en_US");

  // Component Options
  const [hasHeader, setHasHeader] = useState(false);
  const [headerType, setHeaderType] = useState<"TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT" | "LOCATION">("TEXT");
  const [headerContent, setHeaderContent] = useState("");
  const [headerFile, setHeaderFile] = useState<File | null>(null);
  const [headerFilePreview, setHeaderFilePreview] = useState<string | null>(null);

  React.useEffect(() => {
    if (headerFile) {
      const url = URL.createObjectURL(headerFile);
      setHeaderFilePreview(url);
      return () => URL.revokeObjectURL(url);
    } else {
      setHeaderFilePreview(null);
    }
  }, [headerFile]);

  const [bodyText, setBodyText] = useState("");
  const [bodyVariables, setBodyVariables] = useState<string[]>([]);
  const [footerText, setFooterText] = useState("");

  React.useEffect(() => {
    const matches = bodyText.match(/\{\{(\d+)\}\}/g) || [];
    const numbers = matches.map(m => parseInt(m.replace(/\D/g, ""), 10));
    const maxVar = numbers.length > 0 ? Math.max(...numbers) : 0;
    
    setBodyVariables(prev => {
      if (prev.length === maxVar) return prev;
      if (prev.length > maxVar) return prev.slice(0, maxVar);
      return [...prev, ...Array(maxVar - prev.length).fill("")];
    });
  }, [bodyText]);

  // Buttons Configuration
  type TemplateButton = {
    type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER" | "VOICE_CALL" | "FLOW" | "COPY_CODE" | "SHARE_CONTACT";
    text: string;
    urlType?: "STATIC" | "DYNAMIC";
    urlValue?: string;
    phoneNumber?: string;
    countryCode?: string;
    offerCode?: string;
  };
  const [buttons, setButtons] = useState<TemplateButton[]>([]);

  // Load Form for Edit
  const handleOpenEdit = (tpl: WhatsAppTemplate) => {
    setEditingTemplate(tpl);
    setFormName(tpl.name);
    setFormCategory(tpl.category);
    setFormLang(tpl.language);

    if (tpl.header_type !== "NONE") {
      setHasHeader(true);
      setHeaderType(toEditableHeaderType(tpl.header_type));
      setHeaderContent(tpl.header_content || "");
      setHeaderFile(null);
    } else {
      setHasHeader(false);
      setHeaderType("TEXT");
      setHeaderContent("");
      setHeaderFile(null);
    }

    setBodyText(tpl.body);
    setBodyVariables([]);
    setFooterText(tpl.footer || "");

    // Button states
    if (tpl.buttons && tpl.buttons.length > 0) {
      setButtons(tpl.buttons.map((b) => {
        const raw = b as WhatsAppTemplateButton & { phone_number?: string; url?: string };
        const fullPhone = raw.phoneNumber || raw.phone_number || "";
        let cCode = "+1";
        let pNum = fullPhone;
        if (fullPhone.startsWith("+91")) { cCode = "+91"; pNum = fullPhone.slice(3); }
        else if (fullPhone.startsWith("+44")) { cCode = "+44"; pNum = fullPhone.slice(3); }
        else if (fullPhone.startsWith("+1")) { cCode = "+1"; pNum = fullPhone.slice(2); }
        else if (fullPhone.startsWith("+")) { 
          // naive fallback
          const match = COUNTRIES.find(c => fullPhone.startsWith(c.code));
          if (match) {
            cCode = match.code;
            pNum = fullPhone.slice(match.code.length);
          }
        }
        return {
          type: (raw.type === 'PHONE' ? 'PHONE_NUMBER' : raw.type) as TemplateButton["type"],
          text: raw.text || "",
          urlType: (raw.urlType || "STATIC") as TemplateButton["urlType"],
          urlValue: raw.urlValue || raw.url || "",
          phoneNumber: pNum,
          countryCode: cCode,
          offerCode: (raw as { offerCode?: string; offer_code?: string }).offerCode
            || (raw as { offer_code?: string }).offer_code
            || ""
        };
      }));
    } else {
      setButtons([]);
    }

    setIsFormOpen(true);
  };

  const handleOpenCreate = () => {
    setEditingTemplate(null);
    setFormName("");
    setFormCategory("MARKETING");
    setFormLang("en_US");
    setHasHeader(false);
    setHeaderType("TEXT");
    setHeaderContent("");
    setHeaderFile(null);
    setBodyText("");
    setBodyVariables([]);
    setFooterText("");
    setButtons([]);
    setIsFormOpen(true);
  };

  // Form Validation Engine
  const validationErrors = useMemo(() => {
    const errors: string[] = [];

    // 1. Name Check
    if (!formName.trim()) {
      errors.push("Template Name is required.");
    } else if (!/^[a-z0-9_]+$/.test(formName)) {
      errors.push("Template name can contain only lowercase letters, numbers and underscores.");
    }

    // 2. Header Check
    if (hasHeader && headerType === "TEXT") {
      if (!headerContent.trim()) {
        errors.push("Header text content is required when enabled.");
      } else if (headerContent.length > 60) {
        errors.push("Header text cannot exceed 60 characters.");
      }
      const matches = headerContent.match(/\{\{(\d+)\}\}/g) || [];
      if (matches.length > 1) {
        errors.push("Header text can contain only one variable.");
      } else if (matches.length === 1 && matches[0] !== "{{1}}") {
        errors.push("Header variable must be sequentially named {{1}}.");
      }
    } else if (hasHeader && headerType !== "TEXT" && headerType !== "LOCATION") {
      if (!headerContent.trim() && !headerFile) {
        errors.push("Media sample file is required.");
      }
    }

    // 3. Body Check
    if (!bodyText.trim()) {
      errors.push("Body text is required.");
    } else if (bodyText.length > 1024) {
      errors.push("Body text cannot exceed 1024 characters.");
    } else {
      // Validate sequential variables
      const matches = bodyText.match(/\{\{(\d+)\}\}/g) || [];
      const numbers = matches.map(m => parseInt(m.replace(/\D/g, ""), 10));
      for (let i = 0; i < numbers.length; i++) {
        if (numbers[i] !== i + 1) {
          errors.push("Variables in body text must start at {{1}} and increase sequentially (e.g. {{1}}, {{2}}...) without gaps.");
          break;
        }
      }
      
      const maxVar = numbers.length > 0 ? Math.max(...numbers) : 0;
      if (maxVar > 0 && bodyVariables.length === maxVar) {
        bodyVariables.forEach((val, i) => {
          if (!val.trim()) {
            errors.push(`Sample value is required for variable {{${i + 1}}} in the body.`);
          }
        });
      }
      
      // Meta Validation: Parameters words ratio
      const numVars = numbers.length;
      if (numVars > 0) {
        const textOnly = bodyText.replace(/\{\{\d+\}\}/g, '').replace(/[^a-zA-Z0-9]/g, '');
        if (textOnly.length < (numVars * 10)) {
          errors.push("Template body is too short for the number of variables. Please add more text context (Meta requires a minimum word-to-variable ratio).");
        }
      }
    }

    // 4. Footer Check
    if (footerText.length > 60) {
      errors.push("Footer text cannot exceed 60 characters.");
    }
    if (footerText.includes("{{")) {
      errors.push("Footer text cannot contain variables.");
    }

    // 5. Buttons Check
    if (buttons.length > 10) {
      errors.push("Maximum 10 buttons allowed.");
    }
    
    const phoneBtnCount = buttons.filter(b => b.type === "PHONE_NUMBER" || b.type === "VOICE_CALL").length;
    if (phoneBtnCount > 1) {
      errors.push("You can only add a maximum of 1 Phone Number button.");
    }

    const urlBtnCount = buttons.filter(b => b.type === "URL").length;
    if (urlBtnCount > 2) {
      errors.push("You can only add a maximum of 2 URL buttons.");
    }

    buttons.forEach((btn, idx) => {
      if (!btn.text.trim()) {
        errors.push(`Button ${idx + 1} label is required.`);
      } else if (btn.text.length > 25) {
        errors.push(`Button ${idx + 1} label exceeds 25 characters.`);
      }
      
      if (btn.type === "URL") {
        if (!btn.urlValue?.trim()) errors.push(`Website URL is required for Button ${idx + 1}.`);
        if (btn.urlType === "DYNAMIC" && !btn.urlValue?.includes("{{1}}")) {
          errors.push(`Dynamic URL must contain exactly one variable {{1}} for Button ${idx + 1}.`);
        }
      } else if (btn.type === "PHONE_NUMBER" || btn.type === "VOICE_CALL") {
        const fullPhone = `${btn.countryCode || "+1"}${btn.phoneNumber || ""}`;
        if (!btn.phoneNumber?.trim()) errors.push(`Phone number is required for Button ${idx + 1}.`);
        else if (!/^\+\d{1,15}$/.test(fullPhone.trim())) errors.push(`Phone number for Button ${idx + 1} must include the country code and start with '+' (e.g. +917781911392).`);
      } else if (btn.type === "COPY_CODE") {
        if (!btn.offerCode?.trim()) errors.push(`Offer code is required for Button ${idx + 1}.`);
      }
    });

    return errors;
  }, [
    formName,
    hasHeader,
    headerType,
    headerContent,
    headerFile,
    bodyText,
    bodyVariables,
    footerText,
    buttons
  ]);

  const isValid = validationErrors.length === 0;

  // Handle Save (Create/Update)
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;

    // Build payload buttons
    const buttonsPayload: WhatsAppTemplateButton[] = buttons.map(b => ({
      type: b.type,
      text: b.text.trim(),
      urlType: b.urlType,
      urlValue: b.urlValue?.trim(),
      phoneNumber: (b.type === "PHONE_NUMBER" || b.type === "VOICE_CALL") ? `${b.countryCode || "+1"}${b.phoneNumber || ""}`.trim() : b.phoneNumber?.trim(),
      offerCode: b.offerCode?.trim()
    }));

    const payload = {
      name: formName.trim(),
      category: formCategory,
      language: formLang,
      language_name: LANGUAGES.find(l => l.code === formLang)?.name || "English",
      header_type: hasHeader ? headerType : "NONE",
      header_content: hasHeader ? headerContent.trim() : "",
      body: bodyText.trim(),
      footer: footerText.trim(),
      buttons: buttonsPayload,
      body_variables: bodyVariables.length > 0 ? bodyVariables.map(v => v.trim()) : undefined
    };

    let submitData: FormData | typeof payload = payload;
    if (headerFile) {
      const formData = new FormData();
      formData.append("file", headerFile);
      formData.append("data", JSON.stringify(payload));
      submitData = formData;
    }

    try {
      if (editingTemplate) {
        await updateMutation.mutateAsync({ id: editingTemplate.id as number, payload: submitData });
        toast.success("WhatsApp template updated successfully!");
      } else {
        await createMutation.mutateAsync(submitData);
        toast.success("WhatsApp template created and submitted to Meta!");
      }
      setIsFormOpen(false);
      refetch();
    } catch (err: unknown) {
      let apiMsg = getErrorMessage(err) || "Failed to save template.";
      if (typeof err === "object" && err !== null && "response" in err) {
        const d = (err as { response?: { data?: unknown } }).response?.data;
        if (d && typeof d === "object" && "error" in d) {
          const envelope = d as { error?: { message?: string; fields?: Record<string, unknown> } };
          if (envelope.error?.message) {
            apiMsg = envelope.error.message;
            if (envelope.error.fields) {
              apiMsg += "\\n" + Object.entries(envelope.error.fields).map(([k, v]) => `${k}: ${v}`).join("\\n");
            }
          }
        } else if (Array.isArray(d)) {
          apiMsg = d.join("\\n");
        } else if (d && typeof d === "object" && "detail" in d && typeof (d as { detail: unknown }).detail === "string") {
          apiMsg = (d as { detail: string }).detail;
        } else if (typeof d === 'string') {
          apiMsg = d;
        } else if (d !== undefined) {
          apiMsg = JSON.stringify(d);
        }
      }
      toast.error(apiMsg);
    }
  };

  // Handle Delete template
  const handleDeleteConfirm = async () => {
    if (!deletingId) return;
    try {
      await deleteMutation.mutateAsync(Number(deletingId));
      toast.success("WhatsApp template deleted successfully!");
      setDeletingId(null);
      refetch();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err) || "Failed to delete template.");
    }
  };

  // Compile Live Preview text
  const previewBodyText = useMemo(() => {
    let txt = bodyText || "Welcome to our WhatsApp channel! This is a preview body copy.";
    const matches = txt.match(/\{\{(\d+)\}\}/g) || [];
    matches.forEach(m => {
      const num = parseInt(m.replace(/\D/g, ""), 10);
      const val = bodyVariables[num - 1];
      txt = txt.replace(m, val && val.trim() !== "" ? val : `[Variable ${num}]`);
    });
    return txt;
  }, [bodyText, bodyVariables]);

  const previewHeaderText = useMemo(() => {
    if (!hasHeader || headerType !== "TEXT") return "";
    let txt = headerContent;
    if (txt.includes("{{1}}")) {
      txt = txt.replace("{{1}}", "[Variable 1]");
    }
    return txt;
  }, [hasHeader, headerType, headerContent]);

  return (
    <div className="space-y-6 p-6 text-[#31115F]">
      {/* Listing Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#31115F] flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-emerald-600" />
            WhatsApp Templates
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Manage approved Meta WhatsApp Business message templates and CRUD mappings.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleSyncFromMeta}
            disabled={syncMutation.isPending}
            className="flex items-center gap-2 rounded-md bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 px-4 py-2 text-sm font-bold shadow-xs cursor-pointer transition-colors disabled:opacity-50"
          >
            <Sparkles className={`h-4 w-4 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
            {syncMutation.isPending ? "Syncing..." : "Sync from Meta"}
          </button>
          <button
            onClick={handleOpenCreate}
            className="flex items-center gap-2 rounded-md bg-[#128c7e] hover:bg-[#075e54] text-white px-4 py-2 text-sm font-bold shadow-md cursor-pointer transition-colors"
          >
            <Plus className="h-4 w-4" />
            Create Template
          </button>
        </div>
      </div>

      {/* Query Filters Toolbar */}
      <div className="grid gap-3 md:grid-cols-5 bg-white p-4 rounded-lg border border-slate-200 shadow-sm">
        <div>
          <label className="text-[10px] uppercase font-bold text-gray-500">Search Name</label>
          <div className="relative mt-1">
            <Search className="absolute left-2.5 top-2 text-slate-400 h-4 w-4" />
            <input
              type="text"
              placeholder="Search template..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="w-full text-xs rounded border border-slate-200 pl-8 pr-2 py-1.5 outline-hidden text-slate-900 focus:border-emerald-600 bg-white"
            />
          </div>
        </div>

        <div>
          <label className="text-[10px] uppercase font-bold text-gray-500">Category</label>
          <select
            value={category}
            onChange={(e) => { setCategory(e.target.value); setPage(1); }}
            className="w-full mt-1 text-xs rounded border border-slate-200 px-2 py-1.5 outline-hidden text-slate-900 bg-white text-slate-700 font-medium cursor-pointer"
          >
            <option value="all">All Category</option>
            <option value="MARKETING">Marketing</option>
            <option value="UTILITY">Utility</option>
            <option value="AUTHENTICATION">Authentication</option>
          </select>
        </div>

        <div>
          <label className="text-[10px] uppercase font-bold text-gray-500">Status</label>
          <select
            value={status}
            onChange={(e) => { setStatus(e.target.value); setPage(1); }}
            className="w-full mt-1 text-xs rounded border border-slate-200 px-2 py-1.5 outline-hidden text-slate-900 bg-white text-slate-700 font-medium cursor-pointer"
          >
            <option value="all">All Status</option>
            <option value="Draft">Draft</option>
            <option value="Pending Approval">Pending Approval</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>
        </div>

        <div>
          <label className="text-[10px] uppercase font-bold text-gray-500">Language</label>
          <select
            value={language}
            onChange={(e) => { setLanguage(e.target.value); setPage(1); }}
            className="w-full mt-1 text-xs rounded border border-slate-200 px-2 py-1.5 outline-hidden text-slate-900 bg-white text-slate-700 font-medium cursor-pointer"
          >
            <option value="all">All Language</option>
            {LANGUAGES.map(l => (
              <option key={l.code} value={l.code}>{l.name}</option>
            ))}
          </select>
        </div>

        <div className="flex items-end">
          <button
            onClick={() => {
              setSearch("");
              setCategory("all");
              setStatus("all");
              setLanguage("all");
              setPage(1);
            }}
            className="w-full py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-600 rounded text-xs font-semibold cursor-pointer transition-colors"
          >
            Reset Filters
          </button>
        </div>
      </div>

      {/* Main Table Listing */}
      <div className="bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden">
        {isLoading ? (
          <div className="p-12 text-center text-xs text-slate-400">Loading templates list...</div>
        ) : !data?.templates || data.templates.length === 0 ? (
          <div className="p-16 text-center text-slate-500">
            <h4 className="font-semibold text-sm">No WhatsApp Templates Found</h4>
            <p className="text-xs text-slate-400 mt-1">Get started by creating a new approved Meta template.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs table-auto divide-y divide-slate-100">
              <thead className="bg-slate-50 text-[10px] text-gray-500 font-bold uppercase tracking-wider">
                <tr>
                  <th className="p-3">Template Name</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Language</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Created By</th>
                  <th className="p-3">Created Date</th>
                  <th className="p-3">Last Updated</th>
                  <th className="text-right p-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {data.templates.map((tpl: WhatsAppTemplate) => (
                  <tr key={tpl.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="p-3 font-semibold text-emerald-800 truncate max-w-[180px]">{tpl.name}</td>
                    <td className="p-3">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-600 uppercase">
                        {tpl.category}
                      </span>
                    </td>
                    <td className="p-3">{tpl.language_name}</td>
                    <td className="p-3">
                      <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${tpl.status === "Approved" ? "bg-emerald-100 text-emerald-700" :
                        tpl.status === "Pending Approval" ? "bg-amber-100 text-amber-700" :
                          tpl.status === "Rejected" ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-600"
                        }`}>
                        {tpl.status}
                      </span>
                    </td>
                    <td className="p-3 text-slate-500">Agent</td>
                    <td className="p-3 text-slate-400">
                      {new Date(tpl.created_at).toLocaleDateString()}
                    </td>
                    <td className="p-3 text-slate-400">
                      {new Date(tpl.updated_at).toLocaleDateString()}
                    </td>
                    <td className="p-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button
                          onClick={() => setViewingTemplate(tpl)}
                          className="p-1 hover:bg-slate-100 text-slate-600 rounded cursor-pointer"
                          title="View Template"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleOpenEdit(tpl)}
                          className="p-1 hover:bg-slate-100 text-sky-600 rounded cursor-pointer"
                          title="Edit Template"
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => setDeletingId(String(tpl.id))}
                          className="p-1 hover:bg-slate-100 text-rose-600 rounded cursor-pointer"
                          title="Delete Template"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Pagination Controls */}
            {data.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 bg-white px-4 py-3 sm:px-6">
                <div className="flex flex-1 justify-between sm:hidden">
                  <button
                    disabled={page === 1}
                    onClick={() => setPage(prev => Math.max(prev - 1, 1))}
                    className="relative inline-flex items-center rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    disabled={page === data.totalPages}
                    onClick={() => setPage(prev => Math.min(prev + 1, data.totalPages))}
                    className="relative ml-3 inline-flex items-center rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
                <div className="hidden sm:flex sm:flex-1 sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs text-gray-500">
                      Showing Page <span className="font-semibold text-gray-700">{page}</span> of{" "}
                      <span className="font-semibold text-gray-700">{data.totalPages}</span> (
                      <span className="font-semibold text-gray-700">{data.total}</span> templates)
                    </p>
                  </div>
                  <div>
                    <nav className="isolate inline-flex -space-x-px rounded-md shadow-xs" aria-label="Pagination">
                      <button
                        disabled={page === 1}
                        onClick={() => setPage(1)}
                        className="relative inline-flex items-center rounded-l-md px-2 py-1.5 text-gray-400 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 focus:z-20 focus:outline-offset-0 disabled:opacity-40 cursor-pointer"
                      >
                        First
                      </button>
                      <button
                        disabled={page === 1}
                        onClick={() => setPage(prev => Math.max(prev - 1, 1))}
                        className="relative inline-flex items-center px-2 py-1.5 text-gray-400 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 focus:z-20 focus:outline-offset-0 disabled:opacity-40 cursor-pointer"
                      >
                        Prev
                      </button>
                      <button
                        disabled={page === data.totalPages}
                        onClick={() => setPage(prev => Math.min(prev + 1, data.totalPages))}
                        className="relative inline-flex items-center px-2 py-1.5 text-gray-400 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 focus:z-20 focus:outline-offset-0 disabled:opacity-40 cursor-pointer"
                      >
                        Next
                      </button>
                      <button
                        disabled={page === data.totalPages}
                        onClick={() => setPage(data.totalPages)}
                        className="relative inline-flex items-center rounded-r-md px-2 py-1.5 text-gray-400 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 focus:z-20 focus:outline-offset-0 disabled:opacity-40 cursor-pointer"
                      >
                        Last
                      </button>
                    </nav>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* CREATE & EDIT TEMPLATE FORM MODAL */}
      {/* ========================================================================= */}
      {isFormOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="relative flex flex-col md:flex-row h-full max-h-[90vh] w-full max-w-5xl bg-white rounded-xl shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-200 border border-slate-200">
            {/* Left Hand: Multi-Section Form */}
            <form onSubmit={handleSave} className="flex-1 flex flex-col overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 bg-slate-50">
                <div>
                  <h3 className="text-base font-bold text-slate-800">
                    {editingTemplate ? "Edit Approved WhatsApp Template" : "Create New WhatsApp Template"}
                  </h3>
                  {editingTemplate && editingTemplate.status === "Approved" && (
                    <p className="text-[10px] text-amber-700 font-bold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 mt-1 w-max">
                      Approved Template: Basic Details (Name, Category, Language) cannot be edited.
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="text-slate-400 hover:text-slate-600 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Form Scroll Area */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6">

                {/* Validation warnings banner */}
                {validationErrors.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-lg space-y-1.5 text-xs">
                    <p className="font-bold flex items-center gap-1">
                      <AlertTriangle className="h-4.5 w-4.5 text-amber-600 shrink-0" />
                      Please fix the following validation warnings:
                    </p>
                    <ul className="list-disc pl-5 space-y-0.5">
                      {validationErrors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Card Section 1: Basic Details */}
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-4">
                  <h4 className="text-xs font-bold uppercase text-slate-500 tracking-wider">Section 1: Basic Details</h4>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600">Template Name *</label>
                      <input
                        type="text"
                        placeholder="e.g. order_confirmation"
                        value={formName}
                        onChange={(e) => {
                          const sanitized = e.target.value
                            .toLowerCase()
                            .replace(/\s+/g, "_")
                            .replace(/[^a-z0-9_]/g, "");
                          setFormName(sanitized);
                        }}
                        disabled={editingTemplate?.status === "Approved"}
                        className="w-full text-xs rounded border border-slate-300 px-3 py-2 outline-hidden text-slate-900 focus:border-emerald-600 bg-white disabled:bg-slate-100 disabled:text-slate-400"
                      />
                      <p className="text-[9px] text-slate-400">
                        Lower-case alphanumeric characters and underscores only. Regex: ^[a-z0-9_]+$
                      </p>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600">Category *</label>
                      <select
                        value={formCategory}
                        onChange={(e) => setFormCategory(e.target.value as typeof formCategory)}
                        disabled={editingTemplate?.status === "Approved"}
                        className="w-full text-xs rounded border border-slate-300 px-3 py-2 outline-hidden text-slate-900 bg-white text-slate-700 cursor-pointer disabled:bg-slate-100 disabled:text-slate-400"
                      >
                        <option value="MARKETING">Marketing (Promotions, Offers, Newsletters)</option>
                        <option value="UTILITY">Utility (Transaction Receipts, Account Alerts)</option>
                        <option value="AUTHENTICATION">Authentication (OTP, Verification Codes)</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600">Language *</label>
                    <select
                      value={formLang}
                      onChange={(e) => setFormLang(e.target.value)}
                      disabled={editingTemplate?.status === "Approved"}
                      className="w-full text-xs rounded border border-slate-300 px-3 py-2 outline-hidden text-slate-900 bg-white text-slate-700 cursor-pointer disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      {LANGUAGES.map(lang => (
                        <option key={lang.code} value={lang.code}>
                          {lang.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Card Section 2: Header Component */}
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase text-slate-500 tracking-wider">Section 2: Header (Optional)</h4>
                    <input
                      type="checkbox"
                      id="hasHeaderToggle"
                      checked={hasHeader}
                      onChange={(e) => setHasHeader(e.target.checked)}
                      className="h-4.5 w-4.5 text-emerald-600 focus:ring-emerald-500 border-slate-300 rounded cursor-pointer"
                    />
                  </div>

                  {hasHeader && (
                    <div className="grid gap-4 sm:grid-cols-3 animate-fadeIn">
                      <div>
                        <label className="text-xs font-bold text-slate-600">Header Type</label>
                        <select
                          value={headerType}
                          onChange={(e) => { setHeaderType(e.target.value as EditableHeaderType); setHeaderContent(""); }}
                          className="w-full mt-1 text-xs rounded border border-slate-300 px-2 py-1.5 outline-hidden text-slate-900 bg-white text-slate-700 cursor-pointer"
                        >
                          <option value="TEXT">Text</option>
                          <option value="IMAGE">Image</option>
                          <option value="VIDEO">Video</option>
                          <option value="DOCUMENT">Document</option>
                          <option value="LOCATION">Location</option>
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        {headerType === "TEXT" ? (
                          <div className="flex flex-col">
                            <div className="flex justify-between mb-1.5 h-[16px] items-end">
                              <label className="text-xs font-bold text-slate-600 block">Header Text</label>
                              <span className={`text-[10px] font-bold ${headerContent.length > 60 ? "text-rose-500" : "text-slate-400"}`}>
                                {headerContent.length}/60
                              </span>
                            </div>
                            <input
                              type="text"
                              value={headerContent}
                              onChange={(e) => setHeaderContent(e.target.value)}
                              placeholder="e.g. Welcome {{1}}"
                              className="w-full text-xs rounded border border-slate-300 px-3 py-1.5 outline-hidden text-slate-900 focus:border-emerald-600 bg-white h-[32px]"
                            />
                            <p className="text-[9px] text-slate-400">At most one variable structure permitted: `{"{{1}}"}`</p>
                          </div>
                        ) : headerType === "LOCATION" ? (
                          <div className="text-xs text-slate-400 py-3 italic">
                            No additional parameters required. Location parameters will be supplied at dispatch.
                          </div>
                        ) : (
                          <div className="flex flex-col">
                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 block h-[16px] flex items-end">Media sample • Optional</label>
                            
                            {headerContent && !headerFile && (
                              <div className="mb-2 p-2 bg-emerald-50 text-emerald-700 text-xs rounded border border-emerald-100 flex items-center justify-between">
                                <span className="truncate pr-2">Current file provided. You can upload a new one below to replace it.</span>
                              </div>
                            )}

                            <div className="border-2 border-dashed border-slate-300 rounded-lg bg-slate-50 p-6 flex flex-col items-center justify-center relative hover:bg-slate-100 hover:border-sky-400 transition-colors group">
                              <input 
                                type="file" 
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                accept={
                                  headerType === "IMAGE" ? "image/jpeg,image/png" :
                                  headerType === "VIDEO" ? "video/mp4" :
                                  headerType === "DOCUMENT" ? "application/pdf" : "*"
                                }
                                onChange={(e) => {
                                  if (e.target.files && e.target.files.length > 0) {
                                    setHeaderFile(e.target.files[0]);
                                    setHeaderContent("");
                                  }
                                }}
                              />
                              <div className="text-center space-y-1">
                                <div className="mx-auto w-10 h-10 rounded-full bg-white flex items-center justify-center shadow-sm text-slate-400 group-hover:text-sky-500 mb-2">
                                  {headerFile ? (
                                    <FileIcon className="h-5 w-5" />
                                  ) : (
                                    <UploadCloud className="h-5 w-5" />
                                  )}
                                </div>
                                {headerFile ? (
                                  <>
                                    <p className="text-xs font-bold text-slate-700">{headerFile.name}</p>
                                    <p className="text-[10px] text-emerald-600">File selected successfully.</p>
                                  </>
                                ) : (
                                  <>
                                    <p className="text-xs text-slate-600">Drag and drop to upload</p>
                                    <p className="text-xs text-sky-600">Or choose files on your device</p>
                                  </>
                                )}
                              </div>
                            </div>
                            <p className="text-[10px] text-slate-400">
                              {headerType === "IMAGE" && "Supported formats: JPEG, PNG."}
                              {headerType === "VIDEO" && "Supported formats: MP4 only."}
                              {headerType === "DOCUMENT" && "Supported formats: PDF only."}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Card Section 3: Body Component (Required) */}
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
                  <div className="flex justify-between items-center">
                    <h4 className="text-xs font-bold uppercase text-slate-500 tracking-wider">Section 3: Body Text *</h4>
                    <span className={`text-[10px] font-bold ${bodyText.length > 1024 ? "text-rose-500" : "text-slate-400"}`}>
                      {bodyText.length}/1024
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    value={bodyText}
                    onChange={(e) => setBodyText(e.target.value)}
                    placeholder="Hello {{1}}, your order ID {{2}} is confirmed..."
                    className="w-full text-xs rounded border border-slate-300 p-3 outline-hidden text-slate-900 focus:border-emerald-600 bg-white resize-none"
                  />
                  
                  <div className="flex items-center justify-between pt-1">
                    <p className="text-[9px] text-slate-400 leading-normal max-w-[70%]">
                      Enter your main message body. Enclose variables in double curly braces (e.g. `{"{{1}}"}`). Variables must be sequential and start at `{"{{1}}"}`.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const matches = bodyText.match(/\{\{(\d+)\}\}/g) || [];
                        const numbers = matches.map(m => parseInt(m.replace(/\D/g, ""), 10));
                        const nextVar = numbers.length > 0 ? Math.max(...numbers) + 1 : 1;
                        setBodyText(prev => prev + (prev.length > 0 && !prev.endsWith(' ') ? ' ' : '') + `{{${nextVar}}}`);
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors shadow-sm"
                    >
                      <Plus className="h-3 w-3" /> Add variable
                    </button>
                  </div>

                  {bodyVariables.length > 0 && (
                    <div className="mt-4 pt-4 border-t border-slate-200 space-y-3 animate-in fade-in zoom-in duration-200">
                      <div className="space-y-1">
                        <h5 className="text-xs font-bold text-slate-800">Variable samples</h5>
                        <p className="text-[10px] text-slate-500 leading-relaxed">
                          Add a sample for each variable so Meta can review your template. Samples are only used for review — they won&apos;t be sent to your customers. Remember not to include any customer information to protect your customer&apos;s privacy.
                        </p>
                      </div>
                      <div className="space-y-2">
                        {bodyVariables.map((val, idx) => (
                          <div key={idx} className="flex gap-3 items-center">
                            <div className="w-16 flex-shrink-0 bg-slate-100 border border-slate-200 rounded px-3 py-1.5 text-xs text-slate-500 font-medium text-center">
                              {`{{${idx + 1}}}`}
                            </div>
                            <input
                              type="text"
                              value={val}
                              onChange={(e) => {
                                const newVars = [...bodyVariables];
                                newVars[idx] = e.target.value;
                                setBodyVariables(newVars);
                              }}
                              placeholder={`Enter content for {{${idx + 1}}}`}
                              className="flex-1 text-xs rounded border border-slate-300 px-3 py-1.5 outline-hidden text-slate-900 focus:border-emerald-600 bg-white shadow-sm"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Card Section 4: Footer Component */}
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
                  <div className="flex justify-between items-center">
                    <h4 className="text-xs font-bold uppercase text-slate-500 tracking-wider">Section 4: Footer Text (Optional)</h4>
                    <span className={`text-[10px] font-bold ${footerText.length > 60 ? "text-rose-500" : "text-slate-400"}`}>
                      {footerText.length}/60
                    </span>
                  </div>
                  <input
                    type="text"
                    value={footerText}
                    onChange={(e) => setFooterText(e.target.value)}
                    placeholder="e.g. Reply STOP to opt out"
                    className="w-full text-xs rounded border border-slate-300 px-3 py-2 outline-hidden text-slate-900 focus:border-emerald-600 bg-white"
                  />
                  <p className="text-[9px] text-slate-400">Footers are static and cannot contain variables.</p>
                </div>

                {/* Card Section 5: Buttons Configuration */}
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-4">
                  <div className="flex justify-between items-center">
                    <h4 className="text-xs font-bold uppercase text-slate-500 tracking-wider">Section 5: Buttons (Optional)</h4>
                    <select
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== "ADD") {
                          let defaultText = "";
                          if (val === "QUICK_REPLY") defaultText = "Quick Reply";
                          else if (val === "URL") defaultText = "Visit website";
                          else if (val === "VOICE_CALL") defaultText = "Call on WhatsApp";
                          else if (val === "PHONE_NUMBER") defaultText = "Call phone number";
                          else if (val === "COPY_CODE") defaultText = "Copy offer code";
                          else if (val === "SHARE_CONTACT") defaultText = "Share contact info";
                          setButtons([...buttons, { type: val as TemplateButton["type"], text: defaultText }]);
                          e.target.value = "ADD"; // Reset select
                        }
                      }}
                      className="text-[10px] bg-slate-200 hover:bg-slate-300 text-slate-700 rounded px-2 py-1 font-bold cursor-pointer outline-none border-0"
                    >
                      <option value="ADD">+ Add button</option>
                      <option value="QUICK_REPLY">Custom</option>
                      <option value="URL" disabled={buttons.filter(b => b.type === "URL").length >= 2}>Visit website</option>
                      <option value="VOICE_CALL" disabled={buttons.some(b => b.type === "PHONE_NUMBER" || b.type === "VOICE_CALL")}>Call on WhatsApp</option>
                      <option value="PHONE_NUMBER" disabled={buttons.some(b => b.type === "PHONE_NUMBER" || b.type === "VOICE_CALL")}>Call Phone Number</option>
                      <option value="COPY_CODE" disabled={buttons.some(b => b.type === "COPY_CODE")}>Copy offer code</option>
                      <option value="SHARE_CONTACT">Share contact info</option>
                    </select>
                  </div>

                  <p className="text-[9px] text-slate-400">
                    Create buttons that let customers respond to your message or take action. You can add up to 10 buttons.
                  </p>

                  {buttons.length > 0 && (
                    <div className="space-y-3">
                      {buttons.map((btn, idx) => (
                        <div key={idx} className="p-3 bg-white rounded border border-slate-200 shadow-sm relative group animate-fadeIn">
                          <button
                            type="button"
                            onClick={() => setButtons(buttons.filter((_, i) => i !== idx))}
                            className="absolute top-2 right-2 text-slate-300 hover:text-rose-500 transition-colors"
                            title="Remove button"
                          >
                            <X className="h-4 w-4" />
                          </button>
                          
                          <div className="flex gap-4 items-start">
                            <div className="w-[120px] shrink-0 pt-1">
                              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                                {btn.type === "QUICK_REPLY" && "Custom"}
                                {btn.type === "URL" && "Visit website"}
                                {btn.type === "VOICE_CALL" && "Call on WhatsApp"}
                                {btn.type === "PHONE_NUMBER" && "Call Phone Number"}
                                {btn.type === "FLOW" && "Complete flow"}
                                {btn.type === "COPY_CODE" && "Copy offer code"}
                                {btn.type === "SHARE_CONTACT" && "Share contact info"}
                              </span>
                            </div>
                            
                            <div className="flex-1 space-y-3">
                              {/* Label is common for all except maybe SHARE_CONTACT where it's auto or customizable */}
                              <div className="space-y-1">
                                <label className="text-[10px] text-slate-400 font-bold">Button Label *</label>
                                <input
                                  type="text"
                                  placeholder="e.g. Click Here"
                                  value={btn.text}
                                  onChange={(e) => {
                                    const updated = [...buttons];
                                    updated[idx].text = e.target.value;
                                    setButtons(updated);
                                  }}
                                  className="w-full text-xs rounded border border-slate-300 px-3 py-1.5 outline-hidden text-slate-900 focus:border-emerald-600"
                                />
                              </div>

                              {/* URL Fields */}
                              {btn.type === "URL" && (
                                <div className="grid grid-cols-2 gap-3">
                                  <div className="space-y-1">
                                    <label className="text-[10px] text-slate-400 font-bold">URL Type</label>
                                    <select
                                      value={btn.urlType || "STATIC"}
                                      onChange={(e) => {
                                        const updated = [...buttons];
                                        updated[idx].urlType = e.target.value as "STATIC" | "DYNAMIC";
                                        setButtons(updated);
                                      }}
                                      className="w-full text-xs rounded border border-slate-300 px-2 py-1.5 outline-hidden text-slate-900 bg-white"
                                    >
                                      <option value="STATIC">Static</option>
                                      <option value="DYNAMIC">Dynamic</option>
                                    </select>
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] text-slate-400 font-bold">Website URL *</label>
                                    <input
                                      type="text"
                                      placeholder={btn.urlType === "DYNAMIC" ? "https://site.com/{{1}}" : "https://site.com"}
                                      value={btn.urlValue || ""}
                                      onChange={(e) => {
                                        const updated = [...buttons];
                                        updated[idx].urlValue = e.target.value;
                                        setButtons(updated);
                                      }}
                                      className="w-full text-xs rounded border border-slate-300 px-3 py-1.5 outline-hidden text-slate-900 focus:border-emerald-600"
                                    />
                                  </div>
                                </div>
                              )}

                              {/* Phone Fields */}
                              {(btn.type === "PHONE_NUMBER" || btn.type === "VOICE_CALL") && (
                                <div className="grid grid-cols-[1fr_2fr] gap-3">
                                  <div className="space-y-1 relative">
                                    <label className="text-[10px] text-slate-400 font-bold">Country</label>
                                    <CountrySelect
                                      value={btn.countryCode || "+1"}
                                      onChange={(val) => {
                                        const updated = [...buttons];
                                        updated[idx].countryCode = val;
                                        setButtons(updated);
                                      }}
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] text-slate-400 font-bold">Phone number</label>
                                    <div className="relative">
                                      <input
                                        type="text"
                                        placeholder=""
                                        value={btn.phoneNumber || ""}
                                        maxLength={20}
                                        onChange={(e) => {
                                          const val = e.target.value.replace(/[^\d]/g, '');
                                          const updated = [...buttons];
                                          updated[idx].phoneNumber = val;
                                          setButtons(updated);
                                        }}
                                        className={`w-full text-xs rounded border px-3 py-1.5 h-[30px] pr-14 outline-hidden text-slate-900 focus:border-emerald-600 ${!btn.phoneNumber ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300 bg-white'}`}
                                      />
                                      <div className="absolute right-2 top-1.5 flex items-center gap-1.5 text-[10px] text-slate-400">
                                        <span>{(btn.phoneNumber || "").length}/20</span>
                                        {!btn.phoneNumber && <Ban className="h-3.5 w-3.5 text-rose-500" />}
                                      </div>
                                    </div>
                                    {!btn.phoneNumber && (
                                      <p className="text-[9px] text-rose-500 mt-1 font-medium leading-tight">
                                        You need to enter a phone number.<br/>
                                        Please add a valid phone number.
                                      </p>
                                    )}
                                  </div>
                                </div>
                              )}

                              {/* Copy Code Fields */}
                              {btn.type === "COPY_CODE" && (
                                <div className="space-y-1">
                                  <label className="text-[10px] text-slate-400 font-bold">Offer Code *</label>
                                  <input
                                    type="text"
                                    placeholder="e.g. SUMMER50"
                                    value={btn.offerCode || ""}
                                    onChange={(e) => {
                                      const updated = [...buttons];
                                      updated[idx].offerCode = e.target.value;
                                      setButtons(updated);
                                    }}
                                    className="w-full text-xs rounded border border-slate-300 px-3 py-1.5 outline-hidden text-slate-900 focus:border-emerald-600"
                                  />
                                </div>
                              )}
                              

                              
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Form Footer */}
              <div className="border-t border-slate-100 px-6 py-4 bg-slate-50 flex items-center justify-between gap-4 shrink-0">
                <div className="text-amber-700 text-xs font-semibold max-w-[60%] truncate">
                  {validationErrors.length > 0 && (
                    <span className="flex items-center gap-1.5" title={validationErrors.join("\n")}>
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                      {validationErrors.length === 1 ? validationErrors[0] : `${validationErrors.length} validation warnings need fixing`}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setIsFormOpen(false)}
                    className="rounded-md border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!isValid || createMutation.isPending || updateMutation.isPending}
                    className="rounded-md bg-emerald-600 text-white px-5 py-2 text-xs font-bold disabled:bg-slate-200 disabled:text-slate-400 hover:bg-emerald-700 cursor-pointer shadow-md disabled:cursor-not-allowed transition-all"
                  >
                    {createMutation.isPending || updateMutation.isPending ? "Submitting..." : "Submit to Meta"}
                  </button>
                </div>
              </div>
            </form>

            {/* Right Hand: Interactive WhatsApp Preview */}
            <div className="w-full md:w-[350px] shrink-0 bg-[#efeae2] border-t md:border-t-0 md:border-l border-slate-200 flex flex-col justify-center p-6">
              <h4 className="text-[10px] uppercase font-bold text-slate-400 tracking-wider mb-3">WhatsApp Live Preview</h4>

              <div className="relative w-full rounded-xl bg-white shadow-lg overflow-hidden border border-slate-200/50">
                {/* Header preview if media */}
                {hasHeader && headerType !== "TEXT" && headerType !== "LOCATION" && (
                  <div className="w-full p-2 bg-white pb-1">
                    <div className="w-full bg-slate-400 rounded-lg h-32 flex items-center justify-center text-white overflow-hidden relative">
                      {headerType === "IMAGE" && (
                        <div className="absolute inset-0 bg-slate-300 flex items-center justify-center">
                          {headerFilePreview ? (
                            <img src={headerFilePreview} alt="Preview" className="w-full h-full object-cover" />
                          ) : (
                            <svg className="w-12 h-12 text-slate-200" fill="currentColor" viewBox="0 0 24 24"><path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/></svg>
                          )}
                        </div>
                      )}
                      {headerType === "VIDEO" && (
                        <div className="absolute inset-0 bg-slate-300 flex items-center justify-center">
                          {headerFilePreview ? (
                            <video src={headerFilePreview} className="w-full h-full object-cover opacity-80" />
                          ) : null}
                          <div className="absolute w-12 h-12 bg-white/30 rounded-full flex items-center justify-center backdrop-blur-xs z-10">
                             <svg className="w-6 h-6 text-white ml-1" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
                          </div>
                        </div>
                      )}
                      {headerType === "DOCUMENT" && (
                        <div className="absolute inset-0 bg-slate-400 flex items-center justify-center">
                          <div className="w-14 h-16 bg-white rounded flex flex-col p-2 space-y-1.5 justify-center">
                            <div className="w-full h-1.5 bg-slate-300 rounded"></div>
                            <div className="w-full h-1.5 bg-slate-300 rounded"></div>
                            <div className="w-2/3 h-1.5 bg-slate-300 rounded"></div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Text content area */}
                <div className="p-3 text-xs leading-normal space-y-1 text-slate-800">
                  {/* Text Header */}
                  {hasHeader && headerType === "TEXT" && previewHeaderText && (
                    <p className="font-bold text-slate-900 border-b border-slate-100 pb-1 mb-1 text-[11px]">{previewHeaderText}</p>
                  )}
                  {/* Location Header */}
                  {hasHeader && headerType === "LOCATION" && (
                    <div className="bg-sky-50 text-[10px] text-sky-800 p-1.5 rounded font-bold mb-1 border border-sky-100">
                      📍 Location Attachment Placeholder
                    </div>
                  )}

                  {/* Body Text */}
                  <p className="whitespace-pre-wrap">{previewBodyText}</p>

                  {/* Footer Text */}
                  {footerText && (
                    <p className="text-[10px] text-slate-400 pt-1 border-t border-slate-50">{footerText}</p>
                  )}

                  {/* Timestamp */}
                  <span className="block text-[8px] text-slate-400 text-right mt-1">10:00 AM</span>
                </div>

                {buttons.length > 0 && (
                  <div className="bg-[#f0f2f5] border-t border-slate-200 grid divide-y divide-slate-200 text-center font-bold text-[11px] text-sky-700">
                    {(buttons.length > 3 ? [...buttons.slice(0, 2), { type: "LIST_MENU", text: "See all options" }] : buttons).map((btn, i) => {
                      if (!btn.text.trim()) return null;
                      return (
                        <div key={i} className="py-2.5 hover:bg-slate-100 cursor-pointer transition-colors flex items-center justify-center gap-1.5 text-emerald-600">
                          {btn.type === "QUICK_REPLY" && <Undo2 className="h-3 w-3" />}
                          {btn.type === "URL" && <ExternalLink className="h-3 w-3" />}
                          {(btn.type === "PHONE_NUMBER" || btn.type === "VOICE_CALL") && <Phone className="h-3 w-3" />}
                          {btn.type === "COPY_CODE" && <Copy className="h-3 w-3" />}
                          {btn.type === "LIST_MENU" && <List className="h-3 w-3" />}
                          {btn.text}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW DETAILS SLIDE-OVER MODAL */}
      {/* ========================================================================= */}
      {viewingTemplate && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl border border-slate-200 flex flex-col gap-4 animate-in fade-in zoom-in duration-200">
            <div className="flex items-center justify-between border-b border-slate-150 pb-3">
              <h3 className="text-base font-bold text-slate-800">Template Details</h3>
              <button
                type="button"
                onClick={() => setViewingTemplate(null)}
                className="text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Name</span>
                <span className="font-bold text-slate-700">{viewingTemplate.name}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Category</span>
                <span className="font-bold text-slate-700">{viewingTemplate.category}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Language</span>
                <span className="font-bold text-slate-700">{viewingTemplate.language_name} ({viewingTemplate.language})</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Status</span>
                <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold inline-block mt-0.5 ${viewingTemplate.status === "Approved" ? "bg-emerald-100 text-emerald-700" :
                  viewingTemplate.status === "Pending Approval" ? "bg-amber-100 text-amber-700" : "bg-rose-100 text-rose-700"
                  }`}>
                  {viewingTemplate.status}
                </span>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <span className="text-[10px] uppercase font-bold text-slate-400 block mb-2">Message Content</span>
              <div className="rounded-xl bg-[#efeae2] p-4 border border-slate-200 flex justify-center">
                <div className="w-full max-w-[280px] rounded-lg bg-white shadow-xs overflow-hidden border border-slate-150 p-3 text-[11px] leading-normal text-slate-800">
                  {viewingTemplate.header_type !== "NONE" && (
                    <div className="border-b border-slate-100 pb-2 mb-2">
                      {viewingTemplate.header_type === "TEXT" ? (
                        <p className="font-bold">{viewingTemplate.header_content}</p>
                      ) : viewingTemplate.header_type === "IMAGE" && viewingTemplate.header_content?.startsWith('http') ? (
                        <img src={viewingTemplate.header_content} alt="Template Header" className="w-full max-h-[150px] object-cover rounded" />
                      ) : (
                        <p className="font-bold text-slate-500">[{viewingTemplate.header_type} Header]</p>
                      )}
                    </div>
                  )}
                  <p className="whitespace-pre-wrap">{viewingTemplate.body}</p>
                  {viewingTemplate.footer && (
                    <p className="text-[9px] text-slate-400 mt-1 border-t border-slate-50 pt-1">{viewingTemplate.footer}</p>
                  )}
                  {(() => {
                    let btnList: WhatsAppTemplateButton[] = [];
                    try {
                      btnList = typeof viewingTemplate.buttons === 'string'
                        ? (JSON.parse(viewingTemplate.buttons) as WhatsAppTemplateButton[])
                        : (viewingTemplate.buttons || []);
                    } catch(e) {}
                    if (btnList.length > 0) {
                      return (
                        <div className="mt-2 pt-2 border-t border-slate-100 flex flex-col gap-1.5">
                          {btnList.map((btn, i) => (
                            <div key={i} className="bg-slate-50 border border-slate-150 rounded px-2 py-1.5 text-center text-[10px] font-bold text-sky-600 flex items-center justify-center gap-1">
                              {btn.type === "URL" && <ExternalLink className="h-3 w-3" />}
                              {(btn.type === "PHONE_NUMBER" || btn.type === "VOICE_CALL") && <Phone className="h-3 w-3" />}
                              {btn.type === "QUICK_REPLY" && <Undo2 className="h-3 w-3" />}
                              {btn.text}
                            </div>
                          ))}
                        </div>
                      );
                    }
                    return null;
                  })()}
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t border-slate-150 pt-3 mt-2">
              <button
                type="button"
                onClick={() => setViewingTemplate(null)}
                className="rounded-md bg-slate-800 text-white px-5 py-1.5 text-xs font-bold hover:bg-slate-900 cursor-pointer"
              >
                Close View
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* DELETE CONFIRMATION DIALOG */}
      {/* ========================================================================= */}
      {deletingId && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-2xl border border-slate-200 flex flex-col gap-4 animate-in fade-in zoom-in duration-200">
            <div className="flex items-start gap-3">
              <AlertCircle className="h-6 w-6 text-rose-500 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-sm font-bold text-slate-800">Delete WhatsApp Template?</h4>
                <p className="text-xs text-slate-500 mt-1">
                  Are you sure you want to delete this WhatsApp template? This action cannot be undone.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setDeletingId(null)}
                className="rounded-md border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={handleDeleteConfirm}
                className="rounded-md bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 text-xs font-bold cursor-pointer transition-all shadow-sm"
              >
                {deleteMutation.isPending ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
