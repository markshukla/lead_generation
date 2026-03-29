# Project: Lead Generation CRM

## Design Reference (Figma)

**Figma URL (source of truth for UI):**
https://www.figma.com/design/YCJWKZEHDIBtkZLjBGgWzB/Lead-Generation-CL?node-id=50-198

- **File:** Lead-Generation-CL
- **Node 50-198:** Dashboard / main screens
- **Use:** Review this Figma before implementing or changing frontend UI. Match layout, spacing, colors, and components.

---

# Backend (lead_generation_backend)

Stack:
- Django 5.x + DRF
- PostgreSQL
- Redis (caching — planned)
- Celery (async tasks — planned)
- JWT (SimpleJWT with token rotation + blacklisting)

Architecture:
- 5-layer clean architecture: View → Serializer → Service → Selectors → Models
- Global default: `IsAuthenticated` + `PageNumberPagination` (PAGE_SIZE=10)
- Public endpoints use `PublicAPIMixin` explicitly
- Company-scoped RBAC via `HasCompanyPermission` + `CompanyContextMiddleware`
- Standard response envelope: `{"success": true/false, "data"/"error": {...}}`
- Custom exception handler registered: `core.exception_handler.custom_exception_handler`

Important Rules:
- All endpoints are private by default (global `IsAuthenticated`)
- NEVER use `permission_classes = [AllowAny]` — use `PublicAPIMixin` from `core.mixins`
- `PublicAPIMixin` sets both `permission_classes = []` and `authentication_classes = []`
- For optional auth, use `AuthenticatedOrAnonymousAPIMixin` from `core.mixins`
- Auth endpoints rate-limited via `AuthRateThrottle` (5 req/min)
- Global throttle: 30/min anon, 120/min user
- Prefetch, select_related, and annotate to avoid N+1 queries
- Use `queryset.iterator(chunk_size=500)` for large exports
- `HasCompanyPermission` denies by default when `required_permission` is not set
- Keep serializers clean — no DB queries in `SerializerMethodField` (use annotations)
- Consolidate shared code in `core/`: `utils.py`, `serializers.py`, `validations.py`
- `core/validations.py` contains both `CustomValidationError` and `validate_non_negative`
- Logout requires `refresh` token in request body (access tokens expire naturally)

Core Files:
- `core/mixins.py` — `PublicAPIMixin`, `AuthenticatedOrAnonymousAPIMixin`, `PermissionBaseViewSet`, `OwnerQuerySetMixin`
- `core/validations.py` — `CustomValidationError` (30+ usages) + `validate_non_negative`
- `core/exception_handler.py` — DRF exception handler for `{"success": false, "error": {...}}` envelope
- `core/throttles.py` — `AuthRateThrottle` (scope "auth", 5/min)
- `core/serializers.py` — `UserMiniSerializer` (shared across candidates + leads)
- `core/utils.py` — `update_instance()`, `dedupe_by_id()`

Known Issues — Still Open:
- Only `authentication` + `companies` apps have real tests; 7 apps have empty test files — P3
- Permission checks query DB on every request — should be cached with Redis — P4
- `pandas`/`numpy` in base requirements (~150 MB) but unused in app code — P4

---

## Session: Mar 12, 2026 — Frontend–Backend Integration

### Fixes Applied
1. **X-Company-Id header** — Added to Axios interceptor in `apiClient.ts`
2. **Login saving company_id** — Updated `login/page.tsx` + `authService.logout()`
3. **CORS for X-Company-Id** — Added `CORS_ALLOW_HEADERS` in `base.py`
4. **Profile returning companies** — Updated `PersonalInfoSerializer.to_representation()`
5. **Jobs API route** — Fixed `/jobs/` → `/jobs/job-descriptions/` in `apiRoutes.ts`
6. **Dashboard KPIs** — Use `response.count` + `first_name + last_name`
7. **CompanyInitializer** — Auto-fetch `company_id` for existing sessions
8. **Backend review** — Full architecture/security/performance audit documented

---

## Session: Mar 12, 2026 — Duplicate Code Removal

### Fixes Applied
1. Removed duplicate `LeadViewSet_id_PATCH` import + duplicate `ordering_fields` in lead views
2. Removed unused imports across 9 view files
3. Extracted `UserMiniSerializer` → `core/serializers.py` (replaced `CandidateOwnerSerializer` + `LeadOwnerSerializer`)
4. Refactored 4 duplicate email sync actions → `_run_sync()` helper in `email_views.py`
5. Extracted `validate_non_negative` → `core/validators.py` (now merged into `core/validations.py`)
6. Extracted `update_instance()` + `dedupe_by_id()` → `core/utils.py`
7. Replaced `print()` with `logger` in `core/sms.py`
8. Fixed `ImportError` — updated `__init__.py` files after serializer refactoring

---

## Session: Mar 12, 2026 — Performance, Security & Architecture Fixes

### Fixes Applied

**Security:**
1. `lead_generation.py` — Fixed `user=user` → `owner=user` (runtime crash on lead auto-creation)
2. Rate limiting — Created `core/throttles.py` (`AuthRateThrottle`, 5 req/min). Applied to login, registration, OTP, password-reset views. Added global `DEFAULT_THROTTLE_CLASSES` in `base.py`
3. `HasCompanyPermission` — Now denies by default when `required_permission` is `None` (was silently allowing)

**Performance:**
4. `PersonalInfoSerializer` — Consolidated 2 duplicate `CompanyMember` queries into 1 via `_get_active_memberships()` with instance-level caching
5. `candidate_service.py` — Added `.annotate(calendar_events_count=Count("calendar_events"))` to base queryset
6. `candidate_serializers.py` — Changed fallback from `obj.calendar_events.count()` to `getattr(obj, "calendar_events_count", 0)`
7. CSV export — Changed `for c in queryset:` → `for c in queryset.iterator(chunk_size=500):`
8. `CandidateViewSet` — Fixed `search_fields` (`first_name`/`last_name` → `full_name`, `email` → `primary_email`) and `ordering_fields` (`experience_years` → `years_of_experience`)

**Architecture:**
9. Created `core/exception_handler.py` — Custom DRF exception handler wrapping all errors in `{"success": false, "error": {"code": "...", "message": "..."}}`. Registered in `REST_FRAMEWORK` settings
10. Standardized response format across all views: email sync, logout, registration, notifications, candidate status update, profile updates, health check — all now use `{"success": true, "data": {...}}`
11. Wired `master/urls.py` into root URLconf → `path("master/", include("master.urls"))`
12. Deleted unused `apps/email_sync/selectors/` directory (3 dead selector files never imported anywhere)

**Cleanup:**
13. Merged `core/validators.py` into `core/validations.py` — single file for `CustomValidationError` + `validate_non_negative`. Deleted `core/validators.py`

---

## Session: Mar 12, 2026 — Logout Fix + AllowAny Elimination

### Logout API Fixes
1. Fixed `timezone.datetime.fromtimestamp()` crash — `django.utils.timezone` has no `datetime` attribute (was silently caught by `except`)
2. Removed broken access token blacklisting (Step 3) — SimpleJWT cannot revoke access tokens via blacklist; they expire naturally after `ACCESS_TOKEN_LIFETIME`
3. Created `LogoutSerializer` requiring `refresh` token — previously optional, meaning logout could succeed without actually invalidating the session
4. Added proper error response when refresh token is invalid/expired

### AllowAny → PublicAPIMixin Migration
5. Replaced `permission_classes = [AllowAny]` with `PublicAPIMixin` in all views:
   - `auth_views.py` — `CustomTokenObtainPairView`, `BaseLoginAPIView` (+ Google/Facebook/LinkedIn), `CustomTokenVerifyView`, `CustomTokenRefreshView`
   - `otp_views.py` — `GenerateEmailOTPAPIView`, `GeneratePhoneOTPAPIView`, `VerifyOTPAPIView`
   - `registration_views.py` — `UserRegistrationAPIView`
6. Fixed EmailLogViewSet P0 security bug — removed `get_permissions()` that returned `AllowAny()` for CRUD. All EmailLog endpoints now require authentication (global default)
7. Zero `AllowAny` imports remain in any `.py` file

### Documentation Updated
8. `.cursorrules` — Added rule: "NEVER use `AllowAny` directly — always use `PublicAPIMixin`"
9. `docs/security-rules.md` — Updated auth default, permission hierarchy, rate limiting sections
10. `docs/coding-guidelines.md` — Added `PublicAPIMixin` and `AuthenticatedOrAnonymousAPIMixin` patterns with examples

---

## Session: Mar 12, 2026 — Full Verification + Security/Consistency Fixes

### Verification Scope
Full audit of all URLs, views, serializers, core files, and settings against `_api_docs.json` and `.cursorrules`.

### Security Fixes (P1)
1. **EmailLogViewSet** — Added `get_queryset()` filtering by `user=request.user`. Previously used `EmailLog.objects.all()` allowing any authenticated user to read/modify all email logs across all users.
2. **LinkedInRawDataViewSet** — Removed `PublicAPIMixin`. Full CRUD on LinkedIn data now requires authentication (global `IsAuthenticated` default). Was previously fully public.

### Rate Limiting Fixes (P2)
3. Added `AuthRateThrottle` (5 req/min) to:
   - `CustomLogoutView`
   - `CustomTokenVerifyView`
   - `CustomTokenRefreshView`
   - `PasswordResetVerifyOTPAPIView`
   - `PasswordResetAPIView`
   All auth-related endpoints are now consistently rate-limited.

### Response Envelope Standardization (P3)
4. Wrapped ALL auth view responses in `{"success": true, "data": {...}}` envelope:
   - `CustomTokenObtainPairView` (email/phone login)
   - `BaseLoginAPIView` (Google, Facebook, LinkedIn SSO)
   - `GenerateEmailOTPAPIView`, `GeneratePhoneOTPAPIView`, `VerifyOTPAPIView` (+ resend variants)
   - `PasswordResetSendOTPAPIView`, `PasswordResetVerifyOTPAPIView`, `PasswordResetAPIView`
   - `UpdatePasswordAPIView`
   - `DeleteAccountReasonAPIView`, `DeleteAccountPhonePasswordAPIView`, `DeleteAccountEmailGoogleAPIView`
   - `UpdateEmailRequestAPIView`, `UpdateEmailVerifyAPIView`, `UpdateProfileWithTokenAPIView`
   - `RecentActivityListAPIView`
   Every endpoint in the project now follows the standard `{"success": true/false}` envelope from `.cursorrules`.

### Documentation Fixes
5. **`_api_docs.json`** — Fixed 7 data discrepancies:
   - Pagination `page_size` → corrected to `page` (global) / `size` (CustomPagination)
   - Recent activity response shape (was paginated, now `{sessions, distinct_devices_count, first_login}`)
   - Email list `lead`/`user` fields (were integer IDs, now nested objects matching `LeadListSerializer`/`UserSerializer`)
   - Email list missing `ip_*` fields added
   - LinkedIn `row` field (was array, now dict)
   - Profile tree added `PUT` method
   - All response examples now use `{"success": true, "data": {...}}` envelope
   - LinkedIn auth changed from `PUBLIC` to `AUTHENTICATED`
   - Added `throttle` to logout, token verify, token refresh, password reset verify/reset
6. **`docs/api-design.md`** — Fixed 3 wrong URL patterns:
   - Email sync URLs: `/emails/email-logs/{id}/sync_*` → `/emails/gmail|outlook/inbox|sent/sync/`
   - Added full email CRUD endpoints + LinkedIn raw data section
   - Notification URLs: `PATCH /{id}/` → `POST /mark-read/` + `GET /unread-count/`