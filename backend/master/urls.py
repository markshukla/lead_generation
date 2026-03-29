from django.urls import path
from .views import (
    GoogleMapLocationSearchExtender
)

urlpatterns = [
    path('google-map-location-search/', GoogleMapLocationSearchExtender.as_view(), name='google-map-location-search'),
] 