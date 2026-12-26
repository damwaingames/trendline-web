# /// script
# requires-python = ">=3.15"
# dependencies = [
#     # Keep this version. Later ones use trendline-core, as this app does, so they'd only
#     # check it against itself.
#     "trendline @ git+https://github.com/damwaingames/trendline-tui@dc7a5f3d080b1e0b2305dd7b7ea01211e50e2201",
# ]
# ///
"""Save what `trendline targets --from` says about made-up histories, run in order.

uv run --locked --script scripts/past.py

It refuses a week without food on each of the 28 days before. For those, this asks the
terminal app's own code without that check, and marks the week as refused.
"""

import json
import os
import random
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path
from statistics import fmean
from tempfile import TemporaryDirectory
from typing import Any

from people import KCAL_PER_KG, PHASES, START, written
from trendline.entries import Food, WeighIn
from trendline.profile import Profile
from trendline.store import Store
from trendline.week import past_week

FILE = Path(__file__).parent.parent / "tests" / "past.json"
ABOUT = (
    "Made-up histories, and what `trendline targets --from` in trendline 0.5.1 says "
    "about each week, run in order. Nobody real is in here. scripts/past.py writes "
    "this, so don't edit it."
)


@dataclass
class Stretch:
    goal: str
    rate: float | None
    floor: int
    # In the terminal app, a break is on top of the phase, rather than a change of it.
    is_break: bool = False


@dataclass
class History:
    name: str
    unit: str
    kg: float
    tdee: float
    # How much more they burn each day than the day before.
    climb: float
    # What they eat from each day on.
    eats: dict[int, int]
    stretches: dict[int, Stretch]
    # The first day with enough logged for a week to start.
    first: int
    days: int = 182
    weighs_from: int = 0
    # How often they miss each one, and days with nothing at all.
    no_food: float = 0
    no_weight: float = 0
    away: range = range(0)


HISTORIES = [
    History(
        "logged every day",
        "kg",
        96,
        2700,
        1.5,
        {0: 2250, 63: 2700, 77: 2050, 126: 2500},
        {
            0: Stretch("lose", 0.5, 1500),
            63: Stretch("stay", None, 1500, is_break=True),
            77: Stretch("lose", 0.5, 1500),
            # Partway through a week.
            108: Stretch("lose", 0.25, 1500),
            143: Stretch("lose", 0.75, 2300),
        },
        first=28,
        weighs_from=7,
    ),
    History(
        "missed days, and logged nothing for a month",
        "lb",
        64,
        2150,
        0,
        {0: 2350, 98: 2150},
        {
            0: Stretch("gain", 0.25, 1500),
            101: Stretch("stay", None, 1500),
            150: Stretch("lose", 0.5, 1200),
        },
        first=21,
        no_food=0.2,
        no_weight=0.3,
        away=range(60, 91),
    ),
]


def day(number: int) -> date:
    return START + timedelta(days=number)


def live(history: History, seed: int) -> tuple[dict[int, float], dict[int, int]]:
    """What they weighed and ate, whatever the app would have said."""
    chance = random.Random(seed)
    kg, tdee = history.kg, history.tdee
    weights, food = {}, {}
    for n in range(history.days):
        eats = history.eats[max(on for on in history.eats if on <= n)]
        eats = round(eats + chance.gauss(0, 180))
        weighed = round(kg + chance.gauss(0, 0.4), 1)
        logs_weight = chance.random() >= history.no_weight
        logs_food = chance.random() >= history.no_food
        if n not in history.away:
            if logs_weight and n >= history.weighs_from:
                weights[n] = weighed
            if logs_food:
                food[n] = eats
        kg += (eats - tdee) / KCAL_PER_KG
        tdee += history.climb
    return weights, food


def ask(folder: str, start: date) -> tuple[Any, bool]:
    """The week it saves, and whether the command refused it."""
    done = subprocess.run(
        [Path(sys.executable).parent / "trendline", "targets", "--from", str(start)],
        env=os.environ | {"TRENDLINE_DATA_DIR": folder},
        capture_output=True,
        text=True,
        # It asks if this week starts before the last one has ended.
        input="y\n",
    )
    refused = done.returncode != 0
    with Store(Path(folder)) as store:
        if refused:
            if "Log these first" not in done.stderr:
                raise ValueError(done.stderr)
            offer = past_week(store.read(), start).offer
            if offer is None:
                raise ValueError(f"there's nothing for {start}")
            store.save_target(offer)
        return store.targets()[start], refused


def weeks(
    history: History, weights: dict[int, float], food: dict[int, int]
) -> list[dict[str, Any]]:
    found = []
    ends = [*list(history.stretches)[1:], history.days]
    with TemporaryDirectory() as folder:
        with Store(Path(folder)) as store:
            store.save(*(WeighIn(date=day(n), weight_kg=kg) for n, kg in weights.items()))
            store.save(*(Food(date=day(n), kcal=kcal) for n, kcal in food.items()))
        for (begins, stretch), end in zip(history.stretches.items(), ends, strict=True):
            with Store(Path(folder)) as store:
                if stretch.is_break:
                    subprocess.run(
                        [
                            Path(sys.executable).parent / "trendline",
                            *("breaks", "add", str(day(begins))),
                            *("--until", str(day(end - 1))),
                        ],
                        env=os.environ | {"TRENDLINE_DATA_DIR": folder},
                        check=True,
                        capture_output=True,
                    )
                else:
                    store.save_profile(
                        Profile(
                            phase=PHASES[stretch.goal],
                            rate=stretch.rate,
                            calorie_floor=stretch.floor,
                        )
                    )
            for start in range(max(begins, history.first), end, 7):
                last = min(start + 6, end - 1)
                if last == history.days - 1 and last - start < 6:
                    continue
                ate = [food[n] for n in range(start, last + 1) if n in food]
                week = {
                    "start": str(day(start)),
                    "last": str(day(last)),
                    "ate": fmean(ate) if ate else None,
                    "logged": len(ate),
                    "said": None,
                }
                if weights.keys() & {*range(start - 7, start + 1)} and food.keys() & {
                    *range(start - 7, start)
                }:
                    given, refused = ask(folder, day(start))
                    low, high = given.now.tdee_range
                    week["said"] = {
                        "refused": refused,
                        **{
                            name: value
                            for name, value in written(given).items()
                            if name in ("kcal", "limit", "without_kcal", "change_kg")
                        },
                        "tdee": given.now.tdee,
                        "low": low,
                        "high": high,
                        "mostly_guess": given.now.mostly_guess,
                    }
                found.append(week)
    return found


def about(seed: int) -> dict[str, Any]:
    history = HISTORIES[seed]
    weights, food = live(history, seed)
    return {
        "name": history.name,
        "unit": history.unit,
        "today": str(day(history.days)),
        "stretches": [
            {
                "from": str(day(begins)),
                "goal": stretch.goal,
                "rate": stretch.rate,
                "floor_kcal": stretch.floor,
            }
            for begins, stretch in history.stretches.items()
        ],
        "days": [
            {"date": str(day(n)), "weight_kg": weights.get(n), "kcal": food.get(n)}
            for n in range(history.days)
            if n in weights or n in food
        ],
        "weeks": weeks(history, weights, food),
    }


def main() -> None:
    # Nearly all of the time goes on waiting for the command.
    with ThreadPoolExecutor() as pool:
        histories = list(pool.map(about, range(len(HISTORIES))))
    every, *_ = [[week["said"] for week in each["weeks"]] for each in histories]
    if None in every or any(said["refused"] for said in every):
        raise ValueError("the command should answer for every week of the first one")
    limits = {said["limit"] for said in every}
    if limits != {None, "cap", "results", "too fast", "floor"}:
        raise ValueError(f"the first one only gets {limits}")
    text = json.dumps({"about": ABOUT, "histories": histories})
    for name in ('{"date"', '{"start"', '{"name"'):
        text = text.replace(name, f"\n{name}")
    FILE.write_text(text + "\n")


if __name__ == "__main__":
    main()
