import json
from datetime import timedelta

from django.contrib import admin
from django.contrib import messages
from django.utils import timezone
from django.utils.html import format_html, format_html_join

from apps.email_sync.models import EmailLog, EmailSyncState, LinkedInRawData
from apps.email_sync.models import TeamsChannelConfig
from apps.email_sync.services import LeadGenerationService
from apps.email_sync.webhooks.teams_notification import TeamsNotificationService
from apps.leads.models import Lead
from core.enums import EmailStatusChoice


@admin.register(EmailSyncState)
class EmailSyncStateAdmin(admin.ModelAdmin):
    list_display = [
        "id",
        "provider",
        "mailbox",
        "folder",
        "user",
        "last_synced_at",
        "last_sync_status",
        "next_page_pending_display",
    ]
    list_filter = ["provider", "folder", "last_sync_status"]
    search_fields = ["mailbox", "folder"]
    readonly_fields = ["delta_link", "next_link", "last_synced_at", "last_message_received_at", "created_at", "updated_at"]

    def next_page_pending_display(self, obj):
        return bool(obj.next_link)

    next_page_pending_display.boolean = True
    next_page_pending_display.short_description = "More pages pending"


@admin.register(EmailLog)
class EmailLogAdmin(admin.ModelAdmin):
    list_display = ['id', 'subject', 'sender', 'recipient', 'lead_link', 'direction', 'email_status', 'sent_at']
    list_filter = ['direction', 'email_status', 'sent_at']
    search_fields = ['subject', 'sender', 'recipient', 'lead__company_name', 'lead__email']
    
    readonly_fields = [
        'message_id', 'sent_at', 'created_at', 'updated_at', 
        'lead_link_display', 
        'body_text', 'ip_country', 'ip_region', 'ip_city', 
        'ip_postal_code', 'ip_latitude', 'ip_longitude', 'ip_timezone'
    ]
    
    fields = [
        'subject', 'sender', 'recipient', 'cc', 'bcc', 
        'lead_link_display', 
        'body_text', 'email_status', 'remark', 
        'ip_country', 'ip_region', 'ip_city', 
        'ip_postal_code', 'ip_latitude', 'ip_longitude', 'ip_timezone', 
        'sent_at', 'message_id'
    ]

    def lead_link(self, obj):
        """For List Display: Simple clickable link with NEW badge"""
        if obj.lead:
            url = f"/admin/leads/lead/{obj.lead.id}/change/"
            display_text = obj.lead.company_name or "Unknown Company"
            
            # Check if Lead is "Fresh" (created < 24h ago)
            is_new = obj.lead.created_at >= timezone.now() - timedelta(hours=24)
            badge = '<span style="color:green; font-weight:bold; font-size:10px; margin-left:5px;">(NEW)</span>' if is_new else ""
            
            return format_html('<a href="{}">{}{}</a>', url, display_text, format_html(badge))
        return "-"
    lead_link.short_description = "Client"

    def lead_link_display(self, obj):
        """For Detail View: Prominent link opening in new tab"""
        if obj.lead:
            url = f"/admin/leads/lead/{obj.lead.id}/change/"
            return format_html(
                '<strong><a href="{}" target="_blank" style="color: #2c974b;">🔗 {} (Click to View Client)</a></strong>', 
                url, obj.lead.company_name or obj.lead.first_name
            )
        return "No Client Linked"
    lead_link_display.short_description = "Linked Client"

    def save_model(self, request, obj, form, change):
        """
        Auto-create Lead when status changes to 'Action Required'.
        """
        TRIGGER_STATUS = EmailStatusChoice.ACTION 
        
        # Only run logic if Status is ACTION and NO Lead is currently linked
        if obj.email_status == TRIGGER_STATUS and not obj.lead:
            try:
                lead, created = LeadGenerationService.create_lead_from_log(obj, request.user)
                
                if created:
                    messages.success(request, f"🚀 Success: Auto-created Client for {lead.company_name or lead.email}")
                else:
                    messages.info(request, f"ℹ️ Info: Email linked to existing Client: {lead.company_name or lead.email}")
            
            except Exception as e:
                messages.warning(request, f"⚠️ Warning: Status saved, but Client creation failed: {str(e)}")

        super().save_model(request, obj, form, change)


@admin.register(LinkedInRawData)
class LinkedInRawDataAdmin(admin.ModelAdmin):
    list_display = ['id', 'email_source_link', 'formatted_data_preview', 'is_processed', 'created_at']
    list_filter = ['is_processed', 'created_at']
    search_fields = ['source_email_log__subject', 'source_email_log__sender']
    actions = ['convert_to_leads']

    def email_source_link(self, obj):
        if obj.source_email_log:
            url = f"/admin/email_sync/emaillog/{obj.source_email_log.id}/change/"
            return format_html('<a href="{}">📧 {}</a>', url, obj.source_email_log.subject[:30])
        return "-"
    email_source_link.short_description = "Source Email"

    def formatted_data_preview(self, obj):
        """Displays the first few key-value pairs as a mini-table."""
        if not obj.data:
            return "-"

        rows = []
        for count, (key, value) in enumerate(obj.data.items()):
            if count >= 3:
                break
            rows.append((key, str(value)[:30]))

        return format_html(
            '<table style="border-collapse: collapse; width: 100%; font-size: 11px;">{}</table>',
            format_html_join(
                "",
                '<tr><td style="border: 1px solid #eee; padding: 2px; font-weight: bold; color: #666;">{}</td>'
                '<td style="border: 1px solid #eee; padding: 2px;">{}</td></tr>',
                rows,
            ),
        )
    formatted_data_preview.short_description = "Data Preview (First 3 Fields)"

    # Pretty JSON Viewer for the Detail Page
    readonly_fields = ['formatted_data', 'source_email_log', 'processed_at', 'created_at', 'updated_at']
    exclude = ['data'] # Hide the raw text field

    def formatted_data(self, obj):
        """Pretty Print JSON"""
        return format_html("<pre>{}</pre>", json.dumps(obj.data, indent=2))
    formatted_data.short_description = "Raw Data (JSON)"

    # --- ACTION: Convert to Lead ---
    @admin.action(description="⚡ Convert Selected to Clients")
    def convert_to_leads(self, request, queryset):
        success_count = 0
        skipped_count = 0

        for raw_record in queryset:
            if raw_record.is_processed:
                skipped_count += 1
                continue
            
            data = raw_record.data or {}
            
            # Map JSON fields to Lead Model
            first_name = data.get('first_name', '') or data.get('name', '').split(' ')[0]
            last_name = data.get('last_name', '') or (data.get('name', '').split(' ')[1] if ' ' in data.get('name', '') else '')
            email = data.get('email', '') or data.get('email_address', '')
            company = data.get('company', '') or data.get('company_name', '') or data.get('current_company', '')
            title = data.get('title', '') or data.get('designation', '')
            phone = data.get('phone', '') or data.get('mobile', '')
            
            if not email and not phone:
                 self.message_user(request, f"Skipped ID {raw_record.id}: No Email or Phone found.", level=messages.WARNING)
                 continue

            # Check Duplicate
            if Lead.objects.filter(email=email).exists():
                 self.message_user(request, f"Skipped ID {raw_record.id}: Client {email} already exists.", level=messages.INFO)
                 raw_record.is_processed = True 
                 raw_record.save()
                 continue

            # Create Lead
            Lead.objects.create(
                owner=request.user,   # Lead model uses `owner`, not `user`
                first_name=first_name,
                last_name=last_name,
                email=email,
                phone=phone,
                company_name=company,
                role=title,
                lead_source="LinkedIn Import",
                status="new"
            )
            
        
            raw_record.is_processed = True
            raw_record.processed_at = timezone.now()
            raw_record.save()
            success_count += 1

        if success_count > 0:
            self.message_user(request, f" Successfully created {success_count} Clients.", level=messages.SUCCESS)
        if skipped_count > 0:
            self.message_user(request, f" {skipped_count} items skipped (already processed).", level=messages.INFO)




@admin.register(TeamsChannelConfig)
class TeamsChannelConfigAdmin(admin.ModelAdmin):
    list_display = ['name', 'chat_id', 'is_active', 'notify_on_new_lead', 'test_connection_btn']
    list_editable = ['is_active', 'notify_on_new_lead']
    
    def test_connection_btn(self, obj):
        return format_html(
            '<a class="button" href="test-connection/{}/">Test Send</a>', 
            obj.id
        )
    test_connection_btn.short_description = "Test"

    # Custom Action to Test Connection
    def get_urls(self):
        from django.urls import path
        urls = super().get_urls()
        custom_urls = [
            path('test-connection/<int:pk>/', self.admin_site.admin_view(self.test_connection_view))
        ]
        return custom_urls + urls

    def test_connection_view(self, request, pk):
        from django.shortcuts import redirect
        from django.contrib import messages
        
        config = self.get_object(request, pk)
        if not config:
            return redirect('admin:email_sync_teamschannelconfig_changelist')

        success = TeamsNotificationService._send_to_chat(
            config.chat_id, 
            "🔔 Test Notification", 
            f"This is a test message for channel: <b>{config.name}</b>"
        )
        
        if success:
            messages.success(request, f"✅ Message sent to {config.name}!")
        else:
            messages.error(request, f"❌ Failed to send. Check logs/ID.")
            
        return redirect('admin:email_sync_teamschannelconfig_changelist')

    def has_delete_permission(self, request, obj=None):
        return False

    def get_actions(self, request):
        actions = super().get_actions(request)
        actions.pop("delete_selected", None)
        return actions
