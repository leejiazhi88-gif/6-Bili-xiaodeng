"""Calculate PE after excluding loss-making constituents, using dated snapshots."""
import bisect
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

from fetch_star_aggregate_pe import (
    ROOT, EVENTS, earnings_flashes, fetch, get_token, members_on, stock_caps, stock_profit, weight_snapshots,
)
from refresh_cache import atomic_json, full_refresh

OUTPUT = ROOT / "work/positive_pe.json"
START = "20231129"
INDICES = {"sh": ("399006.SZ", 100), "k50": ("000688.SH", 50)}


def positive_pe(profits, caps):
    positive = [code for code, value in profits.items() if value is not None and value > 0]
    if not positive:
        return None
    return round(sum(caps[code] * 10000 for code in positive) /
                 sum(profits[code] for code in positive), 4)


def main():
    token = get_token()
    market = json.loads((ROOT / "work/market_overview_data.json").read_text(encoding="utf-8"))
    income = json.loads((ROOT / "work/income_cache.json").read_text(encoding="utf-8"))["income"]
    end = market["sh"][-1]["date"].replace("-", "")
    existing = json.loads(OUTPUT.read_text(encoding="utf-8")) if OUTPUT.exists() and not full_refresh() else {}
    cutoff = (datetime.strptime(end, "%Y%m%d") - timedelta(days=35)).strftime("%Y%m%d")
    snapshots = {"sz": weight_snapshots(token, end)}
    events = json.loads(EVENTS.read_text(encoding="utf-8"))["events"]
    for key, (code, count) in INDICES.items():
        snapshots[key] = {}
        for year in range(int(START[:4]), int(end[:4]) + 1):
            rows = fetch(token, "index_weight", {
                "index_code": code, "start_date": f"{year}0101", "end_date": min(f"{year}1231", end),
            }, "trade_date,con_code")
            for row in rows:
                snapshots[key].setdefault(row["trade_date"], set()).add(row["con_code"])
        if not snapshots[key] or any(len(members) != count for members in snapshots[key].values()):
            raise RuntimeError(f"Incomplete constituent snapshots for {code}")
    dates = {key: sorted(value) for key, value in snapshots.items()}
    session_keys = {}
    result = {key: {row["date"]: row for row in existing.get(key, [])} for key in dates}
    for key in dates:
        for row in market[key]:
            date = row["date"].replace("-", "")
            if date >= max(START, dates[key][0]) and (date >= cutoff or row["date"] not in result[key]):
                session_keys.setdefault(date, []).append(key)
    flashes = earnings_flashes(token, end)

    def calculate(date):
        members = {key: members_on(date, snapshots[key], dates[key], events if key == "sz" else [])
                   for key in session_keys[date]}
        profits = {code: stock_profit(income.get(code, []), date, flashes.get(code, ()))
                   for code in set().union(*members.values())}
        eligible = {code for code, value in profits.items() if value is not None and value > 0}
        caps, _ = stock_caps(token, date, eligible, {}) if eligible else ({}, {})
        rows = {}
        for key, codes in members.items():
            values = {code: profits[code] for code in codes}
            covered = sum(value is not None for value in values.values()) / len(codes)
            rows[key] = {"date": f"{date[:4]}-{date[4:6]}-{date[6:]}",
                         "pe": positive_pe(values, caps) if covered >= 0.99 else None,
                         "coverage": round(covered * 100, 2)}
        return rows

    with ThreadPoolExecutor(max_workers=6) as pool:
        for index, rows in enumerate(pool.map(calculate, sorted(session_keys)), 1):
            for key, row in rows.items():
                result[key][row["date"]] = row
            if index % 100 == 0:
                print(f"Positive-only PE: {index}/{len(session_keys)} sessions", flush=True)
    payload = {key: [rows[date] for date in sorted(rows)] for key, rows in result.items()}
    if any(not rows or rows[-1]["pe"] is None for rows in payload.values()):
        raise RuntimeError("Missing positive-only PE at latest session")
    atomic_json(OUTPUT, payload)
    print("Positive-only PE:", {key: (len(rows), rows[-1]) for key, rows in payload.items()}, flush=True)


if __name__ == "__main__":
    main()
