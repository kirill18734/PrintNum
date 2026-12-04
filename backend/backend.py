from flask import Flask, request, jsonify
from flask_cors import CORS

import win32ui
import win32print
import win32timezone  # модуль для компиляции, нужен для очистки очереди

app = Flask(__name__)
CORS(app)  # Включаем CORS для всего приложения

def print_text(text):
    try:
        printer = 'CHITENG-CT221B'

        # Создаем контекст принтера
        printer_dc = win32ui.CreateDC()
        printer_dc.CreatePrinterDC(printer)

        horz_res = int(30) * 8
        vert_res = int(20) * 8

        text = f"{text}."
        max_char_width = 80
        max_chars = int(horz_res / max_char_width)
        text_length = len(text)

        if text_length <= max_chars:
            height = vert_res
        else:
            scale = max_chars / text_length
            height = int(vert_res * scale)

        FONT = {
            "name": "Arial",
            "height": height,
        }

        font = win32ui.CreateFont(FONT)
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
        printer_dc.DeleteDC()

    except Exception as e:
        print('Ошибка при печати:', e)

def format_text(text):
    new_text = text.split("-")[0]
    return str(new_text)

@app.post("/print-number")
@app.post("/ozon-shelf")
def print_number_route():
    body = request.get_json(silent=True)

    if not isinstance(body, dict):
        return "OK"
    
    text = body.get("text")

    if not isinstance(text, str):
        return "OK"

    text = text.strip()

    if not text:
        return "OK"

    print_text(text)