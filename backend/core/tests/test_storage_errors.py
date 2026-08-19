"""Tests for core.storage_errors."""


from django.test import SimpleTestCase

from core.storage_errors import (
    StorageConfigurationError,
    STORAGE_CONFIGURATION_DEFAULT_MESSAGE,
    is_storage_configuration_error,
)


def _client_error(code: str):
    try:
        from botocore.exceptions import ClientError
    except ImportError:
        raise ImportError("botocore required for storage error tests")
    return ClientError(
        {"Error": {"Code": code, "Message": "test"}},
        "PutObject",
    )


class StorageConfigurationErrorTests(SimpleTestCase):
    def test_default_message(self):
        err = StorageConfigurationError()
        self.assertEqual(str(err), STORAGE_CONFIGURATION_DEFAULT_MESSAGE)

    def test_custom_message(self):
        err = StorageConfigurationError("Custom storage message.")
        self.assertEqual(str(err), "Custom storage message.")


class IsStorageConfigurationErrorTests(SimpleTestCase):
    def test_storage_configuration_error_instance_matches(self):
        self.assertTrue(is_storage_configuration_error(StorageConfigurationError()))

    def test_invalid_access_key_id(self):
        self.assertTrue(is_storage_configuration_error(_client_error("InvalidAccessKeyId")))

    def test_signature_does_not_match(self):
        self.assertTrue(is_storage_configuration_error(_client_error("SignatureDoesNotMatch")))

    def test_access_denied(self):
        self.assertTrue(is_storage_configuration_error(_client_error("AccessDenied")))

    def test_not_signed_up(self):
        self.assertTrue(is_storage_configuration_error(_client_error("NotSignedUp")))

    def test_bucket_region_error(self):
        self.assertTrue(is_storage_configuration_error(_client_error("BucketRegionError")))

    def test_no_such_key_is_not_configuration(self):
        self.assertFalse(is_storage_configuration_error(_client_error("NoSuchKey")))

    def test_missing_supabase_configuration_value_error_matches(self):
        self.assertTrue(
            is_storage_configuration_error(ValueError("Missing Supabase configuration: SUPABASE_URL"))
        )

    def test_supabase_auth_error_matches(self):
        class SupabaseAuthError(Exception):
            status_code = 401

        self.assertTrue(is_storage_configuration_error(SupabaseAuthError("invalid jwt")))

    def test_not_found_is_not_configuration(self):
        self.assertFalse(is_storage_configuration_error(_client_error("404")))

    def test_no_credentials(self):
        try:
            from botocore.exceptions import NoCredentialsError
        except ImportError:
            self.skipTest("botocore not installed")
        self.assertTrue(is_storage_configuration_error(NoCredentialsError()))

    def test_partial_credentials(self):
        try:
            from botocore.exceptions import PartialCredentialsError
        except ImportError:
            self.skipTest("botocore not installed")
        self.assertTrue(
            is_storage_configuration_error(
                PartialCredentialsError(provider="aws", cred_var="AWS_SECRET_ACCESS_KEY"),
            ),
        )

    def test_endpoint_connection_error(self):
        try:
            from botocore.exceptions import EndpointConnectionError
        except ImportError:
            self.skipTest("botocore not installed")
        self.assertTrue(is_storage_configuration_error(EndpointConnectionError(endpoint_url="https://s3.example.com")))

    def test_wrapped_cause(self):
        inner = _client_error("InvalidAccessKeyId")
        outer = RuntimeError("save failed")
        outer.__cause__ = inner
        self.assertTrue(is_storage_configuration_error(outer))

    def test_database_error_not_storage(self):
        self.assertFalse(is_storage_configuration_error(ValueError("bad field")))

    def test_integrity_error_not_storage(self):
        from django.db import IntegrityError

        self.assertFalse(is_storage_configuration_error(IntegrityError("duplicate key")))

    def test_none_is_false(self):
        self.assertFalse(is_storage_configuration_error(None))
