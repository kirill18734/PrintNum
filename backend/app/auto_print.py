import win32ui
import win32con
import win32gui

from app.datamatrix_svg import generate_data_matrix_svg

from app.config import load_config
from app.resources import resource_session
from app.resources.fonts import get_configured_font_name
from app.resources.backgrounds import draw_background
from app.utils import clear_printer_queue, find_excluded_rule, calculate_dimensions
from app.text_layout import find_max_fitting_font_height


def prepare_label_data(text, config, shelf_mode=False):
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
    normal_suffix = ""
    header_text = ""
    show_header = False
    force_left_header = False
    header_bold = False
    is_bold = bold

    is_ozon_shelf = text.casefold().startswith("ozon полка")

    if shelf_mode and not is_ozon_shelf:
        # Для остальных запросов /ozon-shelf сохраняем исходный текст целиком.
        main_text = f"П-{text}"

    elif is_ozon_shelf and (shelf_mode or raw_main.strip().casefold() == "ozon полка"):
        # Существующее преобразование Ozon Полка -1 -> П-1.
        main_text = f"П-{raw_header}"

    else:
        main_text_val = int(raw_main) if raw_main.isdigit() else 0
        is_kgt = raw_main.upper() == "КГТ"

        is_swapped = (
                (expand > 0 and main_text_val >= expand)
                or is_kgt
        )

        if is_swapped:
            # Основной номер переносится в верхний колонтитул,
            # а ID остаётся в центральной области обычным шрифтом.
            main_text = raw_header
            header_text = f"{raw_main}-"
            show_header = True
            force_left_header = True
            header_bold = bold
            is_bold = False

        else:
            # Основной номер и ID рисуются раздельно, чтобы
            # настройка жирности не затрагивала ID.
            main_text = raw_main
            if raw_header and id_num:
                normal_suffix = f"-{raw_header}"

    return {
        "main_text": main_text,
        "normal_suffix": normal_suffix,
        "header_text": header_text,
        "show_header": show_header,
        "force_left_header": force_left_header,
        "header_bold": header_bold,
        "is_bold": is_bold,
    }


def draw_header(
    hdc, text, sizes, force_left, font_name="Arial", is_bold=False,
    is_underlined=False, reserved_right=0
):
    """Рисует верхний колонтитул, вписывая его в доступную верхнюю область."""

    available_w = max(0, sizes["max_allowed_w"] - reserved_right)
    max_height = max(1, int(sizes["height_px"] * 0.20))

    def create_font(height):
        return win32ui.CreateFont({
            "name": font_name,
            "height": height,
            "weight": win32con.FW_BOLD if is_bold else win32con.FW_NORMAL,
            "underline": 1 if is_underlined else 0,
        })

    def fits(height):
        font = create_font(height)
        previous_font = hdc.SelectObject(font)
        try:
            text_w, text_h = hdc.GetTextExtent(text)
            return text_w <= available_w and text_h <= max_height
        finally:
            hdc.SelectObject(previous_font)

    optimal_height = find_max_fitting_font_height(max_height, fits)
    if optimal_height is None:
        raise ValueError("Заголовок не помещается на выбранной этикетке")

    font = create_font(optimal_height)
    previous_font = hdc.SelectObject(font)
    try:
        text_w, text_h = hdc.GetTextExtent(text)
    finally:
        hdc.SelectObject(previous_font)

    x = (
        sizes["margin_x"]
        if force_left
        else sizes["width_px"] - sizes["margin_x"] - reserved_right - text_w
    )
    y = sizes["margin_y"]
    hdc.TextOut(x, y, text)
    return y + text_h


def draw_main_text(
    hdc, text, sizes, y_start,
    is_underlined, is_bold,
    font_name="Arial", reserved_right=0, normal_suffix="",
    suffix_underlined=True
):
    """Подбирает максимальный размер для основного текста и ID в общей строке."""

    available_h = sizes["height_px"] - y_start - sizes["margin_y"]
    available_w = sizes["max_allowed_w"] - reserved_right
    if available_h <= 0 or available_w <= 0:
        raise ValueError("Для текста не осталось доступной области этикетки")

    max_height = max(1, available_h)

    def create_font(height, bold, underlined):
        return win32ui.CreateFont({
            "name": font_name,
            "height": height,
            "weight": win32con.FW_BOLD if bold else win32con.FW_NORMAL,
            "underline": 1 if underlined else 0,
        })

    def measure(height):
        main_font = create_font(height, is_bold, is_underlined)
        previous_font = hdc.SelectObject(main_font)
        try:
            main_width, main_height = hdc.GetTextExtent(text)
        finally:
            hdc.SelectObject(previous_font)

        suffix_width = 0
        suffix_height = 0
        if normal_suffix:
            suffix_font = create_font(height, False, suffix_underlined)
            previous_font = hdc.SelectObject(suffix_font)
            try:
                suffix_width, suffix_height = hdc.GetTextExtent(normal_suffix)
            finally:
                hdc.SelectObject(previous_font)

        return (
            main_width + suffix_width,
            max(main_height, suffix_height),
        )

    optimal_height = find_max_fitting_font_height(
        max_height,
        lambda height: (
            measure(height)[0] <= available_w
            and measure(height)[1] <= available_h
        ),
    )
    if optimal_height is None:
        raise ValueError("Текст не помещается на выбранной этикетке")

    main_font = create_font(optimal_height, is_bold, is_underlined)
    previous_font = hdc.SelectObject(main_font)
    try:
        main_width, main_height = hdc.GetTextExtent(text)
    finally:
        hdc.SelectObject(previous_font)

    suffix_font = None
    suffix_width = 0
    suffix_height = 0
    if normal_suffix:
        suffix_font = create_font(optimal_height, False, suffix_underlined)
        previous_font = hdc.SelectObject(suffix_font)
        try:
            suffix_width, suffix_height = hdc.GetTextExtent(normal_suffix)
        finally:
            hdc.SelectObject(previous_font)

    total_width = main_width + suffix_width
    total_height = max(main_height, suffix_height)
    x = sizes["margin_x"] + (available_w - total_width) // 2
    y = y_start + (available_h - total_height) // 2

    previous_font = hdc.SelectObject(main_font)
    try:
        hdc.TextOut(x, y, text)
    finally:
        hdc.SelectObject(previous_font)

    if normal_suffix:
        previous_font = hdc.SelectObject(suffix_font)
        try:
            hdc.TextOut(x + main_width, y, normal_suffix)
        finally:
            hdc.SelectObject(previous_font)

    return optimal_height


def draw_data_matrix(hdc, value, sizes):
    """Рисует Data Matrix из SVG-модулей без растягивания растрового изображения."""
    svg, symbol_width, symbol_height, modules = generate_data_matrix_svg(value)

    # SVG задаёт геометрию в единицах модулей. Для физической печати
    # выбираем один целый размер модуля в пикселях принтера.
    max_width = int(sizes["width_px"] * 0.305)
    max_height = int(sizes["height_px"] * 0.419)

    module_size = min(
        max_width // symbol_width,
        max_height // symbol_height,
    )

    if module_size < 1:
        raise ValueError("Недостаточно места для Data Matrix")

    image_width = symbol_width * module_size
    image_height = symbol_height * module_size

    x = sizes["width_px"] - sizes["margin_x"] - image_width
    y = sizes["margin_y"]

    # SVG содержит только прямоугольные чёрные участки модулей.
    # Рисуем эти векторные участки непосредственно через GDI,
    # не передавая изображение через растровый resize/thumbnail.
    brush = win32gui.CreateSolidBrush(0)
    try:
        hdc_handle = hdc.GetHandleOutput()
        for module_x, module_y, module_w, module_h in modules:
            left = x + module_x * module_size
            top = y + module_y * module_size
            right = left + module_w * module_size
            bottom = top + module_h * module_size

            win32gui.FillRect(
                hdc_handle,
                (left, top, right, bottom),
                brush,
            )
    finally:
        win32gui.DeleteObject(brush)

    # В SVG уже учтена quiet zone. Возвращаем фактическую ширину кода
    # плюс небольшой промежуток, чтобы текст не пересекался с ним.
    return image_width + max(1, sizes["margin_x"] // 2)

def print_text(text, barcode=None, on_prepared=None, shelf_mode=False):
    """Главная функция автоматической печати.

    on_prepared вызывается после подготовки текста и до отправки этикетки на печать.
    """
    config = load_config()

    # Сначала загружаем выбранный шрифт в кеш и фиксируем его для этого задания.
    # Это выполняется до подготовки и отправки задания в очередь печати.
    with resource_session():
        font_name = get_configured_font_name(config.get("font"), "auto")

    data = None
    if shelf_mode:
        data = prepare_label_data(text, config, shelf_mode=True)

        # Передаём UI преобразованный текст даже для исключённых заданий.
        if on_prepared is not None:
            on_prepared(data["main_text"])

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

    if data is None:
        data = prepare_label_data(text, config)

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
                    is_bold=data["header_bold"],
                    is_underlined=False,
                    reserved_right=reserved_right,
                )

            opt_h = draw_main_text(
                hdc,
                text=data["main_text"],
                sizes=sizes,
                y_start=y_start_center,
                is_bold=data["is_bold"],
                font_name=font_name,
                reserved_right=reserved_right,
                normal_suffix=data["normal_suffix"],
                suffix_underlined=not data["is_bold"],
                is_underlined=True,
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
