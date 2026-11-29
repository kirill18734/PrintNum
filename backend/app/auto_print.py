import win32ui
import win32con
from io import BytesIO

from PIL import Image, ImageWin

from app.config import load_config
from app.resources import resource_session
from app.resources.fonts import get_configured_font_name
from app.resources.backgrounds import draw_background
from app.utils import clear_printer_queue, find_excluded_rule, calculate_dimensions


def prepare_label_data(text, config):
    """Подготавливает текст и параметры форматирования этикетки."""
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
            # При включённом ID Num объединяем обе части в один текст.
            # При выключенном ID Num печатаем только основную часть.
            if raw_header and id_num:
                main_text = f"{raw_main}-{raw_header}"
            else:
                main_text = raw_main

            show_header = False


    return {
        "main_text": main_text,
        "header_text": header_text,
        "show_header": show_header,
        "force_left_header": force_left_header,
        "is_bold": is_bold,
    }


def draw_header(hdc, text, sizes, force_left, font_name="Arial"):
    """Рисует верхний колонтитул."""

    font_top = win32ui.CreateFont({
        "name": font_name,
        "height": int(sizes["height_px"] * 0.20),
        "weight": win32con.FW_NORMAL,
    })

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



def draw_main_text(
    hdc, text, sizes, y_start,
    is_underlined, is_bold,
    font_name="Arial", reserved_right=0
):
    """Рисует центральный текст с подбором оптимального размера."""

    available_h = sizes["height_px"] - y_start - sizes["margin_y"]
    available_w = max(1, sizes["max_allowed_w"] - reserved_right)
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
            width > available_w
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
        x = sizes["margin_x"] + (available_w - text_w) // 2
        y = y_start + (available_h - text_h) // 2
        hdc.TextOut(x, y, text)
        return optimal_height
    finally:
        hdc.SelectObject(previous_font)
        



def draw_data_matrix(hdc, value, sizes):
    """Генерирует Data Matrix и размещает его в правом верхнем углу."""
    from pylibdmtx.pylibdmtx import encode

    encoded = encode(
        value.encode("utf-8"),
        margin=1,
        module_size=1,
    )

    image = Image.frombytes(
        "RGB",
        (encoded.width, encoded.height),
        encoded.pixels,
    )

    code_size = min(
        int(sizes["height_px"] * 0.28),
        int(sizes["width_px"] * 0.25),
    )
    if code_size <= 0:
        raise ValueError("Недостаточно места для Data Matrix")

    image.thumbnail(
        (code_size, code_size),
        Image.Resampling.NEAREST,
    )

    x = sizes["width_px"] - sizes["margin_x"] - image.width
    y = sizes["margin_y"]

    ImageWin.Dib(image).draw(
        hdc.GetHandleOutput(),
        (x, y, x + image.width, y + image.height),
    )

    # Оставляем свободную область под кодом, чтобы текст не заходил на него.
    return image.width + max(1, sizes["margin_x"] // 2)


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

            reserved_right = 0
            if config.get("showBarcode", True) and barcode:
                reserved_right = draw_data_matrix(hdc, str(barcode), sizes)

            y_start_center = sizes["margin_y"]

            if data["show_header"] and data["header_text"]:
                y_start_center = draw_header(
                    hdc,
                    text=data["header_text"],
                    sizes=sizes,
                    force_left=data["force_left_header"],
                    font_name=font_name,
                )

            opt_h = draw_main_text(
                hdc,
                text=data["main_text"],
                sizes=sizes,
                y_start=y_start_center,
                is_underlined=True,
                is_bold=data["is_bold"],
                font_name=font_name,
                reserved_right=reserved_right,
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
