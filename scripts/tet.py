"""The first day of the lunar new year, 2025-2100, in three time zones.

    python scripts/tet.py            write src-tauri/src/care/tet_table.rs
    python scripts/tet.py --check    compare with dates published in advance

The lunar calendar is astronomical: a month starts on the day of a new moon,
and the 11th month is the one holding the winter solstice. *Which day* a new
moon falls on depends on the time zone, which is why Vietnam (GMT+7), China
(GMT+8) and Korea (GMT+9) usually agree and sometimes do not: in 1985 Vietnam's
Tet came a whole month before China's, and in 2007 and 2030 a day before.

Astronomy after Jean Meeus, "Astronomical Algorithms" (1998), in the form Ho
Ngoc Duc published for the Vietnamese calendar. Only the first day of the year
is kept: the day before is the last of the old year, and the full moon fifteen
days later closes the festival, so one date a year is everything the app needs.

No dependency on purpose: a lunar calendar library is megabytes, and the ones
that exist compute China's calendar (GMT+8) and call it everyone's.
"""

import math
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

ZONES = (7, 8, 9)
FIRST, LAST = 2025, 2100


def jd_from_date(d: date) -> int:
    a = (14 - d.month) // 12
    y = d.year + 4800 - a
    m = d.month + 12 * a - 3
    return d.day + (153 * m + 2) // 5 + 365 * y + y // 4 - y // 100 + y // 400 - 32045


def date_from_jd(jd: int) -> date:
    return date(2000, 1, 1) + timedelta(days=jd - jd_from_date(date(2000, 1, 1)))


def new_moon(k: int) -> float:
    """Julian day of the k-th new moon after 1900-01-01 (Meeus, ch. 49)."""
    t = k / 1236.85
    t2, t3 = t * t, t * t * t
    dr = math.pi / 180
    jd = 2415020.75933 + 29.53058868 * k + 0.0001178 * t2 - 0.000000155 * t3
    jd += 0.00033 * math.sin((166.56 + 132.87 * t - 0.009173 * t2) * dr)
    m = 359.2242 + 29.10535608 * k - 0.0000333 * t2 - 0.00000347 * t3
    mpr = 306.0253 + 385.81691806 * k + 0.0107306 * t2 + 0.00001236 * t3
    f = 21.2964 + 390.67050646 * k - 0.0016528 * t2 - 0.00000239 * t3
    c = (0.1734 - 0.000393 * t) * math.sin(m * dr) + 0.0021 * math.sin(2 * dr * m)
    c += -0.4068 * math.sin(mpr * dr) + 0.0161 * math.sin(dr * 2 * mpr)
    c += -0.0004 * math.sin(dr * 3 * mpr)
    c += 0.0104 * math.sin(dr * 2 * f) - 0.0051 * math.sin(dr * (m + mpr))
    c += -0.0074 * math.sin(dr * (m - mpr)) + 0.0004 * math.sin(dr * (2 * f + m))
    c += -0.0004 * math.sin(dr * (2 * f - m)) - 0.0006 * math.sin(dr * (2 * f + mpr))
    c += 0.0010 * math.sin(dr * (2 * f - mpr)) + 0.0005 * math.sin(dr * (2 * mpr + m))
    if t < -11:
        delta_t = 0.001 + 0.000839 * t + 0.0002261 * t2 - 0.00000845 * t3 - 0.000000081 * t * t3
    else:
        delta_t = -0.000278 + 0.000265 * t + 0.000262 * t2
    return jd + c - delta_t


def sun_longitude(jdn: float) -> float:
    """The sun's apparent longitude in radians, 0..2pi (Meeus, ch. 25)."""
    t = (jdn - 2451545.0) / 36525
    t2 = t * t
    dr = math.pi / 180
    m = 357.52910 + 35999.05030 * t - 0.0001559 * t2 - 0.00000048 * t * t2
    l0 = 280.46645 + 36000.76983 * t + 0.0003032 * t2
    dl = (1.914600 - 0.004817 * t - 0.000014 * t2) * math.sin(dr * m)
    dl += (0.019993 - 0.000101 * t) * math.sin(dr * 2 * m) + 0.000290 * math.sin(dr * 3 * m)
    lon = (l0 + dl) * dr
    return lon - math.pi * 2 * math.floor(lon / (math.pi * 2))


def new_moon_day(k: int, tz: int) -> int:
    return math.floor(new_moon(k) + 0.5 + tz / 24)


def sun_sector(day: int, tz: int) -> int:
    """Which of the twelve 30-degree sectors the sun is in at local midnight."""
    return math.floor(sun_longitude(day - 0.5 - tz / 24) / math.pi * 6)


def month_11(year: int, tz: int) -> int:
    """The first day of the 11th lunar month: the one holding the solstice."""
    off = jd_from_date(date(year, 12, 31)) - 2415021
    k = math.floor(off / 29.530588853)
    nm = new_moon_day(k, tz)
    if sun_sector(nm, tz) >= 9:
        nm = new_moon_day(k - 1, tz)
    return nm


def leap_offset(a11: int, tz: int) -> int:
    """Months after month 11 to the leap month: the first with no major term."""
    k = math.floor((a11 - 2415021.076998695) / 29.530588853 + 0.5)
    i = 1
    arc = sun_sector(new_moon_day(k + i, tz), tz)
    while True:
        last = arc
        i += 1
        arc = sun_sector(new_moon_day(k + i, tz), tz)
        if arc == last or i >= 14:
            break
    return i - 1


def tet(year: int, tz: int) -> date:
    """The first day of the first lunar month of `year`."""
    a11 = month_11(year - 1, tz)
    b11 = month_11(year, tz)
    k = math.floor((a11 - 2415021.076998695) / 29.530588853 + 0.5)
    months = 2  # month 11, month 12, then month 1
    if b11 - a11 > 365 and leap_offset(a11, tz) <= 2:
        months = 3  # a leap 11th or 12th month comes first
    return date_from_jd(new_moon_day(k + months, tz))


# Published ahead by the national observatories and printed on every calendar.
KNOWN = {
    # Vietnam, GMT+7
    (1985, 7): date(1985, 1, 21),
    (2007, 7): date(2007, 2, 17),
    (2025, 7): date(2025, 1, 29),
    (2026, 7): date(2026, 2, 17),
    (2027, 7): date(2027, 2, 6),
    (2028, 7): date(2028, 1, 26),
    (2029, 7): date(2029, 2, 13),
    # The new moon falls just before midnight in Hanoi and just after it in
    # Beijing: Vietnam's Tet is a day before China's, inside the table's range.
    (2030, 7): date(2030, 2, 2),
    # China, GMT+8: a month later in 1985, a day later in 2007
    (1985, 8): date(1985, 2, 20),
    (2007, 8): date(2007, 2, 18),
    (2025, 8): date(2025, 1, 29),
    (2026, 8): date(2026, 2, 17),
    (2027, 8): date(2027, 2, 6),
    (2028, 8): date(2028, 1, 26),
    (2029, 8): date(2029, 2, 13),
    (2030, 8): date(2030, 2, 3),
    # Korea (Seollal), GMT+9
    (2025, 9): date(2025, 1, 29),
    (2026, 9): date(2026, 2, 17),
    (2027, 9): date(2027, 2, 7),
    (2028, 9): date(2028, 1, 27),
    (2029, 9): date(2029, 2, 13),
    (2030, 9): date(2030, 2, 3),
}


def check() -> int:
    bad = 0
    for (year, tz), want in sorted(KNOWN.items()):
        got = tet(year, tz)
        mark = "ok " if got == want else "BAD"
        bad += got != want
        print(f"{mark} {year} GMT+{tz}: {got} (published {want})")
    return 1 if bad else 0


def write() -> None:
    rows = []
    for year in range(FIRST, LAST + 1):
        days = [tet(year, tz) for tz in ZONES]
        assert all(d.year == year and d.month in (1, 2) for d in days), (year, days)
        cells = ", ".join(f"({d.month}, {d.day:>2})" for d in days)
        rows.append(f"    ({year}, [{cells}]),")
    out = Path(__file__).resolve().parent.parent / "src-tauri" / "src" / "care" / "tet_table.rs"
    out.write_text(
        f"""//! The first day of the lunar new year, {FIRST}-{LAST}.
//!
//! GENERATED by `python scripts/tet.py`: do not edit by hand. A date found
//! wrong is fixed in the script and the table written again.
//!
//! One row a year: (month, day) of the first day in GMT+7 (Vietnam), GMT+8
//! (China, Taiwan, Hong Kong, Singapore, Malaysia) and GMT+9 (Korea). The
//! three agree most years and not every year, which is the whole reason there
//! are three columns.

use chrono::NaiveDate;

/// Whose calendar: the time zone the new moon is reckoned in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TetZone {{
    /// GMT+7: Vietnam.
    Gmt7 = 0,
    /// GMT+8: China, Taiwan, Hong Kong, Macau, Singapore, Malaysia.
    Gmt8 = 1,
    /// GMT+9: Korea.
    Gmt9 = 2,
}}

pub const FIRST: i32 = {FIRST};
#[cfg_attr(not(test), allow(dead_code))] // the end of the table, for tests
pub const LAST: i32 = {LAST};

// Columns lined up so the table can be read and checked by eye.
#[rustfmt::skip]
const TABLE: [(i32, [(u32, u32); 3]); {LAST - FIRST + 1}] = [
{chr(10).join(rows)}
];

/// The first day of the lunar year that begins in `year`; None outside the
/// table.
pub fn first_day(year: i32, zone: TetZone) -> Option<NaiveDate> {{
    let (_, days) = TABLE.get(usize::try_from(year - FIRST).ok()?)?;
    let (m, d) = days[zone as usize];
    NaiveDate::from_ymd_opt(year, m, d)
}}

#[cfg(test)]
mod tests {{
    use super::*;

    fn ymd(y: i32, m: u32, d: u32) -> NaiveDate {{
        NaiveDate::from_ymd_opt(y, m, d).unwrap()
    }}

    #[test]
    fn matches_the_dates_published_in_advance() {{
        use TetZone::*;
        let published = [
            (2025, [ymd(2025, 1, 29), ymd(2025, 1, 29), ymd(2025, 1, 29)]),
            (2026, [ymd(2026, 2, 17), ymd(2026, 2, 17), ymd(2026, 2, 17)]),
            (2027, [ymd(2027, 2, 6), ymd(2027, 2, 6), ymd(2027, 2, 7)]),
            (2028, [ymd(2028, 1, 26), ymd(2028, 1, 26), ymd(2028, 1, 27)]),
            (2029, [ymd(2029, 2, 13), ymd(2029, 2, 13), ymd(2029, 2, 13)]),
            // Vietnam a day before China: the new moon is either side of midnight.
            (2030, [ymd(2030, 2, 2), ymd(2030, 2, 3), ymd(2030, 2, 3)]),
        ];
        for (year, [vn, cn, kr]) in published {{
            assert_eq!(first_day(year, Gmt7), Some(vn), "{{year}} VN");
            assert_eq!(first_day(year, Gmt8), Some(cn), "{{year}} CN");
            assert_eq!(first_day(year, Gmt9), Some(kr), "{{year}} KR");
        }}
    }}

    #[test]
    fn every_year_is_there_in_late_january_or_february() {{
        for year in FIRST..=LAST {{
            for zone in [TetZone::Gmt7, TetZone::Gmt8, TetZone::Gmt9] {{
                let d = first_day(year, zone).unwrap();
                assert!(d >= ymd(year, 1, 21) && d <= ymd(year, 2, 20), "{{year}} {{zone:?}} {{d}}");
            }}
        }}
        assert_eq!(first_day(FIRST - 1, TetZone::Gmt7), None);
        assert_eq!(first_day(LAST + 1, TetZone::Gmt7), None);
    }}
}}
""",
        encoding="utf-8",
        newline="\n",
    )
    # The rest in rustfmt's own layout, so `cargo fmt --check` stays clean.
    subprocess.run(["rustfmt", "--edition", "2021", str(out)], check=True)
    print(f"wrote {out} ({LAST - FIRST + 1} years)")


if __name__ == "__main__":
    if "--check" in sys.argv:
        sys.exit(check())
    write()
