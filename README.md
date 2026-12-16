# The Other Route

A short interactive story about getting lost on the subway on the way to the best ice cream in town.
Final project for INST 630, Programming Human-Centered Interfaces (Fall 2026).

**Live site:** https://sonakshi1103.github.io/the-other-route/

## The story

You're new in the city and trying to reach a famous ice cream shop. On the subway platform you find a red
envelope with your name on it, and then your train pulls in. You can get on the train or open the envelope.

- **Get on the train:** talk with a stranger. How the conversation goes decides where you end up (three endings).
- **Open the envelope:** follow a hand-drawn map through a maze of back streets (one ending).

There are four endings. Progress and found endings are saved in the browser.

## How to run

1. Clone the repository.
2. Open the folder in VS Code and start **Live Server** on `index.html`.

The story loads `data/story.json` with `fetch`, so the page has to be served over HTTP. Opening
`index.html` by double-clicking it won't work; the page shows a message explaining this.

## Project structure

```
index.html          Entry page: every screen and its SVG scene
css/style.css       Layout, components, responsive and reduced-motion rules
js/script.js        Game logic, organized as model / view / controller sections
data/story.json     Story content: dialogue tree, endings and the maze grid
images/favicon.svg  Site icon
```

## Features

- A name form with validation (empty, too long, invalid characters), with inline errors announced to screen readers
- Platform walk, a branching dialogue in which the stranger's mood changes, a maze, and an ice cream order form
- Four endings with a recap of your choices, plus a route map of the endings you've found
- Auto-save and resume through `localStorage`, a pause menu, and a two-step "reset all progress"
- Responsive layouts for desktop, tablet, portrait phone and landscape phone

## Technologies

HTML, CSS (grid, flexbox, container query units, `:has()`), and vanilla JavaScript (fetch with
async/await, DOM manipulation, `localStorage`, the `<dialog>` element). No external libraries.
Code is formatted with Prettier (`.prettierrc.json`).

## Accessibility

- Every action works from the keyboard: number keys press the numbered buttons, arrow keys walk and move
  through the maze, and Esc opens the pause menu
- Focus moves to each new screen's main text. Changes that happen without moving focus are announced
  through a live region
- The maze reports which directions are open after every move, so it can be played without seeing the board
- Text and number badges meet 4.5:1 color contrast. Focus outlines are always visible, and animations turn
  off when the device has reduced motion enabled

## Testing

Played through all four endings with the keyboard at desktop (1440×900), tablet (820×1180), phone
(390×844) and landscape phone (844×390) sizes. The console stayed empty: no errors, warnings or failed
requests. Also tested an empty or invalid name, ordering without picking a flavor, walking into maze walls,
pausing at the maze exit, a corrupted save, a save from an older story file, and a failed `story.json` load.

## Credits and AI use

All illustrations are hand-written SVG made for this project.

AI use is acknowledged in the final project report, following the ACM standard.
