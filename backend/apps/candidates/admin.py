"""
Candidate Admin
===============
Rich admin interface for the Candidate model with:
  - Colour-coded status and source badges
  - Clickable document / LinkedIn data links
  - Bulk status actions (shortlist / reject / hire)
  - CSV export action
"""

from django.contrib import admin
from django.utils.html import format_html

from apps.candidates.choices import CandidateSource, CandidateStatus
from apps.candidates.models import Candidate


@admin.register(Candidate)
class CandidateAdmin(admin.ModelAdmin):

    # ----- list view -------------------------------------------------------
    list_display = [
        "id",
        "full_name",
        "primary_email",
        "current_title",
        "current_company",
        "status_badge",
        "source_badge",
        "user",
        "years_of_experience",
        "created_at",
    ]
    list_filter  = ["status", "source", "user", "created_at", "is_active"]
    search_fields = [
        "full_name",
        "primary_email",
        "secondary_emails",
        "phone",
        "current_company",
        "current_title",
        "linkedin_url",
        "skills",
        "tags",
    ]
    list_per_page = 50
    ordering      = ["-created_at"]

    # ----- detail view -----------------------------------------------------
    readonly_fields = [
        "id",
        "created_at",
        "updated_at",
        "linkedin_raw_data_link",
        "resume_link",
        "offer_letter_link",
    ]
    fieldsets = (
        ("Basic Information", {
            "fields": ("full_name", "primary_email", "secondary_emails", "phone"),
        }),
        ("Professional Details", {
            "fields": (
                "current_title", "current_company",
                "current_location", "preferred_location",
                "current_designation", "designation_applied_for", "industry_designation",
                "years_of_experience",
            ),
        }),
        ("Compensation & Notice", {
            "fields": ("current_ctc", "expected_ctc", "notice_period", "expected_joining"),
        }),
        ("Online Profiles", {
            "fields": ("linkedin_url", "github_url", "portfolio_url"),
        }),
        ("Skills & Tags", {
            "fields": ("skills", "tags"),
        }),
        ("Status & Ownership", {
            "fields": ("status", "source", "user"),
        }),
        ("Documents", {
            "fields": ("resume", "resume_link", "offer_letter", "offer_letter_link"),
        }),
        ("LinkedIn Data", {
            "fields": ("linkedin_raw_data", "linkedin_raw_data_link"),
        }),
        ("System Fields", {
            "fields": ("id", "is_active", "created_at", "updated_at"),
            "classes": ("collapse",),
        }),
    )

    # ----- bulk actions ----------------------------------------------------
    actions = [
        "mark_as_shortlisted",
        "mark_as_rejected",
        "mark_as_hired",
        "export_as_csv",
    ]

    # ----- display helpers -------------------------------------------------

    @admin.display(description="Status")
    def status_badge(self, obj):
        color_map = {
            CandidateStatus.NEW:          "#6c757d",
            CandidateStatus.CONTACTED:    "#0dcaf0",
            CandidateStatus.RESPONDED:    "#198754",
            CandidateStatus.SCREENING:    "#ffc107",
            CandidateStatus.SUBMITTED:    "#fd7e14",
            CandidateStatus.CODING_TEST: "#17a2b8",
            CandidateStatus.INTERVIEW_L1: "#0d6efd",
            CandidateStatus.INTERVIEW_L2: "#6610f2",
            CandidateStatus.SHORTLISTED:  "#198754",
            CandidateStatus.OFFER:        "#d63384",
            CandidateStatus.HIRED:        "#20c997",
            CandidateStatus.REJECTED:     "#dc3545",
            CandidateStatus.OTHERS:       "#fd7e14",
            CandidateStatus.ARCHIVED:     "#6c757d",
        }
        color = color_map.get(obj.status, "#6c757d")
        return format_html(
            '<span style="background:{};color:white;padding:3px 10px;'
            'border-radius:3px;font-size:11px;font-weight:bold;">{}</span>',
            color, obj.get_status_display(),
        )

    @admin.display(description="Source")
    def source_badge(self, obj):
        color_map = {
            CandidateSource.LINKEDIN:   "#0077B5",
            CandidateSource.EMAIL:      "#EA4335",
            CandidateSource.REFERRAL:   "#34A853",
            CandidateSource.WEBSITE:    "#4285F4",
            CandidateSource.MANUAL:     "#6c757d",
            CandidateSource.JOB_PORTAL: "#FF6B35",
            CandidateSource.OTHER:      "#adb5bd",
        }
        color = color_map.get(obj.source, "#6c757d")
        return format_html(
            '<span style="background:{};color:white;padding:3px 10px;'
            'border-radius:3px;font-size:11px;">{}</span>',
            color, obj.get_source_display(),
        )

    @admin.display(description="LinkedIn Data")
    def linkedin_raw_data_link(self, obj):
        if obj.linkedin_raw_data_id:
            url = f"/admin/email_sync/linkedinrawdata/{obj.linkedin_raw_data_id}/change/"
            return format_html('<a href="{}" target="_blank">View LinkedIn Data →</a>', url)
        return "—"

    @admin.display(description="Resume")
    def resume_link(self, obj):
        if obj.resume:
            return format_html('<a href="{}" target="_blank">Download Resume</a>', obj.resume.url)
        return "—"

    @admin.display(description="Offer Letter")
    def offer_letter_link(self, obj):
        if obj.offer_letter:
            return format_html(
                '<a href="{}" target="_blank">Download Offer Letter</a>', obj.offer_letter.url
            )
        return "—"

    # ----- actions ---------------------------------------------------------

    @admin.action(description="Mark selected as Shortlisted")
    def mark_as_shortlisted(self, request, queryset):
        count = queryset.update(status=CandidateStatus.SHORTLISTED)
        self.message_user(request, f"{count} candidate(s) marked as Shortlisted.")

    @admin.action(description="Mark selected as Rejected")
    def mark_as_rejected(self, request, queryset):
        count = queryset.update(status=CandidateStatus.REJECTED)
        self.message_user(request, f"{count} candidate(s) marked as Rejected.")

    @admin.action(description="Mark selected as Hired")
    def mark_as_hired(self, request, queryset):
        count = queryset.update(status=CandidateStatus.HIRED)
        self.message_user(request, f"{count} candidate(s) marked as Hired.")

    @admin.action(description="Export selected as CSV")
    def export_as_csv(self, request, queryset):
        from apps.candidates.services.candidate_service import export_candidates_csv
        return export_candidates_csv(queryset)
