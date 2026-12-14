import unittest

from app.orientation import normalize_orientation, _rotated_sizes


class OrientationTests(unittest.TestCase):
    def test_supported_angles(self):
        for angle in (0, 90, 180, 270):
            self.assertEqual(normalize_orientation(angle), angle)

    def test_rejects_invalid_angles(self):
        for angle in (-90, 45, 360, "90deg", True, None):
            with self.subTest(angle=angle):
                with self.assertRaises(ValueError):
                    normalize_orientation(angle)

    def test_quarter_turn_swaps_page_geometry(self):
        sizes = {"width_px": 600, "height_px": 400, "margin_x": 30,
                 "margin_y": 20, "max_allowed_w": 540}
        rotated = _rotated_sizes(sizes, 90)
        self.assertEqual((rotated["width_px"], rotated["height_px"]), (400, 600))
        self.assertEqual((rotated["margin_x"], rotated["margin_y"]), (20, 30))
        self.assertEqual(rotated["max_allowed_w"], 360)

    def test_half_turn_keeps_page_geometry(self):
        sizes = {"width_px": 600, "height_px": 400, "margin_x": 30,
                 "margin_y": 20, "max_allowed_w": 540}
        self.assertEqual(_rotated_sizes(sizes, 180), sizes)


if __name__ == "__main__":
    unittest.main()
