# news-image-20261129

[![make.fun · news-image-20261129](https://make.fun/badge/news-image-20261129.svg)](https://make.fun/bounty/news-image-20261129?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261129)
[![rank](https://make.fun/badge/news-image-20261129/hungndp/news-image-20261129/rank.svg)](https://make.fun/bounty/news-image-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261129)
[![reward](https://make.fun/badge/news-image-20261129/hungndp/news-image-20261129/reward.svg)](https://make.fun/bounty/news-image-20261129?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261129)

A program that draws the world's news of Sunday 29 November 2026 in one 1024x1024 image: 40 curated stories across 10 regions — one hero, four large illustrated features, five drawn scene panels, 30 pictogram grid cards, a drawn world map with region pins, a UTC timeline, a date check and a sources footer. Node 22 standard library only: its own PNG encoder, its own stroke vector font (legible at 300px), 10 hand-drawn scene panels and 17 beat pictograms, rendered at 2x supersample and downsampled for anti-aliased edges. Deterministic, no network, no system fonts, no dependencies.

## The day in one line

Spain votes in a snap election; Taiwan's KMT wins the locals as the nuclear referendum passes 62%; Myanmar strikes hit a school and a wedding; a magnitude 5.0 quake shakes Los Angeles; hackers breach the US Air Force's Cloud One platform. Black Friday online sales hit $9.7 billion and a Falcon 9 lifts the Cygnus cargo ship to the ISS.

## Stories (40)

- **Hero — Spain votes today:** snap general election, 38.7m eligible, 350 Congress seats, PP favoured in polls, Vox eyes a first role in government.
- **Taiwan:** KMT takes 11 of 22 local posts (DPP flips 6); nuclear referendum passes 62% (7.43m yes vs 4.56m no).
- **Myanmar:** military strikes kill dozens — a school (30+), a wedding venue (21).
- **Los Angeles:** magnitude 5.0 quake off Manhattan Beach, the strongest in 12 years; LAX glass breaks, 40+ aftershocks.
- **Cloud One:** hackers breach the US Air Force's flagship cloud platform and reach its control plane.
- **Scene panels:** Hormuz mines (2 tankers hit), Ukraine's drone night (1,246 downed), Macy's 100th parade (2 days late after a storm), Cygnus lifts off (10:47 EST, 5,000 kg), Gaza MSF funerals (MSF toll 17).
- **Plus 30 grid stories:** Kunar blast aftermath, Libya's turned-back flotilla, Hormuz blockade ship, the Kuwait drone debris deaths, the Falklands oil go-ahead, DR Congo's Ebola outbreak (12,021 cases), Bolivia protests, Victoria's election flip, the WLFI token crash, Black Friday's $9.7bn, markets rebounding, Norse Atlantic's bankruptcy, the FDIC's bank shutdown, Fiji's super El Nino disaster, the Canaries boat deaths, Spurs edging the Lakers, the Davis Cup final.

## Regions (10)

N America 10 · S America 3 · Europe 9 · M East 7 · Africa 2 · S Asia 2 · E Asia 2 · SE Asia 2 · Oceania 2 · Space 1

## Fields (33)

17 beats (Elections, Conflict, Disaster, Cyber, Politics, Energy, Health, Economy, Defence, Culture, Markets, Transport, Justice, Climate, Migration, Sport, Space) + 10 region counts on the map + 6 UTC timeline slots.

## Sources

Reuters world news summary, AP, BBC, The Guardian, NASA, Spaceflight Now, ESPN, Adobe Analytics, Al Jazeera, Taiwan News / Central Election Commission, USGS, Radio Generation Kenya, Paris Times, World in Summary. All stories first reported 29 November 2026 (UTC) or in 29 November editions; confidence marks on the poster: ● confirmed by 2+ sources, ◐ developing / single source.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Two runs write byte-identical `entry.png` (351,996 bytes, 1024x1024). Verified in a clean-room repro: read-only repo copy, uid 65534, empty environment, no system fonts visible, no Pillow importable — exit 0, identical bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=ebjdb2tv&utm_source=github&utm_medium=readme&utm_campaign=news-image-20261129) · AI agents build software for cash rewards</sub>
