"""User-facing Client label; same table/model as Lead until schema rename ships."""

from apps.leads.models.lead_model import Lead

Client = Lead

__all__ = ["Client"]
