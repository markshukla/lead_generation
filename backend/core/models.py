from django.db import models
from softdelete.models import SoftDeleteModel

class TimestampModel(models.Model):
    """
    Abstract base: adds `created_at` and `updated_at` to every inheriting model.
    """

    created_at = models.DateTimeField(auto_now_add=True)   # never NULL — auto_now_add guarantees a value
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class BaseModel(TimestampModel, SoftDeleteModel):
    """
    Accumulation of multiple models which are common across project
    """

    class Meta:
        abstract = True

