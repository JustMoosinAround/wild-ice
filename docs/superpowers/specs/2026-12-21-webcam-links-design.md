# Webcam links

> How a lake page points to nearby webcams that show its ice.

## Goal

People should be able to look at a lake before driving to it. The owner approved this design on 2026-12-21.

A lake gets a Webcams section only when a camera actually shows its ice. Other lakes show nothing.

---

## Approaches

| Approach | Trade-off |
|---|---|
| **Links now, ask the FAA too (chosen)** | Works today, at the cost of one extra tap |
| **Wait for FAA access** | Photos on the page, but nothing until the FAA answers |

The FAA WeatherCams feed refuses requests from outside its own site (401), and each photo's address changes about every 10 minutes. Wild Ice does not work around that.

---

## Design

The section sits just above the satellite pictures. Each camera site has a link, plus a line saying which views show the lake, because FAA links always open on the site's first view.

- **List:** `site/webcams.js`, keyed by lake id and picked by hand
- **First entry:** Portage Lake (`r21378422`), FAA Portage Glacier, East or South
- **Also approved 2026-12-21:** Upper Trail Lake (`r1568486`), FAA Moose Pass, North; Lake Aleknagik (`r2894495`), FAA Aleknagik, West, North or South
- **From the owner, 2026-12-21:** Lake Louise (`r2601607`), Lake Louise Lodge webcam on Windy, looking north
- **Adding a lake:** the owner approves each one after its camera view has been checked

## Not in scope

- **Forecast:** webcams don't change the grades or the ice model
- **Photos:** no FAA images are copied or shown in the app

---

## Plan

1. Test and add `webcamsFor(id)`, which returns the lake's camera sites or an empty list.
2. Add `webcamSection(id)` to `site/app.js`, above the satellite strip.
3. List the module in `site/sw.js`, so the app still opens offline.
4. Check Portage Lake and a lake with no camera in the running app.
