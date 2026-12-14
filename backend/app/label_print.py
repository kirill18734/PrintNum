import base64
import binascii
from io import BytesIO

from PIL import Image, ImageWin
import win32ui
import win32con
import win32api

from app.config import load_config
from app.utils import calculate_dimensions
from app.text_layout import find_max_fitting_font_height
from app.resources import resource_session
from app.resources.fonts import get_configured_font_name
from app.resources.backgrounds import draw_background


CONTENT_TYPES = ("text", "barcode", "qr", "datamatrix")

MAX_CONTENT_LENGTH = 4096
MAX_CODE_IMAGE_SIZE = 4 * 1024 * 1024
VALID_ROTATIONS = (0, 90, 180, 270)

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


class LabelRequestError(ValueError):
    """Некорректный запрос на печать этикетки."""


class PrinterNotConfiguredError(RuntimeError):
    """Принтер не настроен."""


def draw_code_image(hdc, image_data, sizes, show_code_text, text):
    with Image.open(BytesIO(image_data)) as source:
        if (
            source.width > 4096
            or source.height > 4096
            or source.width * source.height > 8_000_000
        ):
            raise ValueError("Изображение кода слишком большое")

        image = source.convert("RGB")

    caption_height = (
        max(1, int(sizes["height_px"] * 0.18))
        if show_code_text
        else 0
    )

    max_width = sizes["max_allowed_w"]
    max_height = (
        sizes["height_px"]
        - sizes["margin_y"] * 2
        - caption_height
    )

    image.thumbnail(
        (max_width, max_height),
        Image.Resampling.LANCZOS,
    )

    x = (sizes["width_px"] - image.width) // 2
    y = sizes["margin_y"] + (max_height - image.height) // 2

    ImageWin.Dib(image).draw(
        hdc.GetHandleOutput(),
        (x, y, x + image.width, y + image.height),
    )

    if show_code_text:
        font_height = max(1, int(caption_height * 0.55))

        font = win32ui.CreateFont({
            "name": "Arial",
            "height": font_height,
        })

        previous_font = hdc.SelectObject(font)
        try:
            caption = text.replace("\r", " ").replace("\n", " ")

            while (
                caption
                and hdc.GetTextExtent(caption)[0] > max_width
                and len(caption) > 1
            ):
                caption = caption[:-2] + "…"

            text_width, text_height = hdc.GetTextExtent(caption)
            hdc.TextOut(
                (sizes["width_px"] - text_width) // 2,
                sizes["height_px"] - sizes["margin_y"] - text_height,
                caption,
            )
        finally:
            hdc.SelectObject(previous_font)


def draw_label_text(hdc, text, sizes, bold, underline, font_name="Arial"):
    """Рисует многострочный текст с единым подбором максимального размера."""

    available_h = sizes["height_px"] - sizes["margin_y"] * 2
    available_w = sizes["max_allowed_w"]
    raw_lines = text.splitlines() or [""]
    if available_h <= 0 or available_w <= 0:
        raise ValueError("Для текста не осталось доступной области этикетки")

    def create_font(height):
        return win32ui.CreateFont({
            "name": font_name,
            "height": height,
            "weight": win32con.FW_BOLD if bold else win32con.FW_NORMAL,
            "underline": 1 if underline else 0,
        })

    def measure(height):
        font = create_font(height)
        previous_font = hdc.SelectObject(font)
        try:
            _, line_height = hdc.GetTextExtent("Ag")
            if line_height * len(raw_lines) > available_h:
                return False
            return all(
                hdc.GetTextExtent(line)[0] <= available_w
                for line in raw_lines
            )
        finally:
            hdc.SelectObject(previous_font)

    best_height = find_max_fitting_font_height(
        available_h,
        measure,
    )
    if best_height is None:
        raise ValueError("Текст не помещается на выбранной этикетке")

    final_font = create_font(best_height)
    previous_font = hdc.SelectObject(final_font)
    try:
        _, line_height = hdc.GetTextExtent("Ag")
        total_height = line_height * len(raw_lines)
        y = (sizes["height_px"] - total_height) // 2
        for line in raw_lines:
            line_width, _ = hdc.GetTextExtent(line)
            x = (sizes["width_px"] - line_width) // 2
            hdc.TextOut(x, y, line)
            y += line_height
    finally:
        hdc.SelectObject(previous_font)


def render_manual_label(
    content,
    content_type,
    code_image,
    bold=False,
    underline=False,
    show_code_text=False,
    rotation=0,
    config=None,
):
    """Печатает текстовую этикетку или изображение кода."""
    if config is None:
        config = load_config()

    printer_name = config.get("printer")
    if not isinstance(printer_name, str) or not printer_name.strip():
        raise PrinterNotConfiguredError("Сначала выберите принтер")

    # Ресурсная блокировка удерживается до завершения GDI-печати.
    with resource_session():
        font_name = (
            get_configured_font_name(config.get("font_manual"), "manual")
            if content_type == "text"
            else "Arial"
        )
        hdc = win32ui.CreateDC()
        document_started = False
        try:
            hdc.CreatePrinterDC(printer_name)
            hdc.StartDoc(f"PrintNum: {content[:80]}")
            document_started = True
            hdc.StartPage()

            sizes = calculate_dimensions(
                hdc,
                config.get("paper", "30*20"),
            )

            # Рендерим этикетку в bitmap процесса, затем поворачиваем его
            # и отправляем на принтер как изображение. Настройки DEVMODE,
            # ориентация драйвера и параметры Windows не изменяются.
            memory_dc = hdc.CreateCompatibleDC()
            render_sizes = dict(sizes)
            if rotation in (90, 270):
                render_sizes.update({
                    "width_px": sizes["height_px"],
                    "height_px": sizes["width_px"],
                    "margin_x": sizes["margin_y"],
                    "margin_y": sizes["margin_x"],
                    "max_allowed_w": sizes["height_px"] - sizes["margin_y"] * 2,
                })
            bitmap = win32ui.CreateBitmap()
            bitmap.CreateCompatibleBitmap(
                hdc,
                render_sizes["width_px"],
                render_sizes["height_px"],
            )
            previous_bitmap = memory_dc.SelectObject(bitmap)
            try:
                memory_dc.FillSolidRect(
                    (0, 0, render_sizes["width_px"], render_sizes["height_px"]),
                    win32api.RGB(255, 255, 255),
                )
                memory_dc.SetBkMode(win32con.TRANSPARENT)
                if content_type == "text":
                    draw_background(
                        memory_dc,
                        render_sizes,
                        config.get("background_manual"),
                        config.get("opacity_manual", 100),
                    )
                    draw_label_text(
                        memory_dc,
                        content,
                        render_sizes,
                        bold,
                        underline,
                        font_name,
                    )
                else:
                    draw_code_image(
                        memory_dc,
                        code_image,
                        render_sizes,
                        show_code_text,
                        content,
                    )

                raw_bitmap = bitmap.GetBitmapBits(True)
                bitmap_info = bitmap.GetInfo()
                bits_per_pixel = bitmap_info["bmBitsPixel"]
                row_stride = bitmap_info["bmWidthBytes"]

                # Совместимый bitmap наследует глубину цвета принтера:
                # это может быть 24 bpp (BGR), а не только 32 bpp (BGRX).
                raw_mode_by_bpp = {
                    24: "BGR",
                    32: "BGRX",
                }
                raw_mode = raw_mode_by_bpp.get(bits_per_pixel)
                if raw_mode is None:
                    raise RuntimeError(
                        f"Неподдерживаемая глубина bitmap: {bits_per_pixel} bpp"
                    )

                rendered = Image.frombytes(
                    "RGB",
                    (render_sizes["width_px"], render_sizes["height_px"]),
                    raw_bitmap,
                    "raw",
                    raw_mode,
                    row_stride,
                    -1,
                )
                if rotation:
                    rendered = rendered.rotate(-rotation, expand=True)
                ImageWin.Dib(rendered).draw(
                    hdc.GetHandleOutput(),
                    (
                        0,
                        0,
                        rendered.width,
                        rendered.height,
                    ),
                )
            finally:
                memory_dc.SelectObject(previous_bitmap)
                memory_dc.DeleteDC()

            hdc.EndPage()
            hdc.EndDoc()
            document_started = False

        except Exception:
            if document_started:
                try:
                    hdc.AbortDoc()
                except Exception:
                    pass
            raise

        finally:
            hdc.DeleteDC()


def parse_label_request(body):
    """Проверяет входные данные до обращения к принтеру."""
    if not isinstance(body, dict):
        raise LabelRequestError("Ожидается JSON-объект")

    content_type = body.get("contentType")

    if content_type not in CONTENT_TYPES:
        raise LabelRequestError(
            "Неизвестный тип содержимого этикетки"
        )

    content = body.get("content")

    if not isinstance(content, str) or not content.strip():
        raise LabelRequestError(
            "Поле content должно содержать текст"
        )

    if len(content) > MAX_CONTENT_LENGTH:
        raise LabelRequestError(
            f"Содержимое этикетки не должно превышать "
            f"{MAX_CONTENT_LENGTH} символов"
        )

    rotation = body.get("rotation", 0)
    if type(rotation) is not int or rotation not in VALID_ROTATIONS:
        raise LabelRequestError(
            "Поле rotation должно быть одним из значений 0, 90, 180 или 270"
        )

    options = {"rotation": rotation}

    for name in ("bold", "underline", "showCodeText"):
        value = body.get(name, False)

        if not isinstance(value, bool):
            raise LabelRequestError(
                f"Поле {name} должно быть логическим значением"
            )

        options[name] = value

    code_image = None

    if content_type != "text":
        encoded_image = body.get("codeImage")

        if not isinstance(encoded_image, str) or not encoded_image:
            raise LabelRequestError(
                "Для печати кода необходимо передать его изображение"
            )

        max_encoded_size = 4 * (
            (MAX_CODE_IMAGE_SIZE + 2) // 3
        )

        if len(encoded_image) > max_encoded_size:
            raise LabelRequestError(
                "Размер изображения кода не должен превышать 4 МБ"
            )

        try:
            code_image = base64.b64decode(
                encoded_image,
                validate=True,
            )
        except (binascii.Error, ValueError) as error:
            raise LabelRequestError(
                "Изображение кода имеет неверный формат"
            ) from error

        if not code_image or len(code_image) > MAX_CODE_IMAGE_SIZE:
            raise LabelRequestError(
                "Размер изображения кода должен быть не более 4 МБ"
            )

        if not code_image.startswith(PNG_SIGNATURE):
            raise LabelRequestError(
                "Изображение кода должно быть в формате PNG"
            )

    return {
        "content": content,
        "content_type": content_type,
        "code_image": code_image,
        "bold": options["bold"],
        "underline": options["underline"],
        "show_code_text": options["showCodeText"],
        "rotation": options["rotation"],
    }


def print_label(body):
    """Проверяет запрос и запускает печать."""
    label = parse_label_request(body)

    config = load_config()
    printer_name = config.get("printer")

    if not isinstance(printer_name, str) or not printer_name.strip():
        raise PrinterNotConfiguredError("Сначала выберите принтер")

    render_manual_label(
        **label,
        config=config,
    )
