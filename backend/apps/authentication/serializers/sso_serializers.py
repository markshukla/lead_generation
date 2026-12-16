"""Serializers for BDMRecruitScrapper SSO handoff & exchange."""

from rest_framework import serializers


class SsoExchangeSerializer(serializers.Serializer):
    code = serializers.CharField(required=True, trim_whitespace=True)
