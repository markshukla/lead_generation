from django.contrib.postgres.fields import ArrayField
from django.contrib.postgres.indexes import GinIndex
from django.db import models

from core.models import TimestampModel


class Location(TimestampModel):
    """
    Curated India location master for autocomplete suggestions and soft normalization.
    """

    city = models.CharField(max_length=100, help_text="Primary city name.")
    state = models.CharField(max_length=100, help_text="State or union territory.")
    display_label = models.CharField(
        max_length=200,
        unique=True,
        help_text="Canonical label stored on candidates/jobs, e.g. Bengaluru, Karnataka.",
    )
    tier = models.PositiveSmallIntegerField(
        default=2,
        help_text="1 = metro, 2 = tier-2, 3 = tier-3 (search ranking tiebreaker).",
    )
    aliases = ArrayField(
        base_field=models.CharField(max_length=100),
        default=list,
        blank=True,
        help_text='Alternate names, e.g. ["Bangalore", "BLR"].',
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "master_locations"
        ordering = ["tier", "display_label"]
        indexes = [
            GinIndex(fields=["aliases"], name="master_loc_aliases_gin"),
        ]

    def __str__(self) -> str:
        return self.display_label
