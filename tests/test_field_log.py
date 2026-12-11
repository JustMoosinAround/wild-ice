import pytest

pytest.importorskip("reportlab")
pdfium = pytest.importorskip("pypdfium2")
from tools.field_log import main  # noqa: E402


def test_visit_page_v2(tmp_path):
    assert main(["x", str(tmp_path)]) == 0
    doc = pdfium.PdfDocument(str(tmp_path / "field-log-half-letter.pdf"))
    assert len(doc) == 24
    visit = doc[4].get_textpage().get_text_range()
    for s in ("LAKE VISIT · v2", "Lake (print clearly)", "Yes", "No", "none"):
        assert s in visit
    assert "back of page 5" in doc[5].get_textpage().get_text_range()
    text = " ".join(doc[i].get_textpage().get_text_range() for i in range(len(doc)))
    assert "Spot" not in text
