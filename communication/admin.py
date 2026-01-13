from django.contrib import admin
from .models import EmailLog
from django.utils.html import format_html

@admin.register(EmailLog)
class EmailLogAdmin(admin.ModelAdmin):
    list_display = ['id', 'subject', 'sender', 'recipient', 'lead_link', 'direction', 'email_status', 'case_status', 'sent_at']
    list_filter = ['direction', 'email_status', 'case_status', 'sent_at']
    search_fields = ['subject', 'sender', 'recipient', 'lead__company_name']
    readonly_fields = ['message_id', 'sent_at', 'created_at', 'updated_at', 'lead_link', 'body_text', 'ip_country', 'ip_region', 'ip_city', 'ip_postal_code', 'ip_latitude', 'ip_longitude', 'ip_timezone']
    fields = ['subject', 'sender', 'recipient', 'cc', 'bcc', 'lead_link', 'body_text', 'email_status', 'case_status', 'remark', 'ip_country', 'ip_region', 'ip_city', 'ip_postal_code', 'ip_latitude', 'ip_longitude', 'ip_timezone', 'sent_at', 'message_id']

    def lead_link(self, obj):
        if obj.lead:
            url = f"/admin/leads/lead/{obj.lead.id}/change/"
            return format_html('<a href="{}">{}</a>', url, obj.lead.company_name)
        return "-"
    lead_link.short_description = "Lead"

    def save_model(self, request, obj, form, change):
        # Ensure model-level save handles lead creation when case_status set to RELEVANT
        super().save_model(request, obj, form, change)


# @admin.register(EmailActionLog)
# class EmailActionLogAdmin(admin.ModelAdmin):
#     # Use the **actual field names** from the model
#     list_display = ['get_email_subject', 'get_action', 'user', 'created_at']
#     list_filter = ['user']
#     search_fields = ['email__subject', 'user__username']
#     readonly_fields = ['created_at', 'updated_at']

#     # Custom methods to safely display fields
#     def get_email_subject(self, obj):
#         return obj.email.subject if obj.email else "-"
#     get_email_subject.short_description = "Email Subject"

#     def get_action(self, obj):
#         return obj.action if hasattr(obj, 'action') else "-"
#     get_action.short_description = "Action Taken"
