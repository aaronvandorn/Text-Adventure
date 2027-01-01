# Zork tape deck

A browser player for Zork I, II and III, running the unmodified compiled games from the 2025 open-source release. No build step and no dependencies: open `index.html` through any web server, or host the folder on GitHub Pages.

## Features

- **Quick save and load**, with the two previous quick saves kept, plus named saves, an autosave after every move, turn-by-turn undo, and rewind by any number of moves
- **Automatic map** that draws only the rooms you have visited, on several levels, with room names, notes, dropped items and one-tap travel
- **Phone controls**: compass pad, verb buttons and tap-a-word commands
- **Blank tape**: load your own copy of another Z-machine game, from Infocom's to modern Inform ones (`.z3`, `.z4`, `.z5`, `.z7`, `.z8`, and the same inside `.zblorb` or `.zip`). The map works out each game's rooms, directions and player by itself. For later formats it does this by watching what moves when a direction is typed, first in a hidden copy of the game and then as you play. Version 6 (graphical) games, color, sound and real-time play aren't supported
- **Make your own**: an editor for typed-command games, choice-based stories, or both in one, with no code
- Light and dark themes

## Files

| File | What it is |
| --- | --- |
| `index.html` | Page and styles |
| `player.js` | Story, controls, saves, map drawing, the tape shelf |
| `atlas.js` | What the map knows, and how it learns from the running game |
| `zmachine.js` | Version 3 Z-machine interpreter |
| `zmachine5.js` | Versions 4, 5, 7 and 8: bigger tables, more instructions, an upper window and single-key input |
| `scout.js` | Learns where the player and rooms are in later-format games, for the map |
| `story1.js` to `story3.js` | The Zork I, II and III story files, base64 encoded |
| `author.js` | The editor: map, things, rules, scenes, checks, robot playtest |
| `library.js` | The parser, standard actions and choice scenes built into every exported game, and the step that turns a project into a story |
| `zcompile.js` | Compiler that writes version 3 story files |
| `example.js` | The Lamplighter's Round, a small example game |
| `test/smoke.js` | Quick check: `node test/smoke.js` |

## Making a game

Under "Make your own" on the shelf, start an adventure or a choice story, or open the example.

- **Map**: add rooms, and drag a selected room's dots to connect it to another room or to make a new one
- **Things**: items, scenery, containers, surfaces, doors with keys, and people
- **Rules**: when the player does something, if certain conditions hold, then these results follow. A *fact* such as "bridge lowered" is something a rule can make true and others can check
- **Scenes**: text with a list of choices. Link scenes for a whole story, or attach one to a person as a conversation
- **Story**: title, problem check, robot playtest, and export

The Claude artifact saves exports inside a `.zip`, which the blank tape can open directly; GitHub Pages saves the `.z3` itself. Exported `.z3` files play in this deck, Frotz and other Z-machine players. Limits come from the format: 255 rooms and things (two are reserved) and 128 KB. The parser and standard actions are new code, not taken from Zork.

## Saves

Saves and loaded tapes live in the visitor's browser. The Claude artifact version also keeps a private copy per signed-in viewer; on GitHub Pages that part switches itself off.

## Licensing

The three Zork story files come from [historicalsource/zork1](https://github.com/historicalsource/zork1), [zork2](https://github.com/historicalsource/zork2) and [zork3](https://github.com/historicalsource/zork3) under the MIT License, Copyright (c) 2025 Microsoft. See `LICENSE-zork.txt`. The Zork name and trademark belong to their owners, and this project is unofficial.

Other Infocom games have not been released under an open license, so none are included. `.gitignore` keeps story files from being committed by accident.
