"""
CandidateJobCorelation
======================
Canonical join between a Candidate and a JobDescription (ATS requisition).

Use this for per-job pipeline, shortlists, hire/reject tracking, and reporting.
Global candidate status remains on `Candidate`; this model is job-scoped.
"""

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import BaseModel
from apps.candidates.choices import CandidateJobLinkSource, CandidateJobStage


class CandidateJobCorelation(BaseModel):
    """
    One active row per (candidate, job_description) pair; soft-deleted rows
    may be superseded by a new link after restore semantics.
    """

    candidate = models.ForeignKey(
        "candidates.Candidate",
        on_delete=models.CASCADE,
        related_name="job_description_links",
        db_index=True,
        help_text="The candidate in this application / pipeline row.",
    )
    job_description = models.ForeignKey(
        "jobs.JobDescription",
        on_delete=models.CASCADE,
        related_name="candidate_links",
        db_index=True,
        help_text="The job posting (requisition) this row belongs to.",
    )
    lead = models.ForeignKey(
        "leads.Lead",
        on_delete=models.CASCADE,
        related_name="candidate_job_links",
        db_index=True,
        help_text="Denormalized client (lead); must match job_description.lead.",
    )
    stage = models.CharField(
        max_length=32,
        choices=CandidateJobStage.choices,
        default=CandidateJobStage.MATCHED,
        db_index=True,
        help_text="Pipeline stage for this candidate on this job.",
    )
    source = models.CharField(
        max_length=32,
        choices=CandidateJobLinkSource.choices,
        default=CandidateJobLinkSource.MANUAL,
        db_index=True,
        help_text="How this link was created (manual, best_match, import, etc.).",
    )
    ats_score = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Normalized ATS match score (0-100) for this candidate on this job.",
    )
    ats_feedback = models.JSONField(
        default=dict,
        blank=True,
        help_text="Breakdown of ATS score calculation for this candidate on this job.",
    )
    candidate_coordinator = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="coordinated_candidates",
        db_index=True,
        help_text="Internal recruiter coordinating this candidate on this job.",
    )

    class Meta:
        db_table = "candidate_job_corelation"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["candidate", "job_description"],
                condition=Q(is_active=True),
                name="uniq_candidate_job_description_active",
            ),
        ]
        indexes = [
            models.Index(
                fields=["job_description", "stage"],
                name="cjd_job_stage_idx",
            ),
            models.Index(
                fields=["candidate", "stage"],
                name="cjd_cand_stage_idx",
            ),
            models.Index(
                fields=["candidate", "source"],
                name="cjd_cand_source_idx",
            ),
            models.Index(
                fields=["lead", "stage"],
                name="cjd_lead_stage_idx",
            ),
            models.Index(
                fields=["candidate_coordinator", "job_description"],
                name="cjd_coord_job_idx",
            ),
            models.Index(
                fields=["candidate_coordinator", "stage"],
                name="cjd_coord_stage_idx",
            ),
        ]
        verbose_name = "Candidate job link"
        verbose_name_plural = "Candidate job links"

    def __str__(self) -> str:
        return f"{self.candidate_id} ↔ job {self.job_description_id} ({self.stage})"
