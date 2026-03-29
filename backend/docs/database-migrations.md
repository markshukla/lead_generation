# Database & Migration Guidelines

## Model Inheritance

All domain models inherit from `BaseModel` which combines two abstract bases:

```
BaseModel
  ├── TimestampModel    → created_at (auto_now_add), updated_at (auto_now)
  └── SoftDeleteModel   → is_active (default=True), soft-delete support
```

This gives every model:
- Automatic timestamps on create and update
- Soft-delete via `.delete()` (sets `is_active=False` instead of SQL DELETE)
- Two managers: `objects` (excludes soft-deleted) and `all_objects` (includes everything)

```python
from core.models import BaseModel

class Lead(BaseModel):
    first_name = models.CharField(max_length=50)
    ...

    class Meta:
        db_table = "leads"
```

## Soft Delete Behavior

| Operation | What Happens |
|-----------|-------------|
| `instance.delete()` | Sets `is_active=False` on instance and all CASCADE-related objects |
| `queryset.delete()` | Same — batch soft-delete with signals |
| `instance.undelete()` | Sets `is_active=True` on instance and related objects |
| `instance.hard_delete()` | Actual SQL DELETE — irreversible, use only via admin/management commands |
| `Model.objects.all()` | Returns only `is_active=True` rows (default manager filters) |
| `Model.all_objects.all()` | Returns all rows including soft-deleted |
| `Model.all_objects.only_deleted()` | Returns only `is_active=False` rows |

### Rules

- **Never call `hard_delete()` from views or services** — only via Django admin or management commands
- All querysets automatically exclude soft-deleted records via `SoftDeleteManager`
- When writing raw SQL or complex queries, always add `WHERE is_active = TRUE`
- Soft-deleted records can be restored — plan for audit trails

## Table Naming

| Model | `db_table` | Convention |
|-------|-----------|-----------|
| `User` | `User` | Legacy — uppercase |
| `Lead` | `leads` | Lowercase plural |
| `Candidate` | `candidate` | Lowercase singular |
| `CompanyMember` | Auto-generated | `companies_companymember` |

**Standard:** Use explicit `db_table` in `Meta` for all new models. Prefer lowercase plural (e.g., `leads`, `candidates`, `jobs`).

## Field Guidelines

### Required vs Optional

```python
# Required field — no blank, no null
first_name = models.CharField(max_length=50)

# Optional text field — allow blank + null
phone = models.CharField(max_length=20, blank=True, null=True)

# Optional FK — null + blank + SET_NULL
user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True)
```

### Field Types by Use Case

| Use Case | Field Type | Example |
|----------|-----------|---------|
| Email | `EmailField(unique=True)` | `Lead.email` |
| Phone | `CharField(max_length=20)` | `User.phone` |
| Status / Enum | `CharField(choices=...)` | `Lead.status` with `LeadStatusChoice` |
| Money | `DecimalField(max_digits=12, decimal_places=2)` | `Candidate.current_ctc` |
| Tags / Skills | `ArrayField(CharField)` | `Candidate.skills` (PostgreSQL-specific) |
| File Upload | `FileField(upload_to="...")` or `CustomFileField` | `Candidate.resume` |
| JSON data | `JSONField(null=True, blank=True)` | `User.links` |
| Long text | `TextField(blank=True)` | `Lead.notes` |

### Always Add `help_text`

Every field must have descriptive `help_text` — it shows up in Django admin, drf-spectacular docs, and serves as inline documentation:

```python
email = models.EmailField(
    unique=True,
    help_text="Unique contact email.",
)
```

## Indexes

### When to Add Indexes

Add database indexes on fields used for:
- **Filtering** — `status`, `source`, `is_active`
- **Searching** — `email`, `company_name`, `company_domain`
- **Ordering** — `created_at` (covered by default ordering)
- **Foreign keys** — auto-indexed by Django
- **Unique constraints** — auto-indexed

### How to Add Indexes

```python
class Meta:
    indexes = [
        models.Index(fields=["status", "user"]),
        models.Index(fields=["company_domain"]),
        models.Index(fields=["email"]),
    ]
```

### Composite Indexes

For queries that always filter by multiple fields together:

```python
models.Index(fields=["owner", "status"])
models.Index(fields=["status", "created_at"])
```

### Existing Index Patterns in the Project

| Model | Indexes | Purpose |
|-------|---------|---------|
| `Lead` | `company_domain`, `company_name`, `email` | Search + filter |
| `Candidate` | `status + user`, `linkedin_url`, `primary_email` (db_index), `status` (db_index), `source` (db_index) | Filter + lookup |
| `User` | `role` (db_index) | Filter by role |

### Don't Over-Index

- Each index adds write overhead (INSERT/UPDATE are slower)
- Don't index boolean fields with low cardinality unless part of a composite index
- Don't index fields only used in admin — admin queries are rare

## Constraints

### Unique Constraints with Conditions

Use `UniqueConstraint` with `condition` for soft-delete-aware uniqueness:

```python
class Meta:
    constraints = [
        models.UniqueConstraint(
            fields=["primary_email"],
            condition=Q(is_active=True),
            name="uniq_candidate_primary_email_active",
        ),
    ]
```

This allows the same email to exist multiple times if previous records are soft-deleted.

### Naming Convention

```
uniq_<model>_<field>_<qualifier>
```

Examples from the project:
- `uniq_candidate_primary_email_active`
- `uniq_active_user_email`
- `uniq_active_user_phone`

## Migration Rules

### Before Creating a Migration

1. **Review the model change** — ensure field types, constraints, indexes are correct
2. **Check for data implications** — will existing rows violate new constraints?
3. **Add defaults for new non-nullable fields** — Django will ask during `makemigrations`, but set sensible defaults in the model

### Creating Migrations

```bash
# Generate migration for a specific app
python manage.py makemigrations leads

# Generate for all apps
python manage.py makemigrations

# Review the generated SQL before applying
python manage.py sqlmigrate leads 0008

# Apply migrations
python manage.py migrate
```

### Migration Safety Rules

| Rule | Why |
|------|-----|
| **Never edit a migration after it's been applied** to any environment | Other environments depend on its state |
| **Never delete a migration** unless you're squashing | Breaks the migration chain |
| **Always review generated SQL** with `sqlmigrate` before applying to staging/prod | Catches unexpected operations |
| **Never add `RunPython` without a reverse function** | Prevents rolling back |
| **Split schema + data migrations** | Schema locks tables, data takes time — combining them extends lock duration |
| **Test migrations on a copy of production data** | Catches constraint violations, data loss |

### Handling Common Scenarios

#### Adding a New Required Field to an Existing Table

```python
# Step 1: Add with null=True + default
title = models.CharField(max_length=100, null=True, default="Untitled")

# Step 2: Deploy, backfill data via RunPython or management command

# Step 3: Remove null=True (separate migration)
title = models.CharField(max_length=100, default="Untitled")
```

Never add a non-nullable field without a default to a table with existing data — the migration will fail.

#### Renaming a Field

```python
# Django generates RenameField automatically:
migrations.RenameField(
    model_name='candidate',
    old_name='owner',
    new_name='user',
)
```

This is safe — it's just a column rename, no data loss. But update all serializers, views, selectors, and services that reference the old name.

#### Adding an Index

```python
migrations.AddIndex(
    model_name='lead',
    index=models.Index(fields=['status', 'owner']),
)
```

Indexes are created with `CREATE INDEX CONCURRENTLY` in PostgreSQL when possible. For very large tables, consider adding `CONCURRENTLY` manually.

#### Removing a Field

1. First remove all code references (serializers, views, selectors, services)
2. Deploy the code change
3. Then create the migration to remove the column
4. Deploy the migration

This two-step deploy prevents errors where running code references a column that no longer exists.

### Squashing Migrations

When an app accumulates many small migrations (10+), squash them:

```bash
python manage.py squashmigrations leads 0001 0010
```

Only squash migrations that have been applied to all environments.

## Query Optimization Checklist

Before writing any queryset in selectors:

- [ ] `select_related()` for all ForeignKey/OneToOne fields accessed in serializer
- [ ] `prefetch_related()` for all reverse FK / M2M fields
- [ ] `annotate()` for any counts or aggregates shown in list views
- [ ] `only()` / `defer()` if only a subset of fields is needed
- [ ] `.iterator(chunk_size=500)` for exports and batch processing
- [ ] No queries inside `SerializerMethodField` — move to `annotate()` or `prefetch_related()`

### Verifying Query Count

In development, enable SQL logging:

```bash
# In .env
LOG_SQL=True
```

Or use Django Debug Toolbar (available in dev settings) to inspect queries per request.

Target: **1 query per related model** — never N+1.
