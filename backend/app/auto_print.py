import win32ui
import win32con
from PIL import Image, ImageWin

from app.config import load_config
from app.resources import resource_session
from app.resources.fonts import get_configured_font_name
from app.resources.backgrounds import draw_background
from app.utils import clear_printer_queue, find_excluded_rule, calculate_dimensions


def prepare_label_data(text, config):
    """Подготавливает основной текст, ID и режим автоперестановки."""
    id_num = config.get("idNum", True)
    expand_value = config.get("expand", "")
    try:
        expand = int(str(expand_value).strip() or 0)
    except (TypeError, ValueError):
        expand = 0

    bold = config.get("bold", False)
    raw_main, separator, raw_id = text.partition("-")
    has_id = bool(separator and raw_id and id_num)

    if raw_main.strip().casefold() == "ozon полка":
        return {
            "main_text": f"П-{raw_id}" if raw_id else raw_main,
            "id_text": "",
            "is_swapped": False,
            "is_bold": bold,
        }

    main_value = int(raw_main) if raw_main.isdigit() else 0
    is_swapped = (
        (expand > 0 and main_value >= expand)
        or raw_main.upper() == "КГТ"
    )

    is_swapped = is_swapped and has_id
    return {
        "main_text": f"{raw_main}-" if is_swapped else raw_main,
        "id_text": raw_id if is_swapped else (f"-{raw_id}" if has_id else ""),
        "is_swapped": is_swapped,
        "is_bold": bold,
    }


def draw_text_in_area(
    hdc, text, area, font_name="Arial", is_bold=False, is_underlined=False
):
    """Максимально вписывает одну строку в заданную прямоугольную область."""
    x, y, width, height = area
    if not text or width <= 0 or height <= 0:
        return

    max_font_height = max(1, int(height))
    selected_height = 1

    def make_font(font_height):
        return win32ui.CreateFont({
            "name": font_name,
            "height": font_height,
            "weight": win32con.FW_BOLD if is_bold else win32con.FW_NORMAL,
            "underline": 1 if is_underlined else 0,
        })

    low, high = 1, max_font_height
    while low <= high:
        candidate = (low + high) // 2
        font = make_font(candidate)
        previous_font = hdc.SelectObject(font)
        try:
            text_width, text_height = hdc.GetTextExtent(text)
        finally:
            hdc.SelectObject(previous_font)

        if text_width <= width and text_height <= height:
            selected_height = candidate
            low = candidate + 1
        else:
            high = candidate - 1

    font = make_font(selected_height)
    previous_font = hdc.SelectObject(font)
    try:
        text_width, text_height = hdc.GetTextExtent(text)
        draw_x = x + max(0, (width - text_width) // 2)
        draw_y = y + max(0, (height - text_height) // 2)
        hdc.TextOut(draw_x, draw_y, text)
    finally:
        hdc.SelectObject(previous_font)


def draw_label_text(hdc, data, sizes, font_name, has_data_matrix):
    """Располагает основной текст и ID в областях 70/30 или 30/70."""
    margin_x = sizes["margin_x"]
    margin_y = sizes["margin_y"]
    full_width = sizes["width_px"] - margin_x * 2
    full_height = sizes["height_px"] - margin_y * 2

    if has_data_matrix:
        # Этикетка делится вертикально: слева 65% для текста, справа 35% для кода.
        text_width = int(sizes["width_px"] * 0.65) - margin_x
    else:
        text_width = full_width

    text_width = max(1, min(full_width, text_width))
    text_x = margin_x
    text_y = margin_y

    main_text = data["main_text"]
    id_text = data["id_text"]
    is_bold = data["is_bold"]
    id_underlined = not is_bold

    if not id_text:
        draw_text_in_area(
            hdc, main_text,
            (text_x, text_y, text_width, full_height),
            font_name=font_name,
            is_bold=is_bold,
            is_underlined=True,
        )
        return

    # В обычном режиме основной текст занимает 80%, ID — 20%.
    # При автоперестановке эти доли меняются местами.
    main_ratio = 0.20 if data["is_swapped"] else 0.80
    main_height = int(full_height * main_ratio)
    id_height = full_height - main_height

    draw_text_in_area(
        hdc, main_text,
        (text_x, text_y, text_width, main_height),
        font_name=font_name,
        is_bold=is_bold,
        is_underlined=True,
    )
    draw_text_in_area(
        hdc, id_text,
        (text_x, text_y + main_height, text_width, id_height),
        font_name=font_name,
        is_bold=False,
        is_underlined=id_underlined,
    )


def draw_data_matrix(hdc, value, sizes):
    """Рисует Data Matrix по центру правой 35-процентной зоны этикетки."""
    from pystrich.datamatrix import DataMatrixData, DataMatrixEncoder

    image = (
        DataMatrixEncoder(
            DataMatrixData(str(value), auto_encoding=True)
        )
        .get_pilimage(cellsize=3)
        .convert("RGB")
    )

    right_x = int(sizes["width_px"] * 0.65)
    right_width = sizes["width_px"] - right_x
    edge_x = max(1, sizes["margin_x"] // 2)
    edge_y = max(1, sizes["margin_y"] // 2)
    available_width = max(1, right_width - edge_x * 2)
    available_height = max(1, sizes["height_px"] - edge_y * 2)
    target_size = min(available_width, available_height)

    if target_size <= 0:
        raise ValueError("Недостаточно места для Data Matrix")

    image = image.resize(
        (target_size, target_size),
        Image.Resampling.NEAREST,
    )

    x = right_x + (right_width - image.width) // 2
    y = (sizes["height_px"] - image.height) // 2

    ImageWin.Dib(image).draw(
        hdc.GetHandleOutput(),
        (x, y, x + image.width, y + image.height),
    )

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

            has_data_matrix = bool(
                config.get("showBarcode", True) and barcode
            )
            if has_data_matrix:
                draw_data_matrix(hdc, str(barcode), sizes)

            draw_label_text(
                hdc,
                data,
                sizes,
                font_name,
                has_data_matrix,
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
