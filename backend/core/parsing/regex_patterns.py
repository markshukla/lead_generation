"""Pre-compiled regex patterns shared by JD and resume parsers."""

import re

BULLET_PREFIX_RE = re.compile(r"^\s*(?:[-*•●◦▪▫]|\d+[\.)])\s*")

HEADING_OPTIONAL_SUFFIXES = (
    r"(?:\s*(?:&|and)\s*qualifications?)?"
    r"(?:\s*\((?:must have|required)\))?"
)

OPTIONAL_ITEM_MARKERS = re.compile(
    r"(?i)\b(?:preferred|nice to have|good to have|optional|bonus|desired|plus|would be a plus)\b|\(preferred\)"
)

LIST_SPLIT_RE = re.compile(r",|;|\||/|\s+and\s+")

EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+", re.IGNORECASE)
URL_RE = re.compile(r"(?:https?://|www\.)[^\s<>()]+", re.IGNORECASE)
PHONE_RE = re.compile(r"(?:\+\d{1,3}[\s\-]?)?(?:\(?\d{2,5}\)?[\s\-]?){2,5}\d{2,5}")
