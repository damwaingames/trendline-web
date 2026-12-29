# /// script
# requires-python = ">=3.15"
# dependencies = [
#     # 0.7.0
#     "trendline @ git+https://github.com/damwaingames/trendline-tui@a8aa7eb9a6aedbb71f1c26af446631512317a885",
# ]
# ///
"""Save the feedback files that the terminal app writes for made-up people.

uv run --locked --script scripts/feedback.py

It runs `trendline feedback` itself, and only ever opens a temporary folder.
"""

import datetime as dt
import json
import os
import random
import subprocess
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from trendline.entries import Food, WeighIn
from trendline.profile import KG_PER, Profile
from trendline.store import Store

FILE = Path(__file__).parent.parent / "tests" / "feedback.json"
ABOUT = (
    "Made-up people, and the file that `trendline feedback` in the terminal app's 0.7.0 "
    "writes for them. Nobody real is in here. scripts/feedback.py writes this, so don't "
    "edit it."
)
START = dt.date(2024, 1, 1)
KCAL_PER_KG = 7700

Day = Callable[[int], bool]


@dataclass
class Person:
    name: str
    days: int
    kg: float = 90
    tdee: float = 2600
    # How far under their TDEE they eat.
    under: Callable[[int], float] = lambda n: 400
    weighs: Day = lambda n: True
    logs: Day = lambda n: True
    # How much more they eat on days they don't log.
    more_unlogged: float = 0
    # What they weigh plus this is what they log.
    wrong_by: Callable[[int], float] = lambda n: 0
    unit: str = "kg"


PEOPLE = [
    Person("logs everything for 26 weeks", 26 * 7),
    Person("has just enough logged", 106),
    Person("is a day short of enough", 105),
    Person("logs everything for 104 weeks", 104 * 7, kg=61, tdee=2050),
    Person(
        "goes on an 800 kcal diet for 12 weeks, then has breaks from a slower one",
        420,
        kg=118,
        tdee=3000,
        under=lambda n: 0 if n < 60 else 2200 if n < 144 else 0 if n % 90 < 14 else 450,
    ),
    Person("only logs weight", 120, logs=lambda n: False),
    Person("only logs food", 120, weighs=lambda n: False),
    Person(
        "weighs in two or three times a week, and logs food on half of days",
        393,
        weighs=lambda n: n % 7 in ((0, 3) if n % 14 < 7 else (0, 2, 4)),
        logs=lambda n: n % 2 == 0,
    ),
    Person(
        "mistypes weigh-ins twice, then gets another scale",
        400,
        wrong_by=lambda n: {150: 9, 151: -40}.get(n, 0) + 8 * (n >= 280),
        unit="lb",
    ),
    Person(
        "stops logging for weeks, and eats more on days they don't log",
        500,
        weighs=lambda n: n >= 9 and not 100 <= n < 121 and not 300 <= n < 380,
        logs=lambda n: n % 7 < 5 and not 110 <= n < 160 and not 300 <= n < 370,
        more_unlogged=900,
    ),
]


def entries(person: Person, seed: int) -> list[tuple[float | None, float | None]]:
    """What they log each day, in kg and kcal."""
    chance = random.Random(seed)
    kg, size = person.kg, KG_PER[person.unit]
    found = []
    for n in range(person.days):
        weighed = round((kg + chance.gauss(0, 0.5) + person.wrong_by(n)) / size, 1)
        ate = round(chance.gauss(person.tdee - person.under(n), 180))
        logs = person.logs(n)
        found.append(
            (weighed * size if person.weighs(n) else None, ate if logs else None)
        )
        ate += 0 if logs else person.more_unlogged
        kg += (ate - person.tdee) / KCAL_PER_KG
    return found


def feedback(
    days: list[tuple[float | None, float | None]], profile: Profile | None = None
) -> dict[str, Any]:
    """The terminal app's file, or what it says if it doesn't write one."""
    with TemporaryDirectory() as folder:
        with Store(Path(folder)) as store:
            store.save_profile(profile or Profile())
            for n, (kg, kcal) in enumerate(days):
                date = START + dt.timedelta(days=n)
                if kg is not None:
                    store.save(WeighIn(date=date, weight_kg=kg))
                if kcal is not None:
                    store.save(Food(date=date, kcal=kcal))
        path = Path(folder) / "feedback.toml"
        ran = subprocess.run(
            [Path(sys.executable).parent / "trendline", "feedback", path],
            env=os.environ | {"TRENDLINE_DATA_DIR": folder},
            capture_output=True,
            text=True,
        )
        if path.exists():
            return {"file": path.read_text()}
        return {"says": ran.stderr.strip()}


def main() -> None:
    people = []
    for seed, person in enumerate(PEOPLE):
        days = entries(person, seed)
        people.append(
            {
                "name": person.name,
                "unit": person.unit,
                "weight_kg": [kg for kg, _ in days],
                "kcal": [kcal for _, kcal in days],
                **feedback(days),
            }
        )
    # One line for each person, so that a change is easy to see.
    text = json.dumps({"about": ABOUT, "first_day": str(START), "people": people})
    FILE.write_text(text.replace('{"name"', '\n{"name"') + "\n")


if __name__ == "__main__":
    main()
