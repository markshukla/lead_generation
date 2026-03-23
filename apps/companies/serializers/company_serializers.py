"""
Company Serializers
===================
Covers Permission, Role, Company, and CompanyMember.
"""

from rest_framework import serializers

from apps.companies import selectors as company_selectors
from apps.companies.models import Company, CompanyMember, Permission, Role


class PermissionSerializer(serializers.ModelSerializer):
    class Meta:
        model  = Permission
        fields = ["id", "name", "code", "description"]
        read_only_fields = ["id"]


class RoleSerializer(serializers.ModelSerializer):
    permissions = PermissionSerializer(many=True, read_only=True)
    permission_ids = serializers.PrimaryKeyRelatedField(
        many=True,
        queryset=company_selectors.get_permission_queryset(),
        source="permissions",
        write_only=True,
        required=False,
    )

    class Meta:
        model  = Role
        fields = ["id", "name", "description", "company", "permissions", "permission_ids", "is_editable"]
        read_only_fields = ["id"]


class CompanySerializer(serializers.ModelSerializer):
    class Meta:
        model  = Company
        fields = ["id", "name", "domain", "status", "created_by", "created_at", "updated_at"]
        read_only_fields = ["id", "created_by", "created_at", "updated_at"]

    def create(self, validated_data):
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            validated_data["created_by"] = request.user
        return super().create(validated_data)


class CompanyMemberSerializer(serializers.ModelSerializer):
    class Meta:
        model  = CompanyMember
        fields = ["id", "company", "user", "role", "is_active"]
        read_only_fields = ["id"]


class CompanyMemberDetailSerializer(serializers.ModelSerializer):
    """Full nested read representation."""
    company = CompanySerializer(read_only=True)
    role    = RoleSerializer(read_only=True)

    class Meta:
        model  = CompanyMember
        fields = ["id", "company", "user", "role", "is_active"]
        read_only_fields = ["id"]
