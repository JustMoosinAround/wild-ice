# Private lakes

> How the app finds lakes with no public access and keeps them off the map.

## Goal

Show only lakes a skater can legally reach. The owner approved this design on 2026-12-21.

A lake is hidden only when the records show private land all around it and nothing public reaches the shore. When the records are unclear, the lake stays.

---

## Approaches

| Approach | Trade-off |
|---|---|
| **Map tags** | OpenStreetMap marks 1 of 2,314 lakes private, so this would catch almost nothing |
| **Private roads** | A clue only: it says nothing about who owns the shore |
| **Ownership records (chosen)** | Free, and covers the three main boroughs. Needs a review, because records miss some easements |

---

## The check

`python -m wildice.access` looks at a 25 m band of land around each lake of up to 1,000 acres. Any one of these keeps the lake:

- **Public land:** a borough, city, state or federal parcel touches the band
- **Public way:** a public road or trail passes within 40 m of the shore
- **Listed access:** Mat-Su's public lake-access list has a point within 150 m
- **Possible right-of-way:** a gap between parcels runs from the shore to the outside of the band
- **No answer:** the records are missing, or say nothing about the owner

A lake that passes all of these gets a second opinion from BLM's statewide land map. If BLM shows public land on more than 5% of the band, the lake stays.

Native allotments count as private, because each is one family's land.

---

## Native corporation land

The owner asked on 2026-12-21 to keep these lakes open. They stay on the map, and the lake page names the corporation and links to its permit or contact.

- **Which lakes:** the monthly check writes `state/land_permits.json`
- **Names and links:** `land_permits` in `config.yaml`

| Area | Source | Ownership field |
|---|---|---|
| **Anchorage** | Property Information | `Exemption_Types_All`, `Class` |
| **Mat-Su** | Cadastral Parcels, Waterbody Access | `GENOWN`, `FTYPE` |
| **Kenai** | Redacted Parcels | `OWN_TYPE_1` |

> **Important**: The check asks only for ownership categories. The one exception is the name of a Native corporation. It never requests a person's name or address.

---

## Review before hiding

The check hides nothing. It writes `state/access_review.md`, which lists the lakes it would hide and flags any with trip reports.

- **`private_lakes` in `config.yaml`:** approved lakes. They leave the map and lists, with no forecast or satellite checks.
- **`public_lakes` in `config.yaml`:** lakes to always show. The check stops listing them.

---

## Private lake pages

The owner approved 103 lakes on 2026-12-21 and asked to keep a page for each. Search still finds them, and members can comment or start a forum topic.

- **What the page shows:** the shoreline, property lines colored by kind of owner, comments and forum topics
- **What it leaves out:** forecast, satellite pictures and ice reports
- **Data:** `site/data/private/`, refreshed by the monthly check from the outlines in `state/private_lakes.geojson`

---

## Private roads

Roads and trails tagged `access=private` or `access=no`, and driveways, no longer set a lake's road or trail distance. They still count when deciding which lakes are in the catalog, so this change never drops a lake. A few remote unnamed lakes may join an averaged area, because they turn out to be farther from a public road.

---

## Limits

- Averaged areas of small remote lakes, marshes and rivers aren't checked.
- Lakes outside the three boroughs stay as they are.
- Unrecorded easements and owners who welcome skaters don't show in the records.
