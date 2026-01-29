from django.contrib import admin
from django.utils.html import format_html
from django.db.models import Q
from .models import Candidate
from .choices import CandidateSource, CandidateStatus

@admin.register(Candidate)
class CandidateAdmin(admin.ModelAdmin):
    list_display = [
        "id",
        "full_name",
        "primary_email",
        "current_title",
        'full_name',
        'primary_email',
        'current_title',
        'current_company',
        'status_badge',
        'source_badge',
        'user',
        'years_of_experience',
        'created_at',
    ]
    
    list_filter = [
        'status',
        'source',
        'user',
        'created_at',
        'is_active',
    ]
    
    search_fields = [
        'full_name',
        'primary_email',
        'secondary_emails',
        'phone',
        'current_company',
        'current_title',
        'linkedin_url',
        'skills',
        'tags',
    ]
    
    readonly_fields = [
        'id',
        'created_at',
        'updated_at',
        'linkedin_raw_data_link',
        'resume_link',
        'offer_letter_link',
    ]
    
    fieldsets = (
        ('Basic Information', {
            'fields': (
                'full_name',
                'primary_email',
                'secondary_emails',
                'phone',
            )
        }),
        ('Professional Details', {
            'fields': (
                'current_title',
                'current_company',
                'current_location',
                'preferred_location',
                'years_of_experience',
            )
        }),
        ('Compensation & Notice', {
            'fields': (
                'current_ctc',
                'expected_ctc',
                'notice_period',
            )
        }),
        ('Online Profiles', {
            'fields': (
                'linkedin_url',
                'github_url',
                'portfolio_url',
            )
        }),
        ('Skills & Tags', {
            'fields': (
                'skills',
                'tags',
            )
        }),
        ('Status & Ownership', {
            'fields': (
                'status',
                'source',
                'user',
            )
        }),
        ('Documents', {
            'fields': (
                'resume',
                'resume_link',
                'offer_letter',
                'offer_letter_link',
            )
        }),
        ('Data Source', {
            'fields': (
                'linkedin_raw_data',
                'linkedin_raw_data_link',
            )
        }),
        ('Notes', {
            'fields': ('notes',),
            'classes': ('collapse',),  
        }),
        ('System Fields', {
            'fields': (
                'id',
                'is_active',
                'created_at',
                'updated_at',
            ),
            'classes': ('collapse',),
        }),
    )
    
    actions = [
        'mark_as_shortlisted',
        'mark_as_rejected',
        'mark_as_hired',
        'export_as_csv',
    ]
    
    list_per_page = 50
    ordering = ['-created_at']
    
    @admin.display(description='Status')
    def status_badge(self, obj):
        color_map = {
            CandidateStatus.NEW: '#6c757d',        # Gray
            CandidateStatus.CONTACTED: '#0dcaf0',  # Cyan
            CandidateStatus.RESPONDED: '#198754',  # Green
            CandidateStatus.SCREENING: '#ffc107',  # Yellow
            CandidateStatus.SUBMITTED: '#fd7e14',  # Orange
            CandidateStatus.INTERVIEWING: '#0d6efd', # Blue
            CandidateStatus.SHORTLISTED: '#198754',  # Green
            CandidateStatus.OFFER: '#d63384',      # Pink
            CandidateStatus.HIRED: '#20c997',        # Teal
            CandidateStatus.REJECTED: '#dc3545',     # Red
            CandidateStatus.ARCHIVED: '#6c757d',    # Gray
        }
        color = color_map.get(obj.status, '#6c757d')
        return format_html(
            '<span style="background-color: {}; color: white; padding: 3px 10px; '
            'border-radius: 3px; font-size: 11px; font-weight: bold;">{}</span>',
            color, obj.get_status_display()
        )
    
    @admin.display(description='Source')
    def source_badge(self, obj):
        color_map = {
            CandidateSource.LINKEDIN: '#0077B5',
            CandidateSource.EMAIL: '#EA4335',
            CandidateSource.REFERRAL: '#34A853',
            CandidateSource.WEBSITE: '#4285F4',
            CandidateSource.MANUAL: '#6c757d',
        }
        color = color_map.get(obj.source, '#6c757d')
        return format_html(
            '<span style="background-color: {}; color: white; padding: 3px 10px; '
            'border-radius: 3px; font-size: 11px;">{}</span>',
            color, obj.get_source_display()
        )
    
    @admin.display(description='LinkedIn Data')
    def linkedin_raw_data_link(self, obj):
        if obj.linkedin_raw_data:
            url = f"/admin/communication/linkedinrawdata/{obj.linkedin_raw_data.id}/change/"
            return format_html('<a href="{}" target="_blank">View LinkedIn Data →</a>', url)
        return "—"
    
    @admin.display(description='Resume File')
    def resume_link(self, obj):
        if obj.resume:
            return format_html('<a href="{}" target="_blank">Download Resume</a>', obj.resume.url)
        return "—"
    
    @admin.display(description='Offer Letter File')
    def offer_letter_link(self, obj):
        if obj.offer_letter:
            return format_html('<a href="{}" target="_blank">Download Offer Letter</a>', obj.offer_letter.url)
        return "—"
    
    @admin.action(description='Mark as Shortlisted')
    def mark_as_shortlisted(self, request, queryset):
        updated = queryset.update(status=CandidateStatus.SHORTLISTED)
        self.message_user(request, f"{updated} candidate(s) marked as Shortlisted.")
    
    @admin.action(description='Mark as Rejected')
    def mark_as_rejected(self, request, queryset):
        updated = queryset.update(status=CandidateStatus.REJECTED)
        self.message_user(request, f"{updated} candidate(s) marked as Rejected.")
    
    @admin.action(description='Mark as Hired')
    def mark_as_hired(self, request, queryset):
        updated = queryset.update(status=CandidateStatus.HIRED)
        self.message_user(request, f"{updated} candidate(s) marked as Hired.")
    
    @admin.action(description='Export as CSV')
    def export_as_csv(self, request, queryset):
        import csv
        from django.http import HttpResponse
        
        response = HttpResponse(content_type='text/csv')
        response['Content-Disposition'] = 'attachment; filename="candidates.csv"'
        
        writer = csv.writer(response)
        writer.writerow([
            'Full Name', 'Email', 'Phone', 'Title', 'Company', 
            'Status', 'Source', 'Experience (Years)', 'Current CTC', 'Expected CTC'
        ])
        
        for candidate in queryset:
            writer.writerow([
                candidate.full_name,
                candidate.primary_email,
                candidate.phone or '',
                candidate.current_title or '',
                candidate.current_company or '',
                candidate.get_status_display(),
                candidate.get_source_display(),
                candidate.years_of_experience or '',
                candidate.current_ctc or '',
                candidate.expected_ctc or '',
            ])
        
        return response
