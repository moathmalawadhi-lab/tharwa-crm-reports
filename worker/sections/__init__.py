"""Section kinds the worker knows how to run. A new kind = a new module with run(start, end, report, section)."""
from . import deaths, insiders

KINDS = {
    "deaths": deaths.run,
    "insiders": insiders.run,
}
