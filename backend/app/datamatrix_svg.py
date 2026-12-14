"""SVG generation and printer-ready geometry for Data Matrix ECC200."""

from xml.etree import ElementTree

from pystrich.datamatrix import DataMatrixData, DataMatrixEncoder
from pystrich.marks import MarkShape


SVG_NAMESPACE = "{http://www.w3.org/2000/svg}"


def generate_data_matrix_svg(value):
    """Return SVG source, canvas dimensions and black module rectangles.

    pyStrich performs ECC200 encoding and adds the finder pattern and quiet
    zone. SVG is the canonical vector representation; the returned rectangle
    coordinates are parsed from that SVG and later mapped to integer printer
    pixels without raster interpolation.
    """
    if not isinstance(value, str) or not value:
        raise ValueError("Значение Data Matrix должно быть непустой строкой")

    payload = DataMatrixData(value, auto_encoding=True)
    encoder = DataMatrixEncoder(payload)
    renderer = encoder.init_renderer()

    svg = renderer.get_svg(
        cellsize=1,
        inverse=False,
        mark_shape=MarkShape.HORIZONTAL_RUNS,
    )

    try:
        root = ElementTree.fromstring(svg)
    except ElementTree.ParseError as error:
        raise ValueError("Не удалось разобрать SVG Data Matrix") from error

    view_box = root.attrib.get("viewBox", "").split()
    if len(view_box) != 4:
        raise ValueError("SVG Data Matrix содержит некорректный viewBox")

    try:
        width = int(float(view_box[2]))
        height = int(float(view_box[3]))
    except (TypeError, ValueError):
        raise ValueError("SVG Data Matrix содержит некорректные размеры") from None

    if width <= 0 or height <= 0:
        raise ValueError("Размеры SVG Data Matrix должны быть положительными")

    # Векторизатор pyStrich помещает тёмные модули в группу с fill,
    # а белый фон — отдельным rect вне этой группы.
    dark_group = None
    for group in root.iter(SVG_NAMESPACE + "g"):
        fill = group.attrib.get("fill", "").lower()
        if fill in ("#000", "#000000", "black"):
            dark_group = group
            break

    if dark_group is None:
        raise ValueError("В SVG Data Matrix не найдены чёрные модули")

    modules = []
    for rect in dark_group.findall(SVG_NAMESPACE + "rect"):
        try:
            x = int(float(rect.attrib["x"]))
            y = int(float(rect.attrib["y"]))
            rect_width = int(float(rect.attrib["width"]))
            rect_height = int(float(rect.attrib["height"]))
        except (KeyError, TypeError, ValueError):
            raise ValueError("SVG Data Matrix содержит некорректный модуль") from None

        if (
            x < 0
            or y < 0
            or rect_width <= 0
            or rect_height <= 0
            or x + rect_width > width
            or y + rect_height > height
        ):
            raise ValueError("Модуль Data Matrix выходит за границы SVG")

        modules.append((x, y, rect_width, rect_height))

    if not modules:
        raise ValueError("SVG Data Matrix не содержит чёрных модулей")

    return svg, width, height, tuple(modules)
