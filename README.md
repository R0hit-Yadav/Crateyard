# Crateyard

Learn Rust, one crate at a time.

**Open it: https://r0hit-yadav.github.io/Crateyard/**

![The Crateyard harbour: four ships loaded with containers, one per lesson](icons/cover.jpg)

Crateyard is a free Rust course that runs in the browser. It looks like a 3D container harbour: four ships are the four levels, and every container is a lesson. There is nothing to install and no account.

## What is inside

| | |
|---|---|
| **Learn** | 56 lessons from `println!` to unsafe code, async runtimes, macros and embedded Rust, with step-by-step memory diagrams |
| **Practice** | 48 coding challenges with tests, hints and solutions |
| **Review** | A deck that brings lesson questions back after 1, 3, 7, 16, 35 and 90 days |
| **Games** | Crane operator (3D), Borrow inspector, Copy or move, Load order, Dead reckoning |
| **Labs** | 10 interactive models: overflow, UTF-8, iterators, lifetimes, data races, async, Vec growth, reference counts, threads, match |
| **Libraries** | 16 detailed guides to popular crates: tokio, rayon, crossbeam, dashmap, serde, regex, chrono, itertools, rand, anyhow, thiserror, tracing, clap, reqwest, axum and sqlx. Every program was compiled, and nearly all show their recorded output |
| **Workbench** | An editor with a Rust runner. Share a program as a link |
| **Cookbook** | 30 short recipes that use only the standard library |
| **Reference** | 235 keywords, methods, commands and error codes |
| **Projects** | 8 projects to build on your own computer |

Progress is stored in your browser. You can save it to a file and load it on another device. After the first visit the site also works offline.

## The Rust runner

`js/runner.js` is a small interpreter for a teaching subset of Rust. It finds many mistakes, but it is not a full type checker or borrow checker. Every example links to the official [Rust Playground](https://play.rust-lang.org/) for the final word.

## Run it locally

There is no build step. Serve the folder with any web server:

```sh
npm start        # http://localhost:8000, needs Python 3
```

## Tests

```sh
npm test            # content is complete and matches the runner (Node 22 or newer)
npm run check:rust  # compiles over 300 programs from the site with your rustc
npm run check:crates  # compiles and runs the Libraries examples with the real crates
```

Every push to `main` runs the tests. If they pass, the site is published to GitHub Pages from the `gh-pages` branch.

## Where things are

```
index.html, styles.css   the page
js/app.js                routing, lessons, practice, review, workbench, progress
js/harbor.js             3D scenes (three.js)
js/runner.js             the Rust interpreter
js/games.js, js/viz.js   games, labs and memory diagrams
data/*.json              all course content
sw.js                    offline support
vendor/                  three.js and fonts, with their licences
```

To add a challenge or a recipe, edit the JSON file and run the tests. After editing a library example, `npm run check:crates -- --update` records its new output.

Crateyard is an independent learning project. It is not affiliated with or endorsed by the Rust Foundation or the Rust Project.
