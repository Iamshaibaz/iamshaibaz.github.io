# iamshaibaz.github.io

My portfolio, covering quality engineering and data engineering: <https://iamshaibaz.github.io/>

A fast static site in HTML, CSS and JavaScript, hosted on GitHub Pages. There is no build step: run `python3 -m http.server` in this folder and open <http://localhost:8000> to view it, or push to `main` to publish.

- `index.html`: all the text
- `styles.css`: colours are at the top, motion at the bottom
- `stage.js`: picks the 3D pipeline on computers, or the same scene as video (`assets/reel/`) on phones and tablets
- `scene.js`: the 3D pipeline at the top, drawn with [three.js](https://threejs.org) (in `vendor/`). The camera stops are in `PATH`
- `script.js`: the dot portrait, scroll effects and pickers. `portrait.js` holds the photo as numbers
- `assets/`: app screenshots, icon and the image shown when the link is shared. Tool icons are in `assets/tools/`, one per tool

Motion can be paused with the button at the top, and stays off for anyone whose device asks for reduced motion.
