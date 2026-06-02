from rest_framework import serializers


class SendCandidateEmailSerializer(serializers.Serializer):
    to = serializers.ListField(child=serializers.EmailField(), required=False, default=list)
    cc = serializers.ListField(child=serializers.EmailField(), required=False, default=list)
    bcc = serializers.ListField(child=serializers.EmailField(), required=False, default=list)
    subject = serializers.CharField(max_length=255)
    body_html = serializers.CharField(required=False, allow_blank=True, default="")
    body_text = serializers.CharField(required=False, allow_blank=True, default="")


class ReplyThreadSerializer(serializers.Serializer):
    body_html = serializers.CharField(required=False, allow_blank=True, default="")
    body_text = serializers.CharField(required=False, allow_blank=True, default="")
    reply_all = serializers.BooleanField(required=False, default=False)
    cc = serializers.ListField(child=serializers.EmailField(), required=False, default=list)
