import re
from email.utils import parseaddr
from django.db import transaction
from django.core.exceptions import ValidationError
from apps.authentication.models import User
from apps.leads.models import Lead
from core.enums import LeadStatusChoice

# Generic domains to ignore when guessing company name
GENERIC_DOMAINS = {
    'gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 
    'icloud.com', 'live.com', 'protonmail.com', 'aol.com', 'msn.com'
}

class LeadGenerationService:
    @staticmethod
    def extract_details_from_email(email_log):
        """
        Parses raw email data (headers, body) to find structured Lead info.
        """
        # 1. Parse Name & Email (e.g., "John Doe <john@google.com>")
        name_part, email_address = parseaddr(email_log.sender)
        
        first_name = "Unknown"
        last_name = ""
        
        # Split name if available
        if name_part:
            if ',' in name_part:
                parts = name_part.split(',')
                last_name = parts[0].strip()
                first_name = parts[1].strip()
            else:
                parts = name_part.split()
                first_name = parts[0]
                if len(parts) > 1:
                    last_name = " ".join(parts[1:])
        
        # 2. Guess Company from Email Domain
        domain = email_address.split('@')[-1].lower()
        company_name = None
        company_domain = domain
        
        if domain not in GENERIC_DOMAINS:
            company_name = domain.split('.')[0].capitalize()
        else:
            company_domain = None 
            company_name = "Personal Contact"

        # 3. Try to find phone in body (Robust Regex)
        phone = None
        if email_log.body_text:
            phone_match = re.search(r'(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}', email_log.body_text)
            if phone_match:
                phone = phone_match.group(0).strip()

        return {
            "first_name": first_name,
            "last_name": last_name,
            "email": email_address,
            "company_name": company_name,
            "company_domain": company_domain,
            "phone": phone,
        }

    @staticmethod
    @transaction.atomic
    def create_lead_from_log(email_log, user: User):
        """
        Creates a Lead from an EmailLog safely.
        """
        ignore_keywords = ["mailer-daemon", "delivery failed", "undeliverable", "postmaster", "no-reply"]
        if any(keyword in email_log.sender.lower() for keyword in ignore_keywords) or \
           any(keyword in email_log.subject.lower() for keyword in ignore_keywords):
            raise ValidationError("Cannot create lead from a Bounce/System email.")

        parsed_data = LeadGenerationService.extract_details_from_email(email_log)
        existing_lead = Lead.objects.filter(email=parsed_data['email']).first()
        
        created = False
        lead = None

        if existing_lead:
            lead = existing_lead
            update_fields = []
            if not lead.phone and parsed_data['phone']:
                lead.phone = parsed_data['phone']
                update_fields.append('phone')
            if not lead.company_domain and parsed_data['company_domain']:
                lead.company_domain = parsed_data['company_domain']
                update_fields.append('company_domain')

            if update_fields:
                lead.save(update_fields=update_fields)

        else:
            lead = Lead.objects.create(
                user=user,  # Using 'user' field as per your Lead model definition (formerly owner)
                first_name=parsed_data['first_name'],
                last_name=parsed_data['last_name'],
                email=parsed_data['email'],
                phone=parsed_data['phone'],
                company_name=parsed_data['company_name'],
                # company_domain=parsed_data['company_domain'], # Uncomment if your Lead model has this
                
                # Fill location from IP data if available
                city=email_log.ip_city,
                country=email_log.ip_country,
                timezone=email_log.ip_timezone,
                
                lead_source=f"{email_log.get_provider_display()} / Email Sync" if email_log.provider else "Email Sync",
                status=LeadStatusChoice.NEW,
                # notes=f"Auto-created from Subject: {email_log.subject}"
            )
            created = True

        email_log.lead = lead
        email_log.save(update_fields=['lead'])
        
        return lead, created
