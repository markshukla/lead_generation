from django.urls import path

from apps.companies.views.member_views import CompanyMemberListAPIView

urlpatterns = [
    path("members/", CompanyMemberListAPIView.as_view(), name="company-members"),
]
