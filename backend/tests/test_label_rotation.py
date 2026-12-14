import pytest

from app.label_print import LabelRequestError, parse_label_request


@pytest.mark.parametrize("rotation", [0, 90, 180, 270])
def test_parse_label_request_accepts_supported_rotations(rotation):
    label = parse_label_request({
        "contentType": "text",
        "content": "Test label",
        "rotation": rotation,
    })
    assert label["rotation"] == rotation


@pytest.mark.parametrize("rotation", [-90, 45, 360, "90", True, None])
def test_parse_label_request_rejects_invalid_rotations(rotation):
    with pytest.raises(LabelRequestError):
        parse_label_request({
            "contentType": "text",
            "content": "Test label",
            "rotation": rotation,
        })
