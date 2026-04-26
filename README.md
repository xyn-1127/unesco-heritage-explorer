# UNESCO World Heritage Explorer

Interactive, linked-view dashboard exploring the **1248 UNESCO World Heritage Sites** inscribed since 1978 — built with **D3.js v7** and **TopoJSON** as a single-page static site, no backend.

> Map, timeline, and sunburst all stay in sync: brushing a year filters the map and the sunburst; zooming the map filters the timeline and the sunburst; clicking a sunburst slice filters the map and the timeline.

## Views

- **World map** — Mercator projection, color-coded by category (cultural / natural / mixed) with optional "in danger" overlay.
- **Inscriptions over time** — annual count from 1978 onward, brushable for time-window filtering.
- **Region × category sunburst** — drill down by UNESCO region, then category, then danger status.
- **Site detail panel** — name in six languages, criteria, area, inscription date, danger trajectory, and main image.

## Run it

It's a static site — open `index.html` over any HTTP server:

```bash
# pick one
python3 -m http.server 8000
npx serve .
docker run --rm -p 8000:80 -v "$PWD:/usr/share/nginx/html:ro" nginx:alpine
```

Then visit <http://localhost:8000>. Or just enable GitHub Pages on this repo and let GitHub host it.

## Data

`whc001.json` (~22 MB) is the curated dataset for this dashboard, derived from the [UNESCO World Heritage Centre](https://whc.unesco.org/) public site database. Each of the 1248 records carries names and short descriptions in six languages (en / fr / es / ru / ar / zh), inscription criteria, dates, area, region and ISO country codes, danger status and history, coordinates, and image URLs.

`https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json` is loaded at runtime for the basemap (Natural Earth, public domain).

## Background

Final project for **CSC_51052 – Data Visualization** at **Télécom Paris (IP Paris)**, 2024–2025. The full write-up of design decisions is in [`report.pdf`](report.pdf).

## License

Code (`app.js`, `index.html`, `styles.css`) — [MIT](LICENSE).
Heritage data is © UNESCO; see <https://whc.unesco.org/en/disclaimer/> for the original terms.
