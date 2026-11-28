# Volt Dash balance (v6)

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

## v6: abilities, new power-ups, deliveries (30 days, `node scripts/sim.mjs 30`)

The v6 sim adds the courier ability (charged by collected Sparks, cleared rows counted as
tricks at 60%, near-misses and Shook Clank; used as soon as it is full; while it runs the
crash risk per row is halved, a hypothesis about how much an ability protects), power-up
combos (two live power-ups in a combo pair), delivery jobs (a parcel every 45-70 s of run
time, picked up as often as power-ups are, missed at the door 20% / 10% / 4%, perfect 40% /
60% / 80%) and ability training in the buying policy (the selected courier's tracks, when they
are the cheapest thing on offer). Power-ups per run counts what spawns on the road, from the
real generator.

| Metric | casual | average | good |
|---|---|---|---|
| Median run (m) | 953 | 2675 | 5306 |
| 90th pct run (m) | 3668 | 7467 | 14520 |
| Median Sparks per run | 284 | 1205 | 2839 |
| Power-ups per run (median) | 4 | 8 | 14 |
| Seconds to a full ability meter (median) | 37 | 31 | 30 |
| Abilities used per run (median / 90th) | 1 / 4 | 4 / 14 | 10 / 28 |
| Deliveries per run (median / 90th) | 0 / 1 | 1 / 3 | 3 / 6 |
| Runs with a power-up combo | 8% | 32% | 64% |
| Minutes to first stage 3 | 2.2 | 3.5 | 2.2 |
| Session that hires Mina (2nd courier) | 1 | 1 | 1 |
| Day Mina joins | 1 | 1 | 1 |
| Day Tomas joins | 25 | 5 | 2 |
| Day Esme joins | 1 | 1 | 1 |
| Day Noor joins | 29 | 6 | 2 |
| Day Oskar joins | 7 | 1 | 1 |
| Day Juno joins | 18 | 4 | 2 |
| Day all 9 power-ups reach Lv 2 | 1 | 1 | 1 |
| Day all 9 power-ups reach Lv 3 | 2 | 1 | 1 |
| Day all 9 power-ups reach Lv 4 | 6 | 1 | 1 |
| Day all 9 power-ups reach Lv 5 | 13 | 2 | 1 |
| Day all 9 power-ups reach Lv 6 | 24 | 5 | 2 |
| Day the main ability is fully trained | - | 7 | 2 |
| Longest gap between upgrades (days) | 3 | 1 | 1 |
| Day Route Pass tier 1 | 1 | 1 | 1 |
| Day Route Pass tier 5 | 1 | 1 | 1 |
| Day Route Pass tier 10 | 4 | 1 | 1 |
| Day Route Pass tier 15 | 7 | 2 | 1 |
| Day Route Pass tier 20 | 9 | 2 | 1 |
| Day Route Pass tier 25 | 13 | 3 | 1 |
| Day Route Pass tier 30 | 18 | 4 | 2 |
| Gems earned per day (median) | 7 | 15 | 41 |
| Gems in the bank on day 30 | 195 | 496 | 1269 |
| Couriers on day 30 | 7 | 7 | 7 |
| Job board tier on day 30 | 12 | 22 | 30 |

### What changed from v5

| Lever | v5 | v6 |
|---|---|---|
| Power-ups on the road | first at 240 m, then every 380-700 m, never in set pieces (about 4 in a 2 km run) | first at 150 m, then every 150-270 m, and inside set pieces in a lane they leave empty (6 in a 2 km run, self-checked) |
| Power-up kinds | 5 | 9 plus the road Mystery Parcel (72% power-up, 21% Gems, 7% jackpot: 500 Sparks or a full ability meter) |
| Power-up upgrade costs | 300 / 650 / 1,250 / 2,000 / 2,800 | 300 / 650 / 1,250 / 3,200 / 6,000 (early steps unchanged) |
| Ability training | none | 2 tracks x 4 steps per courier: 800 / 2,200 / 4,800 / 8,500 |
| Ability meter | none | 100 points (70 at charge level 5): Spark 0.3, trick 2.2, near-miss 4, Shook Clank 14, delivery 30 |
| Deliveries | none | 120 + 30 x stage Sparks, +60 + 15 x stage when perfect, 60 XP, 30 meter points, +3 combo |
| Clank while you carry | n/a | attack interval x0.72 (never under 18 s) |

### Targets and how they land
| Target | Result |
|---|---|
| A full meter takes about 25-35 s of decent play | 31 s (average), 30 s (good), 37 s (casual); 31.7 s by the self-check's "decent play" rates |
| A typical run sees 6-10 power-ups | Average player: 8 per run; casual runs are short (about 1 km): 4 |
| Slow late-game progression, keep early fast | Average player now maxes all 9 power-ups on day 5 (v5: 5 upgrades on day 2) and the main ability on day 7; good players on days 2 and 2 (v5: day 1). Lv 2-4 still land on days 1-6 for everyone |
| Casual upgrades never stall long | Longest casual gap is now 3 days (v5: 1). This is the price of the slower late game; the 2nd courier is still session 1 |

### Known limits (v6)
- Everything above is a model. Real ability use (players hoard it, or forget it), delivery
  success and how much an ability really protects are guesses until someone plays it.
- Runs are longer than in v5 (abilities and drones save runs), so Sparks per run went up;
  the higher late prices absorb it in the sim. If testers still max out too fast, taper Sparks
  per run past stage 5 next.
- Good players earn far more Gems than they can spend (1,200+ by day 30). Gem sinks
  (outfits, revives) did not change.

## v5 summary table (30 days, before v6)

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
