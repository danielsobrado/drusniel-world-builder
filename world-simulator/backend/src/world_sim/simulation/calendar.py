"""Day-based calendar: day 0 is the first day of the start year."""

from typing import Any

from .contracts import CalendarDate


def date_for(day: int, start_year: int, calendar: dict[str, Any]) -> CalendarDate:
    per_month, per_year = calendar["daysPerMonth"], calendar["daysPerMonth"] * calendar["monthsPerYear"]
    year = start_year + day // per_year
    month = (day % per_year) // per_month + 1
    day_of_month = day % per_month + 1
    return CalendarDate(day=day, year=year, month=month, dayOfMonth=day_of_month, label=f"{year}-{month:02d}-{day_of_month:02d}")


def resolve_start_year(calendar: dict[str, Any], source_year: Any) -> int:
    configured = calendar.get("startYear", "source")
    if configured == "source":
        return int(source_year) if isinstance(source_year, (int, float)) else 1
    return int(configured)


def ago(days: int, calendar: dict[str, Any]) -> str:
    """How long ago, as people say it."""
    if days < 2:
        return "yesterday" if days == 1 else "today"
    month = calendar["daysPerMonth"]
    for length, unit in ((month * calendar["monthsPerYear"], "year"), (month, "month"), (1, "day")):
        if days >= length:
            count = days // length
            return f"{count} {unit}{'s' if count > 1 else ''} ago"
    raise AssertionError("a day is the shortest")
