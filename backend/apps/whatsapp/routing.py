from django.urls import re_path
from . import consumers

websocket_urlpatterns = [
    re_path(r'ws/whatsapp/(?P<contact_id>\w+)/$', consumers.WhatsAppConsumer.as_asgi()),
]
