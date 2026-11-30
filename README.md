<div align="center">

<img src="assets/banner.svg" alt="Rabbit Hole banner" width="900">

<br>

[![License: MIT](https://img.shields.io/badge/License-MIT-7aa2ff.svg?style=for-the-badge)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-3fb950.svg?style=for-the-badge)](extension/manifest.json)
[![Chrome | Edge | Brave](https://img.shields.io/badge/Chrome%20%7C%20Edge%20%7C%20Brave-supported-e3b341.svg?style=for-the-badge)](#install)
[![No tracking](https://img.shields.io/badge/tracking-none-f85149.svg?style=for-the-badge)](#privacy)

**A browser extension that maps how your research branches, how long you stay on each page, and when you wander off-topic.**

<br>

<img src="assets/demo.svg" alt="Animated demo: a browsing session grows as tabs open, and the colors shift as the reader drifts" width="800">

</div>

<img src="assets/wave.svg" width="100%" alt="">

## Why

You open one tab to fix a sourdough loaf. Forty minutes later you're reading about football transfers, and you can't tell how you got there. Rabbit Hole records the path, so you can see where the detour started, rewind it, and export the route that actually solved your problem.

## Features

- **Tab lineage:** every link opened into a new tab is linked to the page that spawned it
- **Time and depth:** circles grow with time spent, and the map shows how deep your rabbit hole went
- **Drift colors:** green is on-topic, yellow is wandering, red is drifting from your question
- **Replay:** scrub or play back a session like a video
- **Dead-end hiding:** hide off-topic branches that led nowhere
- **Focus alert:** a gentle card asks "still on track?" after about 90 seconds off-topic
- **Export:** download the winning branch as a Markdown file
- **Sessions:** start fresh maps and look back at old ones, kept across browser restarts
- **Pan and zoom** with smooth animations throughout

<img src="assets/wave.svg" width="100%" alt="">

## Install

> You don't need to know any code. Follow these steps.

1. **Download** this repository: click the green **Code** button above, then **Download ZIP**, and unzip it.
2. Open Chrome (or Edge, or Brave) and go to `chrome://extensions`.
3. Turn on **Developer mode** (switch in the top-right corner).
4. Click **Load unpacked** and select the **`extension`** folder inside the unzipped project.
5. Pin **Rabbit Hole** to your toolbar with the puzzle-piece icon.

<details>
<summary><b>Updating after a new version</b></summary>

<br>

Click **Update** on `chrome://extensions` (or remove and reload the `extension` folder). Refresh any open pages so they start reporting again.

</details>

## How to use

1. Click the Rabbit Hole icon to open the map.
2. Type your question and click **Save question**.
3. Browse normally. Each tab becomes a circle, and lines show which page opened which.
4. Drag to pan, scroll to zoom, and click **Fit** to see everything.
5. Click a circle to see its details, or **Open tab** to jump back to it.
6. Click the page where you found your answer, then click **Export path**.

<details>
<summary><b>Keyboard and mouse</b></summary>

<br>

| Action | How |
| --- | --- |
| Pan | Drag the background |
| Zoom | Scroll wheel |
| Select a node | Click it |
| Deselect | `Esc` |
| Replay | Drag the slider, or press **Play** |

</details>

<details>
<summary><b>How drift scoring works</b></summary>

<br>

Rabbit Hole compares the words in your question with the words in each page's title, headings, and web address. The more overlap, the more on-topic the page is.

This version doesn't use an AI model, so it works offline and with no downloads. It's approximate: it counts words rather than understanding meaning. A future version may use local AI embeddings for better accuracy.

</details>

## Privacy

- **Nothing leaves your computer.** There are no servers, accounts, or analytics.
- Only **page titles, headings, and web addresses** are saved. Page body text is never read or stored.
- All data lives in your browser's local storage. Uninstalling the extension removes it.

## Roadmap

- [x] Tab lineage and dwell time
- [x] Interactive graph with pan, zoom, and replay
- [x] Dead-end hiding and focus alerts
- [x] Markdown export
- [ ] Local AI embeddings for meaning-based drift
- [ ] Firefox support
- [ ] Customizable drift thresholds
- [ ] Session comparison

<img src="assets/wave.svg" width="100%" alt="">

## Project structure

```
rabbit-hole/
├── extension/        the Chrome extension (load this folder)
│   ├── manifest.json
│   ├── background.js the tracker: tabs, time, sessions, alerts
│   ├── content.js    reads page titles and headings, shows the alert card
│   ├── drift.js      scores how far a page is from your question
│   ├── canvas.html   the map screen
│   └── canvas.js     draws the map and handles interaction
├── assets/           animated graphics used in this README
├── LICENSE
└── README.md
```

## Contributing

Contributions are welcome. Open an issue to discuss a change first, then send a pull request. Keep changes small and focused, and test them by loading the `extension` folder in Chrome.

## License

Released under the [MIT License](LICENSE). Free to use, modify, and share.

<div align="center">

<br>

<img src="assets/wave.svg" width="100%" alt="">

<sub>Made to help you find your way back.</sub>

</div>
