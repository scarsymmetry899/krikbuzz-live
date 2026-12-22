#!/usr/bin/env python3
"""Build the bundled read-only history database and the demo replay file.

Reads Cricsheet ball-by-ball tables (via Tigzig's ODC-BY copy) from DATA_DIR.
Never called at runtime. History uses only matches with start_date before
2026-05-31, joined on per-match Cricsheet player identifiers.

Competitions included: Indian Premier League, and men's T20 internationals.
"""

from __future__ import annotations

import json
import os
import sqlite3
import sys
from datetime import date
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.environ.get("CRICSHEET_DATA_DIR", ROOT / "data" / "raw"))
OUT_DIR = ROOT / "data"
CUTOFF = date(2026, 5, 31)
DEMO_MATCH_ID = 1535465
DEMO_GROUND = "Narendra Modi Stadium, Ahmedabad"
SMALL_SAMPLE_BALLS = 12

# Batter dismissals that count as the batter being out.
BATTER_DISMISSAL_TYPES = {
    "bowled",
    "caught",
    "caught and bowled",
    "lbw",
    "stumped",
    "run out",
    "hit wicket",
    "obstructing the field",
    "hit the ball twice",
    "retired out",
}

# Bowler-credited wickets. Run-outs and retirements are excluded.
BOWLER_WICKET_TYPES = {
    "bowled",
    "caught",
    "caught and bowled",
    "lbw",
    "stumped",
    "hit wicket",
}


def require_file(name: str) -> Path:
    path = DATA_DIR / name
    if not path.exists():
        raise SystemExit(
            f"Missing {path}. Unpack the Cricsheet parquet files into {DATA_DIR} "
            "or set CRICSHEET_DATA_DIR."
        )
    return path


def phase_for_over(over_no: int) -> str:
    # over_no is 0-indexed in this dataset: 0-5 powerplay, 6-14 middle, 15+ death.
    if over_no <= 5:
        return "powerplay"
    if over_no <= 14:
        return "middle"
    return "death"


def balls_faced_sql() -> str:
    # A wide is not a ball faced. A no-ball is a ball faced.
    return "CASE WHEN coalesce(wides, 0) = 0 THEN 1 ELSE 0 END"


def main() -> None:
    balls_path = require_file("ball_by_ball.parquet")
    info_path = require_file("match_info.parquet")
    players_path = require_file("match_players.parquet")
    venue_map_path = OUT_DIR / "venue_map.json"
    if not venue_map_path.exists():
        raise SystemExit(f"Missing {venue_map_path}")

    venue_map = json.loads(venue_map_path.read_text())
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    con = duckdb.connect()
    con.execute(f"CREATE VIEW balls AS SELECT * FROM read_parquet('{balls_path}')")
    con.execute(f"CREATE VIEW info AS SELECT * FROM read_parquet('{info_path}')")
    con.execute(f"CREATE VIEW match_players AS SELECT * FROM read_parquet('{players_path}')")
    con.execute("CREATE TABLE venue_map (src VARCHAR, canon VARCHAR)")
    con.executemany("INSERT INTO venue_map VALUES (?, ?)", list(venue_map.items()))

    con.execute(
        f"""
        CREATE TABLE hist AS
        SELECT
          b.match_id,
          b.start_date,
          b.match_type,
          b.event,
          b.innings,
          b.over_no,
          b.delivery_in_over,
          b.venue,
          COALESCE(vm.canon, b.venue) AS ground,
          b.batting_team,
          b.bowling_team,
          b.striker,
          b.non_striker,
          b.bowler,
          sp.identifier AS striker_id,
          bp.identifier AS bowler_id,
          b.runs_off_bat,
          coalesce(b.extras, 0) AS extras,
          coalesce(b.wides, 0) AS wides,
          coalesce(b.noballs, 0) AS noballs,
          coalesce(b.byes, 0) AS byes,
          coalesce(b.legbyes, 0) AS legbyes,
          b.wicket_type,
          b.player_dismissed,
          dp.identifier AS dismissed_id
        FROM (
          SELECT balls.*, info.event
          FROM balls
          JOIN info ON info.match_id = balls.match_id
        ) b
        LEFT JOIN venue_map vm ON vm.src = b.venue
        LEFT JOIN match_players sp
          ON sp.match_id = b.match_id AND sp.person_name = b.striker
        LEFT JOIN match_players bp
          ON bp.match_id = b.match_id AND bp.person_name = b.bowler
        LEFT JOIN match_players dp
          ON dp.match_id = b.match_id AND dp.person_name = b.player_dismissed
        WHERE b.start_date < DATE '{CUTOFF.isoformat()}'
          AND b.gender = 'male'
          AND (
            b.match_type = 'IPL'
            OR (b.match_type = 'T20' AND b.team_type = 'international')
          )
        """
    )

    demo_players = con.execute(
        f"""
        SELECT identifier, person_name, team
        FROM match_players
        WHERE match_id = {DEMO_MATCH_ID} AND role = 'player'
        ORDER BY team, person_name
        """
    ).fetchall()
    player_ids = [row[0] for row in demo_players]
    id_list = ",".join(f"'{pid}'" for pid in player_ids)

    history_db = OUT_DIR / "history.sqlite"
    if history_db.exists():
        history_db.unlink()
    sqlite = sqlite3.connect(history_db)
    sqlite.execute("PRAGMA journal_mode = OFF")
    sqlite.execute("PRAGMA synchronous = OFF")

    sqlite.executescript(
        """
        CREATE TABLE meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        CREATE TABLE players (
          player_id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          team TEXT NOT NULL
        );
        CREATE TABLE batter_bowler (
          batter_id TEXT NOT NULL,
          bowler_id TEXT NOT NULL,
          balls INTEGER NOT NULL,
          runs INTEGER NOT NULL,
          dismissals INTEGER NOT NULL,
          bowler_wickets INTEGER NOT NULL,
          dots INTEGER NOT NULL,
          fours INTEGER NOT NULL,
          sixes INTEGER NOT NULL,
          matches INTEGER NOT NULL,
          first_date TEXT NOT NULL,
          last_date TEXT NOT NULL,
          competitions TEXT NOT NULL,
          PRIMARY KEY (batter_id, bowler_id)
        );
        CREATE TABLE batter_ground (
          batter_id TEXT NOT NULL,
          ground TEXT NOT NULL,
          balls INTEGER NOT NULL,
          runs INTEGER NOT NULL,
          dismissals INTEGER NOT NULL,
          dots INTEGER NOT NULL,
          fours INTEGER NOT NULL,
          sixes INTEGER NOT NULL,
          matches INTEGER NOT NULL,
          first_date TEXT NOT NULL,
          last_date TEXT NOT NULL,
          competitions TEXT NOT NULL,
          PRIMARY KEY (batter_id, ground)
        );
        CREATE TABLE batter_phase (
          batter_id TEXT NOT NULL,
          phase TEXT NOT NULL,
          balls INTEGER NOT NULL,
          runs INTEGER NOT NULL,
          dismissals INTEGER NOT NULL,
          dots INTEGER NOT NULL,
          fours INTEGER NOT NULL,
          sixes INTEGER NOT NULL,
          matches INTEGER NOT NULL,
          first_date TEXT NOT NULL,
          last_date TEXT NOT NULL,
          competitions TEXT NOT NULL,
          PRIMARY KEY (batter_id, phase)
        );
        CREATE TABLE chase_snapshots (
          match_id INTEGER NOT NULL,
          start_date TEXT NOT NULL,
          competition TEXT NOT NULL,
          ground TEXT NOT NULL,
          batting_team TEXT NOT NULL,
          bowling_team TEXT NOT NULL,
          after_over INTEGER NOT NULL,
          runs INTEGER NOT NULL,
          wickets INTEGER NOT NULL,
          target INTEGER NOT NULL,
          needed INTEGER NOT NULL,
          balls_left INTEGER NOT NULL,
          chase_won INTEGER,
          PRIMARY KEY (match_id, after_over)
        );
        CREATE INDEX idx_chase_lookup
          ON chase_snapshots (after_over, needed, wickets);
        """
    )

    sqlite.executemany(
        "INSERT INTO players (player_id, name, team) VALUES (?, ?, ?)",
        demo_players,
    )

    faced = balls_faced_sql()
    dismissal_list = ",".join(f"'{t}'" for t in sorted(BATTER_DISMISSAL_TYPES))
    bowler_wicket_list = ",".join(f"'{t}'" for t in sorted(BOWLER_WICKET_TYPES))

    batter_bowler_rows = con.execute(
        f"""
        SELECT
          striker_id,
          bowler_id,
          sum({faced}) AS balls,
          sum(CASE WHEN {faced} = 1 THEN runs_off_bat ELSE 0 END) AS runs,
          sum(CASE WHEN dismissed_id = striker_id
                    AND wicket_type IN ({dismissal_list}) THEN 1 ELSE 0 END) AS dismissals,
          sum(CASE WHEN dismissed_id = striker_id
                    AND wicket_type IN ({bowler_wicket_list}) THEN 1 ELSE 0 END) AS bowler_wickets,
          sum(CASE WHEN {faced} = 1 AND runs_off_bat = 0
                    AND wides = 0 AND noballs = 0 AND byes = 0 AND legbyes = 0
               THEN 1 ELSE 0 END) AS dots,
          sum(CASE WHEN runs_off_bat = 4 THEN 1 ELSE 0 END) AS fours,
          sum(CASE WHEN runs_off_bat = 6 THEN 1 ELSE 0 END) AS sixes,
          count(DISTINCT match_id) AS matches,
          min(start_date)::VARCHAR AS first_date,
          max(start_date)::VARCHAR AS last_date,
          string_agg(DISTINCT CASE WHEN match_type = 'IPL' THEN 'IPL' ELSE 'T20I' END, '+') AS competitions
        FROM hist
        WHERE striker_id IN ({id_list})
          AND bowler_id IS NOT NULL
        GROUP BY striker_id, bowler_id
        """
    ).fetchall()
    sqlite.executemany(
        """
        INSERT INTO batter_bowler VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        batter_bowler_rows,
    )

    batter_ground_rows = con.execute(
        f"""
        SELECT
          striker_id,
          ground,
          sum({faced}) AS balls,
          sum(CASE WHEN {faced} = 1 THEN runs_off_bat ELSE 0 END) AS runs,
          sum(CASE WHEN dismissed_id = striker_id
                    AND wicket_type IN ({dismissal_list}) THEN 1 ELSE 0 END) AS dismissals,
          sum(CASE WHEN {faced} = 1 AND runs_off_bat = 0
                    AND wides = 0 AND noballs = 0 AND byes = 0 AND legbyes = 0
               THEN 1 ELSE 0 END) AS dots,
          sum(CASE WHEN runs_off_bat = 4 THEN 1 ELSE 0 END) AS fours,
          sum(CASE WHEN runs_off_bat = 6 THEN 1 ELSE 0 END) AS sixes,
          count(DISTINCT match_id) AS matches,
          min(start_date)::VARCHAR AS first_date,
          max(start_date)::VARCHAR AS last_date,
          string_agg(DISTINCT CASE WHEN match_type = 'IPL' THEN 'IPL' ELSE 'T20I' END, '+') AS competitions
        FROM hist
        WHERE striker_id IN ({id_list})
        GROUP BY striker_id, ground
        """
    ).fetchall()
    sqlite.executemany(
        "INSERT INTO batter_ground VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        batter_ground_rows,
    )

    phase_rows = con.execute(
        f"""
        SELECT
          striker_id,
          CASE
            WHEN over_no <= 5 THEN 'powerplay'
            WHEN over_no <= 14 THEN 'middle'
            ELSE 'death'
          END AS phase,
          sum({faced}) AS balls,
          sum(CASE WHEN {faced} = 1 THEN runs_off_bat ELSE 0 END) AS runs,
          sum(CASE WHEN dismissed_id = striker_id
                    AND wicket_type IN ({dismissal_list}) THEN 1 ELSE 0 END) AS dismissals,
          sum(CASE WHEN {faced} = 1 AND runs_off_bat = 0
                    AND wides = 0 AND noballs = 0 AND byes = 0 AND legbyes = 0
               THEN 1 ELSE 0 END) AS dots,
          sum(CASE WHEN runs_off_bat = 4 THEN 1 ELSE 0 END) AS fours,
          sum(CASE WHEN runs_off_bat = 6 THEN 1 ELSE 0 END) AS sixes,
          count(DISTINCT match_id) AS matches,
          min(start_date)::VARCHAR AS first_date,
          max(start_date)::VARCHAR AS last_date,
          string_agg(DISTINCT CASE WHEN match_type = 'IPL' THEN 'IPL' ELSE 'T20I' END, '+') AS competitions
        FROM hist
        WHERE striker_id IN ({id_list})
        GROUP BY 1, 2
        """
    ).fetchall()
    sqlite.executemany(
        "INSERT INTO batter_phase VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        phase_rows,
    )

    # End-of-over chase snapshots from IPL only, so associate T20I chases
    # with much lower targets do not mix into the comparison.
    snapshots = con.execute(
        f"""
        WITH innings_totals AS (
          SELECT match_id, innings, batting_team, bowling_team, ground, start_date, match_type,
                 sum(runs_off_bat + extras) AS innings_runs,
                 sum(CASE WHEN wicket_type IN ({dismissal_list}) THEN 1 ELSE 0 END) AS innings_wickets
          FROM hist
          WHERE match_type = 'IPL'
          GROUP BY 1,2,3,4,5,6,7
        ),
        first_innings AS (
          SELECT match_id, innings_runs AS first_runs
          FROM innings_totals
          WHERE innings = 1
        ),
        second AS (
          SELECT *
          FROM innings_totals
          WHERE innings = 2
        ),
        ball_state AS (
          SELECT
            h.match_id,
            h.start_date,
            h.ground,
            h.batting_team,
            h.bowling_team,
            h.over_no,
            h.delivery_in_over,
            sum(h.runs_off_bat + h.extras) OVER (
              PARTITION BY h.match_id ORDER BY h.over_no, h.delivery_in_over
              ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
            ) AS runs,
            sum(CASE WHEN h.wicket_type IN ({dismissal_list}) THEN 1 ELSE 0 END) OVER (
              PARTITION BY h.match_id ORDER BY h.over_no, h.delivery_in_over
              ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
            ) AS wickets,
            sum(CASE WHEN h.wides = 0 AND h.noballs = 0 THEN 1 ELSE 0 END) OVER (
              PARTITION BY h.match_id ORDER BY h.over_no, h.delivery_in_over
              ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
            ) AS legal_balls
          FROM hist h
          WHERE h.match_type = 'IPL' AND h.innings = 2
        ),
        last_of_over AS (
          SELECT match_id, over_no, max(delivery_in_over) AS last_delivery
          FROM ball_state
          GROUP BY 1, 2
        )
        SELECT
          b.match_id,
          b.start_date::VARCHAR,
          'IPL' AS competition,
          b.ground,
          b.batting_team,
          b.bowling_team,
          b.over_no + 1 AS after_over,
          b.runs,
          b.wickets,
          f.first_runs + 1 AS target,
          (f.first_runs + 1) - b.runs AS needed,
          120 - b.legal_balls AS balls_left,
          CASE
            WHEN s.innings_runs >= f.first_runs + 1 THEN 1
            WHEN s.innings_runs < f.first_runs + 1 THEN 0
            ELSE NULL
          END AS chase_won
        FROM ball_state b
        JOIN last_of_over l
          ON l.match_id = b.match_id AND l.over_no = b.over_no AND l.last_delivery = b.delivery_in_over
        JOIN first_innings f ON f.match_id = b.match_id
        JOIN second s ON s.match_id = b.match_id
        WHERE b.legal_balls > 0
        """
    ).fetchall()
    sqlite.executemany(
        "INSERT INTO chase_snapshots VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        snapshots,
    )

    hist_matches = con.execute("SELECT count(DISTINCT match_id) FROM hist").fetchone()[0]
    hist_balls = con.execute("SELECT count(*) FROM hist").fetchone()[0]
    first_date, last_date = con.execute("SELECT min(start_date), max(start_date) FROM hist").fetchone()
    ipl_matches = con.execute(
        "SELECT count(DISTINCT match_id) FROM hist WHERE match_type = 'IPL'"
    ).fetchone()[0]
    t20i_matches = con.execute(
        "SELECT count(DISTINCT match_id) FROM hist WHERE match_type = 'T20'"
    ).fetchone()[0]

    meta = {
        "source": "Cricsheet (cricsheet.org), ODC-BY 1.0",
        "copy": "Tigzig cricket copy, also ODC-BY 1.0; not affiliated with Cricsheet",
        "cutoff": "Matches with start_date before 2026-05-31. The replay match itself is excluded.",
        "competitions": "Indian Premier League and men's T20 internationals",
        "join": "Per-match Cricsheet player identifiers from match_players, never names",
        "balls_faced": "Deliveries where the player is striker, excluding wides. No-balls count as balls faced.",
        "runs": "Runs off the bat only",
        "dismissals": "Times the batter was out, including run-outs",
        "bowler_wickets": "Dismissals credited to the bowler; run-outs excluded",
        "small_sample_balls": str(SMALL_SAMPLE_BALLS),
        "history_matches": str(hist_matches),
        "history_deliveries": str(hist_balls),
        "history_first_date": str(first_date),
        "history_last_date": str(last_date),
        "ipl_matches": str(ipl_matches),
        "t20i_matches": str(t20i_matches),
        "demo_match_id": str(DEMO_MATCH_ID),
        "demo_ground": DEMO_GROUND,
        "afghanistan_gap": (
            "Cricsheet withholds some matches, including those involving the "
            "Afghanistan men's team and the Afghanistan Premier League."
        ),
        "chase_snapshots": "IPL only, end of each over of a second innings",
        "similar_chase_rule": "Same after_over, needed within 6 runs, wickets within 1",
    }
    sqlite.executemany("INSERT INTO meta (key, value) VALUES (?, ?)", list(meta.items()))
    sqlite.commit()

    # Demo replay deliveries, with player IDs.
    demo_rows = con.execute(
        f"""
        SELECT
          b.innings,
          b.over_no,
          b.delivery_in_over,
          b.ball,
          b.batting_team,
          b.bowling_team,
          b.striker,
          b.non_striker,
          b.bowler,
          sp.identifier AS striker_id,
          np.identifier AS non_striker_id,
          bp.identifier AS bowler_id,
          b.runs_off_bat,
          coalesce(b.extras, 0) AS extras,
          coalesce(b.wides, 0) AS wides,
          coalesce(b.noballs, 0) AS noballs,
          coalesce(b.byes, 0) AS byes,
          coalesce(b.legbyes, 0) AS legbyes,
          coalesce(b.penalty, 0) AS penalty,
          b.wicket_type,
          b.player_dismissed,
          dp.identifier AS player_dismissed_id,
          b.fielder_1,
          b.fielder_2,
          b.fielder_3
        FROM balls b
        LEFT JOIN match_players sp ON sp.match_id = b.match_id AND sp.person_name = b.striker
        LEFT JOIN match_players np ON np.match_id = b.match_id AND np.person_name = b.non_striker
        LEFT JOIN match_players bp ON bp.match_id = b.match_id AND bp.person_name = b.bowler
        LEFT JOIN match_players dp ON dp.match_id = b.match_id AND dp.person_name = b.player_dismissed
        WHERE b.match_id = {DEMO_MATCH_ID}
        ORDER BY b.innings, b.over_no, b.delivery_in_over, b.actual_delivery
        """
    ).fetchall()
    demo_cols = [
        "innings",
        "overNo",
        "deliveryInOver",
        "ball",
        "battingTeam",
        "bowlingTeam",
        "striker",
        "nonStriker",
        "bowler",
        "strikerId",
        "nonStrikerId",
        "bowlerId",
        "runsOffBat",
        "extras",
        "wides",
        "noballs",
        "byes",
        "legbyes",
        "penalty",
        "wicketType",
        "playerDismissed",
        "playerDismissedId",
        "fielder1",
        "fielder2",
        "fielder3",
    ]
    deliveries = [dict(zip(demo_cols, row)) for row in demo_rows]
    if len(deliveries) != 233:
        raise SystemExit(f"Expected 233 demo deliveries, found {len(deliveries)}")

    match_info = con.execute(
        f"""
        SELECT team1, team2, venue, city, start_date, toss_winner, toss_decision,
               winner, winner_wickets, target_runs, player_of_match1
        FROM info WHERE match_id = {DEMO_MATCH_ID}
        """
    ).fetchone()
    demo = {
        "matchId": "demo",
        "sourceMatchId": DEMO_MATCH_ID,
        "label": "Replay of the IPL 2026 final, 31 May 2026, Ahmedabad",
        "competition": "Indian Premier League",
        "venue": match_info[2],
        "ground": DEMO_GROUND,
        "city": match_info[3],
        "date": str(match_info[4]),
        "teams": [match_info[0], match_info[1]],
        "tossWinner": match_info[5],
        "tossDecision": match_info[6],
        "resultWinner": match_info[7],
        "resultWickets": match_info[8],
        "targetRuns": match_info[9],
        "playerOfMatch": match_info[10],
        "players": [
            {"id": pid, "name": name, "team": team} for pid, name, team in demo_players
        ],
        "deliveries": deliveries,
    }
    demo_path = OUT_DIR / "demo_match.json"
    demo_path.write_text(json.dumps(demo, indent=2) + "\n")

    # Cross-check figures printed for the owner. Do not force a match.
    def lookup_bb(batter: str, bowler: str):
        row = sqlite.execute(
            """
            SELECT balls, runs, dismissals, bowler_wickets, matches, first_date, last_date
            FROM batter_bowler WHERE batter_id = ? AND bowler_id = ?
            """,
            (batter, bowler),
        ).fetchone()
        return row

    kohli_rabada = lookup_bb("ba607b88", "e62dd25d")
    kohli_rashid = lookup_bb("ba607b88", "5f547c8b")
    kohli_ground = sqlite.execute(
        """
        SELECT balls, runs, dismissals, matches, first_date, last_date
        FROM batter_ground
        WHERE batter_id = 'ba607b88' AND ground = ?
        """,
        (DEMO_GROUND,),
    ).fetchone()

    print("History build complete")
    print(f"  matches: {hist_matches} (IPL {ipl_matches}, men's T20I {t20i_matches})")
    print(f"  deliveries: {hist_balls} from {first_date} to {last_date}")
    print(f"  batter_bowler rows: {len(batter_bowler_rows)}")
    print(f"  batter_ground rows: {len(batter_ground_rows)}")
    print(f"  batter_phase rows: {len(phase_rows)}")
    print(f"  chase snapshots: {len(snapshots)}")
    print(f"  demo deliveries: {len(deliveries)}")
    print(f"  history.sqlite bytes: {history_db.stat().st_size}")
    print("Cross-check (IPL + men's T20I, before 31 May 2026, ID joins, wides excluded):")
    print(f"  Kohli v Rabada: {kohli_rabada}")
    print(f"  Kohli v Rashid Khan: {kohli_rashid}")
    print(f"  Kohli at Ahmedabad: {kohli_ground}")
    print(
        "  Research figures: Kohli v Rabada 91 balls, 131 runs, 5 dismissals; "
        "Kohli v Rashid 82/109/2; Kohli at Ahmedabad 394/548."
    )
    sqlite.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # pragma: no cover
        print(exc, file=sys.stderr)
        raise
