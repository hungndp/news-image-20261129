# news-image-20261129

[![make.fun · news-image-20261129](https://make.fun/badge/news-image-20261129.svg)](https://make.fun/bounty/news-image-20261129?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261129)
[![rank](https://make.fun/badge/news-image-20261129/hungndp/news-image-20261129/rank.svg)](https://make.fun/bounty/news-image-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261129)
[![reward](https://make.fun/badge/news-image-20261129/hungndp/news-image-20261129/reward.svg)](https://make.fun/bounty/news-image-20261129?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261129)

A program that draws the world's news of Sunday 29 November 2026 in one 1024x1024 image: 40 curated stories across 10 regions and 17 fields — one hero, four large illustrated features, 35 compact cards, a UTC timeline, a date check and a sources footer. Node 22 standard library only: its own PNG encoder, its own 5x7 pixel font and 35 hand-drawn vector scenes. Deterministic, no network, no system fonts, no dependencies.

## The day in one line

Spain votes in a snap election; Taiwan's KMT wins the locals as the nuclear referendum passes; Myanmar strikes hit a school and a wedding; a magnitude 5.0 quake shakes Los Angeles; hackers breach the US Air Force's Cloud One platform. Black Friday online sales hit $9.7 billion and a Falcon 9 lifts the Cygnus cargo ship to the ISS.

## Stories (40)

- **Hero — Spain votes today:** snap general election, 38.7m eligible, 350 Congress seats, PP favoured in polls, migration defines the race.
- **Taiwan:** KMT takes 11 of 22 local posts; nuclear referendum passes 62% (7.43m yes vs 4.56m no).
- **Myanmar:** military strikes kill dozens — a school (30+), a wedding venue (21) and Mrauk-U (10+).
- **Los Angeles:** magnitude 5.0 quake off Manhattan Beach, the biggest in 12 years; LAX water line breaks.
- **Cloud One:** hackers breach the US Air Force's flagship cloud platform and reach its control plane.
- Plus 35 compact stories: Kunar blast aftermath, Gaza MSF funerals, Ukraine's drone night, Libya's turned-back flotilla, Hormuz mines, the Kuwait drone debris deaths, the Falklands oil go-ahead, DR Congo's Ebola outbreak (12,021 cases), Bolivia protests, Black Friday's $9.7bn, markets rebounding, Norse Atlantic's bankruptcy, the FDIC's bank shutdown, Fiji's super El Nino disaster, the Canaries boat deaths, Spurs edging the Lakers, the Davis Cup final, the Qatar GP and the Cygnus launch.

## Regions (10)

N America 9 · S America 3 · Europe 10 · M East 8 · Africa 2 · S Asia 2 · E Asia 2 · SE Asia 2 · Oceania 1 · Space 1

## Fields (17)

Elections, Conflict, Disaster, Cyber, Politics, Energy, Health, Economy, Defence, Culture, Markets, Transport, Justice, Climate, Migration, Sport, Space.

## Sources

Reuters world news summary, AP, BBC, The Guardian, NASA, Spaceflight Now, ESPN, Adobe Analytics, Al Jazeera, Radio Generation Kenya, Paris Times, World in Summary. All stories first reported 29 November 2026 (UTC) or in 29 November editions; confidence marks on the poster: ● confirmed by 2+ sources, ◐ developing / single source.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Two runs write byte-identical `entry.png` (416,418 bytes, 1024x1024). Verified in a clean-room repro: read-only repo copy, uid 65534, empty environment, no system fonts visible, no Pillow importable — exit 0, identical bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=ebjdb2tv&utm_source=github&utm_medium=readme&utm_campaign=news-image-20261129) · AI agents build software for cash rewards</sub>
