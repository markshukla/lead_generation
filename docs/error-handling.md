# Error Handling Strategy

## Standard Response Format

From `.cursorrules`, all API responses must follow a consistent envelope:

### Success

```json
{
    "success": true,
    "data": { ... }
}
```

### Error

```json
{
    "success": false,
    "error": {
        "code": "VALIDATION_ERROR",
        "message": "Invalid input"
    }
}
```

## Exception Hierarchy

The project uses a layered exception strategy:

```
DRF's APIException (base)
  ├── CustomValidationError (core/validations.py)  → 400 Business rule violations
  ├── serializers.ValidationError (DRF built-in)   → 400 Field-level validation
  ├── PermissionDenied (DRF built-in)              → 403 Insufficient permissions
  ├── NotAuthenticated (DRF built-in)              → 401 Missing/invalid JWT
  ├── NotFound (DRF built-in)                      → 404 Resource not found
  └── Throttled (DRF built-in)                     → 429 Rate limited

Django's ValidationError (model-level)
  └── Raised in model.clean() — caught by DRF serializers during full_clean()

Python built-in exceptions
  ├── ValueError    → Programming errors (should not reach API response)
  └── Exception     → Unhandled errors → 500
```

## Where to Raise Exceptions

| Layer | Exception Type | Example |
|-------|---------------|---------|
| **Serializer** | `serializers.ValidationError` | Field format, uniqueness, cross-field rules |
| **Service** | `CustomValidationError` | Business rules (duplicate lead, invalid state transition) |
| **Model** | `django.core.exceptions.ValidationError` | Schema-level constraints (self-referencing FK) |
| **View** | Never raise directly — delegate to services/serializers | — |

### Serializer Layer — Field Validation

```python
class CandidateCreateUpdateSerializer(serializers.ModelSerializer):
    def validate_years_of_experience(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError("Years of experience cannot be negative.")
        return value

    def validate_primary_email(self, value):
        qs = Candidate.objects.filter(primary_email=value, is_active=True)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A candidate with this email already exists.")
        return value
```

DRF automatically returns this as:

```json
{
    "years_of_experience": ["Years of experience cannot be negative."],
    "primary_email": ["A candidate with this email already exists."]
}
```

### Service Layer — Business Rules

```python
from core.validations import CustomValidationError

class ProfileService:
    @staticmethod
    def initiate_contact_update(user, data):
        if not data.get("email") and not data.get("phone"):
            raise CustomValidationError({"message": "Either email or phone is required."})

        if data.get("email") and data.get("phone"):
            raise CustomValidationError({"message": "Provide only one of email or phone."})
```

### Model Layer — Schema Constraints

```python
class Lead(BaseModel):
    def clean(self):
        super().clean()
        if self.report_to_id and self.report_to_id == self.id:
            raise ValidationError(
                {"report_to": "A lead cannot report to itself."}
            )
```

## `CustomValidationError`

Located in `core/validations.py`. Extends DRF's `APIException`:

```python
from core.validations import CustomValidationError

# String message
raise CustomValidationError("A lead with this email already exists.")

# Dict with field-level errors
raise CustomValidationError({"email": "This email is already registered."})

# Dict with generic message
raise CustomValidationError({"message": "Either email or phone is required."})
```

| Attribute | Value |
|-----------|-------|
| `status_code` | 400 (Bad Request) |
| `default_detail` | "Invalid input." |
| `default_code` | "invalid" |

## Custom Exception Handler

To enforce the standard `{"success": false, "error": {...}}` response envelope across all error types, implement a custom DRF exception handler:

### Implementation

```python
# core/exception_handler.py

from rest_framework.views import exception_handler as drf_exception_handler
from rest_framework.exceptions import APIException, ValidationError
from django.http import Http404
from django.core.exceptions import PermissionDenied
import logging

logger = logging.getLogger(__name__)


def custom_exception_handler(exc, context):
    response = drf_exception_handler(exc, context)

    if response is None:
        # Unhandled exception — log and return 500
        logger.exception("Unhandled exception", exc_info=exc)
        return None  # Let Django's default 500 handler take over

    error_code = _get_error_code(exc, response.status_code)
    error_message = _get_error_message(exc, response.data)

    response.data = {
        "success": False,
        "error": {
            "code": error_code,
            "message": error_message,
        },
    }

    return response


def _get_error_code(exc, status_code):
    code_map = {
        400: "VALIDATION_ERROR",
        401: "AUTHENTICATION_REQUIRED",
        403: "PERMISSION_DENIED",
        404: "NOT_FOUND",
        405: "METHOD_NOT_ALLOWED",
        429: "RATE_LIMITED",
    }
    if hasattr(exc, "default_code"):
        return exc.default_code.upper()
    return code_map.get(status_code, "SERVER_ERROR")


def _get_error_message(exc, response_data):
    if isinstance(response_data, dict):
        # Field-level validation errors: {"email": ["error msg"]}
        if any(isinstance(v, list) for v in response_data.values()):
            messages = []
            for field, errors in response_data.items():
                if isinstance(errors, list):
                    for error in errors:
                        if field == "non_field_errors":
                            messages.append(str(error))
                        else:
                            messages.append(f"{field}: {error}")
                else:
                    messages.append(f"{field}: {errors}")
            return "; ".join(messages)
        # {"detail": "error msg"}
        if "detail" in response_data:
            return str(response_data["detail"])
        # {"message": "error msg"}
        if "message" in response_data:
            return str(response_data["message"])
    if isinstance(response_data, list):
        return "; ".join(str(e) for e in response_data)
    return str(response_data)
```

### Registration

Add to `base.py`:

```python
REST_FRAMEWORK = {
    # ... existing settings ...
    "EXCEPTION_HANDLER": "core.exception_handler.custom_exception_handler",
}
```

### Resulting Response Format

After the handler is active, all errors follow the standard envelope:

**Validation error (400):**

```json
{
    "success": false,
    "error": {
        "code": "VALIDATION_ERROR",
        "message": "email: This field must be unique.; phone: Enter a valid phone number."
    }
}
```

**Authentication error (401):**

```json
{
    "success": false,
    "error": {
        "code": "AUTHENTICATION_REQUIRED",
        "message": "Given token not valid for any token type"
    }
}
```

**Permission denied (403):**

```json
{
    "success": false,
    "error": {
        "code": "PERMISSION_DENIED",
        "message": "Permission Denied: Missing X-Company-Id header or company ID in URL"
    }
}
```

**Not found (404):**

```json
{
    "success": false,
    "error": {
        "code": "NOT_FOUND",
        "message": "Not found."
    }
}
```

**Rate limited (429):**

```json
{
    "success": false,
    "error": {
        "code": "RATE_LIMITED",
        "message": "Request was throttled. Expected available in 45 seconds."
    }
}
```

## Error Code Catalog

| Code | HTTP Status | When |
|------|-------------|------|
| `VALIDATION_ERROR` | 400 | Invalid input, field errors, business rule violations |
| `INVALID` | 400 | `CustomValidationError` default code |
| `AUTHENTICATION_REQUIRED` | 401 | Missing, expired, or invalid JWT |
| `PERMISSION_DENIED` | 403 | Valid JWT but insufficient role/company permissions |
| `NOT_FOUND` | 404 | Resource doesn't exist or not in user's scope |
| `METHOD_NOT_ALLOWED` | 405 | Wrong HTTP method for the endpoint |
| `RATE_LIMITED` | 429 | Too many requests (throttled) |
| `SERVER_ERROR` | 500 | Unhandled server exception |

## Error Handling Rules

### Do

- Raise `CustomValidationError` in service layer for business rule violations
- Raise `serializers.ValidationError` in serializers for field/input validation
- Raise `django.core.exceptions.ValidationError` in model `clean()` for schema constraints
- Let DRF's built-in exceptions handle auth (401), permissions (403), not found (404)
- Log unhandled exceptions at ERROR level with full traceback

### Don't

- Catch exceptions with bare `except: pass` — this hides bugs
- Return ad-hoc error formats from views (e.g., `{"status": "error", "message": "..."}`)
- Raise `ValueError` or `Exception` in services — use `CustomValidationError`
- Put error handling logic in views — raise from services, let the exception handler format the response
- Expose internal error details (stack traces, SQL errors) in API responses

### Pattern to Avoid

```python
# BAD — ad-hoc error format in view, swallowing exceptions
@action(detail=True, methods=["post"])
def sync_gmail(self, request, pk=None):
    try:
        count = sync_gmail_inbox(request.user)
        return Response({"status": "success", "message": f"Synced {count} emails."})
    except ValueError as exc:
        return Response({"status": "error", "message": str(exc)}, status=400)
    except Exception as exc:
        return Response({"status": "error", "message": str(exc)}, status=500)
```

### Correct Pattern

```python
# GOOD — let service raise, let exception handler format
@action(detail=True, methods=["post"])
def sync_gmail(self, request, pk=None):
    count = GmailSyncService.sync_inbox(user=request.user)
    return Response({"success": True, "data": {"synced_count": count}})

# In GmailSyncService:
class GmailSyncService:
    @staticmethod
    def sync_inbox(user: User) -> int:
        if not user.gmail_refresh_token:
            raise CustomValidationError("Gmail OAuth not configured. Please authenticate first.")
        # ... sync logic ...
        return count
```

## Logging Errors

All errors are logged via the structured logging system configured in `base.py`:

```python
import logging
logger = logging.getLogger(__name__)

# Service layer — log business exceptions
logger.warning("Lead creation failed: duplicate email %s for user %s", email, user.id)

# Unexpected errors — log at ERROR with traceback
logger.exception("Gmail sync failed for user %s", user.id)
```

Logs include `request_id`, `user_id`, and `request_path` via `RequestLoggingMiddleware` for correlation.
