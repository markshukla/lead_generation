import requests
from django.conf import settings
from typing import List

def search_google_places(input_text: str, max_results: int = 10) -> List[str]:
    """
    Search Google Places API for location suggestions.
    
    Args:
        input_text (str): The text input to search for
        max_results (int): Maximum number of results to return (default: 10)
    
    Returns:
        List[str]: List of location descriptions, limited to max_results
    """
    if not input_text:
        return []
    
    url = "https://maps.googleapis.com/maps/api/place/autocomplete/json"
    params = {
        "input": input_text,
        "key": settings.GOOGLE_MAPS_API_KEY,
        "types": "(cities)"  # optional filter
    }
    
    try:
        response = requests.get(url, params=params)
        response.raise_for_status()
        data = response.json()
        
        if data.get("status") == "OK":
            # Extract only the 'description' field, limit to max_results
            descriptions = [p.get("description") for p in data.get("predictions", [])][:max_results]
            return descriptions
        else:
            return []
            
    except requests.RequestException:
        return []
    except Exception:
        return [] 