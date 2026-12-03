"""Shared helpers for fitting text into printer-pixel rectangles."""


def find_max_fitting_font_height(max_height, fits, min_height=1):
    """Return the largest font height accepted by a monotonic fit predicate.

    fits(height) must return True when the text rendered at that height
    fits both the available width and height. Font metrics are measured by
    the caller so this helper remains independent of Windows GDI.
    """
    if max_height < min_height:
        return None

    if not fits(min_height):
        return None

    low = min_height
    high = max_height
    best = min_height

    while low <= high:
        middle = (low + high) // 2
        if fits(middle):
            best = middle
            low = middle + 1
        else:
            high = middle - 1

    return best
