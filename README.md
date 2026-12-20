# Squiggly

A cute sketching website with 3D toy tools, real-feeling brushes and shiny paint.

**Try it: https://minahil-siddique.github.io/squiggly/**

![Squiggly with a drawing on the paper](docs/squiggly.png)

## What it does

- **10 brushes:** pencil, ink pen, calligraphy, marker, paint brush, watercolour, crayon, chalk, airbrush and spray paint
- **13 finishes:** matte, glossy, metallic, gold, silver, glitter, hologram, neon glow and pastel, plus rose gold, galaxy, rainbow and pearl in Premium
- **Tools:** eraser, smudge, fill, line, box, circle, triangle, colour picker, and eight 3D stickers in Premium
- **Any colour:** a full colour square, colour codes, eight palettes and recent colours
- **Up to 10 layers**, undo and redo, zoom, and paper colours and textures
- **PNG download** at 2400 × 1800 pixels on a computer (prints at 8 × 6 inches, 300 dpi) and 1600 × 1200 on a phone
- Saves by itself in the browser, and can be installed on a phone and used offline
- Works with a mouse, a finger or a pen with pressure

Drawings stay on the visitor's own device. Nothing is uploaded.

## How it works

Every brush only decides *where* paint goes, by drawing a mask. The finish then turns that mask into gold, glitter or glass-like paint. Keeping the two apart means any brush works with any finish: 10 brushes and 13 finishes give 130 kinds of paint.

While you draw, only the part of the picture that changed is painted again.

| File | Job |
| --- | --- |
| `js/engine.js` | Brushes, finishes and smudge |
| `js/drawing.js` | Paper, layers, undo, fill and autosave |
| `js/toys.js` | The 3D icons, stickers and mascot, made with Three.js |
| `js/app.js` | Buttons, touch input and zoom |
| `sw.js` | Offline use |

It is plain HTML, CSS and JavaScript with no build step. Open `index.html` to run it.

## Tests

`tests/test_squiggly.py` opens the site in Chromium at desktop and phone size, uses every brush, finish and tool with a real pointer, and checks the painted pixels, undo, layers, saving and downloads.

```
pip install playwright
playwright install chromium
python tests/test_squiggly.py
```

## Good to know

- Clearing browser data also clears the saved drawing, so download pictures you want to keep.
- The Premium lock runs in the browser. It keeps honest visitors honest, but it is not strong protection.
- It has been tested in Chromium, not yet in Safari or Firefox.

## Credits

[Three.js](https://threejs.org) (MIT), and the fonts Cherry Bomb One and Fredoka (SIL Open Font License). The licences are next to the files.
