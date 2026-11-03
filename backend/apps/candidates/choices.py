from django.db import models


def _pair(member: models.TextChoices) -> tuple[str, str]:
    """Reuse another TextChoices member’s value and label (single source of truth)."""
    return (member.value, member.label)


class RecruitmentPipelineStage(models.TextChoices):
    """
    Stages shared by Candidate.status and CandidateJobCorelation.stage.
    Keeps DB strings aligned for person-level vs job-scoped pipeline semantics.
    """

    SHORTLISTED = "shortlisted", "Shortlisted"
    INTERVIEW_L1 = "interview_l1", "Interview L1"
    INTERVIEW_L2 = "interview_l2", "Interview L2"
    OFFER = "offer", "Offer"
    HIRED = "hired", "Hired"
    REJECTED = "rejected", "Rejected"


class CandidateStatus(models.TextChoices):
    NEW = "new", "New"
    CONTACTED = "contacted", "Contacted"
    RESPONDED = "responded", "Responded"
    SCREENING = "screening", "Screening"
    SUBMITTED = "submitted", "Submitted to Client"
    SHORTLISTED = _pair(RecruitmentPipelineStage.SHORTLISTED)
    CODING_TEST = "coding_test", "Coding Test"
    INTERVIEW_L1 = _pair(RecruitmentPipelineStage.INTERVIEW_L1)
    INTERVIEW_L2 = _pair(RecruitmentPipelineStage.INTERVIEW_L2)
    OFFER = _pair(RecruitmentPipelineStage.OFFER)
    HIRED = _pair(RecruitmentPipelineStage.HIRED)
    REJECTED = _pair(RecruitmentPipelineStage.REJECTED)
    OTHERS = "others", "Others"
    ON_HOLD = "on_hold", "On Hold"
    ARCHIVED = "archived", "Archived"


class BulkImportState(models.TextChoices):
    """Lifecycle for candidates created via bulk resume import (not pipeline status)."""

    NA = "na", "N/A"
    DRAFT = "draft", "Draft"
    COMPLETED = "completed", "Completed"


class CandidateSource(models.TextChoices):
    MANUAL = "manual", "Manual Entry"
    LINKEDIN = "linkedin", "LinkedIn"
    EMAIL = "email", "Email"
    REFERRAL = "referral", "Referral"
    JOB_PORTAL = "job_portal", "Job Portal"
    WEBSITE = "website", "Company Website"
    OTHER = "other", "Other"


class CandidateJobStage(models.TextChoices):
    """
    Per-job application / pipeline stage for a candidate on a specific requisition.
    Uses the same strings as CandidateStatus for shared stages via RecruitmentPipelineStage.
    """

    MATCHED = "matched", "Matched"
    SHORTLISTED = _pair(RecruitmentPipelineStage.SHORTLISTED)
    INTERVIEW_L1 = _pair(RecruitmentPipelineStage.INTERVIEW_L1)
    INTERVIEW_L2 = _pair(RecruitmentPipelineStage.INTERVIEW_L2)
    OFFER = _pair(RecruitmentPipelineStage.OFFER)
    HIRED = _pair(RecruitmentPipelineStage.HIRED)
    REJECTED = _pair(RecruitmentPipelineStage.REJECTED)
    WITHDRAWN = "withdrawn", "Withdrawn"
    ON_HOLD = "on_hold", "On Hold"


class CandidateJobLinkSource(models.TextChoices):
    """How the candidate–job link was created (attribution), not the person-level CandidateSource."""

    MANUAL = CandidateSource.MANUAL.value, "Manual"
    BEST_MATCH = "best_match", "Best Match"
    REFERRAL = _pair(CandidateSource.REFERRAL)
    IMPORT = "import", "Import"
    OTHER = _pair(CandidateSource.OTHER)
