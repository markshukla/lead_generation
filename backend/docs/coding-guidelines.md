# Coding Guidelines

## Project Conventions

### Python & Django

- **Python 3.11+** — use modern syntax (type hints, `match/case`, `|` union types)
- **Django 4.2 LTS** — follow the official deprecation path
- **Formatter:** Black (line length 120)
- **Linter:** Ruff (replaces flake8 + isort + pylint)
- **Type Checking:** mypy with `--strict` on new code

### Naming

| Entity | Convention | Example |
|--------|-----------|---------|
| Models | PascalCase, singular | `Lead`, `CompanyMember` |
| Tables | auto-generated (`appname_modelname`) | `leads_lead` |
| Serializers | `{Model}{Tier}Serializer` | `CandidateListSerializer`, `LeadCreateUpdateSerializer` |
| Views | `{Model}ViewSet` | `LeadViewSet`, `CandidateViewSet` |
| Services | `{model}_service.py` → functions or class | `candidate_service.py` → `CandidateService` |
| Selectors | `{model}_selectors.py` → functions or class | `lead_selectors.py` → `LeadSelectors` |
| URL names | kebab-case | `/jobs/job-descriptions/` |
| Enums | `{Name}Choice(models.TextChoices)` | `LeadStatusChoice`, `CandidateStatus` |
| Permissions | `{model}.{action}` | `lead.read`, `candidate.create` |

## Layered Architecture Rules

The project follows a strict 5-layer architecture (from `.cursorrules`):

```
View (Thin — HTTP orchestration)
  ↓
Serializer (Validation + serialization)
  ↓
Service Layer (Business logic + workflows)
  ↓
Selectors (Database queries)
  ↓
Models / Database (Schema)
```

### Views (Thin Views)

Views handle HTTP request/response. They call serializers for validation and delegate business logic to services. They must remain thin.

```python
class LeadViewSet(PermissionBaseViewSet):
    permission_basename = "lead"

    def get_serializer_class(self):
        if self.action == "list":
            return LeadListSerializer
        return LeadDetailSerializer

    def get_queryset(self):
        return LeadSelectors.get_leads_for_user(self.request.user)
```

**Do:**
- Select the correct serializer per action
- Delegate to selectors for queryset construction
- Delegate to services for write operations
- Return DRF `Response` objects

**Don't:**
- Put business logic in views
- Build raw ORM queries directly — use selectors
- Call `.save()` directly on serializers for complex writes

### Serializers (Validation Only)

Serializers perform validation and handle serialization/deserialization. They define request and response schema.

```python
class LeadListSerializer(serializers.ModelSerializer):
    owner_name = serializers.CharField(source="owner.get_full_name", read_only=True)

    class Meta:
        model = Lead
        fields = ["id", "first_name", "last_name", "email", "status", "owner_name", "created_at"]
```

**Do:**
- Split into List / Detail / CreateUpdate tiers to control field exposure
- Use `source=` for computed fields instead of `SerializerMethodField` when possible
- Run all custom validation in `validate_<field>()` or `validate()`

**Don't:**
- Query the database in `SerializerMethodField` methods — use `annotate()` or `prefetch_related()` on the queryset instead
- Nest serializers more than 2 levels deep — flatten or use separate endpoints
- Put business logic in `create()` / `update()` — move it to the service layer

### Services (Business Logic)

Services contain business rules and workflows. They coordinate models, selectors, and external services. They should be reusable and testable.

```python
class CandidateService:
    @staticmethod
    @transaction.atomic
    def create_candidate(data: dict, user: User) -> Candidate:
        candidate = Candidate.objects.create(**data, created_by=user)
        NotificationService.send(user, f"Candidate {candidate.name} created")
        return candidate
```

**Do:**
- Wrap multi-step writes in `@transaction.atomic`
- Accept plain dicts or validated data — no `request` objects
- Raise `CustomValidationError` for business rule violations
- Return model instances (not serialized dicts)

**Don't:**
- Access `request.user` — accept `user` as a parameter
- Return `Response` objects — that's the view's job
- Import serializers

### Selectors (Database Queries)

Selectors encapsulate database queries. They optimize ORM usage and avoid query duplication.

```python
class LeadSelectors:
    @staticmethod
    def get_leads_for_user(user: User) -> QuerySet[Lead]:
        return (
            Lead.objects
            .filter(owner=user, is_active=True)
            .select_related("owner")
            .order_by("-created_at")
        )

    @staticmethod
    def get_lead_with_jobs(lead_id: int, user: User) -> Lead:
        return (
            Lead.objects
            .filter(id=lead_id, owner=user, is_active=True)
            .select_related("owner")
            .prefetch_related("job_descriptions")
            .get()
        )
```

**Do:**
- Always use `select_related` / `prefetch_related` for related data
- Use `annotate` for aggregate counts
- Return `QuerySet` or model instances
- Keep queries reusable across services and views

**Don't:**
- Contain business logic — that belongs in services
- Access `request` object
- Duplicate queries across views — extract into selectors

### Models (Schema)

Models define database schema and contain minimal domain logic.

**Do:**
- Define field constraints, choices, validators
- Use `TimestampModel` / `SoftDeleteModel` as base classes
- Keep `__str__` and `Meta` clean

**Don't:**
- Contain query logic (use selectors)
- Contain business logic (use services)
- Import from views or serializers

## QuerySet Rules

### Avoiding N+1 Queries

Every selector must pre-load related data:

```python
# ForeignKey / OneToOne → select_related (SQL JOIN)
Lead.objects.select_related("owner", "company")

# Reverse FK / M2M → prefetch_related (separate query, joined in Python)
Candidate.objects.prefetch_related("calendar_events", "notes")

# Aggregate counts → annotate (avoids per-row queries)
Candidate.objects.annotate(
    interviews_count=Count("calendar_events"),
)

# Use only/defer when you don't need all fields
Lead.objects.only("id", "first_name", "email", "status")
```

### Large Data Exports

Never load full querysets into memory for exports:

```python
def export_csv(self, request):
    queryset = self.get_queryset().iterator(chunk_size=500)
    response = StreamingHttpResponse(
        csv_generator(queryset),
        content_type="text/csv",
    )
    response["Content-Disposition"] = 'attachment; filename="export.csv"'
    return response
```

## Permission System

### Global Default — `IsAuthenticated`

The project enforces `IsAuthenticated` as the **global default** in `base.py`:

```python
REST_FRAMEWORK = {
    "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAuthenticated",),
}
```

This means **all endpoints are private by default**. No ViewSet needs to set `permission_classes = [IsAuthenticated]` — it's inherited automatically.

### Public Endpoints — `PublicAPIMixin`

To make an endpoint public, use `PublicAPIMixin` from `core.mixins`. **NEVER use `permission_classes = [AllowAny]`** — the mixin is the single approved way to make endpoints public.

`PublicAPIMixin` sets both `permission_classes = []` and `authentication_classes = []`, so DRF never attempts token parsing on public endpoints.

```python
from core.mixins import PublicAPIMixin

class LoginView(PublicAPIMixin, generics.CreateAPIView):
    throttle_classes = [AuthRateThrottle]
    serializer_class = LoginSerializer
```

### Optional Auth — `AuthenticatedOrAnonymousAPIMixin`

For endpoints that work for both logged-in and anonymous users (e.g., public listings with extra data for authenticated users):

```python
from core.mixins import AuthenticatedOrAnonymousAPIMixin

class PublicListingView(AuthenticatedOrAnonymousAPIMixin, APIView):
    ...
```

### Company-Scoped Endpoints — `PermissionBaseViewSet`

For endpoints that need company-level RBAC on top of the global auth:

```python
class LeadViewSet(PermissionBaseViewSet):
    permission_basename = "lead"
    # Automatically checks: lead.read, lead.create, lead.update, lead.delete
```

### Summary

| Scenario | What to Do |
|----------|-----------|
| Standard authenticated endpoint | Do nothing — global default applies |
| Public endpoint (login, register, OTP, docs) | Use `PublicAPIMixin` (never `AllowAny`) |
| Optional auth (anonymous + authenticated) | Use `AuthenticatedOrAnonymousAPIMixin` |
| Company-scoped endpoint with RBAC | Use `PermissionBaseViewSet` with `permission_basename` |

**Never** add redundant `permission_classes = [IsAuthenticated]` — it's already the global default.
**Never** use `AllowAny` directly — always use `PublicAPIMixin`.

## Pagination

Pagination is configured **globally** in `base.py`:

```python
REST_FRAMEWORK = {
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 10,
}
```

All list endpoints are automatically paginated. No per-view configuration needed.

For endpoints that need custom pagination (e.g., `size` query param, `max_page_size`), use `CustomPagination`:

```python
class CandidateViewSet(viewsets.ModelViewSet):
    pagination_class = CustomPagination
```

## Error Handling

Use `CustomValidationError` for all business-rule violations:

```python
from core.validations import CustomValidationError

if Lead.objects.filter(email=email, owner=user).exists():
    raise CustomValidationError("A lead with this email already exists.")
```

For unexpected errors, let DRF's exception handler return 500. Don't swallow exceptions with bare `except: pass`.

## Code Quality Standards

From `.cursorrules`:

- Write modular, reusable, maintainable, and scalable code
- Follow DRY (Don't Repeat Yourself)
- Avoid hardcoding values — use constants, helpers, utils, and service layers
- Maintain clear separation of concerns
- Keep functions small and focused
- Use type hints and meaningful variable and function names
- Always provide API descriptions and help text
- Remove dead code, debug prints, and commented-out code blocks
- Prefer modifying or extending existing code instead of introducing new architectural patterns

## Testing

### Structure

```
apps/<app_name>/tests/
├── test_models.py
├── test_serializers.py
├── test_views.py
├── test_services.py
├── test_permissions.py
└── factories.py        # factory_boy model factories
```

### Priorities (from .cursorrules)

Focus on high-risk areas first:

1. **Authentication** — login flows, JWT, SSO, OTP
2. **Authorization** — permission boundaries, company isolation
3. **Data isolation** — users cannot see other users'/companies' data
4. **Service layer** — business rules, edge cases, atomicity
5. **Views** — integration tests for status codes, response shape, pagination
6. **Serializers** — validation rules, computed fields

### Principles

- Tests must be deterministic
- Avoid external dependencies
- Use factories or fixtures for test data

### Commands

```bash
pytest --cov=apps --cov-report=term-missing -v
```

Target: **80%+ line coverage** on all apps, **100% coverage on permission logic**.

## Git Conventions

### Git Safety Rules (from .cursorrules)

- No automatic git commit or push operations are allowed
- Always request explicit approval before committing or pushing code
- Provide a summary of changes and affected files before requesting approval
- Wait for user confirmation before performing any git actions

### Branches

```
feature/<short-description>
bugfix/<short-description>
hotfix/<short-description>
```

### Commits

```
feat(leads): add bulk status update endpoint
fix(auth): handle expired OTP gracefully
refactor(candidates): extract CSV export to service layer
test(companies): add permission boundary tests
```

### Pull Requests

- Linked to an issue or ticket
- Self-reviewed diff before requesting review
- All tests pass, linter clean
- Migration files included if schema changed
