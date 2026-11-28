import win32ui
import win32con
from pystrich.datamatrix import DataMatrixData, DataMatrixEncoder
from PIL import Image, ImageWin

from app.config import load_config
from app.resources import resource_session
from app.resources.fonts import get_configured_font_name
from app.resources.backgrounds import draw_background
from app.utils import clear_printer_queue, find_excluded_rule, calculate_dimensions


def prepare_label_data(text, config):
    """Подготавливает текст и параметры форматирования этикетки."""
    end_line = config.get("endLine", False)
    id_num = config.get("idNum", True)
    expand_value = config.get("expand", "")
    try:
        expand = int(str(expand_value).strip() or 0)
    except (TypeError, ValueError):
        expand = 0
    bold = config.get("bold", False)

    raw_main, _, raw_header = text.partition("-")

    main_text = raw_main
    header_text = ""
    show_header = False
    force_left_header = False
    is_underlined = False
    is_bold = bold

    if raw_main.strip().casefold() == "ozon полка":
        main_text = f"П-{raw_header}"

    else:
        main_text_val = int(raw_main) if raw_main.isdigit() else 0
        is_kgt = raw_main.upper() == "КГТ"

        is_swapped = (
                (expand > 0 and main_text_val >= expand)
                or is_kgt
        )

        if is_swapped:
            main_text = raw_header
            header_text = f"{raw_main}-"
            show_header = True
            force_left_header = True
            is_bold = True

        else:
            show_header = bool(raw_header) and id_num

            if show_header:
                header_text = f"-{raw_header}"

        if end_line:
            is_underlined = True
        else:
            main_text += "."

    return {
        "main_text": main_text,
        "header_text": header_text,
        "show_header": show_header,
        "force_left_header": force_left_header,
        "is_underlined": is_underlined,
        "is_bold": is_bold,
    }


def draw_header(
    hdc, text, sizes, force_left, font_name="Arial", max_width=None
):
    """Рисует верхний колонтитул, при необходимости уменьшая его под Data Matrix."""

    font_height = max(1, int(sizes["height_px"] * 0.20))

    while True:
        font_top = win32ui.CreateFont({
            "name": font_name,
            "height": font_height,
            "weight": win32con.FW_NORMAL,
        })

        previous_font = hdc.SelectObject(font_top)
        try:
            text_w, text_h = hdc.GetTextExtent(text)
        finally:
            hdc.SelectObject(previous_font)

        if max_width is None or text_w <= max_width or font_height <= 1:
            break

        font_height -= 1

    previous_font = hdc.SelectObject(font_top)
    try:
        text_w, text_h = hdc.GetTextExtent(text)
        x = (
            sizes["margin_x"]
            if force_left
            else sizes["width_px"] - text_w - sizes["margin_x"]
        )
        y = sizes["margin_y"]
        hdc.TextOut(x, y, text)
        return y + text_h
    finally:
        hdc.SelectObject(previous_font)


def draw_data_matrix(hdc, barcode, sizes):
    """Генерирует Data Matrix ECC 200 и рисует его справа сверху."""

    payload = DataMatrixData(barcode, auto_encoding=True)
    encoder = DataMatrixEncoder(payload, quiet_zone=2)
    image = encoder.get_pilimage(cellsize=1).convert("RGB")

    # Сохраняем чёткие границы модулей и увеличиваем код в пределах этикетки.
    max_size = min(
        int(sizes["height_px"] * 0.70),
        int(sizes["width_px"] * 0.30),
    )
    module_pixels = max_size // image.width

    if module_pixels < 2:
        raise ValueError(
            "Содержимое barcode слишком длинное для надёжной печати Data Matrix"
        )

    side = image.width * module_pixels
    image = image.resize(
        (side, side),
        Image.Resampling.NEAREST,
    )

    x = sizes["width_px"] - sizes["margin_x"] - side
    y = sizes["margin_y"]

    ImageWin.Dib(image).draw(
        hdc.GetHandleOutput(),
        (x, y, x + side, y + side),
    )

    return {
        "x": x,
        "width": side,
    }


def draw_main_text(
    hdc, text, sizes, y_start,
    is_underlined, is_bold,
    font_name="Arial"
):
    """Рисует центральный текст с подбором оптимального размера."""

    available_h = sizes["height_px"] - y_start - sizes["margin_y"]
    optimal_height = 10

    font_weight = (
        win32con.FW_BOLD if is_bold else win32con.FW_NORMAL
    )

    while True:
        test_font = win32ui.CreateFont({
            "name": font_name,
            "height": optimal_height,
            "weight": font_weight,
            "underline": 1 if is_underlined else 0,
        })

        previous_font = hdc.SelectObject(test_font)
        try:
            width, height = hdc.GetTextExtent(text)
        finally:
            hdc.SelectObject(previous_font)
            

        if (
            width > sizes["max_allowed_w"]
            or height > available_h
        ):
            optimal_height -= 1
            break

        optimal_height += 1

    final_font = win32ui.CreateFont({
        "name": font_name,
        "height": optimal_height,
        "weight": font_weight,
        "underline": 1 if is_underlined else 0,
    })

    previous_font = hdc.SelectObject(final_font)
    try:
        text_w, text_h = hdc.GetTextExtent(text)
        text_left = sizes.get("text_area_left", 0)
        text_width = sizes.get("text_area_width", sizes["width_px"])
        x = text_left + (text_width - text_w) // 2
        y = y_start + (available_h - text_h) // 2
        hdc.TextOut(x, y, text)
        return optimal_height
    finally:
        hdc.SelectObject(previous_font)
        



def print_text(text, barcode=None, on_prepared=None):
    """Главная функция автоматической печати.

    on_prepared вызывается после подготовки текста и до отправки этикетки на печать.
    """
    config = load_config()

    # Сначала загружаем выбранный шрифт в кеш и фиксируем его для этого задания.
    # Это выполняется до подготовки и отправки задания в очередь печати.
    with resource_session():
        font_name = get_configured_font_name(config.get("font"), "auto")

    excluded_rule = find_excluded_rule(
        text,
        config.get("excludedTexts", []),
    )

    if excluded_rule:
        print(
            "Печать пропущена. "
            f"Текст '{text}' соответствует правилу "
            f"исключения '{excluded_rule}'"
        )
        return False

    printer_name = config.get("printer")

    if not isinstance(printer_name, str) or not printer_name.strip():
        raise ValueError("Не задан принтер для печати")

    # Используем имя принтера из уже загруженного конфига.
    # Ошибки очистки очереди не должны блокировать отправку этикетки.
    clear_printer_queue(printer_name)

    data = prepare_label_data(text, config)

    # Передаём UI преобразованный основной текст до начала печати.
    if on_prepared is not None:
        on_prepared(data["main_text"])

    # Шрифт уже загружен и выбран для этого задания до начала подготовки печати.
    with resource_session():
        hdc = win32ui.CreateDC()
        document_started = False

        try:
            hdc.CreatePrinterDC(printer_name)

            hdc.StartDoc(f"PrintNum: {text}")
            document_started = True

            hdc.StartPage()
            hdc.SetBkMode(win32con.TRANSPARENT)

            sizes = calculate_dimensions(
                hdc,
                config.get("paper", "30*20"),
            )

            # Фон рисуется до текста, чтобы не перекрывать содержимое этикетки.
            draw_background(
                hdc,
                sizes,
                config.get("background"),
                config.get("opacity", 100),
            )

            text_sizes = sizes.copy()
            data_matrix_enabled = (
                config.get("showBarcode", False)
                and isinstance(barcode, str)
                and bool(barcode.strip())
            )

            if data_matrix_enabled:
                code_area = draw_data_matrix(hdc, barcode.strip(), sizes)
                text_sizes["text_area_left"] = sizes["margin_x"]
                text_sizes["text_area_width"] = (
                    code_area["x"] - sizes["margin_x"] * 2
                )
                text_sizes["max_allowed_w"] = text_sizes["text_area_width"]

            y_start_center = sizes["margin_y"]

            if data["show_header"] and data["header_text"]:
                y_start_center = draw_header(
                    hdc,
                    text=data["header_text"],
                    sizes=sizes,
                    force_left=(
                        True if data_matrix_enabled else data["force_left_header"]
                    ),
                    font_name=font_name,
                    max_width=(
                        text_sizes["max_allowed_w"] if data_matrix_enabled else None
                    ),
                )

            opt_h = draw_main_text(
                hdc,
                text=data["main_text"],
                sizes=text_sizes,
                y_start=y_start_center,
                is_underlined=data["is_underlined"],
                is_bold=data["is_bold"],
                font_name=font_name,
            )

            hdc.EndPage()
            hdc.EndDoc()
            document_started = False

            print(
                f"Отправлено. Шрифт: {font_name}, "
                f"размер: {opt_h}px."
            )

        except Exception:
            if document_started:
                try:
                    hdc.AbortDoc()
                except Exception:
                    pass

            raise

        finally:
            hdc.DeleteDC()

    return True
