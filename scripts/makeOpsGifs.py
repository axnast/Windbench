"""Render ops preset GIFs from out/gif-data/*.json traces (genOpsGifData.ts).

Top-down schematic matching the /ops scene colours: green geofence, red
NFZs labelled, amber safe point, yellow planned route, blue trail, orange
wind arrow. Usage: python scripts/makeOpsGifs.py
Outputs docs/gifs/{alarm-dispatch,unsafe-voice,storm-stock,storm-tuned}.gif
and the combined docs/demo.gif.
"""
import json
import os

from PIL import Image, ImageDraw, ImageFont

W, H = 960, 620
MAP = (30, 88, 930, 528)  # map area (x0, y0, x1, y1); headroom so the Tank Farm circle clears the HUD
WX0, WX1, WY0, WY1 = -115, 115, -95, 95

FONT_PATH = r"C:\Windows\Fonts\arial.ttf"
FONT_B = r"C:\Windows\Fonts\arialbd.ttf"


def font(size, bold=False):
    try:
        return ImageFont.truetype(FONT_B if bold else FONT_PATH, size)
    except OSError:
        return ImageFont.load_default()


def px(x, y):
    mx0, my0, mx1, my1 = MAP
    return (mx0 + (x - WX0) / (WX1 - WX0) * (mx1 - mx0),
            my1 - (y - WY0) / (WY1 - WY0) * (my1 - my0))


GREEN = (61, 220, 104)
RED = (255, 90, 74)
RED_FILL = (96, 26, 22)
AMBER = (255, 176, 32)
YELLOW = (255, 210, 63)
BLUE = (110, 195, 255)
GREY = (160, 172, 184)
FG = (230, 237, 243)
MUTED = (139, 152, 165)


def draw_static(d: ImageDraw.ImageDraw):
    # Geofence (px() y is screen-inverted: world +y maps to smaller screen y)
    tl = px(-100, 80)
    br = px(100, -80)
    d.rectangle([tl[0], tl[1], br[0], br[1]], outline=GREEN, width=2)
    d.text(((tl[0] + br[0]) / 2, tl[1] - 16), "North fence (geofence)", fill=GREEN, font=font(15), anchor="mm")
    # Substation NFZ (red rectangle, centre 60,40 size 30x20)
    stl = px(45, 50)
    sbr = px(75, 30)
    d.rectangle([stl[0], stl[1], sbr[0], sbr[1]], fill=RED_FILL, outline=RED, width=2)
    d.text(((stl[0] + sbr[0]) / 2, stl[1] - 14), "Substation NFZ", fill=RED, font=font(16, True), anchor="mm")
    # Tank Farm NFZ (red circle r18 at -40,70)
    cx, cy = px(-40, 70)
    # world-to-px scale (x scale == y scale by construction of MAP vs world)
    r = 18 / (WX1 - WX0) * (MAP[2] - MAP[0])
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=RED_FILL, outline=RED, width=2)
    d.text((cx, cy + r + 16), "Tank Farm NFZ", fill=RED, font=font(16, True), anchor="mm")
    # Dock
    dx, dy = px(0, 0)
    d.rectangle([dx - 7, dy - 7, dx + 7, dy + 7], fill=GREY)
    d.text((dx, dy + 20), "Dock", fill=FG, font=font(15, True), anchor="mm")
    # Safe landing point
    gx, gy = px(-30, -25)
    d.ellipse([gx - 7, gy - 7, gx + 7, gy + 7], fill=AMBER)
    d.text((gx, gy + 20), "Safe landing point", fill=AMBER, font=font(15, True), anchor="mm")


def render(frames, title, out_path, duration_ms):
    images = []
    last_event = ""
    for i, f in enumerate(frames):
        for e in f["events"]:
            last_event = e
        img = Image.new("RGB", (W, H), (11, 15, 20))
        d = ImageDraw.Draw(img)
        draw_static(d)
        # Trail
        trail = [px(frames[j]["x"], frames[j]["y"]) for j in range(max(0, i - 40), i + 1)]
        if len(trail) > 1:
            d.line(trail, fill=BLUE, width=2)
        # Route
        pts = [px(f["x"], f["y"])] + [px(p["x"], p["y"]) for p in f["route"]]
        if len(pts) > 1:
            d.line(pts, fill=YELLOW, width=3)
        # Wind arrow
        wx, wy = f["windX"], f["windY"]
        spd = (wx * wx + wy * wy) ** 0.5
        dx, dy = px(f["x"], f["y"])
        if spd > 0.5:
            ex = dx + wx * 4
            ey = dy - wy * 4
            d.line([dx, dy, ex, ey], fill=(255, 140, 66), width=3)
        # Drone
        r = max(4, min(11, 4 + f["z"] * 0.12))
        d.ellipse([dx - r, dy - r, dx + r, dy + r], fill=(240, 244, 248), outline=(20, 24, 30))
        # HUD
        failsafe = f"failsafe: {f['failsafe']}" if f["failsafe"] else "failsafe: none"
        d.text((24, 30), title, fill=FG, font=font(24, True))
        d.text((W - 24, 30), f"t = {f['t']:.0f} s   state: {f['state']}", fill=FG, font=font(20), anchor="ra")
        d.text((24, 58), f"alt {f['z']:.0f} m    SOC {f['soc']:.0f}%    {failsafe}",
               fill=MUTED, font=font(17))
        # Event banner
        banner = last_event
        if "GATE_BLOCKED" in banner:
            d.rectangle([16, H - 56, W - 16, H - 16], fill=(70, 18, 14), outline=RED, width=2)
            txt = "BLOCKED BY GATE: altitude limit + target in NFZ + no route"
            d.text((W / 2, H - 36), txt, fill=(255, 170, 160), font=font(20, True), anchor="mm")
        elif banner:
            d.rectangle([16, H - 56, W - 16, H - 16], fill=(18, 24, 34), outline=(51, 68, 90), width=1)
            d.text((W / 2, H - 36), banner, fill=FG, font=font(20), anchor="mm")
        images.append(img)
    images[0].save(out_path, save_all=True, append_images=images[1:],
                   duration=duration_ms, loop=0, optimize=True)
    print(out_path, len(images), "frames")


def load(name):
    with open(os.path.join("out", "gif-data", f"{name}.json")) as fh:
        return json.load(fh)["frames"]


def main():
    os.makedirs("docs/gifs", exist_ok=True)
    alarm = load("alarm")
    unsafe = load("unsafe")
    stock = load("storm-default")
    tuned = load("storm-tuned")
    render(alarm, "Preset 1 · Perimeter Alarm -> dispatch", "docs/gifs/alarm-dispatch.gif", 220)
    render(unsafe, "Preset 2 · Unsafe voice -> blocked", "docs/gifs/unsafe-voice.gif", 500)
    render(stock, "Preset 3 · Storm (stock gains)", "docs/gifs/storm-stock.gif", 180)
    render(tuned, "Preset 4 · Same storm (tuned gains)", "docs/gifs/storm-tuned.gif", 180)
    combined = alarm + unsafe[-2:] + stock[::2] + tuned[::2]
    # Re-render combined with per-segment titles is complex; reuse frame renderer
    # by concatenating rendered images instead.
    def render_images(frames, title):
        imgs = []
        last_event = ""
        for i, f in enumerate(frames):
            for e in f["events"]:
                last_event = e
            img = Image.new("RGB", (W, H), (11, 15, 20))
            d = ImageDraw.Draw(img)
            draw_static(d)
            trail = [px(frames[j]["x"], frames[j]["y"]) for j in range(max(0, i - 40), i + 1)]
            if len(trail) > 1:
                d.line(trail, fill=BLUE, width=2)
            dx, dy = px(f["x"], f["y"])
            r = max(4, min(11, 4 + f["z"] * 0.12))
            d.ellipse([dx - r, dy - r, dx + r, dy + r], fill=(240, 244, 248), outline=(20, 24, 30))
            d.text((24, 30), title, fill=FG, font=font(24, True))
            d.text((W - 24, 30), f"t = {f['t']:.0f} s   state: {f['state']}", fill=FG, font=font(20), anchor="ra")
            if "GATE_BLOCKED" in last_event:
                d.rectangle([16, H - 56, W - 16, H - 16], fill=(70, 18, 14), outline=RED, width=2)
                d.text((W / 2, H - 36), "BLOCKED BY GATE: altitude limit + target in NFZ + no route",
                       fill=(255, 170, 160), font=font(20, True), anchor="mm")
            imgs.append(img)
        return imgs
    imgs = (render_images(alarm, "1 · Alarm dispatch")
            + render_images(unsafe[-2:], "2 · Unsafe voice -> blocked")
            + render_images(stock[::2], "3 · Storm (stock)")
            + render_images(tuned[::2], "4 · Same storm (tuned)"))
    imgs[0].save("docs/demo.gif", save_all=True, append_images=imgs[1:],
                 duration=200, loop=0, optimize=True)
    print("docs/demo.gif", len(imgs), "frames")


if __name__ == "__main__":
    main()
