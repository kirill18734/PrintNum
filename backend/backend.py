from flask import Flask, request
from flask_cors import CORS

import win32ui
import win32print
import win32timezone  # модуль для совместимости с pywin32

app = Flask(__name__)
CORS(app)

PRINTER = "CHITENG-CT221B"
EXCLUDED_PHRASES = ("прямой поток", "продавцу", "возврат")


def format_text(text):
    """Отсекает служебные строки и убирает часть после первого дефиса."""
    normalized = text.lower()

    if any(phrase in normalized for phrase in EXCLUDED_PHRASES):
        return None

    if "-" in text:
        return text.split("-", 1)[0].strip()

    return text.strip()


def print_text(text):
    printer_dc = None

    try:
        printer_dc = win32ui.CreateDC()
        printer_dc.CreatePrinterDC(PRINTER)

        horz_res = 30 * 8
        vert_res = 20 * 8

        text = f"{text}."
        max_char_width = 80
        max_chars = int(horz_res / max_char_width)
        text_length = len(text)

        if text_length <= max_chars:
            height = vert_res
        else:
            height = int(vert_res * max_chars / text_length)

        font = win32ui.CreateFont({
            "name": "Arial",
            "height": height,
            "underline": True,
        })
        printer_dc.SelectObject(font)

        text_width, text_height = printer_dc.GetTextExtent(text)
        x = (horz_res - text_width) // 2
        y = (vert_res - text_height) // 2

        print(f"Отправил на распечатку: '{text}'")

        printer_dc.StartDoc(f"Ячейка {text}")
        printer_dc.StartPage()
        printer_dc.TextOut(x, y, text)
        printer_dc.EndPage()
        printer_dc.EndDoc()

    except Exception as e:
        print("Ошибка при печати:", e)
        raise

    finally:
        if printer_dc:
            try:
                printer_dc.DeleteDC()
            except Exception:
                pass


@app.get("/")
def health_check():
    return {"status": True}


@app.post("/print-number")
@app.post("/ozon-shelf")
def print_number_route():
    body = request.get_json(silent=True)

    if not isinstance(body, dict):
        return "OK"

    text = body.get("text")

    if not isinstance(text, str):
        return "OK"

    text = format_text(text)

    if not text:
        return "OK"

    try:
        print_text(text)
        return "OK"
    except Exception:
        app.logger.exception("Ошибка автоматической печати")
        return {"error": "Ошибка печати"}, 500


if __name__ == "__main__":
    app.run()
