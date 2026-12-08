"""Validate supplier catalog records without inventing sellable product codes."""

import re


NETFLIX_PLANS = {
    "1m": ("Netflix 1 tháng", 1),
    "3m": ("Netflix 3 tháng", 3),
    "6m": ("Netflix 6 tháng", 6),
    "12m": ("Netflix 12 tháng", 12),
}
_PLAN_CODE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$")


def valid_plan_code(value):
    return isinstance(value, str) and bool(_PLAN_CODE.fullmatch(value))


def normalize_product(item):
    """Return a safe descriptor, or None for an unsupported/malformed record.

    ``months`` remains the legacy Netflix storage slot. For day-based Locket
    products only ``duration_days`` expresses the actual purchased duration.
    New Locket codes are admitted solely through an explicit supplier record.
    """
    if not isinstance(item, dict):
        return None
    code, kind = item.get("plan"), item.get("product")
    if not valid_plan_code(code) or kind not in ("netflix", "locket"):
        return None
    price, stock = item.get("price"), item.get("stock")
    if type(price) is not int or price < 0 or type(stock) is not int or stock < 0:
        return None
    days = None
    if kind == "netflix":
        if code not in NETFLIX_PLANS:
            return None
        name, months = NETFLIX_PLANS[code]
        if type(item.get("months")) is not int or item["months"] != months:
            return None
    else:
        # A catalog record cannot repurpose one of the legacy Netflix codes.
        if code in NETFLIX_PLANS:
            return None
        days = item.get("days", item.get("duration_days"))
        if days is not None:
            if type(days) is not int or not 1 <= days <= 36500:
                return None
            months = 1  # compatibility column; never presented as Locket duration
        else:
            months = item.get("months")
            if type(months) is not int or months not in (1, 3, 6, 12):
                return None
        name = "Locket Gold"
    supplied_name = item.get("name")
    return {"plan_code": code, "product_type": kind, "months": months,
            "duration_days": days, "display_name": (supplied_name.strip()[:120]
                if isinstance(supplied_name, str) and supplied_name.strip() else name),
            "price": price, "stock": stock, "available": item.get("available") is True}
