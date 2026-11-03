"""Write serializer responses after resume upload must not 500 on private URL generation."""

import tempfile
from unittest import mock

from django.core.files.base import ContentFile
from django.test import TestCase, override_settings

from apps.candidates.models import Candidate
from apps.candidates.serializers import CandidateCreateUpdateSerializer


TEST_MEDIA_ROOT = tempfile.mkdtemp(prefix="candidate-create-multipart-test-")


@override_settings(MEDIA_ROOT=TEST_MEDIA_ROOT, USE_S3=False, USE_LOCAL_MEDIA=True)
class CandidateCreateUpdateSerializerFileResponseTests(TestCase):
    @mock.patch(
        "apps.candidates.serializers.candidate_serializers.build_private_file_url",
        side_effect=RuntimeError("presign must not break create response"),
    )
    def test_to_representation_survives_presign_failure(self, _mock_presign):
        candidate = Candidate.objects.create(
            full_name="Resume Response",
            primary_email="serializer-resume-response@example.com",
            source="manual",
            status="new",
        )
        candidate.resume.save("cv.pdf", ContentFile(b"%PDF-1.4\n"), save=True)
        data = CandidateCreateUpdateSerializer(candidate).data
        self.assertIsNone(data.get("resume"))

    def test_to_representation_without_resume_unchanged(self):
        candidate = Candidate.objects.create(
            full_name="No File",
            primary_email="serializer-no-resume@example.com",
            source="manual",
            status="new",
        )
        data = CandidateCreateUpdateSerializer(candidate).data
        self.assertIsNone(data.get("resume"))
