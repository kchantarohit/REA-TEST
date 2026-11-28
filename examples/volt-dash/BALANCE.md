# Volt Dash balance (v5)

Numbers come from `node scripts/sim.mjs 30` (also run by `build.sh`). The simulator plays
real runs on the real track generator (set pieces, Spark lines, gems, power-ups, word letters
as they spawn), throws Clank's attacks at the real cadence, and banks every run with the game's
own economy code (`applyRun`, jobs, daily drop, word hunt, weekly challenges, Route Pass).

**What is a hypothesis.** No player data exists. The three skill profiles are guesses:
per-row crash risk (casual 3.0%, average 1.25%, good 0.55%, rising about 40% per stage),
attack failure (18% / 8% / 3%), the share of spawned Sparks actually collected (42% / 55% /
68%), and play time (8 / 16 / 24 runs a day, 8 runs per session). The buying policy is greedy:
the 2nd courier as soon as it is affordable, Gem couriers whenever the Gems are there, otherwise
the cheapest upgrade; Sparks couriers only when no upgrade is affordable.

## Summary table (30 days)

| Metric | casual | average | good |
|---|---|---|---|
| Median run (m) | 887 | 2061 | 4520 |
| 90th pct run (m) | 2790 | 5476 | 10370 |
| Median Sparks per run | 167 | 626 | 1700 |
| Minutes to first stage 3 | 9.2 | 7.7 | 4.5 |
| Session that hires Mina (2nd courier) | 1 | 1 | 1 |
| Day Mina joins | 1 | 1 | 1 |
| Day Tomas joins | 15 | 2 | 1 |
| Day Esme joins | 3 | 1 | 1 |
| Day Noor joins | 12 | 3 | 1 |
| Day Oskar joins | 7 | 2 | 1 |
| Day Juno joins | 22 | 6 | 2 |
| Day all 5 upgrades reach Lv 2 | 1 | 1 | 1 |
| Day all 5 upgrades reach Lv 3 | 2 | 1 | 1 |
| Day all 5 upgrades reach Lv 4 | 3 | 1 | 1 |
| Day all 5 upgrades reach Lv 5 | 7 | 1 | 1 |
| Day all 5 upgrades reach Lv 6 | 10 | 2 | 1 |
| Longest gap between upgrades (days) | 1 | 1 | 0 |
| Day Route Pass tier 1 | 1 | 1 | 1 |
| Day Route Pass tier 5 | 1 | 1 | 1 |
| Day Route Pass tier 10 | 3 | 1 | 1 |
| Day Route Pass tier 15 | 7 | 2 | 1 |
| Day Route Pass tier 20 | 10 | 3 | 1 |
| Day Route Pass tier 25 | 16 | 4 | 2 |
| Day Route Pass tier 30 | 22 | 6 | 2 |
| Gems earned per day (median) | 5 | 12 | 30 |
| Gems in the bank on day 30 | 160 | 392 | 941 |
| Couriers on day 30 | 7 | 7 | 7 |
| Job board tier on day 30 | 10 | 19 | 30 |

## Targets and how they land

| Target | Result |
|---|---|
| Casual unlocks the 2nd courier in the first or second session | Session 1 (Mina now costs 1,500 Sparks, was 2,500) |
| Average player reaches stage 3 within 15 minutes | About 8 minutes of play |
| Upgrades never stall more than ~2 days of casual play | Longest casual gap: 1 day (top upgrade 2,800, was 5,000) |
| Gems scarce but earnable | Casual ~5 a day: Esme (30 Gems) on day 3, Oskar (45 Gems + level 6) on day 7 |
| First 40 s easy and exciting | Scripted first run; then warm-up rows; stage 1 caps at 24 m/s |

## What changed from v4

| Lever | v4 | v5 |
|---|---|---|
| Start speed, stage-1 cap, ramp | 14 m/s, 22, 0.16 m/s² | 19 m/s, 24, 0.32 m/s² (caps 24 / 27.5 / 31 / 34.5 / 38) |
| Stage length | 800 m | 1,300 m (each stage opens with a set piece) |
| Upgrade costs | 250 / 600 / 1,300 / 2,600 / 5,000 | 300 / 650 / 1,250 / 2,000 / 2,800 |
| Courier prices | Mina 2,500, Tomas 6,000, Esme 25 Gems, Noor 5,000 + Lv 4, Oskar 40 Gems + Lv 6 | Mina 1,500, Tomas 7,000, Esme 30 Gems, Noor 6,000 + Lv 4, Oskar 45 Gems + Lv 6, Juno at Route Pass tier 30 |
| Courier training | 500 / 1,200 / 2,600 / 5,200 | 400 / 900 / 1,800 / 3,200 |
| Word hunt | 5 Gems | 3 Gems (it was most of a casual player's Gems) |
| Level-up gift | 2 Gems per level | 1 Gem every second level |
| Road gems | 3.5% of rows | 0.6% of rows |
| New sources | none | Shook Clank (30 + 10 x stage Sparks), Passed Vex (1 Gem + 150 Sparks), weekly challenges (5 a week, 350 XP each plus Sparks or 3 Gems), Route Pass (30 tiers, all free) |
| Route Pass XP | none | 50 + metres / 40 + 6 per near-miss + 25 per Clank escape + 40 per set piece; jobs and weekly challenges add their XP. Tier t costs 500 + 40 x (t - 1) XP (32,400 in all) |

## Known limits
- Sparks earned grow with run length, and prices are flat, so average and good players
  finish the upgrade track in days (good: day 1 at 24 runs a day). Casual pacing was the
  constraint we tuned for. A soft cap (for example Sparks per run tapering past stage 5) is
  the next lever if testers report that upgrades run out too fast.
- Courier training and supplies (Head Start, Booster, Scooter, Mystery Parcel) are not
  bought by the simulated player.
