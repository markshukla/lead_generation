from rest_framework import serializers

from django.core.exceptions import ValidationError

from apps.email_sync.choices import BulkEmailMergeMode
from apps.email_sync.constants import BULK_EMAIL_SUPPORTED_ATTACHMENT_TYPES
from apps.email_sync.models import BulkEmailBatch, BulkEmailRecipient
from apps.email_sync.services.bulk_email_address_list_service import (
    get_max_bcc_recipients,
    get_max_cc_recipients,
    normalize_bulk_email_address_list,
)
from apps.email_sync.services.bulk_email_merge_service import _coordinator_display_name
from apps.email_sync.services.bulk_email_security_service import sanitize_email_subject


def _validate_merge_mode_fields(*, merge_mode: str, merge_coordinator_id: int | None) -> None:
    if merge_mode == BulkEmailMergeMode.SELECTED_COORDINATOR:
        if not merge_coordinator_id:
            raise serializers.ValidationError(
                {"merge_coordinator_id": "merge_coordinator_id is required for selected_coordinator mode."}
            )
        return
    if merge_mode == BulkEmailMergeMode.PER_CANDIDATE:
        if merge_coordinator_id is not None:
            raise serializers.ValidationError(
                {"merge_coordinator_id": "merge_coordinator_id must be null for per_candidate mode."}
            )
        return
    raise serializers.ValidationError({"merge_mode": "Unsupported merge_mode value."})


class BulkEmailRecipientInputSerializer(serializers.Serializer):
    candidate_id = serializers.IntegerField()
    coordinator_id = serializers.IntegerField(required=False, allow_null=True)


class BulkEmailCoordinatorSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    first_name = serializers.CharField()
    last_name = serializers.CharField()
    email = serializers.CharField()
    recruiter_name = serializers.CharField()
    recruiter_email = serializers.CharField()
    label = serializers.CharField()


class BulkEmailSendSerializer(serializers.Serializer):
    job_id = serializers.IntegerField(required=False, allow_null=True)
    subject = serializers.CharField(max_length=255)
    body_html = serializers.CharField()
    merge_mode = serializers.ChoiceField(
        choices=BulkEmailMergeMode.choices,
        default=BulkEmailMergeMode.PER_CANDIDATE,
    )
    merge_coordinator_id = serializers.IntegerField(required=False, allow_null=True)
    attachment_types = serializers.ListField(
        child=serializers.CharField(),
        required=False,
        default=list,
    )
    request_key = serializers.CharField(max_length=64)
    recipients = BulkEmailRecipientInputSerializer(many=True)
    custom_attachment_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        required=False,
        default=list,
    )
    cc_addresses = serializers.ListField(
        child=serializers.CharField(max_length=254),
        required=False,
        default=list,
    )
    bcc_addresses = serializers.ListField(
        child=serializers.CharField(max_length=254),
        required=False,
        default=list,
    )

    def validate_subject(self, value):
        subject = sanitize_email_subject(value or "")
        if not subject:
            raise serializers.ValidationError("Subject is required.")
        return subject

    def validate_body_html(self, value):
        if not (value or "").strip():
            raise serializers.ValidationError("Message body is required.")
        return value

    def validate_attachment_types(self, value):
        allowed = set(BULK_EMAIL_SUPPORTED_ATTACHMENT_TYPES)
        return [item.strip().lower() for item in value if item and item.strip().lower() in allowed]

    def validate_recipients(self, value):
        candidate_ids = [int(row["candidate_id"]) for row in value]
        if len(candidate_ids) != len(set(candidate_ids)):
            raise serializers.ValidationError("Duplicate candidate_id values are not allowed in one batch.")
        return value

    def validate_custom_attachment_ids(self, value):
        ids = [int(item) for item in value or []]
        if len(ids) != len(set(ids)):
            raise serializers.ValidationError("Duplicate custom attachment ids are not allowed.")
        return ids

    def validate_cc_addresses(self, value):
        try:
            return normalize_bulk_email_address_list(
                value,
                field_name="cc_addresses",
                max_count=get_max_cc_recipients(),
            )
        except ValidationError as exc:
            if getattr(exc, "message_dict", None):
                raise serializers.ValidationError(exc.message_dict.get("cc_addresses", exc.messages))
            raise serializers.ValidationError(str(exc))

    def validate_bcc_addresses(self, value):
        try:
            return normalize_bulk_email_address_list(
                value,
                field_name="bcc_addresses",
                max_count=get_max_bcc_recipients(),
            )
        except ValidationError as exc:
            if getattr(exc, "message_dict", None):
                raise serializers.ValidationError(exc.message_dict.get("bcc_addresses", exc.messages))
            raise serializers.ValidationError(str(exc))

    def validate(self, attrs):
        merge_mode = attrs.get("merge_mode", BulkEmailMergeMode.PER_CANDIDATE)
        merge_coordinator_id = attrs.get("merge_coordinator_id")
        _validate_merge_mode_fields(
            merge_mode=merge_mode,
            merge_coordinator_id=merge_coordinator_id,
        )
        if merge_mode == BulkEmailMergeMode.PER_CANDIDATE:
            attrs["merge_coordinator_id"] = None
        return attrs


class BulkEmailPreviewSerializer(serializers.Serializer):
    candidate_id = serializers.IntegerField()
    coordinator_id = serializers.IntegerField(required=False, allow_null=True)
    job_id = serializers.IntegerField(required=False, allow_null=True)
    subject = serializers.CharField(max_length=255)

    def validate_subject(self, value):
        subject = sanitize_email_subject(value or "")
        if not subject:
            raise serializers.ValidationError("Subject is required.")
        return subject

    body_html = serializers.CharField()
    merge_mode = serializers.ChoiceField(
        choices=BulkEmailMergeMode.choices,
        default=BulkEmailMergeMode.PER_CANDIDATE,
    )
    merge_coordinator_id = serializers.IntegerField(required=False, allow_null=True)
    cc_addresses = serializers.ListField(
        child=serializers.CharField(max_length=254),
        required=False,
        default=list,
    )
    bcc_addresses = serializers.ListField(
        child=serializers.CharField(max_length=254),
        required=False,
        default=list,
    )

    def validate(self, attrs):
        merge_mode = attrs.get("merge_mode", BulkEmailMergeMode.PER_CANDIDATE)
        merge_coordinator_id = attrs.get("merge_coordinator_id")
        _validate_merge_mode_fields(
            merge_mode=merge_mode,
            merge_coordinator_id=merge_coordinator_id,
        )
        if merge_mode == BulkEmailMergeMode.PER_CANDIDATE:
            attrs["merge_coordinator_id"] = None
        return attrs

    def validate_cc_addresses(self, value):
        try:
            return normalize_bulk_email_address_list(
                value,
                field_name="cc_addresses",
                max_count=get_max_cc_recipients(),
            )
        except ValidationError as exc:
            if getattr(exc, "message_dict", None):
                raise serializers.ValidationError(exc.message_dict.get("cc_addresses", exc.messages))
            raise serializers.ValidationError(str(exc))

    def validate_bcc_addresses(self, value):
        try:
            return normalize_bulk_email_address_list(
                value,
                field_name="bcc_addresses",
                max_count=get_max_bcc_recipients(),
            )
        except ValidationError as exc:
            if getattr(exc, "message_dict", None):
                raise serializers.ValidationError(exc.message_dict.get("bcc_addresses", exc.messages))
            raise serializers.ValidationError(str(exc))


class BulkEmailTemplateSerializer(serializers.Serializer):
    id = serializers.CharField()
    label = serializers.CharField()
    description = serializers.CharField()
    subject = serializers.CharField()
    body_html = serializers.CharField()


class BulkEmailAttachmentOptionSerializer(serializers.Serializer):
    id = serializers.CharField()
    label = serializers.CharField()
    size_bytes = serializers.IntegerField()


class BulkEmailUploadConfigSerializer(serializers.Serializer):
    max_file_size_mb = serializers.IntegerField()
    max_total_size_mb = serializers.IntegerField()
    max_file_size_bytes = serializers.IntegerField()
    max_total_size_bytes = serializers.IntegerField()
    allowed_extensions = serializers.ListField(child=serializers.CharField())


class BulkEmailCustomAttachmentSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    filename = serializers.CharField()
    size_bytes = serializers.IntegerField()
    content_type = serializers.CharField()
    uploaded_at = serializers.CharField(allow_null=True)


class BulkEmailSentAttachmentSerializer(serializers.Serializer):
    filename = serializers.CharField()
    size_bytes = serializers.IntegerField()
    content_type = serializers.CharField()
    sent_status = serializers.CharField()
    uploaded_at = serializers.CharField(allow_null=True)


class BulkEmailRecipientRowSerializer(serializers.ModelSerializer):
    email_log_id = serializers.IntegerField(read_only=True, allow_null=True)
    candidate_name = serializers.SerializerMethodField()
    coordinator_name = serializers.SerializerMethodField()
    coordinator_email = serializers.SerializerMethodField()
    attachments_sent = serializers.SerializerMethodField()

    class Meta:
        model = BulkEmailRecipient
        fields = [
            "id",
            "candidate_id",
            "candidate_name",
            "coordinator_id",
            "coordinator_name",
            "coordinator_email",
            "resolved_to_email",
            "status",
            "skip_reason",
            "error_code",
            "error_message",
            "sent_at",
            "email_log_id",
            "attachments_sent",
        ]

    def get_candidate_name(self, obj: BulkEmailRecipient) -> str:
        candidate = getattr(obj, "candidate", None)
        if candidate is None:
            return f"Candidate {obj.candidate_id}"
        return (candidate.full_name or "").strip() or f"Candidate {obj.candidate_id}"

    def _merge_coordinator(self, obj: BulkEmailRecipient):
        batch = getattr(obj, "batch", None)
        if batch is None:
            return obj.coordinator
        if batch.merge_mode == BulkEmailMergeMode.SELECTED_COORDINATOR:
            return getattr(batch, "merge_coordinator", None)
        return obj.coordinator

    def get_coordinator_name(self, obj: BulkEmailRecipient) -> str:
        coordinator = self._merge_coordinator(obj)
        if coordinator is None:
            return ""
        return _coordinator_display_name(coordinator)

    def get_coordinator_email(self, obj: BulkEmailRecipient) -> str:
        coordinator = self._merge_coordinator(obj)
        if coordinator is None or not coordinator.email:
            return ""
        return str(coordinator.email).strip()

    def get_attachments_sent(self, obj: BulkEmailRecipient) -> list[dict[str, object]]:
        email_log = getattr(obj, "email_log", None)
        if email_log is None:
            return []
        sent_status = "sent" if obj.status == "sent" else obj.status
        attachments = email_log.attachments or []
        if not isinstance(attachments, list):
            return []
        rows: list[dict[str, object]] = []
        for item in attachments:
            if not isinstance(item, dict):
                continue
            rows.append(
                {
                    "filename": item.get("name") or "",
                    "size_bytes": int(item.get("size") or 0),
                    "content_type": item.get("contentType") or item.get("content_type") or "",
                    "sent_status": sent_status,
                    "uploaded_at": email_log.sent_at.isoformat() if email_log.sent_at else None,
                }
            )
        return rows


class BulkEmailBatchDetailSerializer(serializers.ModelSerializer):
    total = serializers.IntegerField(source="total_count", read_only=True)
    sent = serializers.IntegerField(source="sent_count", read_only=True)
    failed = serializers.IntegerField(source="failed_count", read_only=True)
    skipped = serializers.IntegerField(source="skipped_count", read_only=True)

    class Meta:
        model = BulkEmailBatch
        fields = [
            "id",
            "status",
            "job_id",
            "merge_mode",
            "merge_coordinator_id",
            "attachment_types",
            "cc_addresses",
            "bcc_addresses",
            "total_count",
            "sent_count",
            "failed_count",
            "skipped_count",
            "total",
            "sent",
            "failed",
            "skipped",
            "started_at",
            "finished_at",
            "created_at",
        ]


class BulkEmailConfigSerializer(serializers.Serializer):
    sender_label = serializers.CharField()
    sender_email = serializers.CharField()
    email_configured = serializers.BooleanField()
    supported_attachment_types = serializers.ListField(child=serializers.CharField())
    attachment_options = BulkEmailAttachmentOptionSerializer(many=True)
    templates = BulkEmailTemplateSerializer(many=True)
    upload_config = BulkEmailUploadConfigSerializer()
    coordinators = BulkEmailCoordinatorSerializer(many=True)
    default_mode = serializers.CharField()
    default_coordinator_id = serializers.IntegerField(allow_null=True)
    max_cc_recipients = serializers.IntegerField()
    max_bcc_recipients = serializers.IntegerField()


class BulkEmailPreviewResponseSerializer(serializers.Serializer):
    subject = serializers.CharField()
    body_html = serializers.CharField()
    sender_email = serializers.CharField()
    recipient_email = serializers.CharField(allow_blank=True)
    cc_addresses = serializers.ListField(child=serializers.CharField(), required=False, default=list)
    bcc_addresses = serializers.ListField(child=serializers.CharField(), required=False, default=list)
