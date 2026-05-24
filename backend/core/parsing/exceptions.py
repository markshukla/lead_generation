"""Shared parsing exceptions."""


class ParseError(Exception):
    """Base class for document parsing failures."""


class UnsupportedDocumentError(ParseError):
    """Raised when an uploaded file type is not supported."""
