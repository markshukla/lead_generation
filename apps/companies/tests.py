from django.test import TestCase
from django.db import IntegrityError
from django.contrib.auth import get_user_model
from apps.companies.models import Company, CompanyMember, Role

User = get_user_model()

class CompanyMemberConstraintTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="test@example.com", password="password")
        self.company = Company.objects.create(name="Test Company", created_by=self.user)
        self.admin_role = Role.objects.create(name="Admin", is_editable=False)
        self.recruiter_role = Role.objects.create(name="Recruiter", is_editable=False)

    def test_unique_active_company_member(self):
        # Create first active membership
        CompanyMember.objects.create(
            company=self.company,
            user=self.user,
            role=self.admin_role,
            is_active=True
        )

        # Attempt to create second active membership for same user/company
        with self.assertRaises(IntegrityError):
            CompanyMember.objects.create(
                company=self.company,
                user=self.user,
                role=self.recruiter_role, # Role doesn't matter for the constraint
                is_active=True
            )

    def test_allow_multiple_inactive_members(self):
        # Create first inactive membership
        CompanyMember.objects.create(
            company=self.company,
            user=self.user,
            role=self.admin_role,
            is_active=False
        )

        # Create second inactive membership (should succeed)
        try:
            CompanyMember.objects.create(
                company=self.company,
                user=self.user,
                role=self.recruiter_role,
                is_active=False
            )
        except IntegrityError:
            self.fail("Should be able to create multiple inactive memberships")

    def test_active_and_inactive_members(self):
        # Create active membership
        CompanyMember.objects.create(
            company=self.company,
            user=self.user,
            role=self.admin_role,
            is_active=True
        )

        # Create inactive membership (should succeed)
        try:
            CompanyMember.objects.create(
                company=self.company,
                user=self.user,
                role=self.recruiter_role,
                is_active=False
            )
        except IntegrityError:
            self.fail("Should be able to create inactive membership alongside active one")
