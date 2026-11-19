"""
Screening Default Question Serializers
======================================
"""

from rest_framework import serializers

from apps.interviews.models import ScreeningDefaultQuestions

MAX_DEFAULT_QUESTIONS = 100
MAX_QUESTION_LENGTH = 2000


class ScreeningDefaultQuestionsSerializer(serializers.ModelSerializer):
    """Read/write one round's default questions; blank questions are dropped."""

    interview_round = serializers.CharField(max_length=50, trim_whitespace=True)
    questions = serializers.ListField(
        child=serializers.CharField(max_length=MAX_QUESTION_LENGTH, allow_blank=True, trim_whitespace=True),
        max_length=MAX_DEFAULT_QUESTIONS,
        allow_empty=True,
    )

    class Meta:
        model = ScreeningDefaultQuestions
        fields = ["interview_round", "questions", "updated_at"]
        read_only_fields = ["updated_at"]

    def validate_questions(self, value):
        return [question for question in value if question]
