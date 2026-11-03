"""
Candidate Views
===============
Uses a ModelViewSet with:
  - Per-action serializer selection
  - Service-layer delegation for writes
  - Bulk status-update actions
  - CSV export endpoint
"""

import logging
import shutil
import tempfile
import zipfile

from django.db import transaction
from django.http import FileResponse
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import OrderingFilter
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError as DRFValidationError
from drf_spectacular.utils import extend_schema, extend_schema_view
from core.parsing.exceptions import UnsupportedDocumentError

from apps.candidates import selectors
from apps.candidates.services import candidate_service, resume_service
from apps.candidates.best_job_match_union import combined_best_match_queryset
from apps.jobs import selectors as job_selectors
from apps.candidates.api_descriptions import (
    CandidateAPIView_GET,
    CandidateAPIView_RETRIEVE,
    CandidateAPIView_POST,
    CandidateAPIView_PUT,
    CandidateAPIView_PATCH,
    CandidateAPIView_DELETE,
    CandidateAPIView_PARSE_RESUME,
    CandidateAPIView_BULK_PARSE_RESUME,
    CandidateAPIView_RESUME_BULK_UPLOAD,
    CandidateAPIView_BEST_MATCH,
    CandidateAPIView_SCORE,
    CandidateAPIView_SCORE_JD,
)
from apps.candidates.choices import CandidateStatus
from apps.candidates.models import Candidate
from apps.candidates.serializers import (
    BulkResumeParseUploadSerializer,
    CandidateCreateUpdateSerializer,
    CandidateDetailSerializer,
    CandidateListSerializer,
    ResumeDownloadSerializer,
    ResumeBulkUploadSerializer,
    ResumeParseUploadSerializer,
    ATSScoreSerializer,
    ATSScoreJDSerializer,
)
from apps.email_sync import selectors as email_selectors
from apps.email_sync.serializers import (
    CandidateEmailLogSerializer,
    ConversationThreadSummarySerializer,
    SendCandidateEmailSerializer,
    ThreadMessageSerializer,
)
from apps.email_sync.config import EmailConfigurationError, EmailProviderFactory, email_not_configured_response
from core.enums import DirectionChoice
from core.download_filenames import resume_filename, resume_zip_member
from core.file_stream import build_inline_file_response
from core.pagination.cursor import clamp_limit
from core.mixins import PermissionBaseViewSet
from core.serializers import UserMiniSerializer
from core.storage_errors import StorageConfigurationError, is_storage_configuration_error

logger = logging.getLogger(__name__)

_RESUME_PARSE_GENERIC_ERROR = (
    "We could not parse this resume. Try another file or fill the form manually."
)


def _parse_resume_upload_for_api(resume_file, *, log_event: str, request) -> dict:
    try:
        return resume_service.parse_resume_upload(resume_file)
    except resume_service.ResumeParseError as exc:
        raise DRFValidationError({"resume": str(exc)}) from exc
    except Exception as exc:
        logger.exception(
            "%s request_id=%s",
            log_event,
            getattr(request, "request_id", "-"),
        )
        raise DRFValidationError({"resume": _RESUME_PARSE_GENERIC_ERROR}) from exc


@extend_schema_view(
    list=extend_schema(**CandidateAPIView_GET),
    retrieve=extend_schema(**CandidateAPIView_RETRIEVE),
    create=extend_schema(**CandidateAPIView_POST),
    update=extend_schema(**CandidateAPIView_PUT),
    partial_update=extend_schema(**CandidateAPIView_PATCH),
    destroy=extend_schema(**CandidateAPIView_DELETE),
)
class CandidateViewSet(PermissionBaseViewSet):
    """
    Full CRUD ViewSet for Candidate.

    Serializer selection per action:
      list           → CandidateListSerializer      (lightweight)
      retrieve       → CandidateDetailSerializer     (full read)
      create/update  → CandidateCreateUpdateSerializer (write)

    Extra actions:
      POST /candidates/{id}/update-status/   → single status update
      GET  /candidates/export/               → CSV download
    """

    permission_basename = "candidate"
    permission_action_overrides = {
        "parse_resume": "candidate.create",
        "bulk_parse_resumes": "candidate.bulk_upload",
        "download_resumes": "candidate.read",
        "score": "candidate.read",
        "score_jd": "candidate.read",
        "update_status": "candidate.update",
        "reassign_coordinator": "candidate.update",
        "email_threads": "candidate.read",
        "send_email": "email.send",
        "emails": "email.read",
        "resume_file": "candidate.read",
        "export": "candidate.export",
        "resume_bulk_upload": "candidate.bulk_upload",
    }

    filter_backends    = [OrderingFilter]
    ordering_fields    = [
        "created_at",
        "updated_at",
        "full_name",
        "status",
        "years_of_experience",
        "expected_ctc",
        "expected_joining",
        "current_ctc",
        "notice_period",
        "current_location",
    ]
    ordering           = ["-created_at"]

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if self.action == "list":
            context["skip_private_file_presign"] = True
        return context

    def get_queryset(self):
        company_id = self.request.headers.get("X-Company-Id") or None
        if self.action == "retrieve":
            return selectors.get_candidate_detail_queryset(
                user=self.request.user, company_id=company_id
            )
        if self.action in ("update", "partial_update", "destroy"):
            return selectors.get_candidate_write_queryset(
                user=self.request.user, company_id=company_id
            )
        qs = selectors.get_candidate_list_queryset(user=self.request.user, company_id=company_id)
        if self.action == "list":
            qs = qs.defer("short_summary", "resume_raw_text")
        return qs

    def filter_queryset(self, queryset):
        qs = super().filter_queryset(queryset)
        if self.action not in ("list", "export"):
            return qs

        qp = self.request.query_params
        best_match_job_raw = qp.get("best_match_job")
        if best_match_job_raw not in (None, ""):
            try:
                jid = int(str(best_match_job_raw).strip())
            except (TypeError, ValueError):
                return queryset.none()

            company_id = self.request.headers.get("X-Company-Id")
            job = (
                job_selectors.get_job_queryset_for_user(user=self.request.user, company_id=company_id)
                .filter(pk=jid)
                .first()
            )
            if not job:
                return queryset.none()

            merged_qp = qp.copy()
            qs = combined_best_match_queryset(
                qs,
                job,
                query_params_after_ordering=merged_qp,
            )
            qs = selectors.annotate_job_ats_for_queryset(qs, job_id=jid)
            ordering = qp.get("ordering")
            if ordering not in (None, ""):
                qs = selectors.apply_candidate_list_ordering(qs, str(ordering))
            return qs

        qp_list = qp.copy()
        qp_list.pop("designation_fuzzy", None)
        qs = selectors.apply_candidate_filters(qs, qp_list)
        ordering = qp.get("ordering")
        if ordering not in (None, "") and str(ordering).lstrip("-") == "current_location":
            qs = selectors.apply_candidate_list_ordering(qs, str(ordering))
        return qs

    def get_serializer_class(self):
        if self.action == "list":
            return CandidateListSerializer
        if self.action == "parse_resume":
            return ResumeParseUploadSerializer
        if self.action == "bulk_parse_resumes":
            return BulkResumeParseUploadSerializer
        if self.action == "download_resumes":
            return ResumeDownloadSerializer
        if self.action == "score":
            return ATSScoreSerializer
        if self.action == "score_jd":
            return ATSScoreJDSerializer
        if self.action in ("create", "update", "partial_update"):
            return CandidateCreateUpdateSerializer
        return CandidateDetailSerializer

    @staticmethod
    def _pop_job_link_write_fields(payload: dict):
        job_links = payload.pop("candidate_job_links", None)
        job_ids = payload.pop("job_description_ids", None)
        payload.pop("job_description_id", None)
        return job_links, job_ids

    def _sync_recruiter_job_links_after_write(
        self,
        *,
        candidate,
        job_links,
        job_ids,
        link_src,
    ):
        try:
            if job_links is not None:
                candidate_service.sync_recruiter_job_links(
                    user=self.request.user,
                    candidate=candidate,
                    job_links=job_links,
                    company_id=self.request.headers.get("X-Company-Id"),
                    link_source=link_src,
                )
            elif job_ids is not None:
                candidate_service.sync_recruiter_job_links(
                    user=self.request.user,
                    candidate=candidate,
                    job_description_ids=job_ids,
                    company_id=self.request.headers.get("X-Company-Id"),
                    link_source=link_src,
                )
        except ValueError as exc:
            field = "candidate_job_links" if job_links is not None else "job_description_ids"
            raise DRFValidationError({field: str(exc)}) from exc

    # ------------------------------------------------------------------
    # Write overrides — delegate to service layer
    # ------------------------------------------------------------------

    def perform_create(self, serializer):
        with transaction.atomic():
            payload = dict(serializer.validated_data)
            job_links, job_ids = self._pop_job_link_write_fields(payload)
            link_src = candidate_service.infer_job_link_source_for_write(
                bulk_import_state=payload.get("bulk_import_state"),
            )
            serializer.instance = candidate_service.create_candidate(
                validated_data=payload,
                owner=self.request.user,
            )
            self._sync_recruiter_job_links_after_write(
                candidate=serializer.instance,
                job_links=job_links,
                job_ids=job_ids,
                link_src=link_src,
            )

    def perform_update(self, serializer):
        with transaction.atomic():
            payload = dict(serializer.validated_data)
            job_links, job_ids = self._pop_job_link_write_fields(payload)
            inst = serializer.instance
            bulk_state = payload.get("bulk_import_state")
            if bulk_state is None:
                bulk_state = getattr(inst, "bulk_import_state", None)
            link_src = candidate_service.infer_job_link_source_for_write(bulk_import_state=bulk_state)
            serializer.instance = candidate_service.update_candidate(
                instance=inst,
                validated_data=payload,
                user=self.request.user,
                company_id=self.request.headers.get("X-Company-Id"),
            )
            self._sync_recruiter_job_links_after_write(
                candidate=serializer.instance,
                job_links=job_links,
                job_ids=job_ids,
                link_src=link_src,
            )

    # ------------------------------------------------------------------
    # Extra actions
    # ------------------------------------------------------------------

    @extend_schema(
        tags=["Candidates"],
        description="Update the status of a single candidate.",
        request={"application/json": {"type": "object", "properties": {"status": {"type": "string"}}}},
    )
    @action(detail=True, methods=["post"], url_path="update-status")
    def update_status(self, request, pk=None):
        candidate  = self.get_object()
        new_status = request.data.get("status")

        valid_statuses = [s.value for s in CandidateStatus]
        if new_status not in valid_statuses:
            return Response(
                {"success": False, "error": {"code": "VALIDATION_ERROR", "message": f"Invalid status. Choices: {valid_statuses}"}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        candidate_service.update_candidate_status(instance=candidate, new_status=new_status)
        return Response(
            {"success": True, "data": {"message": f"Status updated to '{new_status}'.", "id": candidate.id}},
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        tags=["Candidates"],
        description=(
            "Reassign the candidate coordinator for a specific job link without "
            "altering other job links or candidate fields."
        ),
        request={
            "application/json": {
                "type": "object",
                "properties": {
                    "job_description_id": {"type": "integer"},
                    "candidate_coordinator_id": {"type": ["integer", "null"]},
                },
                "required": ["job_description_id"],
            }
        },
    )
    @action(detail=True, methods=["post"], url_path="reassign-coordinator")
    def reassign_coordinator(self, request, pk=None):
        candidate = self.get_object()
        job_description_id = request.data.get("job_description_id")
        if job_description_id in (None, ""):
            return Response(
                {
                    "success": False,
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": "job_description_id is required.",
                    },
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            job_description_id = int(job_description_id)
        except (TypeError, ValueError):
            return Response(
                {
                    "success": False,
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": "job_description_id must be an integer.",
                    },
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        coordinator_raw = request.data.get("candidate_coordinator_id")
        candidate_coordinator_id = None
        if coordinator_raw not in (None, ""):
            try:
                candidate_coordinator_id = int(coordinator_raw)
            except (TypeError, ValueError):
                return Response(
                    {
                        "success": False,
                        "error": {
                            "code": "VALIDATION_ERROR",
                            "message": "candidate_coordinator_id must be an integer or null.",
                        },
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        try:
            link = candidate_service.reassign_candidate_job_coordinator(
                user=request.user,
                candidate=candidate,
                job_description_id=job_description_id,
                candidate_coordinator_id=candidate_coordinator_id,
                company_id=request.headers.get("X-Company-Id"),
                request=request,
            )
        except DRFValidationError as exc:
            detail = exc.detail
            message = detail[0] if isinstance(detail, list) else str(detail)
            return Response(
                {
                    "success": False,
                    "error": {"code": "VALIDATION_ERROR", "message": str(message)},
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        except ValueError as exc:
            message = str(exc)
            code = "NOT_FOUND" if "not linked" in message.lower() else "VALIDATION_ERROR"
            status_code = status.HTTP_404_NOT_FOUND if code == "NOT_FOUND" else status.HTTP_400_BAD_REQUEST
            return Response(
                {
                    "success": False,
                    "error": {"code": code, "message": message},
                },
                status=status_code,
            )

        coordinator = link.candidate_coordinator
        return Response(
            {
                "success": True,
                "data": {
                    "job_description_id": job_description_id,
                    "candidate_coordinator_id": link.candidate_coordinator_id,
                    "candidate_coordinator": (
                        UserMiniSerializer(coordinator).data if coordinator else None
                    ),
                },
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        tags=["Candidates"],
        description="List conversation threads for this candidate (DB only, cursor pagination).",
    )
    @action(detail=True, methods=["get"], url_path="email-threads")
    def email_threads(self, request, pk=None):
        candidate = self.get_object()
        limit = clamp_limit(request.query_params.get("limit"))
        cursor = request.query_params.get("cursor")
        unread_only = request.query_params.get("unread_only", "").lower() in ("1", "true", "yes")
        mailbox = (request.query_params.get("mailbox") or "").strip() or None
        items, next_cursor = email_selectors.list_candidate_email_threads(
            candidate=candidate,
            cursor=cursor,
            limit=limit,
            unread_only=unread_only,
            mailbox=mailbox,
        )
        serializer = ConversationThreadSummarySerializer(items, many=True)
        return Response(
            {
                "success": True,
                "data": serializer.data,
                "next_cursor": next_cursor,
                "count": len(serializer.data),
            }
        )

    @extend_schema(tags=["Candidates"], description="Send a new email to this candidate via Outlook Graph.")
    @action(detail=True, methods=["post"], url_path="send-email")
    def send_email(self, request, pk=None):
        candidate = self.get_object()
        ser = SendCandidateEmailSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            sender = EmailProviderFactory.get_sender(user=request.user)
            log = sender.send_new_to_candidate(
                candidate=candidate,
                subject=ser.validated_data["subject"],
                body_html=ser.validated_data.get("body_html", ""),
                body_text=ser.validated_data.get("body_text", ""),
                to_addresses=ser.validated_data.get("to") or [],
                cc_addresses=ser.validated_data.get("cc") or [],
                bcc_addresses=ser.validated_data.get("bcc") or [],
            )
        except EmailConfigurationError as exc:
            return email_not_configured_response(missing_settings=exc.missing_settings)
        except Exception as exc:
            return Response(
                {"success": False, "error": {"code": "SEND_FAILED", "message": str(exc)}},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response(
            {"success": True, "data": ThreadMessageSerializer(log).data},
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        tags=["Candidates"],
        description=(
            "List synced emails linked to this candidate (newest first). DB only. "
            "Query `direction`: omitted or `inbound` (default) = received; "
            "`outbound` = sent; `all` = both."
        ),
    )
    @action(detail=True, methods=["get"], url_path="emails")
    def emails(self, request, pk=None):
        candidate = self.get_object()
        raw_direction = (request.query_params.get("direction") or "").strip().lower()
        if not raw_direction:
            direction_filter = DirectionChoice.INBOUND
        elif raw_direction == "all":
            direction_filter = None
        elif raw_direction in DirectionChoice.values:
            direction_filter = raw_direction
        else:
            return Response(
                {
                    "success": False,
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": f"Invalid direction. Choices: inbound, outbound, all",
                    },
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        qs = email_selectors.get_email_logs_for_candidate(
            candidate=candidate,
            direction=direction_filter,
        )
        serializer = CandidateEmailLogSerializer(qs, many=True)
        return Response(
            {"success": True, "data": serializer.data, "count": len(serializer.data)},
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        tags=["Candidates"],
        summary="Stream resume file (inline preview)",
        description=(
            "Authenticated inline stream for resume preview pipelines. "
            "List/detail APIs return presigned URLs via build_private_file_url()."
        ),
        responses={200: {"content": {"application/octet-stream": {}}}},
    )
    @action(detail=True, methods=["get"], url_path="resume-file")
    def resume_file(self, request, pk=None):
        instance = self.get_object()
        label = instance.full_name or instance.primary_email or f"Candidate_{instance.pk}"
        return build_inline_file_response(
            instance.resume,
            default_basename="resume",
            download_basename=resume_filename(label, getattr(instance.resume, "name", "") or ""),
            empty_field_message="No resume file on this candidate.",
            missing_storage_message="Resume file no longer exists in storage.",
            log_context={
                "resource": "candidate",
                "resource_id": instance.pk,
                "user_id": getattr(request.user, "pk", None),
            },
        )

    @extend_schema(
        tags=["Candidates"],
        description="Export visible candidates as CSV (same filters as list).",
    )
    @action(detail=False, methods=["get"], url_path="export")
    def export(self, request):
        qs = self.filter_queryset(self.get_queryset())
        return candidate_service.export_candidates_csv(qs, user=self.request.user)

    @extend_schema(
        tags=["Candidates"],
        summary="Download selected resumes as ZIP",
        request=ResumeDownloadSerializer,
        responses={200: {"content": {"application/zip": {}}}},
    )
    @action(detail=False, methods=["post"], url_path="resumes/download")
    def download_resumes(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        candidate_ids = serializer.validated_data["candidate_ids"]

        candidates = list(
            selectors.apply_user_visibility(Candidate.objects.all(), request.user)
            .filter(pk__in=candidate_ids)
            .only("id", "full_name", "primary_email", "resume")
        )
        by_id = {candidate.pk: candidate for candidate in candidates}
        ordered = [by_id[cid] for cid in candidate_ids if cid in by_id]

        if len(ordered) != len(candidate_ids):
            return Response(
                {"candidate_ids": "One or more selected candidates are not available."},
                status=status.HTTP_403_FORBIDDEN,
            )

        zip_file = tempfile.SpooledTemporaryFile(max_size=25 * 1024 * 1024)
        used_names: set[str] = set()
        included = 0
        missing: list[str] = []

        with zipfile.ZipFile(zip_file, mode="w", compression=zipfile.ZIP_DEFLATED) as archive:
            for candidate in ordered:
                if not candidate.resume:
                    missing.append(candidate.full_name or candidate.primary_email or f"Candidate {candidate.pk}")
                    continue
                try:
                    member_name = resume_zip_member(
                        candidate.full_name,
                        candidate.primary_email,
                        candidate.pk,
                        getattr(candidate.resume, "name", "") or "",
                        used_names,
                    )
                    with candidate.resume.open("rb") as resume_file, archive.open(member_name, "w") as member:
                        shutil.copyfileobj(resume_file, member)
                    included += 1
                except Exception as exc:
                    if is_storage_configuration_error(exc):
                        raise StorageConfigurationError() from exc
                    missing.append(candidate.full_name or candidate.primary_email or f"Candidate {candidate.pk}")

            if missing:
                archive.writestr(
                    "missing_resumes.txt",
                    "The following selected candidates had no downloadable resume:\n"
                    + "\n".join(f"- {name}" for name in missing)
                    + "\n",
                )

        if included == 0:
            zip_file.close()
            return Response(
                {"candidate_ids": "No selected candidates have downloadable resumes."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        zip_file.seek(0)
        response = FileResponse(zip_file, content_type="application/zip", as_attachment=True)
        response["Content-Disposition"] = 'attachment; filename="Resumes.zip"'
        return response

    @extend_schema(**CandidateAPIView_BEST_MATCH)
    @action(detail=False, methods=["get"], url_path="best-match")
    def best_match(self, request):
        field = (request.query_params.get("field") or "").strip()
        q = (request.query_params.get("q") or "").strip()
        raw_limit = request.query_params.get("limit")
        limit = 10
        if raw_limit is not None and str(raw_limit).strip() != "":
            try:
                limit = int(raw_limit)
            except (TypeError, ValueError):
                limit = 10

        allowed = {"full_name", "designation", "skill", "notice_period"}
        if field not in allowed:
            return Response(
                {
                    "success": False,
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": f"field must be one of: {sorted(allowed)}",
                    },
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(q) < 2:
            return Response({"suggestions": []}, status=status.HTTP_200_OK)

        suggestions = selectors.get_candidate_suggestions(
            user=request.user,
            field=field,
            q=q,
            limit=limit,
        )
        return Response({"suggestions": suggestions}, status=status.HTTP_200_OK)

    @extend_schema(**CandidateAPIView_PARSE_RESUME)
    @action(detail=False, methods=["post"], url_path="parse-resume")
    def parse_resume(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = _parse_resume_upload_for_api(
            serializer.validated_data["resume"],
            log_event="parse_resume_unexpected_error",
            request=request,
        )
        return Response(result, status=status.HTTP_200_OK)

    @extend_schema(**CandidateAPIView_BULK_PARSE_RESUME)
    @action(detail=False, methods=["post"], url_path="bulk-parse-resume")
    def bulk_parse_resumes(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        results = resume_service.parse_resumes_bulk(serializer.validated_data["resumes"])
        return Response({"results": results}, status=status.HTTP_200_OK)

    @extend_schema(**CandidateAPIView_RESUME_BULK_UPLOAD)
    @action(detail=False, methods=["post"], url_path="resume-bulk-upload")
    def resume_bulk_upload(self, request):
        ser = ResumeBulkUploadSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        ids = ser.validated_data.get("candidate_ids") or []
        n = candidate_service.resume_bulk_upload_drafts(
            user=request.user,
            candidate_ids=ids,
        )
        return Response({"updated": n}, status=status.HTTP_200_OK)

    @extend_schema(**CandidateAPIView_SCORE)
    @action(detail=False, methods=["post"], url_path="score")
    def score(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        resume_file = serializer.validated_data["resume"]
        resume_payload = _parse_resume_upload_for_api(
            resume_file,
            log_event="score_resume_unexpected_error",
            request=request,
        )

        from apps.candidates.models import Candidate
        from apps.candidates.ats.scoring import (
            build_candidate_ats_profile,
            calculate_candidate_profile_ats_score,
        )

        cand = Candidate(**resume_payload.get("fields", {}))
        profile_score, feedback = calculate_candidate_profile_ats_score(cand)
        ats_profile = build_candidate_ats_profile(profile_score, feedback)
        return Response(
            {
                "candidate_parsed_fields": resume_payload.get("fields", {}),
                "ats_profile": ats_profile,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(**CandidateAPIView_SCORE_JD)
    @action(detail=False, methods=["post"], url_path="score-jd")
    def score_jd(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        resume_file = serializer.validated_data["resume"]
        jd_file = serializer.validated_data.get("jd")
        jd_text = serializer.validated_data.get("jd_text")

        try:
            resume_payload = resume_service.parse_resume_upload(resume_file)
        except resume_service.ResumeParseError as exc:
            raise DRFValidationError({"resume": str(exc)}) from exc
        except Exception as exc:
            logger.exception(
                "score_jd_resume_unexpected_error request_id=%s",
                getattr(request, "request_id", "-"),
            )
            raise DRFValidationError({
                "resume": (
                    "We could not parse this resume. Try another file or fill the form manually."
                ),
            }) from exc

        from apps.jobs.services import jd_parser
        from apps.candidates.models import Candidate
        from apps.jobs.models import JobDescription
        from apps.candidates.ats.scoring import calculate_job_match_ats_score_normalized

        try:
            if jd_file:
                jd_payload = jd_parser.parse_job_description_upload(jd_file)
            else:
                jd_payload = jd_parser.parse_job_description_text(jd_text)
        except UnsupportedDocumentError as exc:
            raise DRFValidationError({"jd": str(exc)}) from exc
        except Exception as exc:
            logger.exception(
                "score_jd_parse_unexpected_error request_id=%s",
                getattr(request, "request_id", "-"),
            )
            raise DRFValidationError({
                "jd": "We could not parse this job description. Try another file or plain text.",
            }) from exc

        cand = Candidate(**resume_payload.get("fields", {}), resume_raw_text=resume_payload.get("raw_text", ""))
        jd_fields = jd_payload.get("fields", {})
        job = JobDescription(**jd_fields, jd_raw_text=jd_payload.get("raw_text", jd_text))
        job.mandatory_skills = jd_fields.get("mandatory_skills", [])
        job.optional_skills = jd_fields.get("optional_skills", [])

        normalized, feedback, raw_score = calculate_job_match_ats_score_normalized(cand, job)
        return Response(
            {
                "candidate_parsed_fields": resume_payload.get("fields", {}),
                "jd_parsed_fields": jd_fields,
                "ats_score": normalized,
                "ats_feedback": {
                    **feedback,
                    "raw_score": raw_score,
                    "normalized_score": float(normalized),
                },
            },
            status=status.HTTP_200_OK,
        )
