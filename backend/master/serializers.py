from __future__ import annotations

from rest_framework import serializers

from master.models import Location


class LocationSearchSerializer(serializers.ModelSerializer):
    label = serializers.CharField(source="display_label", read_only=True)

    class Meta:
        model = Location
        fields = ("id", "label", "city", "state")
