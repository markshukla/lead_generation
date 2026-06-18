"""
Company member list serializers.
"""

from rest_framework import serializers

from apps.companies.models import CompanyMember
from core.serializers import UserMiniSerializer


class CompanyMemberUserListSerializer(serializers.ModelSerializer):
    """Active company member with nested user for assignee dropdowns."""

    user = UserMiniSerializer(read_only=True)
    role_name = serializers.CharField(source="role.name", read_only=True)

    class Meta:
        model = CompanyMember
        fields = ("id", "user", "role_name")
        read_only_fields = fields
