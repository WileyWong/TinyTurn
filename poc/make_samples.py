import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = os.path.join(os.path.dirname(__file__), "samples")
os.makedirs(OUT, exist_ok=True)
random.seed(42)


def font(name, size):
    return ImageFont.truetype(os.path.join(r"C:\Windows\Fonts", name), size)


def ss_canvas(w, h, s=3):
    img = Image.new("RGB", (w * s, h * s), "white")
    return img, ImageDraw.Draw(img), s


def save_ss(img, s, name):
    out = img.resize((img.width // s, img.height // s), Image.LANCZOS)
    out.save(os.path.join(OUT, name), optimize=True)
    print(name, out.size)


def bezier(points, steps=80):
    out = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1 - t
        x = (mt ** 3) * points[0][0] + 3 * (mt ** 2) * t * points[1][0] + 3 * mt * (t ** 2) * points[2][0] + (t ** 3) * points[3][0]
        y = (mt ** 3) * points[0][1] + 3 * (mt ** 2) * t * points[1][1] + 3 * mt * (t ** 2) * points[2][1] + (t ** 3) * points[3][1]
        out.append((x, y))
    return out


# 1. Flat color logo (1000x1000)
def make_logo():
    W = 1000
    img, d, s = ss_canvas(W, W, 3)
    # background rounded badge
    d.rounded_rectangle([90 * s, 90 * s, 910 * s, 910 * s], radius=180 * s, fill="#1f3a93")
    # orange hexagon mark
    cx, cy, r = 500 * s, 390 * s, 170 * s
    pts = [(cx + r * math.cos(math.radians(60 * i - 30)), cy + r * math.sin(math.radians(60 * i - 30))) for i in range(6)]
    d.polygon(pts, fill="#ff8a00")
    d.polygon([(cx + r * 0.5 * math.cos(math.radians(60 * i)), cy + r * 0.5 * math.sin(math.radians(60 * i))) for i in range(6)], fill="#fff4e0")
    # wordmark
    f = font("arialbd.ttf", 150 * s)
    text = "NOVA"
    bbox = d.textbbox((0, 0), text, font=f)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text((W * s / 2 - tw / 2, 640 * s), text, font=f, fill="white")
    # accent bar
    d.rounded_rectangle([360 * s, 820 * s, 640 * s, 850 * s], radius=15 * s, fill="#ff8a00")
    save_ss(img, s, "logo_1000.png")


# 2. Black & white line art (1000x1000)
def make_lineart():
    W = 1000
    img, d, s = ss_canvas(W, W, 3)
    black = "#111111"
    lw = 7 * s
    # house-like wireframe + curves
    d.polygon([(180 * s, 520 * s), (500 * s, 230 * s), (820 * s, 520 * s)], outline=black, width=lw)
    d.rectangle([270 * s, 520 * s, 730 * s, 820 * s], outline=black, width=lw)
    d.rectangle([440 * s, 650 * s, 560 * s, 820 * s], outline=black, width=lw)
    d.ellipse([350 * s, 560 * s, 440 * s, 650 * s], outline=black, width=lw)
    # flowing curves
    curve = bezier([(120 * s, 860 * s), (260 * s, 760 * s), (360 * s, 920 * s), (520 * s, 860 * s)])
    d.line(curve, fill=black, width=lw * 2)
    curve2 = bezier([(600 * s, 850 * s), (720 * s, 760 * s), (820 * s, 900 * s), (900 * s, 780 * s)])
    d.line(curve2, fill=black, width=lw * 2)
    # sun rays
    d.ellipse([690 * s, 180 * s, 820 * s, 310 * s], outline=black, width=lw)
    for a in range(0, 360, 45):
        rad = math.radians(a)
        d.line(
            [
                (755 * s + 85 * s * math.cos(rad), 245 * s + 85 * s * math.sin(rad)),
                (755 * s + 120 * s * math.cos(rad), 245 * s + 120 * s * math.sin(rad)),
            ],
            fill=black,
            width=lw,
        )
    f = font("georgiab.ttf", 54 * s)
    d.text((140 * s, 110 * s), "LINE ART", font=f, fill=black)
    save_ss(img, s, "lineart_1000.png")


# 3. Seal / stamp (800x800) red with white cutout strokes + Chinese chars
def make_seal():
    W = 800
    img, d, s = ss_canvas(W, W, 3)
    red = "#c62828"
    d.rounded_rectangle([80 * s, 80 * s, 720 * s, 720 * s], radius=40 * s, fill=red)
    # inner border
    d.rounded_rectangle([135 * s, 135 * s, 665 * s, 665 * s], radius=20 * s, outline="white", width=12 * s)
    # star
    cx, cy, r1, r2 = 400 * s, 320 * s, 92 * s, 38 * s
    pts = []
    for i in range(10):
        rad = math.radians(-90 + 36 * i)
        rr = r1 if i % 2 == 0 else r2
        pts.append((cx + rr * math.cos(rad), cy + rr * math.sin(rad)))
    d.polygon(pts, fill="white")
    # Chinese characters
    f = font("msyhbd.ttc", 190 * s)
    for ch, (x, y) in zip("印章", [(250, 450), (430, 450)]):
        d.text((x * s, y * s), ch, font=f, fill="white")
    # slight ink noise
    out = img.resize((W, W), Image.LANCZOS)
    px = out.load()
    for _ in range(900):
        x, y = random.randrange(W), random.randrange(W)
        r, g, b = px[x, y]
        if r > 120:
            k = random.choice([-1, 1]) * random.randint(5, 25)
            px[x, y] = (max(0, min(255, r + k)), max(0, min(255, g + k // 3)), max(0, min(255, b + k // 3)))
    out.save(os.path.join(OUT, "seal_800.png"), optimize=True)
    print("seal_800.png", out.size)


# 4. Handwritten-like signature (1000x600)
def make_signature():
    W, H = 1000, 600
    img, d, s = ss_canvas(W, H, 3)
    ink = "#101010"
    strokes = [
        ([(110, 360), (200, 160), (310, 470), (420, 250)], 15),
        ([(380, 300), (470, 120), (560, 430), (650, 230)], 13),
        ([(600, 320), (700, 200), (790, 380), (880, 240)], 14),
        ([(180, 430), (360, 380), (560, 470), (840, 400)], 11),
    ]
    for pts, w in strokes:
        scaled = [(x * s, y * s) for x, y in pts]
        line = bezier(scaled)
        d.line(line, fill=ink, width=w * s, joint="curve")
    img = img.filter(ImageFilter.GaussianBlur(0.6 * s))
    save_ss(img, s, "signature_900x600.png")


# 5. Noisy scanned document (1000x1300)
def make_scan():
    W, H = 1000, 1300
    s = 2
    # paper background with illumination gradient
    img = Image.new("RGB", (W * s, H * s), "white")
    px = img.load()
    for y in range(H * s):
        for x in range(0, W * s, 1):
            # uneven lighting: brighter top-left, shadow bottom-right + slight noise
            gx = x / (W * s)
            gy = y / (H * s)
            base = 238 - 26 * gx - 18 * gy + random.randint(-4, 4)
            base = int(max(200, min(255, base)))
            px[x, y] = (base, base - 2, base - 8)
    d = ImageDraw.Draw(img)
    ink = (22, 22, 24)
    f_title = font("arialbd.ttf", 50 * s)
    f_body = font("arial.ttf", 30 * s)
    d.text((80 * s, 80 * s), "PURCHASE ORDER #2026-0418", font=f_title, fill=ink)
    d.line([(80 * s, 160 * s), (920 * s, 160 * s)], fill=ink, width=4 * s)
    # diagram / stamp rectangles
    d.rectangle([80 * s, 210 * s, 420 * s, 430 * s], outline=ink, width=5 * s)
    d.line([(80 * s, 270 * s), (420 * s, 270 * s)], fill=ink, width=3 * s)
    d.line([(80 * s, 340 * s), (420 * s, 340 * s)], fill=ink, width=3 * s)
    d.rectangle([250 * s, 210 * s, 250 * s, 430 * s], fill=ink, width=2 * s)
    d.ellipse([620 * s, 220 * s, 860 * s, 460 * s], outline=ink, width=6 * s)
    d.text((690 * s, 300 * s), "OK", font=font("arialbd.ttf", 80 * s), fill=ink)
    # body text lines (simulate text with slightly wavy bars + real words)
    y = 520
    for i, line in enumerate(
        [
            "Supplier: Northwind Components Ltd.",
            "Ship to: 42 Harbor Road, Building 7, Unit 12",
            "Payment terms: Net 30 days from invoice date",
            "Subtotal 4,820.00   Tax 385.60   Total 5,205.60",
        ]
    ):
        d.text((80 * s, y * s), line, font=f_body, fill=ink)
        y += 66
    # signature scribble
    line = bezier([(120 * s, 900 * s), (240 * s, 800 * s), (330 * s, 980 * s), (480 * s, 860 * s)])
    d.line(line, fill=ink, width=5 * s)
    d.text((560 * s, 870 * s), "Authorized Signature", font=f_body, fill=ink)
    # margin dashes
    for yy in range(200, 1150, 40):
        d.line([(930 * s, yy * s), (950 * s, yy * s)], fill=ink, width=2 * s)
    out = img.resize((W, H), Image.LANCZOS)
    out.save(os.path.join(OUT, "scan_1000x1300.png"), optimize=True)
    print("scan_1000x1300.png", out.size)


# 6. Flat-color illustration (1200x900)
def make_illustration():
    W, H = 1200, 900
    s = 2
    img = Image.new("RGB", (W * s, H * s), "#a8d8ea")
    d = ImageDraw.Draw(img)
    # sun
    d.ellipse([880 * s, 100 * s, 1060 * s, 280 * s], fill="#ffd166")
    # clouds
    for cx, cy, sc in [(260, 180, 1.0), (620, 130, 0.7)]:
        for dx, dy, r in [(-60, 10, 55), (0, -20, 70), (70, 10, 55), (20, 30, 60)]:
            d.ellipse([(cx + dx * sc - r * sc) * s, (cy + dy * sc - r * sc) * s, (cx + dx * sc + r * sc) * s, (cy + dy * sc + r * sc) * s], fill="white")
    # mountains (3 layers)
    d.polygon([(0, 640 * s), (260 * s, 300 * s), (520 * s, 640 * s)], fill="#6c8ebf")
    d.polygon([(260 * s, 640 * s), (260 * s, 300 * s), (380 * s, 460 * s), (520 * s, 640 * s)], fill="#5476a8")
    d.polygon([(350 * s, 640 * s), (680 * s, 250 * s), (1000 * s, 640 * s)], fill="#46689a")
    d.polygon([(680 * s, 640 * s), (680 * s, 250 * s), (800 * s, 420 * s), (1000 * s, 640 * s)], fill="#385886")
    # snow caps
    d.polygon([(680 * s, 250 * s), (610 * s, 345 * s), (680 * s, 330 * s), (750 * s, 350 * s)], fill="#eef6ff")
    d.polygon([(260 * s, 300 * s), (210 * s, 370 * s), (260 * s, 360 * s), (310 * s, 375 * s)], fill="#eef6ff")
    # ground
    d.rectangle([0, 640 * s, 1200 * s, 900 * s], fill="#7fb069")
    d.ellipse([-200 * s, 600 * s, 600 * s, 980 * s], fill="#92c47c")
    # trees
    for tx, ty, ts in [(180, 690, 1.0), (980, 700, 1.2), (1080, 730, 0.8)]:
        d.rectangle([tx * s - 8 * ts * s, ty * s, tx * s + 8 * ts * s, (ty + 95 * ts) * s], fill="#6b4f3a")
        for k in range(3):
            yy = ty * s - k * 45 * ts * s
            w = (58 - k * 12) * ts * s
            d.polygon([(tx * s - w, yy + 20 * s), (tx * s, yy - 50 * ts * s), (tx * s + w, yy + 20 * s)], fill="#2f7a4d" if k % 2 == 0 else "#276a41")
    # river
    d.polygon([(430 * s, 640 * s), (570 * s, 640 * s), (780 * s, 900 * s), (300 * s, 900 * s)], fill="#4ea8de")
    d.polygon([(470 * s, 640 * s), (525 * s, 640 * s), (650 * s, 900 * s), (430 * s, 900 * s)], fill="#7dc4ee")
    # birds
    for bx, by in [(420, 220), (520, 270), (300, 300)]:
        d.arc([bx * s, by * s, (bx + 34) * s, (by + 22) * s], 200, 340, fill="#333333", width=4 * s)
        d.arc([(bx + 28) * s, by * s, (bx + 62) * s, (by + 22) * s], 200, 340, fill="#333333", width=4 * s)
    out = img.resize((W, H), Image.LANCZOS)
    out.save(os.path.join(OUT, "illustration_1200x900.png"), optimize=True)
    print("illustration_1200x900.png", out.size)


# 7. Photo-like gradient/noise image (for reference only)
def make_photo():
    W, H = 1200, 900
    img = Image.new("RGB", (W, H))
    px = img.load()
    for y in range(H):
        for x in range(W):
            t = y / H
            u = x / W
            r = int(120 + 90 * math.sin(u * 5 + t * 2) + 60 * u)
            g = int(100 + 70 * math.sin(u * 4 - t * 3 + 1.2) + 40 * t)
            b = int(150 + 60 * math.cos(u * 3 + t * 4))
            noise = random.randint(-10, 10)
            px[x, y] = (max(0, min(255, r + noise)), max(0, min(255, g + noise)), max(0, min(255, b + noise)))
    img = img.filter(ImageFilter.GaussianBlur(2))
    img.save(os.path.join(OUT, "photo_1200x900.jpg"), quality=88, optimize=True)
    print("photo_1200x900.jpg", img.size)


# 8. 12MP JPEG for decode/resize test
def make_big():
    W, H = 4000, 3000
    img = Image.new("RGB", (W, H), "#a8d8ea")
    d = ImageDraw.Draw(img)
    d.ellipse([2800, 300, 3600, 1100], fill="#ffd166")
    d.polygon([(0, 2200), (1100, 700), (2200, 2200)], fill="#46689a")
    d.polygon([(1500, 2200), (2700, 600), (4000, 2200)], fill="#385886")
    d.rectangle([0, 2200, W, H], fill="#7fb069")
    for i in range(40):
        x = random.randrange(0, W)
        y = random.randrange(2000, 2800)
        r = random.randrange(30, 90)
        d.ellipse([x - r, y - r, x + r, y + r], fill=random.choice(["#92c47c", "#6aa35c", "#b8d8a0"]))
    # add mild texture so jpeg isn't trivially small
    small = img.resize((W // 4, H // 4), Image.LANCZOS)
    img = img.filter(ImageFilter.GaussianBlur(1.2))
    img.save(os.path.join(OUT, "big_4000x3000.jpg"), quality=86, optimize=True)
    print("big_4000x3000.jpg", img.size)


if __name__ == "__main__":
    make_logo()
    make_lineart()
    make_seal()
    make_signature()
    make_scan()
    make_illustration()
    make_photo()
    make_big()
