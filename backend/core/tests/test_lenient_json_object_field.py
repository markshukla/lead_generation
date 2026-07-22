"""Unit tests for LenientJSONObjectField."""

import json

from django.http import QueryDict
from django.test import SimpleTestCase
from rest_framework import serializers

from core.serializers import INVALID_JSON_OBJECT_MESSAGE, LenientJSONObjectField


class _ExampleSerializer(serializers.Serializer):
    additional_information = LenientJSONObjectField()


class LenientJSONObjectFieldTests(SimpleTestCase):
    def test_omitted_or_blank_values_default_to_empty_object(self):
        for data in (
            {},
            {"additional_information": None},
            {"additional_information": ""},
            QueryDict("additional_information="),
        ):
            serializer = _ExampleSerializer(data=data)
            self.assertTrue(serializer.is_valid(), serializer.errors)
            self.assertEqual(serializer.validated_data["additional_information"], {})

    def test_accepts_native_dict_and_json_string(self):
        payload = {"remarks": "Available immediately", "skills": ["Python", "Django"]}
        for data in (
            {"additional_information": payload},
            {"additional_information": json.dumps(payload)},
        ):
            serializer = _ExampleSerializer(data=data)
            self.assertTrue(serializer.is_valid(), serializer.errors)
            self.assertEqual(serializer.validated_data["additional_information"], payload)

    def test_rejects_invalid_json(self):
        serializer = _ExampleSerializer(data={"additional_information": "{bad json"})
        self.assertFalse(serializer.is_valid())
        self.assertEqual(
            serializer.errors["additional_information"][0],
            INVALID_JSON_OBJECT_MESSAGE,
        )

    def test_rejects_non_object_json(self):
        serializer = _ExampleSerializer(data={"additional_information": ["not", "object"]})
        self.assertFalse(serializer.is_valid())
        self.assertEqual(serializer.errors["additional_information"][0], "Must be a JSON object.")
