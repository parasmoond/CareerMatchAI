"""Normalize residual employer HTML before storing a posting."""
import re
from html import unescape
from html.parser import HTMLParser


MARKUP = re.compile(
    r"</?(?:div|p|br|h[1-6]|ul|ol|li|strong|b|em|i|span|section|article|a|script|style|table|tr|td|blockquote)\b(?=[\s/>])",
    re.IGNORECASE,
)


class PostingText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.hidden = False

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}:
            self.hidden = True
        elif tag in {"div", "p", "br", "section", "article", "tr", "h1", "h2", "h3", "h4", "h5", "h6"}:
            self.parts.append("\n")
        elif tag == "li":
            self.parts.append("\n• ")

    def handle_endtag(self, tag):
        if tag in {"script", "style"}:
            self.hidden = False
        elif tag in {"div", "p", "li", "section", "article", "tr", "h1", "h2", "h3", "h4", "h5", "h6"}:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def clean_description(value: str) -> str:
    candidate = value
    for _ in range(3):
        if MARKUP.search(candidate):
            parser = PostingText()
            parser.feed(candidate)
            parser.close()
            candidate = "".join(parser.parts)
            candidate = re.sub(r"•\s+", "• ", candidate)
            candidate = re.sub(r"\n[ \t]*\n+", "\n", candidate).strip()
            return candidate
        decoded = unescape(candidate)
        if decoded == candidate:
            break
        candidate = decoded
    return value
