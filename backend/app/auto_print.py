import win32ui
import win32con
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
    normal_suffix = ""
    header_text = ""
    show_header = False
    force_left_header = False
    header_bold = False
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
    """Рисует верхний колонтитул, не заходя в область Data Matrix."""

    available_w = max(1, sizes["max_allowed_w"] - reserved_right)
    font_height = max(1, int(sizes["height_px"] * 0.20))

    while font_height > 1:
        font_top = win32ui.CreateFont({
            "name": font_name,
            "height": font_height,
            "weight": win32con.FW_BOLD if is_bold else win32con.FW_NORMAL,
            "underline": 1 if is_underlined else 0,
        })
        previous_font = hdc.SelectObject(font_top)
        try:
            text_w, text_h = hdc.GetTextExtent(text)
        finally:
            hdc.SelectObject(previous_font)

        if text_w <= available_w:
            break
        font_height -= 1

    font_top = win32ui.CreateFont({
        "name": font_name,
        "height": font_height,
        "weight": win32con.FW_BOLD if is_bold else win32con.FW_NORMAL,
        "underline": 1 if is_underlined else 0,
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
    font_name="Arial", reserved_right=0, normal_suffix="",
    suffix_underlined=True
):
    """Рисует основной текст и обычный ID с подбором общего размера."""

    available_h = sizes["height_px"] - y_start - sizes["margin_y"]
    available_w = max(1, sizes["max_allowed_w"] - reserved_right)

    def select_font(height, bold, underlined):
        return win32ui.CreateFont({
            "name": font_name,
            "height": height,
            "weight": win32con.FW_BOLD if bold else win32con.FW_NORMAL,
            "underline": 1 if underlined else 0,
        })

    optimal_height = 10

    while True:
        main_font = select_font(optimal_height, is_bold, is_underlined)
        previous_font = hdc.SelectObject(main_font)
        try:
            main_width, main_height = hdc.GetTextExtent(text)
        finally:
            hdc.SelectObject(previous_font)

        suffix_width = 0
        suffix_height = 0
        if normal_suffix:
            suffix_font = select_font(optimal_height, False, suffix_underlined)
            previous_font = hdc.SelectObject(suffix_font)
            try:
                suffix_width, suffix_height = hdc.GetTextExtent(normal_suffix)
            finally:
                hdc.SelectObject(previous_font)

        total_width = main_width + suffix_width
        total_height = max(main_height, suffix_height)

        if total_width > available_w or total_height > available_h:
            optimal_height -= 1
            break

        optimal_height += 1

    main_font = select_font(optimal_height, is_bold, is_underlined)
    previous_font = hdc.SelectObject(main_font)
    try:
        main_width, main_height = hdc.GetTextExtent(text)
    finally:
        hdc.SelectObject(previous_font)

    suffix_width = 0
    suffix_height = 0
    if normal_suffix:
        suffix_font = select_font(optimal_height, False, suffix_underlined)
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
    """Генерирует Data Matrix на 25,4% крупнее прежнего и сдвигает к углу."""
    from pystrich.datamatrix import DataMatrixData, DataMatrixEncoder

    image = (
        DataMatrixEncoder(
            DataMatrixData(str(value), auto_encoding=True)
        )
        .get_pilimage(cellsize=3)
        .convert("RGB")
    )

    # Ограничения рассчитываются от реальных размеров этикетки в пикселях,
    # поэтому масштаб автоматически адаптируется к формату бумаги и DPI.
    base_code_size = min(
        int(sizes["height_px"] * 0.374),
        int(sizes["width_px"] * 0.272),
    )

    if base_code_size <= 0:
        raise ValueError("Недостаточно места для Data Matrix")

    # Повторяем прежний размер, который фактически выводился на печать,
    # и увеличиваем его суммарно на 32% (ещё на 10% относительно текущего размера), включая этикетки, где код раньше
    # ограничивался размером самой матрицы, а не размерами бумаги.
    previous_size = min(image.width, image.height, base_code_size)
    target_size = max(1, round(previous_size * 1.254))

    # Уменьшаем поля до половины стандартного отступа — код ближе к
    # верхнему правому углу, но остаётся внутри области печати.
    edge_x = max(1, sizes["margin_x"] // 2)
    edge_y = max(1, sizes["margin_y"] // 2)
    max_fitting_size = min(
        sizes["width_px"] - edge_x,
        sizes["height_px"] - edge_y,
    )
    target_size = min(target_size, max_fitting_size)

    if target_size <= 0:
        raise ValueError("Недостаточно места для Data Matrix")

    if image.size != (target_size, target_size):
        image = image.resize(
            (target_size, target_size),
            Image.Resampling.NEAREST,
        )

    x = sizes["width_px"] - edge_x - image.width
    y = edge_y

    ImageWin.Dib(image).draw(
        hdc.GetHandleOutput(),
        (x, y, x + image.width, y + image.height),
    )

    # Текст по-прежнему резервирует место справа от основного содержимого.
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
