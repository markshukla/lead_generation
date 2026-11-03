"""
core/mixins.py
==============
Reusable, plug-and-play mixins for API views and models.

Available:
  - PublicAPIMixin              → zero-auth ViewSet (explicitly public endpoints)
  - AuthenticatedOrAnonymousMixin → respects global auth, no permission gate
  - OwnerQuerySetMixin          → scopes queryset to authenticated owner
  - CustomFileField             → unique-filename FileField for models
"""

import os
import uuid

from django.utils import timezone
from django.db import models
from rest_framework.settings import api_settings
from rest_framework import viewsets
from rest_framework.response import Response

from apps.companies.permissions import HasCompanyPermission
from core.storage_paths import build_dated_storage_path


# ---------------------------------------------------------------------------
# Permission / Auth mixins
# ---------------------------------------------------------------------------

class SuccessResponseEnvelopeMixin:
    """
    Wrap all successful DRF Response payloads in the standard API envelope.

    Success:
        {"success": true, "data": ...}

    Error responses are handled by the custom exception handler.
    Non-DRF responses such as redirects and file downloads are left untouched.
    """

    @staticmethod
    def _is_success_enveloped(data) -> bool:
        return (
            isinstance(data, dict)
            and data.get("success") is True
            and "data" in data
        )

    def finalize_response(self, request, response, *args, **kwargs):
        if isinstance(response, Response) and not getattr(response, "exception", False):
            if response.status_code == 204:
                response.status_code = 200
                response.data = {"success": True, "data": None}
            elif 200 <= response.status_code < 300 and not self._is_success_enveloped(response.data):
                response.data = {"success": True, "data": response.data}
        return super().finalize_response(request, response, *args, **kwargs)

class PublicAPIMixin(SuccessResponseEnvelopeMixin):
    """
    Use on ViewSets / APIViews that are **intentionally public**.

    Sets BOTH permission_classes AND authentication_classes to empty so
    Django REST Framework never attempts token parsing — keeps public
    endpoints as fast as possible.

    Usage:
        class MyPublicViewSet(PublicAPIMixin, viewsets.ReadOnlyModelViewSet):
            ...
    """
    permission_classes     = []
    authentication_classes = []


class AuthenticatedOrAnonymousAPIMixin(SuccessResponseEnvelopeMixin):
    """
    Removes the permission gate but keeps the default authentication chain.
    The `request.user` will be set if a valid token is present (anonymous
    otherwise).  Useful for endpoints that behave differently for auth vs
    anonymous users but do not *require* login.
    """
    permission_classes     = []
    authentication_classes = api_settings.DEFAULT_AUTHENTICATION_CLASSES


class PermissionBaseViewSet(SuccessResponseEnvelopeMixin, viewsets.ModelViewSet):
    """
    A foundational ViewSet that automatically integrates with `HasCompanyPermission`.
    
    Instead of writing `get_required_permission` over and over in every app,
    you simply define `permission_basename` on your ViewSet.
    
    Example:
        class LeadViewSet(PermissionBaseViewSet):
            permission_basename = "lead"  # Automatically maps to lead.read, lead.create, etc.
    """
    permission_classes = [HasCompanyPermission]
    permission_basename = None
    permission_action_map = {
        "list": "read",
        "retrieve": "read",
        "create": "create",
        "update": "update",
        "partial_update": "update",
        "destroy": "delete",
    }
    permission_action_overrides = {}

    def get_required_permission(self):
        """Map standard ViewSet actions to our custom PermissionCodenames."""
        if not self.permission_basename:
            # If not defined, fallback to None (which allows access if HasCompanyPermission
            # isn't explicitly enforcing a code, but typically you want this set)
            return None

        override = self.permission_action_overrides.get(self.action)
        if override:
            return override

        action_suffix = self.permission_action_map.get(self.action)
        if not action_suffix:
            return None
        return f"{self.permission_basename}.{action_suffix}"


# ---------------------------------------------------------------------------
# Owner-scoped queryset mixin (plug-and-play)
# ---------------------------------------------------------------------------

class OwnerQuerySetMixin:
    """
    Plug-and-play mixin that scopes any ViewSet's queryset to objects owned
    by the authenticated user.

    Configuration:
        owner_field (str): The model field that stores the owning user.
                           Defaults to "owner".  Override on the ViewSet.

    Usage:
        class LeadViewSet(OwnerQuerySetMixin, viewsets.ModelViewSet):
            queryset     = Lead.objects.select_related("owner")
            owner_field  = "owner"   # optional — "owner" is already the default
            ...

        class NoteViewSet(OwnerQuerySetMixin, viewsets.ModelViewSet):
            queryset    = Note.objects.select_related("user", "lead", "candidate")
            owner_field = "user"
            ...
    """

    owner_field: str = "owner"

    def get_queryset(self):
        user = self.request.user
        if not user or not user.is_authenticated:
            return super().get_queryset().none()
        return super().get_queryset().filter(**{self.owner_field: user})

    def perform_create(self, serializer):
        """Automatically inject the owner on create."""
        serializer.save(**{self.owner_field: self.request.user})


# ---------------------------------------------------------------------------
# File field
# ---------------------------------------------------------------------------

class CustomFileField(models.FileField):
    """
    FileField that generates a collision-proof filename:
      <original_name>_<YYYYMMDD_HHMMSS>_<8-char uuid>.<ext>

    Drop-in replacement for models.FileField:
        class MyModel(models.Model):
            attachment = CustomFileField(upload_to="attachments/")
    """

    def generate_filename(self, instance, filename):
        ext        = os.path.splitext(filename)[1]
        base       = os.path.splitext(filename)[0]
        timestamp  = timezone.now().strftime("%Y%m%d_%H%M%S")
        uid        = str(uuid.uuid4())[:8]
        folder     = self.upload_to if self.upload_to else f"{instance.__class__.__name__.lower()}_files"
        if callable(folder):
            folder = folder(instance, filename)
        folder     = str(folder).rstrip("/")
        new_name   = f"{base}_{timestamp}_{uid}{ext}"
        return build_dated_storage_path(folder, new_name)

    def get_prep_value(self, value):
        if value is None:
            return value
        return str(value)
