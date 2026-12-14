"""Off-screen rendering and rotation for printer pages.

Render the complete page into a 32-bit compatible bitmap, rotate the finished
page with Pillow, then transfer one raster image to the printer DC.
"""

from PIL import Image, ImageWin
import win32con
import win32gui
import win32ui


SUPPORTED_ORIENTATIONS = (0, 90, 180, 270)


def normalize_orientation(value):
    """Validate a right-angle orientation; missing values are handled by callers."""
    if isinstance(value, bool):
        raise ValueError("Ориентация должна быть 0, 90, 180 или 270 градусов")
    try:
        angle = int(value)
    except (TypeError, ValueError, OverflowError):
        raise ValueError(
            "Ориентация должна быть 0, 90, 180 или 270 градусов"
        ) from None
    if angle not in SUPPORTED_ORIENTATIONS or str(value).strip() not in {
        str(angle), f"{angle}.0"
    }:
        raise ValueError("Ориентация должна быть 0, 90, 180 или 270 градусов")
    return angle


def _rotated_sizes(sizes, angle):
    """Return logical canvas dimensions before a quarter-turn rotation."""
    if angle not in (90, 270):
        return dict(sizes)
    return {
        **sizes,
        "width_px": sizes["height_px"],
        "height_px": sizes["width_px"],
        "margin_x": sizes["margin_y"],
        "margin_y": sizes["margin_x"],
        "max_allowed_w": sizes["height_px"] - 2 * sizes["margin_y"],
    }


def render_page(hdc, sizes, orientation, draw_content):
    """Render the full label off-screen and print it as one bitmap if rotated."""
    angle = normalize_orientation(orientation)
    if angle == 0:
        draw_content(hdc, sizes)
        return

    logical_sizes = _rotated_sizes(sizes, angle)
    width = logical_sizes["width_px"]
    height = logical_sizes["height_px"]

    memory_dc = hdc.CreateCompatibleDC()
    bitmap = win32ui.CreateBitmap()
    previous_bitmap = None
    bitmap_created = False
    try:
        # Use the pywin32 API exposed by PyCBitmap and match the printer format.
        bitmap.CreateCompatibleBitmap(hdc, width, height)
        bitmap_created = True
        previous_bitmap = memory_dc.SelectObject(bitmap)
        memory_dc.SetMapMode(hdc.GetMapMode())
        memory_dc.SetBkMode(win32con.TRANSPARENT)
        memory_dc.FillSolidRect((0, 0, width, height), 0xFFFFFF)

        draw_content(memory_dc, logical_sizes)

        # Compatible bitmaps inherit the printer's native pixel format.
        # Read the actual stride and bit depth instead of assuming 32-bpp.
        bitmap_info = bitmap.GetInfo()
        bits_per_pixel = bitmap_info["bmBitsPixel"] * bitmap_info["bmPlanes"]
        stride = bitmap_info["bmWidthBytes"]
        raw = bitmap.GetBitmapBits(True)

        expected_size = stride * height
        if len(raw) < expected_size:
            raise ValueError(
                "Принтер вернул неполные данные промежуточного изображения: "
                f"{len(raw)} из {expected_size} байт"
            )
        raw = raw[:expected_size]

        if bits_per_pixel == 1:
            image = Image.frombytes(
                "1", (width, height), raw, "raw", "1", stride, -1
            ).convert("RGB")
        elif bits_per_pixel == 8:
            image = Image.frombytes(
                "L", (width, height), raw, "raw", "L", stride, -1
            ).convert("RGB")
        elif bits_per_pixel == 24:
            image = Image.frombytes(
                "RGB", (width, height), raw, "raw", "BGR", stride, -1
            )
        elif bits_per_pixel == 32:
            image = Image.frombytes(
                "RGB", (width, height), raw, "raw", "BGRX", stride, -1
            )
        else:
            raise ValueError(
                "Неподдерживаемая глубина цвета bitmap принтера: "
                f"{bits_per_pixel} бит"
            )

        # The configured angle is clockwise as viewed on the finished label.
        image = image.rotate(
            -angle,
            resample=Image.Resampling.BICUBIC,
            expand=True,
        )
        if image.size != (sizes["width_px"], sizes["height_px"]):
            raise ValueError(
                "Размер промежуточного изображения не совпадает с размером этикетки"
            )

        ImageWin.Dib(image).draw(
            hdc.GetHandleOutput(),
            (0, 0, sizes["width_px"], sizes["height_px"]),
        )
    finally:
        if previous_bitmap is not None:
            memory_dc.SelectObject(previous_bitmap)
        memory_dc.DeleteDC()
        if bitmap_created:
            win32gui.DeleteObject(bitmap.GetHandle())
