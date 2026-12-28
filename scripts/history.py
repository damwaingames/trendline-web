# /// script
# requires-python = ">=3.15"
# dependencies = [
#     # 0.6.0
#     "trendline @ git+https://github.com/damwaingames/trendline-tui@a48edf350f3e078107ed4d537515bb10735af6a0",
# ]
# ///
"""Write a CSV file with the terminal app, and what it shows for the same entries.

uv run --locked --script scripts/history.py

The entries are made up, and it only ever opens a temporary folder.
"""

import json
import os
import random
import subprocess
import sys
from datetime import timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

from people import START, Person, profile, shown, written
from trendline.entries import BodyFat, Entry, Food, Measurements, WeighIn
from trendline.profile import CM_PER, KG_PER
from trendline.store import Store
from trendline.week import eats_more_unlogged, this_week

TESTS = Path(__file__).parent.parent / "tests"
ABOUT = (
    "What trendline 0.6.0 shows for the made-up entries in history.csv. Nobody real is "
    "in here. scripts/history.py writes both, so don't edit them."
)
PERSON = Person("", 82, 2600, {0: ("lose", 0.5, 1500)})
DAYS = 36
NO_WEIGHT = {0, 1, 2, 9, 16, 17, 30}
NO_FOOD = {5, 13, 17, 30, 35}
MISTYPED = 20
IN_LB = 11
PART_KCAL = {4: 0.4, 12: 0.75, 22: 0.25}


def entries() -> list[Entry]:
    chance = random.Random(18)
    found: list[Entry] = []
    for number in range(DAYS):
        day = START + timedelta(days=number)
        if number not in NO_WEIGHT:
            kg = round(82 - number * 0.06 + chance.gauss(0, 0.4), 1)
            if number == MISTYPED:
                kg += 9
            if number == IN_LB:
                kg = 179.6 * KG_PER["lb"]
            found.append(WeighIn(date=day, weight_kg=kg))
        if number not in NO_FOOD:
            kcal = round(chance.gauss(2150, 120)) + PART_KCAL.get(number, 0)
            macros = {}
            if number % 3:
                macros = {
                    "protein_g": 120.5,
                    "fat_g": 70,
                    "carbs_g": 240,
                    "fibre_g": 28,
                }
            found.append(Food(date=day, kcal=kcal, **macros))
    # Day 17 only has these two, and day 30 only has measurements.
    for number in (6, 17):
        day = START + timedelta(days=number)
        found.append(
            BodyFat(date=day, method="scale", device="Bathroom, up", low=31, high=31)
        )
        found.append(BodyFat(date=day, method="eye", low=28, high=32))
    for number in (6, 30):
        day = START + timedelta(days=number)
        found.append(Measurements(date=day, waist_cm=88, left_upper_arm_cm=31.5))
    # One of everything, with two scales, and lengths that were typed in inches.
    day = START + timedelta(days=34)
    found.append(BodyFat(date=day, method="dexa", low=30.25, high=30.25))
    for device, low in (('Gym, "athlete"', 27.4), ("", 31.9)):
        found.append(
            BodyFat(date=day, method="scale", device=device, low=low, high=low)
        )
    lengths = [name for name in Measurements.model_fields if name.endswith("_cm")]
    inches = {name: (12 + n * 1.3) * CM_PER["in"] for n, name in enumerate(lengths)}
    found.append(Measurements(date=day, **inches))
    # Food with no calories.
    found.append(Food(date=START + timedelta(days=35), protein_g=0, fibre_g=0.1 + 0.2))
    return found


def kept(found: list[Entry]) -> list[dict[str, object]]:
    """The same entries, the way the web app saves them."""
    days: dict[str, dict[str, object]] = {}
    readings: dict[str, list[dict[str, object]]] = {}
    for entry in found:
        date = str(entry.date)
        day = days.setdefault(date, {"weight_kg": None, "kcal": None})
        values = entry.model_dump(exclude_none=True, exclude={"date"})
        if isinstance(entry, BodyFat):
            readings.setdefault(date, []).append(values)
        else:
            day |= values
    for date, all_day in readings.items():
        all_day.sort(key=lambda fat: (fat["method"], fat["device"]))
        days[date]["body_fat"] = all_day
    return [{"date": date, **days[date]} for date in sorted(days)]


def main() -> None:
    today = START + timedelta(days=DAYS - 1)
    made_up = entries()
    file = TESTS / "history.csv"
    file.unlink(missing_ok=True)
    with TemporaryDirectory() as folder:
        with Store(Path(folder)) as store:
            store.save_profile(profile(PERSON, 0))
            store.save(*made_up)
            found = this_week(store.read(), today)
        subprocess.run(
            [Path(sys.executable).parent / "trendline", "export", file],
            env=os.environ | {"TRENDLINE_DATA_DIR": folder},
            check=True,
        )
    if found.offer is None:
        raise ValueError("this person doesn't get a target")
    terminal = {
        "about": ABOUT,
        "today": str(today),
        "days": kept(made_up),
        **shown(found),
        "offer": written(found.offer),
        "mention": eats_more_unlogged(found),
    }
    (TESTS / "history.json").write_text(json.dumps(terminal, indent=2) + "\n")


if __name__ == "__main__":
    main()
