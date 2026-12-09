import unittest
from xml.etree import ElementTree

from app.datamatrix_svg import generate_data_matrix_svg


class DataMatrixSvgTests(unittest.TestCase):
    def test_generates_valid_svg_and_module_geometry(self):
        svg, width, height, modules = generate_data_matrix_svg(
            "902299795961000"
        )

        root = ElementTree.fromstring(svg)
        self.assertEqual(root.tag, "{http://www.w3.org/2000/svg}svg")
        self.assertGreater(width, 0)
        self.assertGreater(height, 0)
        self.assertTrue(modules)

        for x, y, module_width, module_height in modules:
            self.assertGreaterEqual(x, 0)
            self.assertGreaterEqual(y, 0)
            self.assertGreater(module_width, 0)
            self.assertGreater(module_height, 0)
            self.assertLessEqual(x + module_width, width)
            self.assertLessEqual(y + module_height, height)

    def test_rejects_empty_payload(self):
        with self.assertRaises(ValueError):
            generate_data_matrix_svg("")


if __name__ == "__main__":
    unittest.main()
