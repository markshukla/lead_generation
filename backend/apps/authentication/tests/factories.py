import factory
from django.utils import timezone
from apps.authentication.models import User, Session
from core.enums import UserRoleChoice

class UserFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = User
        skip_postgeneration_save = True

    email = factory.Sequence(lambda n: f"user{n}@example.com")
    first_name = factory.Faker("first_name")
    last_name = factory.Faker("last_name")
    phone = factory.Sequence(lambda n: f"+1555555{n:04d}")
    role = UserRoleChoice.RECRUITER
    is_active = True

    @factory.post_generation
    def password(self, create, extracted, **kwargs):
        # Allow passing a specific password, otherwise generate a secure default
        password = extracted if extracted else "SecurePassword123!"
        self.set_password(password)
        if create:
            self.save()


class SessionFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Session

    user = factory.SubFactory(UserFactory)
    start_time = factory.LazyFunction(timezone.now)
    remote_address = factory.Faker("ipv4")
    browser_info = "Mozilla/5.0 Configured Browser"
    os_info = "Linux"
