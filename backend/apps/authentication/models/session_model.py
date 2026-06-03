from datetime import timedelta

from django.db import models

from core.enums import LoginMethodTypeChoice


class Session(models.Model):
    """
    Tracks a single authenticated session for a user.

    Created on login; `end_time` is extended on token refresh.
    Sessions are terminated (end_time = now) on logout or password change.
    """

    user = models.ForeignKey(
        "authentication.User",
        on_delete=models.CASCADE,
        related_name="user_sessions",
        help_text="The authenticated user owning this session.",
    )

    start_time = models.DateTimeField(auto_now_add=True, null=True, help_text="When the session started.")
    end_time = models.DateTimeField(null=True, blank=True, help_text="When the session expires or was terminated.")

    # Device / client metadata — all optional, collected from request payload.
    remote_address = models.CharField(max_length=100, null=True, blank=True, default=None)
    login_method_id = models.SmallIntegerField(
        db_column="login_method",
        choices=LoginMethodTypeChoice.choices,
        default=LoginMethodTypeChoice.REGULAR,
    )
    browser_info = models.CharField(max_length=200, null=True, blank=True, default=None)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    os_info = models.CharField(max_length=200, null=True, blank=True, default=None)
    timezone = models.CharField(max_length=100, null=True, blank=True, default=None)
    location = models.JSONField(null=True, blank=True, default=None)
    device_id = models.CharField(max_length=250, null=True, blank=True, default=None)

    class Meta:
        db_table = "Session"
        ordering = ["-start_time"]
        indexes = [
            models.Index(fields=["user", "-start_time"], name="session_user_start_idx"),
            models.Index(fields=["user", "end_time"], name="session_user_end_idx"),
        ]

    # ------------------------------------------------------------------
    # Properties
    # ------------------------------------------------------------------

    @property
    def login_method(self) -> str:
        """Human-readable label for the login method."""
        return self.get_login_method_id_display()

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    def save(self, *args, **kwargs):
        # Auto-set end_time to 1 hour from start on first save.
        if self.end_time is None and self.start_time is not None:
            self.end_time = self.start_time + timedelta(hours=1)
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"Session(user={self.user_id}, method={self.login_method})"
