# Zork tape deck

A browser player for Zork I, II and III, running the unmodified compiled games from the 2025 open-source release. No build step and no dependencies: open `index.html` through any web server, or host the folder on GitHub Pages.

## Features

- **Quick save and load**, with the two previous quick saves kept, plus named saves, an autosave after every move, and turn-by-turn undo
- **Automatic map** that draws only the rooms you have visited, on several levels, with room names, notes, dropped items and one-tap travel
- **Phone controls**: compass pad, verb buttons and tap-a-word commands
- **Blank tape**: load your own copy of another version 3 (`.z3`) game. The map works out its rooms, directions and player by itself
- Light and dark themes

## Files

| File | What it is |
| --- | --- |
| `index.html` | Page and styles |
| `player.js` | Story, controls, saves, map drawing, the tape shelf |
| `atlas.js` | What the map knows, and how it learns from the running game |
| `zmachine.js` | Version 3 Z-machine interpreter |
| `story1.js` to `story3.js` | The Zork I, II and III story files, base64 encoded |
| `test/smoke.js` | Quick check: `node test/smoke.js` |

## Saves

Saves and loaded tapes live in the visitor's browser. The Claude artifact version also keeps a private copy per signed-in viewer; on GitHub Pages that part switches itself off.

## Licensing

The three Zork story files come from [historicalsource/zork1](https://github.com/historicalsource/zork1), [zork2](https://github.com/historicalsource/zork2) and [zork3](https://github.com/historicalsource/zork3) under the MIT License, Copyright (c) 2025 Microsoft. See `LICENSE-zork.txt`. The Zork name and trademark belong to their owners, and this project is unofficial.

Other Infocom games have not been released under an open license, so none are included. `.gitignore` keeps story files from being committed by accident.
