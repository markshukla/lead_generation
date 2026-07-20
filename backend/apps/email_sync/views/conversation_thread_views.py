"""
Conversation thread message timeline and reply endpoints.
"""

from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema

from apps.candidates import selectors as candidate_selectors
from apps.email_sync import selectors as email_selectors
from apps.email_sync.serializers.conversation_thread_serializer import (
    ThreadMessageSerializer,
)
from apps.email_sync.serializers.send_email_serializer import ReplyThreadSerializer
from apps.email_sync.config import EmailConfigurationError, EmailProviderFactory, email_not_configured_response
from core.mixins import SuccessResponseEnvelopeMixin
from core.pagination.cursor import clamp_limit


class ConversationThreadViewSet(SuccessResponseEnvelopeMixin, viewsets.GenericViewSet):
    """Thread-scoped message reads and replies."""

    @extend_schema(tags=["Email Threads"], description="List messages in a thread (DB only, cursor pagination).")
    @action(detail=True, methods=["get"], url_path="messages")
    def messages(self, request, pk=None):
        thread = email_selectors.get_thread_by_id(thread_id=int(pk))
        if not thread:
            return Response(
                {"success": False, "error": {"code": "NOT_FOUND", "message": "Thread not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )
        if not candidate_selectors.get_candidate_list_queryset(user=request.user).filter(
            pk=thread.candidate_id
        ).exists():
            return Response(
                {"success": False, "error": {"code": "FORBIDDEN", "message": "Access denied."}},
                status=status.HTTP_403_FORBIDDEN,
            )

        limit = clamp_limit(request.query_params.get("limit"))
        cursor = request.query_params.get("cursor")
        items, next_cursor = email_selectors.list_thread_messages(
            thread=thread,
            candidate=thread.candidate,
            cursor=cursor,
            limit=limit,
        )
        serializer = ThreadMessageSerializer(items, many=True)
        return Response(
            {
                "success": True,
                "data": serializer.data,
                "next_cursor": next_cursor,
                "count": len(serializer.data),
            }
        )

    @extend_schema(tags=["Email Threads"], description="Reply or reply-all in an existing thread via Graph.")
    @action(detail=True, methods=["post"], url_path="reply")
    def reply(self, request, pk=None):
        thread = email_selectors.get_thread_by_id(thread_id=int(pk))
        if not thread:
            return Response(
                {"success": False, "error": {"code": "NOT_FOUND", "message": "Thread not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )
        candidate = candidate_selectors.get_candidate_list_queryset(user=request.user).filter(
            pk=thread.candidate_id
        ).first()
        if not candidate:
            return Response(
                {"success": False, "error": {"code": "FORBIDDEN", "message": "Access denied."}},
                status=status.HTTP_403_FORBIDDEN,
            )

        ser = ReplyThreadSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            sender = EmailProviderFactory.get_sender(user=request.user)
            log = sender.reply_to_thread(
                thread=thread,
                candidate=candidate,
                body_html=ser.validated_data.get("body_html", ""),
                body_text=ser.validated_data.get("body_text", ""),
                reply_all=ser.validated_data.get("reply_all", False),
                cc_addresses=ser.validated_data.get("cc") or [],
            )
        except EmailConfigurationError as exc:
            return email_not_configured_response(missing_settings=exc.missing_settings)
        except Exception as exc:
            return Response(
                {
                    "success": False,
                    "error": {"code": "SEND_FAILED", "message": str(exc)},
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )

        out = ThreadMessageSerializer(log)
        return Response({"success": True, "data": out.data}, status=status.HTTP_201_CREATED)
