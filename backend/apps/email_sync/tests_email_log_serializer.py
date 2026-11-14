"""EmailLogSerializer field wiring (Client API label vs lead ORM FK)."""

from django.test import SimpleTestCase

from apps.email_sync.serializers import EmailLogSerializer


class EmailLogSerializerClientFieldTests(SimpleTestCase):
    def test_meta_includes_client_not_lead(self):
        serializer = EmailLogSerializer()
        field_names = set(serializer.fields.keys())
        self.assertIn("client", field_names)
        self.assertNotIn("lead", field_names)

    def test_client_field_maps_to_lead_source(self):
        client_field = EmailLogSerializer().fields["client"]
        self.assertEqual(getattr(client_field, "source", None), "lead")