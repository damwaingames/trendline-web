# /// script
# requires-python = ">=3.15"
# dependencies = [
#     # The same version as people.py, as later ones use trendline-core, like this app.
#     "trendline @ git+https://github.com/damwaingames/trendline-tui@dc7a5f3d080b1e0b2305dd7b7ea01211e50e2201",
# ]
# ///
"""Save what the terminal app's Body screen shows made-up people.

uv run --locked --script scripts/body.py

Each person logs some days, then opens the screen. Some of them log more, change a
setting or rename a scale, and look again. It also saves the size that every chart gives
on, just under and just over each of its edges.
"""

import datetime as dt
import json
import random
from dataclasses import dataclass, field
from math import isfinite
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from macros import for_web, written
from people import START, best_reading
from rich.style import Style
from trendline.body import (
    cells,
    compare_scales,
    off_by,
    scale_lines,
    scale_report,
    size_rows,
)
from trendline.entries import BodyFat, Food, Measurements, WeighIn
from trendline.planning import rename_scale, scale_names
from trendline.profile import Profile
from trendline.sizes import (
    AU_BRAS,
    DE_DRESSES,
    EU_BRAS,
    GARMENTS,
    INCH,
    OFF_CHART,
    UK_DRESSES,
    US_BRAS,
    US_DRESSES,
)
from trendline.stats import read_measured
from trendline.store import Store
from trendline.week import read_trend

FILE = Path(__file__).parent.parent / "tests" / "body.json"
ABOUT = (
    "Made-up people, and what the Body screen in trendline 0.5.1 shows them if it goes by "
    "a DEXA before an estimate, then the sizes its charts give. Nobody real is in here. "
    "scripts/body.py writes this, so don't edit it."
)
# What the web app calls each garment.
WEB = {
    "dress_size": "dress",
    "bra_size": "bra",
    "trouser_size": "trousers",
    "shirt_size": "shirt",
    "jacket_size": "jacket",
}
# The day, the method, the scale, and both ends.
type Reading = tuple[int, str, str, float, float]


@dataclass
class Visit:
    """What they do on a day, then what they see."""

    day: int
    # Any of the terminal app's settings that change.
    settings: dict[str, Any] = field(default_factory=dict)
    readings: list[Reading] = field(default_factory=list)
    # In cm, by day.
    lengths: dict[int, dict[str, float]] = field(default_factory=dict)
    # A scale's old name and its new one.
    rename: tuple[str, str] | None = None


@dataclass
class Person:
    name: str
    visits: list[Visit]
    kg: float = 84
    loses: float = 0.07
    unit: str = "kg"
    length_unit: str = "cm"
    # The first day they weigh themselves, and any others that they don't.
    weighs_from: int = 0
    unweighed: tuple[int, ...] = ()


def scale(name: str, first: int, last: int, start: float, end: float) -> list[Reading]:
    """One most days, going steadily from one reading to another."""
    days = [day for day in range(first, last + 1) if day % 4 != 3 or day == last]
    steps = max(1, last - first)
    found = [round(start + (end - start) * (day - first) / steps, 1) for day in days]
    return [
        (day, "scale", name, read, read) for day, read in zip(days, found, strict=True)
    ]


def one(day: int, method: str, low: float, high: float | None = None) -> Reading:
    return day, method, "", low, high or low


ALL = [name for name in Measurements.model_fields if name != "date"]


def every(start: float) -> dict[str, float]:
    """All of the measurements at once, each with its own number."""
    return {name: round(start + 3.7 * n, 1) for n, name in enumerate(ALL)}


def body(chest: float, waist: float, hip: float, under: float, neck: float) -> dict:
    return {
        "chest_cm": chest,
        "waist_cm": waist,
        "hip_cm": hip,
        "underbust_cm": under,
        "neck_cm": neck,
    }


FIRST = {
    "dress_size": "UK",
    "bra_size": "UK",
    "trouser_size": "in",
    "shirt_size": "in",
    "jacket_size": "UK/US",
}
SECOND = {
    "dress_size": "US",
    "bra_size": "EU",
    "trouser_size": "EU",
    "shirt_size": "cm",
    "jacket_size": "EU",
}

PEOPLE = [
    Person("hasn't logged anything but weight", [Visit(5)]),
    Person("only adds a height", [Visit(5), Visit(6, {"height_cm": 171})]),
    Person(
        "measures everything a few times",
        [
            Visit(1, {"height_cm": 168.5}, lengths={0: every(24)}),
            Visit(14, lengths={14: every(23.6)}),
            Visit(30, lengths={29: every(23.95), 30: every(23.95)}),
        ],
    ),
    Person(
        "measures everything in inches",
        [
            Visit(
                40,
                {"height_cm": 66 * INCH},
                lengths={3: every(25), 20: every(24.21), 40: every(22)},
            ),
            Visit(41, {"measurement_unit": "cm"}),
        ],
        unit="lb",
        length_unit="in",
    ),
    Person(
        "measures a waist and a hip, but never on one day",
        [
            Visit(10, lengths={2: {"waist_cm": 91}, 6: {"hip_cm": 108}}),
            Visit(11, {"height_cm": 175}),
            Visit(12, lengths={12: {"waist_cm": 90.5, "hip_cm": 108}}),
        ],
    ),
    Person(
        "measures only a hip, and has a height",
        [Visit(10, {"height_cm": 160}, lengths={4: {"hip_cm": 104}})],
    ),
    Person(
        "goes up and down through sizes",
        [
            Visit(
                60,
                FIRST,
                lengths={
                    0: body(100.4, 83.5, 108.1, 86, 38.9),
                    30: body(97.3, 80, 105.6, 83, 37.6),
                    60: body(94.6, 77.2, 103, 81, 38.2),
                },
            ),
            Visit(60, SECOND),
            Visit(60, {"dress_size": "DE/NL", "bra_size": "US"}),
            Visit(60, {"dress_size": "off", "bra_size": "AU/NZ"}),
            Visit(60, dict.fromkeys(FIRST, "off")),
        ],
    ),
    Person(
        "is past the end of some charts",
        [
            Visit(20, SECOND, lengths={5: body(170, 160, 170, 150, 60)}),
            Visit(25, lengths={25: body(130, 118, 135, 112, 46)}),
            Visit(26, lengths={26: body(60, 50, 70, 55, 30)}),
            Visit(27, FIRST),
        ],
    ),
    Person(
        "is right on the edges between sizes",
        [
            Visit(
                9,
                FIRST,
                lengths={
                    1: body(35.5 * INCH, 71, 80, 32 * INCH, 15 * INCH),
                    9: body(38 * INCH, 28.5 * INCH, 38.5 * INCH, 31 * INCH, 15.5 * INCH),
                },
            ),
            Visit(9, SECOND),
        ],
    ),
    Person(
        "has only some of what sizes need",
        [
            Visit(9, FIRST, lengths={3: {"chest_cm": 101}}),
            Visit(12, lengths={12: {"waist_cm": 88, "hip_cm": 109}}),
        ],
    ),
    Person(
        "has a scale that moves less than their DEXA suggests",
        [
            Visit(6, readings=[one(0, "dexa", 38), *scale("Bathroom", 0, 6, 41, 40.8)]),
            Visit(13, readings=scale("Bathroom", 7, 13, 40.7, 40.5)),
            Visit(14, readings=scale("Bathroom", 14, 14, 40.5, 40.5)),
            Visit(70, readings=scale("Bathroom", 15, 70, 40.5, 39)),
        ],
        loses=0.13,
    ),
    Person(
        "has a scale that barely moves, and an estimate that's a range",
        [
            Visit(
                50,
                {"lean_loss": (10, 35)},
                [one(9, "eye", 30, 36), *scale("", 0, 50, 31.2, 31.4)],
            ),
            Visit(50, {"lean_loss": (20, 20)}),
        ],
        loses=0.12,
    ),
    Person(
        "has scales that move more, the same, and the other way",
        [
            Visit(
                60,
                readings=[
                    one(20, "dexa", 33.5),
                    *scale("Gym, athlete", 1, 60, 37, 28),
                    *scale("Bathroom", 0, 60, 35, 32.4),
                    *scale("Old one", 0, 40, 30, 33),
                ],
            ),
        ],
        loses=0.09,
    ),
    Person(
        "stays the same, with scales on either side",
        [
            Visit(
                40,
                readings=[
                    one(0, "dexa", 28),
                    *scale("Low", 0, 40, 25.1, 25),
                    *scale("High", 0, 39, 30.3, 30.4),
                    *scale("Right", 0, 38, 28, 28),
                ],
            ),
        ],
        loses=0,
    ),
    Person(
        "checks scales against several DEXAs",
        [
            Visit(
                80,
                readings=[
                    one(10, "dexa", 35),
                    one(40, "dexa", 33),
                    one(41, "eye", 25, 30),
                    one(60, "dexa", 31.5),
                    # Six days from one DEXA, seven from another, and level with a third.
                    (4, "scale", "Kitchen", 36.4, 36.4),
                    (33, "scale", "Kitchen", 34, 34),
                    (57, "scale", "Kitchen", 31.2, 31.2),
                    (63, "scale", "Kitchen", 32.9, 32.9),
                    (60, "scale", "Shed", 31.5, 31.5),
                    # Someone's scale can give a range, from a file.
                    (80, "scale", "Shed", 29, 31),
                ],
            ),
        ],
    ),
    Person(
        "has readings from before their first weigh-in and after their last",
        [
            Visit(
                59,
                readings=[
                    one(3, "dexa", 34),
                    *scale("Bathroom", 5, 59, 36, 33),
                    one(58, "eye", 32, 34),
                ],
            ),
        ],
        weighs_from=20,
        unweighed=tuple(range(45, 60)),
        loses=0.11,
    ),
    Person(
        "has only a scale, then an estimate, then no use for it",
        [
            Visit(20, readings=scale("Bathroom", 2, 20, 33, 32)),
            Visit(21, readings=[one(21, "eye", 29, 31)]),
            Visit(22, {"scale_body_fat": False}),
        ],
    ),
    Person("has only a DEXA", [Visit(20, readings=[one(8, "dexa", 30.2)])]),
    Person(
        "has a scale and a DEXA, but no weight",
        [
            Visit(
                20,
                {"height_cm": 172},
                readings=[one(8, "dexa", 30.2), *scale("", 0, 20, 30, 29)],
            )
        ],
        weighs_from=99,
    ),
    Person(
        "renames scales",
        [
            Visit(
                30,
                readings=[
                    one(2, "dexa", 32),
                    *scale("Bathroom", 0, 30, 34, 33),
                    *scale("", 5, 26, 30, 29.8),
                    *scale("Gym", 8, 22, 36, 34),
                ],
            ),
            Visit(30, rename=("", "  Spare room ")),
            # None of these can be used.
            Visit(30, rename=("Gym", "bathroom")),
            Visit(30, rename=("Gym", " ")),
            Visit(30, rename=("Gym", "gym")),
            Visit(31, rename=("Bathroom", "Attic")),
            # The name's free again.
            Visit(31, rename=("gym", "Bathroom")),
        ],
    ),
]


def day_of(number: int) -> dt.date:
    return START + dt.timedelta(days=number)


def row(shown: tuple[Any, ...]) -> dict[str, str]:
    """Without a value, the last cell says what it needs instead of a date."""
    latest, last, first, when = map(str, shown)
    if not latest:
        return {"needs": when}
    return {"latest": latest, "last": last, "first": first, "date": when}


def scales(store: Store) -> dict[str, Any]:
    records = store.read()
    profile, readings = records.profile, records.body_fat
    history, _ = read_trend(records)
    said = scale_report(profile, history, readings).splitlines()[1]
    start = best_reading(readings)
    if not history or not start or not scale_names(store):
        return {"says": said, "names": scale_names(store), "each": []}
    each = []
    for found in compare_scales(profile, history, readings, start):
        lines = scale_lines(found)
        each.append(
            {
                "name": found.device,
                "first": str(found.first),
                "last": str(found.last),
                "too_soon": "too soon" in lines[1],
                "scale": list(found.scale),
                "estimate": list(found.estimate),
                "verdict": found.verdict,
                "apart": off_by(found.scale.now - found.estimate.now),
                "dexas": [
                    {"date": str(day), "apart": off_by(gap)} for day, gap in found.dexas
                ],
            }
        )
    return {
        "says": said,
        "names": scale_names(store),
        "from": {"method": start.method, "date": str(start.date)},
        "each": each,
    }


def seen(store: Store) -> dict[str, Any]:
    records = store.read()
    history, _ = read_trend(records)
    measured = read_measured(records, history)
    return {
        "measured": {
            name: row(cells(found, Style(), Style())) for name, found in measured.items()
        },
        "sizes": [
            {"garment": WEB[setting], "title": title, **row(tuple(shown))}
            for setting, title, *shown in size_rows(
                records.profile, records.measurements
            )
        ],
        "scales": scales(store),
    }


def live(person: Person, seed: int, folder: Path) -> list[dict[str, Any]]:
    chance = random.Random(seed)
    logged: dict[int, dict[str, Any]] = {}
    visits = []
    with Store(folder) as store:
        profile = Profile(
            weight_unit=person.unit, measurement_unit=person.length_unit
        )
        done = 0
        for visit in person.visits:
            profile = Profile.model_validate(
                store.profile().model_dump() | profile.model_dump() | visit.settings
            )
            store.save_profile(profile)
            for number in range(done, visit.day + 1):
                day = logged.setdefault(number, {})
                if number >= person.weighs_from and number not in person.unweighed:
                    noise = chance.gauss(0, 0.4)
                    kg = round(person.kg - person.loses * number + noise, 1)
                    store.save(WeighIn(date=day_of(number), weight_kg=kg))
                    day["weight_kg"] = kg
                kcal = round(chance.gauss(2200, 120))
                store.save(Food(date=day_of(number), kcal=kcal))
                day["kcal"] = kcal
            done = visit.day + 1
            for number, method, device, low, high in visit.readings:
                fat = {"method": method, "device": device, "low": low, "high": high}
                store.save(BodyFat(date=day_of(number), **fat))
                logged.setdefault(number, {}).setdefault("body_fat", []).append(fat)
            for number, lengths in visit.lengths.items():
                store.save(Measurements(date=day_of(number), **lengths))
                logged.setdefault(number, {}).update(lengths)
            renamed = None
            if visit.rename:
                old, new = visit.rename
                renamed = {"from": old, "to": new, "refused": False}
                try:
                    rename_scale(store, old, new)
                except ValueError:
                    renamed["refused"] = True
            visits.append(
                {
                    "day": visit.day,
                    "settings": {
                        **for_web(profile),
                        "unit": profile.weight_unit,
                        "length_unit": profile.measurement_unit,
                        "sizes": {
                            name: None if system == "off" else system
                            for setting, name in WEB.items()
                            for system in [getattr(profile, setting)]
                        },
                    },
                    "days": written(logged),
                    "rename": renamed,
                    "seen": seen(store),
                }
            )
            logged = {}
    return visits


def near(edges: tuple[float, ...], cm_per_unit: float) -> list[float]:
    """In cm: each edge, just under it and just over it, and well past both ends."""
    known = [edge for edge in edges if isfinite(edge) and edge > 0]
    found = [edge + by for edge in known for by in (-0.01, 0, 0.01)]
    found += [known[0] / 2, known[-1] * 1.2]
    return [cm * cm_per_unit for cm in found if 0 < cm * cm_per_unit < 500]


def cases() -> list[dict[str, Any]]:
    """What to measure for each chart, and the size it gives."""
    dresses = {"UK": UK_DRESSES, "US": US_DRESSES, "DE/NL": DE_DRESSES}
    bras = {"EU": EU_BRAS, "US": US_BRAS, "AU/NZ": AU_BRAS}
    found = []
    for garment in GARMENTS:
        for system, size in garment.charts.items():
            taken: list[dict[str, float]] = []
            if garment.setting == "dress_size":
                chart = dresses[system]
                names = ("chest_cm", "waist_cm", "hip_cm")
                # One of them is near an edge, and the others are small.
                small = {
                    name: (edges[0] + 0.1) * chart.cm_per_unit
                    for name, (_, edges) in zip(names, chart.lengths, strict=True)
                }
                for name, (_, edges) in zip(names, chart.lengths, strict=True):
                    for cm in near(edges, chart.cm_per_unit):
                        taken.append(small | {name: cm})
                taken += [dict.fromkeys(names, 40.0), {"chest_cm": 90, "hip_cm": 100}]
            elif garment.setting == "bra_size" and system in bras:
                chart = bras[system]
                per = chart.cm_per_unit
                bands, cups = chart.bands.edges, chart.cups.edges
                middle = (bands[4] + bands[5]) / 2 * per
                for cm in near(bands, per):
                    chest = cm + 14 if per == 1 else cm + 4 * per
                    taken.append({"underbust_cm": cm, "chest_cm": chest})
                for cm in near(cups, per):
                    taken.append({"underbust_cm": middle, "chest_cm": middle + cm})
                taken.append({"underbust_cm": middle, "chest_cm": middle - 5})
            elif garment.setting == "bra_size":
                # It has a band for every 2 inches, and a cup for each inch after half of one.
                for cm in near(tuple(range(27, 45, 2)), INCH):
                    taken.append({"underbust_cm": cm, "chest_cm": cm + 4 * INCH})
                for cm in near(tuple(n + 0.5 for n in range(15)), INCH):
                    taken.append({"underbust_cm": 90, "chest_cm": 90 + cm})
                taken.append({"underbust_cm": 90, "chest_cm": 85})
            else:
                (name,) = garment.measured
                chart = size.args[0]
                ((_, edges),) = chart.lengths
                taken += [{f"{name}_cm": cm} for cm in near(edges, chart.cm_per_unit)]
            for lengths in taken:
                worn = size(Measurements(date=START, **lengths))
                found.append(
                    {
                        "garment": WEB[garment.setting],
                        "system": system,
                        "taken": lengths,
                        "size": "no size" if worn is OFF_CHART else worn,
                    }
                )
    return found


def main() -> None:
    people = []
    for seed, person in enumerate(PEOPLE):
        with TemporaryDirectory() as folder:
            visits = live(person, seed, Path(folder))
        people.append({"name": person.name, "visits": visits})
    every = [each for p in people for v in p["visits"] for each in v["seen"]["scales"]["each"]]
    verdicts = {each["verdict"] for each in every if not each["too_soon"]}
    if verdicts != {"opposite", "same", "barely", "less", "more"}:
        raise ValueError(f"these people only get {verdicts}")
    text = json.dumps({"about": ABOUT, "people": people, "charts": cases()})
    for name in ('{"name": "', '{"day"', '{"garment"'):
        text = text.replace(name, f"\n{name}")
    FILE.write_text(text + "\n")


if __name__ == "__main__":
    main()
