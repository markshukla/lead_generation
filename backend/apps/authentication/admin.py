from django import forms
from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.contrib.auth.forms import ReadOnlyPasswordHashField
from django.core.exceptions import ValidationError
from django.contrib.auth.models import Group

from apps.authentication.models import User, Session, EmailPhoneVerification


admin.site.unregister(Group)


# ---------------------------------------------------------------------------
# Forms
# ---------------------------------------------------------------------------

class UserCreationForm(forms.ModelForm):
    password1 = forms.CharField(label="Password", widget=forms.PasswordInput)
    password2 = forms.CharField(label="Password confirmation", widget=forms.PasswordInput)

    class Meta:
        model  = User
        fields = ("first_name", "last_name", "email", "profile_picture", "is_staff", "is_superuser", "is_active")

    def clean_password2(self):
        p1 = self.cleaned_data.get("password1")
        p2 = self.cleaned_data.get("password2")
        if p1 and p2 and p1 != p2:
            raise ValidationError("Passwords don't match.")
        return p2

    def save(self, commit=True):
        user = super().save(commit=False)
        user.set_password(self.cleaned_data["password1"])
        if commit:
            user.save()
        return user


class UserChangeForm(forms.ModelForm):
    password = ReadOnlyPasswordHashField()

    class Meta:
        model  = User
        fields = ("first_name", "last_name", "email", "profile_picture", "is_staff", "is_superuser", "is_active")


# ---------------------------------------------------------------------------
# ModelAdmin classes
# ---------------------------------------------------------------------------

class UserAdmin(BaseUserAdmin):
    form     = UserChangeForm
    add_form = UserCreationForm

    list_display   = ("id", "first_name", "last_name", "email", "is_staff", "is_superuser", "is_active")
    search_fields  = ("email", "first_name", "last_name")
    ordering       = ("created_at",)
    filter_horizontal = ()

    fieldsets = (
        (None, {"fields": ("email", "password")}),
        ("Personal Info", {"fields": ("first_name", "last_name", "profile_picture", "cover_picture", "designation", "links")}),
        ("Permissions", {"fields": ("is_staff", "is_superuser", "is_active")}),
    )
    add_fieldsets = (
        (None, {"fields": ("email", "password1", "password2")}),
        ("Personal Info", {"fields": ("first_name", "last_name")}),
        ("Permissions", {"fields": ("is_staff", "is_superuser", "is_active")}),
    )

    def save_model(self, request, obj, form, change):
        user = form.save(commit=False)
        if not user.pk:
            user.set_password(form.cleaned_data.get("password1"))
        user.save()
        groups = form.cleaned_data.get("groups")
        if groups:
            user.groups.set(groups)

    def has_delete_permission(self, request, obj=None):
        return False

    def get_actions(self, request):
        actions = super().get_actions(request)
        actions.pop("delete_selected", None)
        return actions


class SessionAdmin(admin.ModelAdmin):
    list_display  = ("user", "start_time", "end_time", "login_method")
    readonly_fields = ("start_time",)
    list_filter   = ("login_method_id",)

    def has_delete_permission(self, request, obj=None):
        return False

    def get_actions(self, request):
        actions = super().get_actions(request)
        actions.pop("delete_selected", None)
        return actions


class EmailPhoneVerificationAdmin(admin.ModelAdmin):
    list_display  = ("id", "email", "phone", "otp", "is_verified", "temp_token")
    readonly_fields = ("email", "phone", "otp", "temp_token")

    def has_delete_permission(self, request, obj=None):
        return False

    def get_actions(self, request):
        actions = super().get_actions(request)
        actions.pop("delete_selected", None)
        return actions


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------

admin.site.register(User, UserAdmin)
admin.site.register(Session, SessionAdmin)
admin.site.register(EmailPhoneVerification, EmailPhoneVerificationAdmin)
