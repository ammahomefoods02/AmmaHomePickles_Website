from decimal import Decimal, InvalidOperation, ROUND_HALF_UP


def round_rupees(value) -> float:
    """Round an INR amount to paise using commercial half-up rounding."""
    try:
        amount = Decimal(str(value))
        if not amount.is_finite():
            raise ValueError("Amount must be finite.")
        return float(amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError("Invalid INR amount.") from exc


def rupees_to_paise(value) -> int:
    """Convert INR to paise without binary-float truncation."""
    rounded = Decimal(str(round_rupees(value))).quantize(Decimal("0.01"))
    if rounded < 0:
        raise ValueError("Amount cannot be negative.")
    return int(rounded * 100)
