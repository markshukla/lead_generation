from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.authentication.models import Session
from apps.candidates.models import Candidate
from apps.notes.models import Note


class SoftDeletePolicyTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.user = user_model.objects.create_user(email="softdelete@example.com", password="x")
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Soft Delete Candidate",
            primary_email="softdelete-candidate@example.com",
        )

    def _create_note(self) -> Note:
        return Note.objects.create(
            user=self.user,
            candidate=self.candidate,
            note="retain me",
        )

    def test_model_delete_soft_deletes_record(self):
        note = self._create_note()

        note.delete()

        self.assertFalse(Note.objects.filter(pk=note.pk).exists())
        retained = Note.all_objects.get(pk=note.pk)
        self.assertFalse(retained.is_active)

    def test_queryset_delete_soft_deletes_record(self):
        note = self._create_note()

        Note.objects.filter(pk=note.pk).delete()

        self.assertFalse(Note.objects.filter(pk=note.pk).exists())
        retained = Note.all_objects.get(pk=note.pk)
        self.assertFalse(retained.is_active)

    def test_model_hard_delete_is_suppressed_to_soft_delete(self):
        note = self._create_note()

        note.hard_delete()

        self.assertFalse(Note.objects.filter(pk=note.pk).exists())
        retained = Note.all_objects.get(pk=note.pk)
        self.assertFalse(retained.is_active)

    def test_queryset_hard_delete_is_suppressed_to_soft_delete(self):
        note = self._create_note()

        Note.objects.filter(pk=note.pk).hard_delete()

        self.assertFalse(Note.objects.filter(pk=note.pk).exists())
        retained = Note.all_objects.get(pk=note.pk)
        self.assertFalse(retained.is_active)

    def test_related_non_softdelete_rows_remain_present(self):
        session = Session.objects.create(user=self.user)

        self.user.delete()

        self.user.refresh_from_db()
        session.refresh_from_db()
        self.assertFalse(self.user.is_active)
        self.assertTrue(Session.objects.filter(pk=session.pk).exists())

    def test_restore_reactivates_soft_deleted_record(self):
        note = self._create_note()
        note.delete()

        Note.all_objects.filter(pk=note.pk).undelete()

        restored = Note.objects.get(pk=note.pk)
        self.assertTrue(restored.is_active)
