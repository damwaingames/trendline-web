# /// script
# requires-python = ">=3.15"
# dependencies = [
#     # 0.6.0
#     "trendline @ git+https://github.com/damwaingames/trendline-tui@a48edf350f3e078107ed4d537515bb10735af6a0",
# ]
# ///
"""Write a file like MacroFactor's Granular Export, and what the terminal app reads from it.

uv run --locked --script scripts/macrofactor.py

The entries are made up, and it never opens anyone's data.
"""

import json
import random
from datetime import datetime, time, timedelta
from io import BytesIO

from history import TESTS, kept
from openpyxl import Workbook
from people import START
from trendline.files import read

ABOUT = (
    "What trendline 0.6.0 reads from the made-up entries in macrofactor.xlsx. Nobody "
    "real is in here. scripts/macrofactor.py writes both, so don't edit them."
)
DAYS = 40
NO_WEIGHT = {0, 3, 4, 15, 28}
NO_FOOD = {8, 15, 21}
ZERO_KCAL = {12, 28, 33}
NO_FAT_PERCENT = {1, 10, 11, 25}


class Streamed(BytesIO):
    """MacroFactor writes each size after what it's for, as zipfile does for a stream."""

    def tell(self) -> int:
        raise OSError


def sheets() -> dict[str, list[list[object]]]:
    chance = random.Random(6)
    food: list[list[object]] = []
    fibre: list[list[object]] = []
    weights: list[list[object]] = []
    trend: list[list[object]] = []
    burned: list[list[object]] = []
    for number in range(DAYS):
        day = datetime.combine(START + timedelta(days=number), time())
        if number not in NO_FOOD:
            kcal = 0 if number in ZERO_KCAL else round(chance.gauss(2250, 130), 1)
            # Today isn't over.
            if number == DAYS - 1:
                kcal = 640.5
            food.append([day, kcal, 70.2, 240, 120.5])
            fibre.append([day, 28.1, None])
        if number not in NO_WEIGHT:
            fat = None if number in NO_FAT_PERCENT else 31.5
            kg = round(76 - number * 0.05 + chance.gauss(0, 0.4), 2)
            weights.append([day, kg, fat])
        trend.append([day, 55])
        burned.append([day, 5555])
    return {
        "Expenditure": [["Date", "Expenditure"], *burned],
        "Weight Trend": [["Date", "Trend Weight (kg)"], *trend],
        "Calories & Macros": [
            ["Date", "Calories (kcal)", "Fat (g)", "Carbs (g)", "Protein (g)"],
            *food,
        ],
        "Micronutrients": [["Date", "Fiber (g)", "Alcohol (g)"], *fibre],
        "Scale Weight": [["Date", "Weight (kg)", "Fat Percent"], *weights],
    }


def main() -> None:
    book = Workbook()
    del book["Sheet"]
    for title, rows in sheets().items():
        sheet = book.create_sheet(title)
        for row in rows:
            sheet.append(row)
    file = TESTS / "macrofactor.xlsx"
    streamed = Streamed()
    book.save(streamed)
    file.write_bytes(streamed.getvalue())
    entries, _, _ = read(file)
    terminal = {
        "about": ABOUT,
        "today": str(START + timedelta(days=DAYS - 1)),
        "days": kept(entries),
    }
    (TESTS / "macrofactor.json").write_text(json.dumps(terminal, indent=2) + "\n")


if __name__ == "__main__":
    main()
