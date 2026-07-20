"""
Safe HTML handling for bulk email compose and preview.
"""

from __future__ import annotations

from html import escape
from html.parser import HTMLParser

SAFE_TAGS = {
    "a",
    "blockquote",
    "br",
    "div",
    "em",
    "h1",
    "h2",
    "h3",
    "hr",
    "i",
    "li",
    "ol",
    "p",
    "span",
    "strong",
    "table",
    "tbody",
    "td",
    "th",
    "thead",
    "tr",
    "u",
    "ul",
}

VOID_TAGS = {"br", "hr"}

SAFE_ATTRS = {
    "a": {"href", "title", "target", "rel"},
    "td": {"colspan", "rowspan", "align"},
    "th": {"colspan", "rowspan", "align"},
}

SAFE_PROTOCOLS = ("http://", "https://", "mailto:")


class _SafeHtmlParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_name = (tag or "").lower()
        if tag_name not in SAFE_TAGS:
            return
        attr_text = self._serialize_attrs(tag_name, attrs)
        if tag_name in VOID_TAGS:
            self.parts.append(f"<{tag_name}{attr_text}>")
            return
        self.parts.append(f"<{tag_name}{attr_text}>")

    def handle_endtag(self, tag: str) -> None:
        tag_name = (tag or "").lower()
        if tag_name in SAFE_TAGS and tag_name not in VOID_TAGS:
            self.parts.append(f"</{tag_name}>")

    def handle_data(self, data: str) -> None:
        self.parts.append(escape(data or ""))

    def handle_entityref(self, name: str) -> None:
        self.parts.append(f"&{name};")

    def handle_charref(self, name: str) -> None:
        self.parts.append(f"&#{name};")

    def handle_comment(self, data: str) -> None:
        return

    def _serialize_attrs(self, tag: str, attrs: list[tuple[str, str | None]]) -> str:
        allowed = SAFE_ATTRS.get(tag, set())
        serialized: list[str] = []
        for attr_name, attr_value in attrs:
            key = (attr_name or "").lower()
            if key not in allowed:
                continue
            value = (attr_value or "").strip()
            if not value:
                continue
            if key == "href" and not value.lower().startswith(SAFE_PROTOCOLS):
                continue
            if key == "target" and value not in {"_blank", "_self"}:
                continue
            if key == "rel":
                value = "noopener noreferrer"
            serialized.append(f' {key}="{escape(value, quote=True)}"')
        if tag == "a" and not any(item.startswith(" rel=") for item in serialized):
            serialized.append(' rel="noopener noreferrer"')
        return "".join(serialized)


def sanitize_email_html(raw_html: str) -> str:
    parser = _SafeHtmlParser()
    parser.feed(raw_html or "")
    parser.close()
    return "".join(parser.parts).strip()
