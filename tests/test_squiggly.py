"""Opens Squiggly in a real browser and uses every button, on a desktop and a phone.

Run:  python tests/test_squiggly.py [folder for screenshots]
Needs the Playwright package for Python with Chromium.
"""
import functools
import http.server
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
failures = []


def check(name, ok, detail=""):
    print(("ok    " if ok else "FAIL  ") + name, detail)
    if not ok:
        failures.append(name)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128  # several browsers start at the same moment


class Site:
    def __init__(self, browser, url, label, **context):
        self.label = label
        self.context = browser.new_context(accept_downloads=True, **context)
        self.page = self.context.new_page()
        self.errors = []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page.on("console", lambda m: self.errors.append(m.text) if m.type == "error" else None)
        self.page.on("requestfailed", lambda r: self.errors.append("request failed " + r.url))
        self.page.goto(url)
        self.page.wait_for_selector("#layer-list li", state="attached")
        self.saved()

    def check(self, name, ok, detail=""):
        check(f"{self.label}: {name}", ok, detail)

    def js(self, code, arg=None):
        return self.page.evaluate(code, arg)

    def saved(self):
        self.page.wait_for_function("!unsaved && !saving", timeout=15000)

    def ink(self):
        """Painted area on the active layer, counted as on a 1600 pixel paper, and a value that changes with any pixel."""
        return self.js("""() => {
          const d = drawing.active.ctx.getImageData(0, 0, drawing.width, drawing.height).data;
          let n = 0, hash = 0;
          for (let i = 0; i < d.length; i += 4) {
            if (d[i + 3] > 8) n++;
            hash = (Math.imul(hash, 31) + d[i] + d[i + 1] * 3 + d[i + 2] * 7 + d[i + 3] * 11) | 0;
          }
          return [Math.round(n * (1600 / Math.max(drawing.width, drawing.height)) ** 2), hash];
        }""")

    def point(self, fx, fy):
        """Screen position of a place on the paper, given as fractions."""
        return self.js("([x, y]) => [camera.x + x * drawing.width * camera.zoom, camera.y + y * drawing.height * camera.zoom]", [fx, fy])

    def pixel(self, fx, fy):
        return self.js("([x, y]) => [...viewCtx.getImageData(Math.floor(x * drawing.width), Math.floor(y * drawing.height), 1, 1).data]", [fx, fy])

    def draw(self, *spots):
        mouse = self.page.mouse
        mouse.move(*self.point(*spots[0]))
        mouse.down()
        for spot in spots[1:]:
            mouse.move(*self.point(*spot), steps=8)
        mouse.up()

    def open_panel(self, panel):
        tab = self.page.locator(f'#tabs [data-sheet="{panel}"]')
        if tab.is_visible() and not self.page.locator(f"#{panel}").is_visible():
            tab.click()
            # Positions are only right once the panel has finished popping open.
            self.js("() => Promise.all(document.getAnimations().map(a => a.finished)).then(() => true)")

    def close_panel(self):
        self.js("() => showSheet(null)")

    def click_in(self, panel, selector):
        self.open_panel(panel)
        self.page.locator(selector).first.click()

    def tool(self, tool):
        self.click_in("tools", f'#brush-list [data-id="{tool}"], #tool-list [data-id="{tool}"]')

    def finish(self, finish):
        self.click_in("finishes", f'#finish-list [data-id="{finish}"]')

    def colour(self, code):
        self.open_panel("colours")
        self.page.fill("#hex", code)
        self.close_panel()

    def wipe(self, choice="all"):
        self.page.click("#clear-button")
        self.page.click(f'#clear-dialog [value="{choice}"]')
        self.js("() => new Promise(done => requestAnimationFrame(() => setTimeout(done)))")

    def shot(self, name):
        if SHOTS:
            self.page.wait_for_timeout(400)
            self.page.screenshot(path=str(SHOTS / f"{self.label}-{name}.png"))


WAVE = [(0.2, 0.5), (0.35, 0.35), (0.5, 0.5), (0.65, 0.65), (0.8, 0.5)]


def test_premium(s):
    s.click_in("finishes", '#finish-list [data-id="galaxy"]')
    s.check("a locked finish opens Premium and stays locked", s.page.locator("#premium-dialog").is_visible() and s.js("settings.finish") == "matte")
    s.shot("premium")
    s.page.fill("#premium-code", "WRONG")
    s.page.click("#premium-form button")
    s.page.wait_for_selector("#premium-wrong", state="visible")
    s.check("a wrong code unlocks nothing", not s.js("settings.premium"))
    # Use a throwaway code here, so the real one is never written down.
    s.js("""async () => {
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('TEST-CODE'));
      SHOP.codeHash = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
    }""")
    s.page.fill("#premium-code", " test-code ")
    s.page.click("#premium-form button")
    s.page.wait_for_selector("#premium-on", state="visible")
    s.check("the right code unlocks Premium", s.js("settings.premium"))
    s.page.keyboard.press("Escape")
    looks = set()
    for sticker in s.js("STICKERS.map(x => x.id)"):
        s.wipe()
        s.click_in("tools", f'#sticker-list [data-id="{sticker}"]')
        s.draw((0.3, 0.3), (0.5, 0.5))
        n, look = s.ink()
        looks.add(look)
        s.check(f"sticker {sticker} lands once", 4000 < n < 32400 and s.pixel(0.3, 0.3)[0] > 200, n)
    s.check("all stickers look different", len(looks) == 8, len(looks))


def test_brushes(s):
    results = set()
    for brush in s.js("BRUSHES.map(b => b.id)"):
        s.wipe()
        s.tool(brush)
        s.draw(*WAVE)
        n, look = s.ink()
        results.add(look)
        s.check(f"brush {brush} paints", n > 300, n)
    s.check("all brushes look different", len(results) == 10, len(results))


def test_finishes(s):
    results = set()
    s.tool("pen")
    s.js("() => { settings.sizes.pen = 60; }")
    for finish in s.js("FINISHES.map(f => f.id)"):
        s.wipe()
        s.finish(finish)
        s.draw(*WAVE)
        n, look = s.ink()
        results.add(look)
        s.check(f"finish {finish} paints", n > 3000, n)
    s.check("all finishes look different", len(results) == 13, len(results))
    s.finish("matte")


def test_tools(s):
    s.wipe()
    s.colour("#1133ee")
    s.tool("rectangle")
    s.draw((0.2, 0.2), (0.6, 0.6))
    outline = s.ink()[0]
    s.check("box is only an outline", outline > 500 and s.pixel(0.4, 0.4)[2] > 200 and s.pixel(0.4, 0.4)[0] > 200, outline)
    s.colour("#ee1133")
    s.tool("fill")
    s.page.mouse.click(*s.point(0.4, 0.4))
    r, g, b, _ = s.pixel(0.4, 0.4)
    s.check("fill colours the inside", r > 220 and g < 40, (r, g, b))
    s.check("fill stays inside the outline", min(s.pixel(0.8, 0.8)[:3]) > 200)

    s.colour("#00ff00")
    s.tool("pick")
    s.page.mouse.click(*s.point(0.4, 0.4))
    s.check("pick colour reads the paper", s.js("hex()") == "#ee1133", s.js("hex()"))
    s.check("pick returns to the last tool", s.js("settings.tool") == "fill")

    before = s.ink()
    s.tool("smudge")
    s.draw((0.4, 0.5), (0.4, 0.75))
    s.check("smudge drags paint outside", s.pixel(0.4, 0.66)[1] < 235 and s.ink() != before, s.pixel(0.4, 0.66))

    before = s.ink()[0]
    s.tool("eraser")
    s.draw((0.25, 0.4), (0.55, 0.4))
    s.check("eraser removes paint", s.ink()[0] < before - 2000)

    for shape in ["line", "ellipse", "triangle"]:
        s.wipe()
        s.tool(shape)
        s.draw((0.3, 0.3), (0.5, 0.45), (0.7, 0.6))
        s.check(f"{shape} draws once, not a trail", 300 < s.ink()[0] < 40000, s.ink()[0])

    s.wipe()
    s.open_panel("tools")
    s.page.check("#filled")
    s.tool("ellipse")
    s.draw((0.3, 0.3), (0.7, 0.7))
    s.check("filled shapes are solid", s.pixel(0.5, 0.5)[1] < 60)
    s.open_panel("tools")
    s.page.uncheck("#filled")
    s.close_panel()

    where = s.js("[camera.x, camera.y]")
    s.tool("move")
    s.draw((0.5, 0.5), (0.6, 0.6))
    s.check("move slides the paper", s.js("[camera.x, camera.y]") != where)
    s.js("() => fitPaper()")


def test_undo(s):
    s.wipe()
    s.tool("pen")
    empty = s.ink()
    s.draw((0.2, 0.2), (0.8, 0.2))
    one = s.ink()
    s.draw((0.2, 0.6), (0.8, 0.6))
    two = s.ink()
    s.page.click("#undo")
    s.check("undo takes back one stroke", s.ink() == one)
    s.page.keyboard.press("Control+z")
    s.check("undo twice gives an empty page", s.ink() == empty)
    s.page.click("#redo")
    s.page.keyboard.press("Control+y")
    s.check("redo brings both back", s.ink() == two)
    s.wipe("layer")
    s.check("clear this layer", s.ink()[0] == 0)
    s.page.click("#undo")
    s.check("clear can be undone", s.ink() == two)
    s.wipe("")
    s.check("keep my drawing changes nothing", s.ink() == two)


def test_sliders(s):
    s.wipe()
    s.tool("pen")
    widths = []
    for value in ["10", "60"]:
        s.wipe()
        s.page.locator("#size").fill(value)
        s.draw((0.2, 0.5), (0.8, 0.5))
        widths.append(s.ink()[0])
    s.check("size makes strokes thicker", widths[1] > widths[0] * 4, widths)
    s.wipe()
    s.page.locator("#opacity").fill("30")
    s.draw((0.2, 0.5), (0.8, 0.5))
    alpha = s.js("Math.max(...drawing.active.ctx.getImageData(drawing.width / 2, drawing.height / 2 - 20, 1, 40).data.filter((_, i) => i % 4 === 3))")
    s.check("strength makes strokes see-through", 65 < alpha < 90, alpha)
    s.page.locator("#opacity").fill("100")


def test_layers(s):
    s.wipe()
    s.tool("pen")
    s.colour("#ff0000")
    s.draw((0.2, 0.5), (0.8, 0.5))
    s.click_in("layers", "#layer-add")
    s.close_panel()
    s.colour("#0000ff")
    s.draw((0.5, 0.2), (0.5, 0.8))
    s.check("new layer is on top", s.pixel(0.5, 0.5)[2] > 200, s.pixel(0.5, 0.5))
    s.click_in("layers", '#layers [aria-label="Move layer down"]')
    s.check("move layer down", s.pixel(0.5, 0.5)[0] > 200, s.pixel(0.5, 0.5))
    s.click_in("layers", '#layers [aria-label="Move layer up"]')
    s.check("move layer up", s.pixel(0.5, 0.5)[2] > 200)
    s.click_in("layers", '#layers [aria-label="Hide Layer 2"]')
    s.check("hide layer", s.pixel(0.5, 0.5)[0] > 200 and s.pixel(0.5, 0.5)[2] < 60)
    s.close_panel()
    ink = s.ink()
    s.draw((0.1, 0.1), (0.3, 0.1))
    s.check("hidden layer is protected, with a message", s.ink() == ink and "hidden" in s.page.inner_text("#toast"))
    s.click_in("layers", '#layers [aria-label="Show Layer 2"]')
    s.page.locator("#layer-opacity").fill("50")
    r, _, b, _ = s.pixel(0.5, 0.5)
    s.check("layer strength blends", 90 < r < 165 and 90 < b < 165, (r, b))
    s.click_in("layers", '#layers [aria-label="Delete layer"]')
    s.check("delete layer", s.js("drawing.layers.length") == 1)
    s.page.click("#undo")
    s.check("deleting says so", "deleted" in s.page.inner_text("#toast"))
    s.check("undo brings the layer back", s.js("drawing.layers.length") == 2 and s.ink() == ink)
    s.close_panel()


def test_last_layer(s):
    s.wipe()
    s.tool("pen")
    s.draw(*WAVE)
    ink = s.ink()
    s.open_panel("layers")
    s.check("no arrows when there is nothing to move past", not s.page.locator('#layers [aria-label="Move layer up"]').is_visible())
    s.page.click('#layers [aria-label="Delete layer"]')
    s.check("the bin also empties the only layer", s.ink()[0] == 0 and s.js("drawing.layers.length") == 1)
    s.close_panel()
    s.page.click("#undo")
    s.check("undo brings the only layer back", s.ink() == ink)


def test_paper_and_colour(s):
    s.page.click("#paper-button")
    s.page.locator("#paper-colours button").nth(6).click()
    s.check("paper colour changes", s.js("drawing.paper.colour") == "#2c2350")
    looks = set()
    for texture in ["smooth", "rough", "canvas", "grid", "dots"]:
        s.page.click(f'#paper-textures [data-id="{texture}"]')
        looks.add(s.js("viewCtx.getImageData(0, 0, 60, 60).data.reduce((a, b) => (Math.imul(a, 31) + b) | 0, 0)"))
    s.check("every paper texture shows", len(looks) == 5)
    s.shot("paper")
    s.page.click("#paper-dialog .main")

    s.open_panel("colours")
    box = s.page.locator("#shade").bounding_box()
    s.page.mouse.click(box["x"] + box["width"] - 1, box["y"] + 1)
    s.page.locator("#hue").fill("120")
    s.check("colour square and hue slider", s.js("hex()") in ("#00ff00", "#01ff01", "#02ff02", "#03fe03"), s.js("hex()"))
    s.page.fill("#hex", "nonsense")
    s.check("wrong colour code is marked and ignored", "wrong" in (s.page.get_attribute("#hex", "class") or "") and s.js("hex()") != "nonsense")
    s.page.locator("#hue").focus()
    for name in s.js("Object.keys(PALETTES)"):
        s.page.select_option("#palette", name)
        s.page.locator("#palette-list button").nth(2).click()
        s.check(f"palette {name}", s.js("hex()") == s.js("n => PALETTES[n][2]", name), s.js("hex()"))
    s.page.locator("#recent-list button").nth(1).click()
    s.check("recent colours work", s.js("hex()") == s.js("settings.recent[1]"))
    s.shot("colours")
    s.close_panel()


def test_saving(s):
    s.saved()
    before = s.ink()
    layers = s.js("drawing.layers.map(l => [l.name, l.opacity, l.visible])")
    tool = s.js("settings.tool")
    s.page.reload()
    s.page.wait_for_selector("#layer-list li", state="attached")
    same = s.js("drawing.layers.map(l => [l.name, l.opacity, l.visible])") == layers
    s.check("refresh keeps layers, paper and tool", same and s.js("settings.tool") == tool and s.js("settings.premium") and s.js("drawing.paper.colour") == "#2c2350")
    s.check("refresh keeps the drawing", abs(s.ink()[0] - before[0]) < 20, (before[0], s.ink()[0]))
    with s.page.expect_download() as info:
        s.page.click("#save-button")
    data = Path(info.value.path()).read_bytes()
    width, height = int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")
    long = 1600 if s.label == "phone" else 2400
    s.check("the picture is big enough for its device", max(width, height) == long, (width, height))
    s.check("save picture makes a full-size PNG", data[:4] == b"\x89PNG" and [width, height] == s.js("[drawing.width, drawing.height]"), (info.value.suggested_filename, width, height))


def test_sound(s):
    s.js("""() => {
      window.pops = 0;
      const play = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (...a) { window.pops++; return play.apply(this, a); };
    }""")
    s.page.click("#undo")
    s.check("buttons pop", s.js("pops") == 1, s.js("pops"))
    s.draw((0.3, 0.3), (0.4, 0.3))
    s.check("drawing is silent", s.js("pops") == 1)
    s.page.click("#sound-button")
    count = s.js("pops")
    s.page.click("#mascot-button")
    s.check("mute stops the sounds", s.js("pops") == count)
    s.page.click("#sound-button")


def test_layout(s):
    for panel in ["tools", "finishes", "colours", "layers"]:
        s.open_panel(panel)
        s.shot(panel)
        hidden = s.js("""panel => [...document.querySelectorAll(`#top button, #controls button, #${panel}, #${panel} button`)]
          .filter(b => b.offsetParent || b.id === panel).filter(b => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 0.5; }).length""", panel)
        s.check(f"{panel} fits the screen width", hidden == 0, hidden)
        s.close_panel()


def test_desktop_extras(s):
    mouse = s.page.mouse
    zoom = s.js("camera.zoom")
    mouse.move(*s.point(0.5, 0.5))
    mouse.wheel(0, -300)
    s.page.wait_for_function("z => camera.zoom > z", arg=zoom)
    s.check("mouse wheel zooms", True)
    zoom = s.js("camera.zoom")
    s.page.click("#zoom-in")
    s.check("zoom in button", s.js("camera.zoom") > zoom)
    s.page.click("#zoom-out")
    s.page.click("#zoom-fit")
    s.check("fit button", s.js("camera.fitted"))
    before = s.js("camera.x")
    s.page.keyboard.down("Space")
    s.draw((0.5, 0.5), (0.6, 0.5))
    s.page.keyboard.up("Space")
    s.check("space and drag moves the paper", s.js("camera.x") > before)
    s.page.click("#zoom-fit")
    s.tool("pen")
    size = s.js("size()")
    s.page.keyboard.press("]")
    s.check("] makes the brush bigger", s.js("size()") > size)
    # A real pen reports pressure.
    widths = s.js("""() => {
      const measure = (pressure) => {
        stroke.begin({ brush: BRUSHES[1], finish: FINISHES[0], hex: '#000000', size: 40 });
        for (let i = 0; i <= 20; i++) stroke[i ? 'move' : 'start']({ x: 100 + i * 20, y: 200, time: i * 10, pressure });
        stroke.end(); stroke.compose();
        return stroke.out.getImageData(300, 100, 1, 200).data.filter((v, i) => i % 4 === 3 && v > 128).length;
      };
      return [measure(0.2), measure(1)];
    }""")
    s.check("pen pressure changes thickness", widths[1] > widths[0] * 1.8, widths)


def test_touch(s):
    """Real touch events: one finger draws, two fingers zoom without leaving a mark."""
    cdp = s.context.new_cdp_session(s.page)

    def touch(kind, *spots):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(spots)]})

    s.wipe()
    s.tool("pen")
    x, y = s.point(0.3, 0.4)
    touch("touchStart", (x, y))
    for i in range(1, 12):
        touch("touchMove", (x + i * 10, y + i * 4))
    touch("touchEnd")
    drawn = s.ink()
    s.check("one finger draws", drawn[0] > 300, drawn[0])
    zoom = s.js("camera.zoom")
    touch("touchStart", (x, y))
    touch("touchMove", (x + 8, y))
    touch("touchStart", (x + 8, y), (x + 80, y))
    for i in range(1, 12):
        touch("touchMove", (x + 8 - i * 3, y), (x + 80 + i * 5, y))
    touch("touchEnd")
    s.page.wait_for_timeout(100)
    s.check("two fingers zoom", s.js("camera.zoom") > zoom * 1.3, (zoom, s.js("camera.zoom")))
    s.check("two fingers leave no mark", s.ink() == drawn)
    s.js("() => fitPaper()")


DESKTOP = {"viewport": {"width": 1440, "height": 900}}
PHONE = {"viewport": {"width": 390, "height": 844}, "has_touch": True, "is_mobile": True, "device_scale_factor": 2}


SCREENS = [(360, 640), (477, 504), (740, 360), (844, 390), (915, 412), (768, 1024), (1024, 768), (1200, 800), (1250, 700), (1280, 720), (1366, 768), (1920, 1080)]


def run_screens(url):
    """Every control must be reachable, and the paper must not hide behind the panels."""
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for width, height in SCREENS:
            s = Site(browser, url, f"{width}x{height}", viewport={"width": width, "height": height})
            s.shot("start")
            for panel in ["tools", "finishes", "colours", "layers"]:
                s.open_panel(panel)
                outside = s.js("""panel => {
                  const controls = [...document.querySelectorAll('#top button, #controls button, #controls input, #tabs button')].filter(b => b.offsetParent);
                  const sideways = [...document.querySelectorAll(`#${panel} button, #${panel} input`)];
                  const box = (b) => b.getBoundingClientRect();
                  return controls.filter(b => box(b).left < 0 || box(b).right > innerWidth || box(b).top < 0 || box(b).bottom > innerHeight).length
                    + sideways.filter(b => box(b).left < 0 || box(b).right > innerWidth).length
                    + (box(document.getElementById(panel)).top < 0 ? 1 : 0);
                }""", panel)
                s.check(f"{panel} fits", outside == 0, outside)
                spilling = s.js("""panel => ['top', 'controls', 'tabs', panel].filter(id => $(id).scrollWidth > $(id).clientWidth + 1)""", panel)
                s.check(f"{panel}: nothing spills out of a panel", not spilling, spilling)
                s.shot(panel)
                s.close_panel()
            paper = s.js("""() => {
              const paper = view.getBoundingClientRect();
              const covered = ['top', 'controls'].some(id => { const r = $(id).getBoundingClientRect(); return paper.top < r.bottom && paper.bottom > r.top && paper.left < r.right && paper.right > r.left; });
              return covered ? 0 : Math.round(Math.min(paper.width, paper.height));
            }""")
            rows = s.js("new Set([...$('finish-list').children].map(b => b.offsetTop)).size")
            s.check("finishes share one row on laptops", width <= 1240 or rows == 1, rows)
            s.check("paper is clear and big enough", paper > 170, paper)
            s.tool("pen")
            s.draw(*WAVE)
            s.check("draws", s.ink()[0] > 300)
            s.check("no errors", not s.errors, s.errors)
            s.context.close()
        browser.close()


def run(url, label, context):
    with sync_playwright() as p:
        browser = p.chromium.launch()
        s = Site(browser, url, label, **context)
        s.shot("start")
        for test in [test_layout, test_premium, test_brushes, test_finishes, test_tools, test_undo, test_sliders, test_layers, test_last_layer, test_paper_and_colour, test_sound]:
            test(s)
        (test_touch if label == "phone" else test_desktop_extras)(s)
        test_saving(s)
        s.check("no errors in the console", not s.errors, s.errors)
        browser.close()


if __name__ == "__main__":
    server = Server(("127.0.0.1", 0), functools.partial(QuietHandler, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    address = f"http://127.0.0.1:{server.server_port}/index.html"
    with ThreadPoolExecutor() as pool:
        jobs = [pool.submit(run, address, "desktop", DESKTOP), pool.submit(run, address, "phone", PHONE), pool.submit(run_screens, address)]
        for job in jobs:
            job.result()
    print(f"\n{len(failures)} failed" if failures else "\nEverything passed")
    sys.exit(bool(failures))
