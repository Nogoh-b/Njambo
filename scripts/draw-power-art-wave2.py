"""Illustrations provisoires des 18 nouvelles cartes de pouvoir (720 px, + 256 et 128).
Dessinées à 1440 px puis réduites (anti-crénelage). Style aligné sur les cartes existantes :
fond coloré texturé, cadre doré à pierres, emblème central."""
import math
import random
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(sys.argv[1])
S = 1440
C = S // 2

TONES = {
    "gold": ((252, 222, 150), (150, 84, 28)),
    "teal": ((170, 246, 228), (12, 96, 90)),
    "pink": ((255, 170, 200), (128, 26, 70)),
    "cobalt": ((176, 204, 255), (26, 46, 120)),
}
GOLD = (232, 182, 72)
GOLD_D = (140, 92, 24)
GOLD_L = (255, 236, 160)
WHITE = (255, 255, 255)
INK = (40, 22, 30)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def radial(inner, outer, w=S, h=S, power=1.25, cy=0.46):
    small = Image.new("RGB", (w // 8, h // 8))
    px = small.load()
    for y in range(h // 8):
        for x in range(w // 8):
            d = math.hypot(x * 8 - w / 2, y * 8 - h * cy) / (max(w, h) * 0.72)
            px[x, y] = lerp(inner, outer, min(1, d ** power))
    return small.resize((w, h), Image.BICUBIC).convert("RGBA")


def background(tone, seed, w=S, h=S):
    inner, outer = TONES[tone]
    img = radial(inner, outer, w, h)
    over = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    od = ImageDraw.Draw(over)
    step = 72
    for i in range(-h, 2 * w, step):  # treillis losangé discret
        od.line([(i, 0), (i + h, h)], fill=(255, 255, 255, 18), width=3)
        od.line([(i, h), (i + h, 0)], fill=(255, 255, 255, 18), width=3)
    rnd = random.Random(seed)
    for _ in range(140 * h // S):  # poussière lumineuse
        x, y, r = rnd.randrange(w), rnd.randrange(h), rnd.choice([2, 3, 4, 5])
        od.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255, rnd.randrange(30, 90)))
    return Image.alpha_composite(img, over)


def sparkle(draw, x, y, r, alpha=230):
    pts = []
    for k in range(8):
        a = math.pi / 4 * k
        rr = r if k % 2 == 0 else r * 0.22
        pts.append((x + math.cos(a) * rr, y + math.sin(a) * rr))
    draw.polygon(pts, fill=(255, 255, 255, alpha))


def frame(img, gem, inset=0, w=34):
    d = ImageDraw.Draw(img)
    W, H = img.size
    o = inset
    for i in range(w):  # cadre doré en dégradé
        t = abs(i - w / 2) / (w / 2)
        d.rectangle([o + i, o + i, W - 1 - o - i, H - 1 - o - i], outline=lerp(GOLD_L, GOLD_D, t))
    d.rectangle([o + w + 4, o + w + 4, W - o - w - 5, H - o - w - 5], outline=(110, 64, 18), width=6)
    d.rectangle([o + w + 12, o + w + 12, W - o - w - 13, H - o - w - 13], outline=(255, 226, 140), width=3)
    for (x, y) in [(o + w, o + w), (W - o - w, o + w), (o + w, H - o - w), (W - o - w, H - o - w)]:
        d.ellipse([x - 30, y - 30, x + 30, y + 30], fill=GOLD_D)
        d.ellipse([x - 22, y - 22, x + 22, y + 22], fill=gem)
        d.ellipse([x - 12, y - 16, x, y - 4], fill=(255, 255, 255))
    for (x, y) in [(W // 2, o + w // 2 + 2), (W // 2, H - o - w // 2 - 2), (o + w // 2 + 2, H // 2), (W - o - w // 2 - 2, H // 2)]:
        d.ellipse([x - 12, y - 12, x + 12, y + 12], fill=(40, 70, 160))
        d.ellipse([x - 5, y - 8, x + 2, y - 2], fill=(220, 230, 255))


def glow(img, shape_fn, color, blur=40, alpha=170):
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    shape_fn(ImageDraw.Draw(layer), (*color, alpha))
    layer = layer.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(img, layer)


def shadow(img, shape_fn, offset=(18, 26), blur=24):
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    shape_fn(d, (0, 0, 0, 120))
    layer = layer.filter(ImageFilter.GaussianBlur(blur))
    moved = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    moved.paste(layer, offset, layer)
    return Image.alpha_composite(img, moved)


FONT_PATHS = ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf"]


def font(size):
    for path in FONT_PATHS:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def playing_card(w, h, face, suit="♠", rank="", red=False):
    """Carte à jouer sur un calque, à faire pivoter et coller."""
    card = Image.new("RGBA", (w + 40, h + 40), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    box = [20, 20, 20 + w, 20 + h]
    if face == "back":
        d.rounded_rectangle(box, radius=26, fill=(36, 70, 170), outline=GOLD, width=10)
        d.rounded_rectangle([44, 44, w - 4, h - 4], radius=16, outline=(255, 226, 140), width=4)
        cx, cy = 20 + w // 2, 20 + h // 2
        d.polygon([(cx, cy - h * 0.2), (cx + w * 0.22, cy), (cx, cy + h * 0.2), (cx - w * 0.22, cy)], fill=(255, 236, 170), outline=GOLD_D)
        d.polygon([(cx, cy - h * 0.1), (cx + w * 0.11, cy), (cx, cy + h * 0.1), (cx - w * 0.11, cy)], fill=(36, 70, 170))
    else:
        d.rounded_rectangle(box, radius=26, fill=(252, 246, 232), outline=(200, 170, 110), width=8)
        col = (200, 30, 60) if red else (30, 30, 40)
        f = font(int(w * 0.22))
        d.text((44, 34), rank, fill=col, font=f)
        fs = font(int(w * 0.5))
        d.text((20 + w // 2, 20 + h // 2 + 10), suit, fill=col, font=fs, anchor="mm")
    return card


def paste_rot(img, layer, cx, cy, angle):
    rot = layer.rotate(angle, resample=Image.BICUBIC, expand=True)
    img.alpha_composite(rot, (int(cx - rot.width / 2), int(cy - rot.height / 2)))


def cowrie(d, cx, cy, rx, ry, angle=0):
    def rot(x, y):
        a = math.radians(angle)
        return (cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a))
    pts = [rot(math.cos(t) * rx, math.sin(t) * ry) for t in [i / 40 * 2 * math.pi for i in range(40)]]
    d.polygon(pts, fill=(250, 240, 214), outline=(150, 120, 80))
    hl = [rot(math.cos(t) * rx * 0.55 - rx * 0.2, math.sin(t) * ry * 0.45 - ry * 0.3) for t in [i / 30 * 2 * math.pi for i in range(30)]]
    d.polygon(hl, fill=(255, 255, 250))
    d.line([rot(-rx * 0.75, 0), rot(rx * 0.75, 0)], fill=(90, 60, 40), width=max(4, int(ry * 0.14)))
    for k in range(-5, 6):
        x = k * rx * 0.13
        d.line([rot(x, -ry * 0.16), rot(x, ry * 0.16)], fill=(120, 90, 60), width=3)


def coin(d, cx, cy, r):
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=GOLD_D)
    d.ellipse([cx - r * 0.9, cy - r * 0.9, cx + r * 0.9, cy + r * 0.9], fill=GOLD)
    d.ellipse([cx - r * 0.62, cy - r * 0.62, cx + r * 0.62, cy + r * 0.62], outline=GOLD_D, width=max(3, int(r * 0.08)))
    d.ellipse([cx - r * 0.55, cy - r * 0.75, cx - r * 0.1, cy - r * 0.45], fill=GOLD_L)


def arc_arrow(d, cx, cy, r, a0, a1, color, width):
    d.arc([cx - r, cy - r, cx + r, cy + r], a0, a1, fill=color, width=width)
    a = math.radians(a1)
    tip = (cx + math.cos(a) * r, cy + math.sin(a) * r)
    tangent = a + math.pi / 2
    back = (tip[0] - math.cos(tangent) * width * 2.2, tip[1] - math.sin(tangent) * width * 2.2)
    n = (math.cos(a) * width * 1.6, math.sin(a) * width * 1.6)
    d.polygon([(tip[0] + math.cos(tangent) * width * 1.2, tip[1] + math.sin(tangent) * width * 1.2), (back[0] + n[0], back[1] + n[1]), (back[0] - n[0], back[1] - n[1])], fill=color)


# ───────────── emblèmes ─────────────

def em_noix_kola(img):
    img = glow(img, lambda d, c: d.ellipse([C - 360, C - 330, C + 360, C + 390], fill=c), (220, 255, 250), 70, 140)
    def nut(d, cx, cy, s, col):
        d.ellipse([cx - 190 * s, cy - 230 * s, cx + 190 * s, cy + 230 * s], fill=col, outline=(90, 30, 20), width=8)
        d.line([(cx, cy - 210 * s), (cx + 18 * s, cy), (cx, cy + 210 * s)], fill=(110, 40, 30), width=int(12 * s))
        d.ellipse([cx - 120 * s, cy - 170 * s, cx - 40 * s, cy - 40 * s], fill=(255, 200, 180, 170))
    img = shadow(img, lambda d, c: (d.ellipse([C - 300, C - 160, C + 20, C + 300], fill=c), d.ellipse([C - 20, C - 220, C + 300, C + 260], fill=c)))
    d = ImageDraw.Draw(img)
    nut(d, C - 140, C + 70, 0.85, (196, 70, 60))
    nut(d, C + 140, C + 20, 1.0, (218, 96, 70))
    for (x, y, r) in [(C - 330, C - 300, 70), (C + 330, C - 280, 56), (C + 300, C + 330, 48)]:  # cristaux de givre
        for k in range(6):
            a = math.pi / 3 * k
            d.line([(x, y), (x + math.cos(a) * r, y + math.sin(a) * r)], fill=(240, 255, 255), width=10)
        d.ellipse([x - 12, y - 12, x + 12, y + 12], fill=(255, 255, 255))
    return img


def em_gris_gris(img):
    img = glow(img, lambda d, c: d.ellipse([C - 380, C - 380, C + 380, C + 380], fill=c), (200, 220, 255), 60, 150)
    d = ImageDraw.Draw(img)
    d.line([(C - 150, C - 170), (C, C - 430), (C + 150, C - 170)], fill=(90, 50, 20), width=22, joint="curve")  # cordon
    d.ellipse([C - 34, C - 464, C + 34, C - 396], outline=(90, 50, 20), width=16)
    img = shadow(img, lambda d2, c: d2.rounded_rectangle([C - 230, C - 180, C + 230, C + 330], radius=90, fill=c))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([C - 230, C - 180, C + 230, C + 330], radius=90, fill=(150, 88, 44), outline=(80, 40, 14), width=12)
    d.rounded_rectangle([C - 190, C - 140, C + 190, C + 290], radius=70, outline=(220, 170, 110), width=6)
    for k in range(-3, 4):  # coutures
        d.line([(C + k * 50, C - 160), (C + k * 50, C - 130)], fill=(240, 210, 160), width=6)
    cowrie(d, C - 90, C + 90, 70, 46, -20)
    cowrie(d, C + 90, C + 90, 70, 46, 20)
    d.ellipse([C - 55, C - 50, C + 55, C + 60], fill=(40, 90, 200), outline=(220, 235, 255), width=8)  # perle bleue
    d.ellipse([C - 30, C - 35, C, C - 5], fill=(200, 225, 255))
    for (x, y) in [(C - 400, C - 250), (C + 410, C - 180), (C + 380, C + 360), (C - 380, C + 340)]:
        sparkle(d, x, y, 48)
    return img


def em_ngam(img):
    d = ImageDraw.Draw(img)
    for ring in range(1, 7):  # toile
        r = ring * 85
        pts = [(C + math.cos(math.pi / 4 * k) * r, C + math.sin(math.pi / 4 * k) * r) for k in range(9)]
        d.line(pts, fill=(255, 245, 255, 200), width=6)
    for k in range(8):
        d.line([(C, C), (C + math.cos(math.pi / 4 * k) * 560, C + math.sin(math.pi / 4 * k) * 560)], fill=(255, 245, 255, 220), width=7)
    img = glow(img, lambda d2, c: d2.ellipse([C - 230, C - 230, C + 230, C + 230], fill=c), (255, 120, 170), 50, 160)
    d = ImageDraw.Draw(img)
    for side in (-1, 1):  # pattes
        for k, (ax, ay) in enumerate([(-0.9, -0.8), (-1.2, -0.25), (-1.2, 0.3), (-0.9, 0.85)]):
            knee = (C + side * 210, C + ay * 200)
            foot = (C + side * 330 * abs(ax), C + ay * 330)
            d.line([(C + side * 60, C + ay * 60), knee, foot], fill=(40, 12, 30), width=26, joint="curve")
    d.ellipse([C - 110, C - 40, C + 110, C + 220], fill=(52, 16, 40), outline=(255, 150, 190), width=6)
    d.ellipse([C - 80, C - 170, C + 80, C - 20], fill=(60, 20, 46), outline=(255, 150, 190), width=6)
    d.ellipse([C - 70, C + 30, C + 70, C + 170], fill=(255, 250, 250))  # œil sur le dos
    d.ellipse([C - 46, C + 54, C + 46, C + 146], fill=(230, 60, 120))
    d.ellipse([C - 20, C + 80, C + 20, C + 120], fill=(30, 10, 20))
    d.ellipse([C - 36, C + 62, C - 14, C + 84], fill=WHITE)
    return img


def em_hibou(img):
    img = glow(img, lambda d, c: d.ellipse([C - 360, C - 340, C + 360, C + 420], fill=c), (220, 255, 240), 60, 140)
    img = shadow(img, lambda d, c: d.ellipse([C - 300, C - 300, C + 300, C + 420], fill=c))
    d = ImageDraw.Draw(img)
    d.ellipse([C - 300, C - 300, C + 300, C + 420], fill=(120, 84, 52), outline=(60, 36, 20), width=10)
    d.polygon([(C - 270, C - 160), (C - 300, C - 420), (C - 120, C - 260)], fill=(120, 84, 52), outline=(60, 36, 20))
    d.polygon([(C + 270, C - 160), (C + 300, C - 420), (C + 120, C - 260)], fill=(120, 84, 52), outline=(60, 36, 20))
    d.ellipse([C - 200, C + 60, C + 200, C + 400], fill=(196, 160, 120))
    for row in range(4):  # plumes du ventre
        for k in range(-2, 3):
            x, y = C + k * 70 + (35 if row % 2 else 0), C + 130 + row * 60
            d.arc([x - 30, y - 24, x + 30, y + 24], 20, 160, fill=(120, 84, 52), width=6)
    for side in (-1, 1):
        x = C + side * 140
        d.ellipse([x - 130, C - 230, x + 130, C + 30], fill=(250, 238, 200), outline=(60, 36, 20), width=8)
        d.ellipse([x - 92, C - 192, x + 92, C - 8], fill=(255, 176, 40))
        d.ellipse([x - 50, C - 150, x + 50, C - 50], fill=(20, 12, 8))
        d.ellipse([x - 34, C - 140, x - 6, C - 112], fill=WHITE)
    d.polygon([(C - 40, C + 10), (C + 40, C + 10), (C, C + 110)], fill=(230, 170, 60), outline=(120, 70, 20))
    return img


def em_liane(img):
    img = glow(img, lambda d, c: d.ellipse([C - 360, C - 400, C + 360, C + 400], fill=c), (210, 255, 240), 60, 140)
    card = playing_card(420, 600, "front", "♠", "K")
    img = shadow(img, lambda d, c: d.rounded_rectangle([C - 210, C - 300, C + 210, C + 300], radius=26, fill=c))
    paste_rot(img, card, C, C, 6)
    d = ImageDraw.Draw(img)
    for phase, col in ((0, (40, 130, 60)), (math.pi, (70, 170, 80))):  # liane enroulée
        pts = []
        for i in range(120):
            t = i / 119
            y = C - 460 + t * 920
            x = C + math.sin(t * math.pi * 2.5 + phase) * 300
            pts.append((x, y))
        d.line(pts, fill=col, width=26, joint="curve")
        for i in range(14, 120, 34):
            x, y = pts[i]
            d.ellipse([x - 46, y - 22, x + 46, y + 22], fill=(110, 200, 90), outline=(40, 110, 50), width=4)
    d.ellipse([C - 70, C - 70, C + 70, C + 70], fill=(30, 110, 100), outline=(200, 255, 240), width=10)  # cadenas du Fon
    d.arc([C - 40, C - 130, C + 40, C - 30], 180, 360, fill=(200, 255, 240), width=16)
    return img


def em_harmattan(img):
    d = ImageDraw.Draw(img)
    for k in range(7):  # volutes de sable
        r = 140 + k * 60
        d.arc([C - r - 60, C - r + 40, C + r - 60, C + r + 40], 190 + k * 8, 330 + k * 6, fill=(255, 236, 190, 200), width=18 - k)
    rnd = random.Random(7)
    for _ in range(220):
        x, y, r = rnd.randrange(160, S - 160), rnd.randrange(260, S - 200), rnd.choice([3, 4, 6])
        d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 220, 150, 200))
    card = playing_card(300, 430, "front", "♥", "A", red=True)
    img = shadow(img, lambda d2, c: d2.rounded_rectangle([C + 60, C - 330, C + 360, C + 100], radius=26, fill=c))
    paste_rot(img, card, C + 210, C - 130, -24)
    back = playing_card(260, 380, "back")
    paste_rot(img, back, C - 230, C + 230, 18)
    d = ImageDraw.Draw(img)
    for k in range(4):  # traits de vent
        y = C - 360 + k * 120
        d.line([(170, y), (C - 260 + k * 40, y)], fill=(255, 255, 240, 220), width=12)
    return img


def em_main_leste(img):
    img = glow(img, lambda d, c: d.ellipse([C - 380, C - 380, C + 380, C + 380], fill=c), (255, 210, 230), 60, 150)
    weak = playing_card(300, 430, "front", "♣", "3")
    strong = playing_card(300, 430, "front", "♦", "K", red=True)
    paste_rot(img, weak, C - 170, C + 60, 16)
    paste_rot(img, strong, C + 170, C - 60, -16)
    d = ImageDraw.Draw(img)
    arc_arrow(d, C, C, 420, 200, 300, (255, 250, 240), 30)
    arc_arrow(d, C, C, 420, 20, 120, (255, 250, 240), 30)
    coin(d, C + 330, C + 330, 80)
    coin(d, C - 340, C - 330, 60)
    return img


def em_bikutsi(img):
    d = ImageDraw.Draw(img)
    for k in range(6):
        r = 120 + k * 70
        d.ellipse([C - r, C - r, C + r, C + r], outline=(255, 240, 200, 150 - k * 18), width=10)
    left = playing_card(280, 400, "front", "♠", "7")
    right = playing_card(280, 400, "back")
    paste_rot(img, left, C - 150, C, 24)
    paste_rot(img, right, C + 150, C, -24)
    d = ImageDraw.Draw(img)
    arc_arrow(d, C, C, 360, 230, 310, (120, 40, 20), 24)
    arc_arrow(d, C, C, 360, 50, 130, (120, 40, 20), 24)
    f = font(150)
    for (x, y, ch) in [(C - 390, C - 340, "♪"), (C + 360, C - 380, "♫"), (C + 380, C + 330, "♪")]:
        d.text((x, y), ch, fill=(110, 40, 20), font=f, anchor="mm")
    return img


def em_mvet(img):
    img = glow(img, lambda d, c: d.ellipse([C - 400, C - 340, C + 400, C + 360], fill=c), (210, 225, 255), 60, 150)
    img = shadow(img, lambda d, c: (d.rounded_rectangle([C - 520, C - 40, C + 520, C + 40], radius=30, fill=c), d.ellipse([C - 170, C - 20, C + 170, C + 320], fill=c)))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([C - 520, C - 40, C + 520, C + 40], radius=30, fill=(150, 96, 50), outline=(80, 44, 16), width=8)
    for k in range(-4, 5):  # chevalet et cordes
        d.line([(C - 480, C - 60 + k * 5), (C + 480, C - 60 + k * 5)], fill=(255, 240, 200), width=3)
    d.rounded_rectangle([C - 40, C - 140, C + 40, C + 40], radius=10, fill=(120, 70, 30))
    d.ellipse([C - 170, C - 20, C + 170, C + 320], fill=(210, 150, 70), outline=(110, 60, 20), width=10)  # calebasse
    d.ellipse([C - 110, C + 40, C - 20, C + 140], fill=(250, 210, 140))
    for (x, ch) in [(C - 300, "♪"), (C + 300, "♫")]:
        d.text((x, C - 280), ch, fill=(255, 255, 255), font=font(170), anchor="mm")
    back = playing_card(200, 290, "back")
    paste_rot(img, back, C + 360, C + 300, -14)
    front = playing_card(200, 290, "front", "♥", "Q", red=True)
    paste_rot(img, front, C - 360, C + 300, 14)
    return img


def em_calebasse(img):
    img = glow(img, lambda d, c: d.ellipse([C - 360, C - 360, C + 360, C + 420], fill=c), (255, 245, 210), 60, 150)
    img = shadow(img, lambda d, c: (d.ellipse([C - 260, C - 80, C + 260, C + 400], fill=c), d.ellipse([C - 120, C - 330, C + 120, C - 60], fill=c)))
    d = ImageDraw.Draw(img)
    d.ellipse([C - 260, C - 80, C + 260, C + 400], fill=(214, 140, 56), outline=(110, 60, 18), width=10)
    d.ellipse([C - 120, C - 330, C + 120, C - 60], fill=(214, 140, 56), outline=(110, 60, 18), width=10)
    d.rectangle([C - 80, C - 120, C + 80, C - 40], fill=(214, 140, 56))
    for k in range(3):  # motifs gravés
        y = C + 60 + k * 90
        d.arc([C - 240, y - 60, C + 240, y + 60], 10, 170, fill=(130, 70, 20), width=8)
    d.ellipse([C - 170, C - 20, C - 70, C + 120], fill=(250, 200, 120))
    for (x, y, r) in [(C - 40, C - 360, 50), (C + 30, C - 400, 40), (C + 80, C - 350, 34), (C - 90, C - 330, 30)]:
        d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 252, 240), outline=(220, 210, 190), width=4)  # mousse
    coin(d, C + 330, C + 310, 80)
    coin(d, C - 340, C + 320, 66)
    return img


def em_panthere(img):
    img = glow(img, lambda d, c: d.ellipse([C - 340, C - 340, C + 340, C + 340], fill=c), (255, 220, 120), 60, 170)
    img = shadow(img, lambda d, c: d.ellipse([C - 280, C - 280, C + 280, C + 280], fill=c))
    d = ImageDraw.Draw(img)
    coin(d, C, C, 280)
    d.text((C, C + 10), "×1,5", fill=(110, 60, 10), font=font(170), anchor="mm")
    for k in range(3):  # griffures
        x0 = C - 330 + k * 150
        d.line([(x0, C - 420), (x0 + 360, C + 420)], fill=(255, 255, 255), width=40)
        d.line([(x0, C - 420), (x0 + 360, C + 420)], fill=(140, 20, 60), width=16)
    return img


def em_ngondo(img):
    d = ImageDraw.Draw(img)
    for k in range(6):  # le fleuve
        y = C + 120 + k * 70
        pts = [(x, y + math.sin(x / 90 + k) * 22) for x in range(120, S - 120, 12)]
        d.line(pts, fill=(220, 255, 250, 200 - k * 20), width=16)
    img = glow(img, lambda d2, c: d2.ellipse([C - 300, C - 330, C + 300, C + 150], fill=c), (255, 240, 190), 60, 160)
    img = shadow(img, lambda d2, c: d2.chord([C - 300, C - 160, C + 300, C + 260], 0, 180, fill=c))
    d = ImageDraw.Draw(img)
    d.chord([C - 300, C - 160, C + 300, C + 260], 0, 180, fill=(170, 100, 50), outline=(90, 50, 20), width=10)  # pirogue-offrande
    d.line([(C - 300, C + 50), (C + 300, C + 50)], fill=(90, 50, 20), width=12)
    for (x, y, r) in [(C - 140, C - 20, 80), (C + 20, C - 70, 90), (C + 160, C - 10, 74), (C - 40, C - 170, 70)]:
        coin(d, x, y, r)
    for (x, y) in [(C - 420, C - 330), (C + 420, C - 300), (C, C - 430)]:
        sparkle(d, x, y, 50)
    return img


def em_njangi(img):
    img = glow(img, lambda d, c: d.ellipse([C - 400, C - 400, C + 400, C + 400], fill=c), (255, 240, 200), 60, 140)
    d = ImageDraw.Draw(img)
    d.ellipse([C - 360, C - 360, C + 360, C + 360], outline=(120, 70, 20), width=12)
    for k in range(8):  # le cercle des cotisants
        a = math.pi / 4 * k - math.pi / 2
        x, y = C + math.cos(a) * 360, C + math.sin(a) * 360
        if k % 2:
            coin(d, x, y, 70)
        else:
            cowrie(d, x, y, 80, 54, math.degrees(a) + 90)
    img = shadow(img, lambda d2, c: d2.ellipse([C - 200, C - 120, C + 200, C + 220], fill=c))
    d = ImageDraw.Draw(img)
    d.chord([C - 200, C - 140, C + 200, C + 220], 0, 180, fill=(196, 140, 70), outline=(100, 56, 18), width=10)  # panier
    for k in range(-4, 5):
        d.line([(C + k * 40, C + 40), (C + k * 30, C + 210)], fill=(130, 80, 30), width=6)
    for (x, y) in [(C - 90, C - 10), (C + 10, C - 50), (C + 100, C), (C - 10, C + 30)]:
        coin(d, x, y, 56)
    return img


def em_baton(img):
    img = glow(img, lambda d, c: d.ellipse([C - 340, C - 340, C + 340, C + 340], fill=c), (255, 250, 200), 50, 170)
    d = ImageDraw.Draw(img)
    for k in range(16):  # éclat
        a = math.pi / 8 * k
        r = 520 if k % 2 == 0 else 330
        d.line([(C, C), (C + math.cos(a) * r, C + math.sin(a) * r)], fill=(255, 255, 230, 160), width=16)
    layer = Image.new("RGBA", (1200, 200), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    ld.rounded_rectangle([40, 50, 1160, 150], radius=50, fill=(140, 84, 40), outline=(70, 36, 10), width=8)
    for x in (300, 360, 840, 900):
        ld.rectangle([x, 46, x + 30, 154], fill=(230, 190, 90))
    ld.ellipse([20, 30, 160, 170], fill=(120, 70, 30), outline=(70, 36, 10), width=8)
    ld.ellipse([1040, 30, 1180, 170], fill=(120, 70, 30), outline=(70, 36, 10), width=8)
    img = shadow(img, lambda d2, c: d2.line([(C - 420, C + 420), (C + 420, C - 420)], fill=c, width=110))
    paste_rot(img, layer, C, C, 45)
    d = ImageDraw.Draw(img)
    d.text((C + 280, C + 300), "+1", fill=(255, 255, 255), font=font(190), anchor="mm", stroke_width=10, stroke_fill=(150, 80, 20))
    return img


def em_miroir(img):
    img = glow(img, lambda d, c: d.ellipse([C - 360, C - 460, C + 360, C + 460], fill=c), (230, 240, 255), 60, 170)
    img = shadow(img, lambda d, c: d.ellipse([C - 270, C - 380, C + 270, C + 380], fill=c))
    d = ImageDraw.Draw(img)
    d.ellipse([C - 290, C - 400, C + 290, C + 400], fill=GOLD_D)
    d.ellipse([C - 266, C - 376, C + 266, C + 376], fill=GOLD)
    for k in range(16):  # perles du cadre
        a = math.pi / 8 * k
        x, y = C + math.cos(a) * 278, C + math.sin(a) * 388
        d.ellipse([x - 16, y - 16, x + 16, y + 16], fill=(30, 140, 130) if k % 2 else (200, 40, 80))
    glass = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glass)
    for i in range(60):  # verre argenté
        t = i / 59
        gd.ellipse([C - 230 + i, C - 340 + i * 1.4, C + 230 - i, C + 340 - i * 1.4], fill=lerp((90, 110, 170), (235, 245, 255), t))
    img = Image.alpha_composite(img, glass)
    d = ImageDraw.Draw(img)
    d.polygon([(C - 150, C - 260), (C - 60, C - 290), (C + 140, C + 160), (C + 60, C + 200)], fill=(255, 255, 255, 120))
    arc_arrow(d, C, C, 150, 140, 400, (60, 70, 150), 24)
    return img


def em_echo(img):
    d = ImageDraw.Draw(img)
    for k in range(5):  # ondes sonores
        r = 260 + k * 70
        for (a0, a1) in ((-50, 50), (130, 230)):
            d.arc([C - r, C - r + 40, C + r, C + r + 40], a0, a1, fill=(255, 250, 230, 230 - k * 35), width=16)
    img = shadow(img, lambda d2, c: d2.rounded_rectangle([C - 250, C - 160, C + 250, C + 260], radius=120, fill=c))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([C - 250, C - 160, C + 250, C + 260], radius=120, fill=(140, 80, 36), outline=(70, 36, 10), width=12)  # tambour à fente
    d.rounded_rectangle([C - 170, C + 20, C + 170, C + 60], radius=20, fill=(50, 24, 8))
    for k in range(-3, 4):
        d.line([(C + k * 60, C - 140), (C + k * 60, C - 40)], fill=(200, 140, 70), width=8)
    for side in (-1, 1):  # baguettes qui frappent le tambour
        d.line([(C + side * 420, C - 420), (C + side * 120, C - 200)], fill=(90, 50, 20), width=26)
        d.ellipse([C + side * 120 - 38, C - 238, C + side * 120 + 38, C - 162], fill=(240, 200, 120), outline=(90, 50, 20), width=6)
    return img


def em_silence(img):
    img = glow(img, lambda d, c: d.ellipse([C - 360, C - 420, C + 360, C + 420], fill=c), (255, 200, 225), 70, 150)
    img = shadow(img, lambda d, c: d.ellipse([C - 230, C - 360, C + 230, C + 380], fill=c))
    d = ImageDraw.Draw(img)
    d.ellipse([C - 230, C - 360, C + 230, C + 380], fill=(60, 26, 40), outline=(255, 200, 220), width=10)  # masque
    d.ellipse([C - 200, C - 330, C + 200, C + 350], fill=(250, 240, 236))
    for side in (-1, 1):  # yeux clos
        x = C + side * 95
        d.arc([x - 70, C - 140, x + 70, C - 40], 20, 160, fill=(40, 16, 26), width=14)
    d.line([(C, C - 80), (C, C + 90)], fill=(200, 160, 150), width=12)
    d.line([(C - 80, C + 190), (C + 80, C + 190)], fill=(40, 16, 26), width=18)  # bouche close
    for k, y in enumerate((C - 260, C + 300)):
        for j in range(-2, 3):
            d.ellipse([C + j * 50 - 12, y - 12, C + j * 50 + 12, y + 12], fill=(220, 60, 110))
    for k in range(3):  # silence qui se propage
        r = 300 + k * 70
        d.arc([C - r, C - r - 40, C + r, C + r - 40], 300, 420, fill=(255, 230, 240, 200 - k * 50), width=12)
        d.arc([C - r, C - r - 40, C + r, C + r - 40], 120, 240, fill=(255, 230, 240, 200 - k * 50), width=12)
    d.line([(C + 300, C - 420), (C + 420, C - 300)], fill=WHITE, width=18)
    return img


def em_oracle(img):
    img = glow(img, lambda d, c: d.ellipse([C - 420, C - 380, C + 420, C + 420], fill=c), (255, 245, 210), 60, 150)
    d = ImageDraw.Draw(img)
    d.ellipse([C - 400, C + 60, C + 400, C + 440], fill=(176, 120, 60), outline=(100, 60, 20), width=10)  # natte
    for k in range(-6, 7):
        d.line([(C + k * 55, C + 80), (C + k * 55, C + 420)], fill=(150, 98, 44), width=5)
    for (x, y, a) in [(C - 200, C + 230, -30), (C + 30, C + 300, 10), (C + 230, C + 200, 40)]:
        cowrie(d, x, y, 96, 64, a)
    for k, x in enumerate((C - 230, C, C + 230)):  # les trois prochaines cartes
        back = playing_card(190, 280, "back")
        paste_rot(img, back, x, C - 210 - (20 if k == 1 else 0), (k - 1) * -10)
    d = ImageDraw.Draw(img)
    for (x, y) in [(C - 400, C - 380), (C + 400, C - 370)]:
        sparkle(d, x, y, 50)
    return img


CARDS = {
    "noix_kola": ("teal", (40, 170, 160), em_noix_kola),
    "gris_gris": ("cobalt", (60, 110, 230), em_gris_gris),
    "ngam_araignee": ("pink", (230, 60, 120), em_ngam),
    "regard_hibou": ("teal", (40, 170, 160), em_hibou),
    "liane_fon": ("teal", (40, 170, 160), em_liane),
    "vent_harmattan": ("gold", (220, 150, 40), em_harmattan),
    "main_leste": ("pink", (230, 60, 120), em_main_leste),
    "danse_bikutsi": ("gold", (220, 150, 40), em_bikutsi),
    "mvet_conteur": ("cobalt", (60, 110, 230), em_mvet),
    "calebasse_vin": ("gold", (220, 150, 40), em_calebasse),
    "rugissement_panthere": ("pink", (230, 60, 120), em_panthere),
    "offrande_ngondo": ("teal", (40, 170, 160), em_ngondo),
    "njangi_tontine": ("gold", (220, 150, 40), em_njangi),
    "baton_lutteur": ("gold", (220, 150, 40), em_baton),
    "miroir_marabout": ("cobalt", (60, 110, 230), em_miroir),
    "echo_tamtam": ("gold", (220, 150, 40), em_echo),
    "silence_sorcier": ("pink", (230, 60, 120), em_silence),
    "oracle_cauris": ("gold", (220, 150, 40), em_oracle),
}


# ───────────── compositions par pack ─────────────

def emblem_layer(card_id):
    """Emblème seul, sur fond transparent (S × S)."""
    return CARDS[card_id][2](Image.new("RGBA", (S, S), (0, 0, 0, 0)))


def tint(layer, color, amount):
    """Teinte l'emblème vers `color` (alpha conservé)."""
    r, g, b, a = layer.split()
    rgb = Image.merge("RGB", (r, g, b))
    solid = Image.new("RGB", layer.size, color)
    mixed = Image.blend(rgb, solid, amount)
    out = mixed.convert("RGBA")
    out.putalpha(a)
    return out


def engrave(layer, light, dark):
    """Ivoire gravé : niveaux de gris de l'emblème rabattus sur une palette ivoire."""
    r, g, b, a = layer.split()
    gray = Image.merge("RGB", (r, g, b)).convert("L")
    lut_r = [int(dark[0] + (light[0] - dark[0]) * v / 255) for v in range(256)]
    lut_g = [int(dark[1] + (light[1] - dark[1]) * v / 255) for v in range(256)]
    lut_b = [int(dark[2] + (light[2] - dark[2]) * v / 255) for v in range(256)]
    out = Image.merge("RGB", (gray.point(lut_r), gray.point(lut_g), gray.point(lut_b))).convert("RGBA")
    out.putalpha(a)
    hatch = Image.new("RGBA", layer.size, (0, 0, 0, 0))
    hd = ImageDraw.Draw(hatch)
    for i in range(-S, 2 * S, 22):
        hd.line([(i, 0), (i + S, S)], fill=(*dark, 60), width=3)
    mask = a.point(lambda v: 255 if v > 200 else 0)
    hatch.putalpha(Image.composite(hatch.split()[3], Image.new("L", layer.size, 0), mask))
    return Image.alpha_composite(out, hatch)


def outline(layer, color=(10, 10, 14), width=14):
    """Contour épais façon bande dessinée autour de l'emblème."""
    a = layer.split()[3].point(lambda v: 255 if v > 215 else 0)
    grown = a.filter(ImageFilter.MaxFilter(width * 2 + 1))
    ring = Image.new("RGBA", layer.size, (*color, 255))
    ring.putalpha(grown)
    return Image.alpha_composite(ring, layer)


def place(base, layer, cx, cy, scale=1.0, angle=0.0):
    piece = layer
    if scale != 1.0:
        piece = piece.resize((int(piece.width * scale), int(piece.height * scale)), Image.LANCZOS)
    if angle:
        piece = piece.rotate(angle, resample=Image.BICUBIC, expand=True)
    base.alpha_composite(piece, (int(cx - piece.width / 2), int(cy - piece.height / 2)))
    return base


def halo(base, cx, cy, r, color, alpha=150, blur=60):
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).ellipse([cx - r, cy - r, cx + r, cy + r], fill=(*color, alpha))
    return Image.alpha_composite(base, layer.filter(ImageFilter.GaussianBlur(blur)))


def velvet(seed, inner=(22, 78, 58), outer=(3, 22, 16)):
    """Velours vert profond des packs carrés « bijou »."""
    img = radial(inner, outer)
    rnd = random.Random(seed)
    d = ImageDraw.Draw(img)
    for _ in range(900):
        x, y = rnd.randrange(S), rnd.randrange(S)
        d.point((x, y), fill=(255, 255, 255, rnd.randrange(8, 30)))
    return img


def jewel_sparkles(img, seed, symbols=False):
    d = ImageDraw.Draw(img)
    rnd = random.Random(seed)
    for _ in range(6):
        sparkle(d, rnd.randrange(180, S - 180), rnd.randrange(180, S - 180), rnd.randrange(16, 30), 210)
    if symbols:
        f = font(70)
        for ch, (x, y), col in (("♣", (230, 260), (255, 240, 200)), ("♥", (S - 240, 230), (240, 90, 110)), ("♠", (S - 250, S - 260), (255, 240, 200)), ("♦", (240, S - 240), (240, 90, 110))):
            d.text((x, y), ch, fill=col, font=f, anchor="mm")
    return img


def ndop_border(img):
    """Bande de tissu ndop (indigo et motifs clairs) sur le pourtour."""
    d = ImageDraw.Draw(img)
    band = 110
    for (x0, y0, x1, y1) in ((0, 0, S, band), (0, S - band, S, S), (0, 0, band, S), (S - band, 0, S, S)):
        d.rectangle([x0, y0, x1, y1], fill=(34, 40, 72))
    step = 55
    for k in range(0, S, step):  # chevrons et losanges du ndop
        for (y, flip) in ((band // 2, 1), (S - band // 2, -1)):
            d.polygon([(k, y), (k + step / 2, y - 26 * flip), (k + step, y)], outline=(214, 196, 150), width=5)
            d.ellipse([k + step / 2 - 6, y + 10 * flip - 6, k + step / 2 + 6, y + 10 * flip + 6], fill=(214, 196, 150))
        for (x, flip) in ((band // 2, 1), (S - band // 2, -1)):
            d.polygon([(x, k), (x - 26 * flip, k + step / 2), (x, k + step)], outline=(214, 196, 150), width=5)
    d.rectangle([band, band, S - band, S - band], outline=(214, 196, 150), width=6)
    return img


def square_pack(pack, card_id, emblem, seed):
    tone, gem, _ = CARDS[card_id]
    if pack == "ndop-mystique":
        img = velvet(seed)
        img = halo(img, C, C, 430, (255, 210, 120), 110)
        place(img, emblem, C, C, 0.78)
        return jewel_sparkles(ndop_border(img), seed)
    if pack == "bronze-ancestral":
        img = velvet(seed, (40, 66, 44), (8, 18, 12))
        img = halo(img, C, C, 460, (230, 160, 90), 120)
        place(img, tint(emblem, (176, 112, 52), 0.42), C, C, 0.86)
        return jewel_sparkles(img, seed)
    if pack == "email-arcane":
        img = velvet(seed, (18, 92, 72), (2, 26, 20))
        d = ImageDraw.Draw(img)
        for k in range(3):  # volutes d'émail rose
            r = 470 + k * 40
            d.arc([C - r, C - r, C + r, C + r], 200 + k * 20, 260 + k * 20, fill=(240, 90, 140), width=10)
            d.arc([C - r, C - r, C + r, C + r], 20 + k * 20, 80 + k * 20, fill=(240, 90, 140), width=10)
        img = halo(img, C, C, 420, (255, 230, 160), 120)
        place(img, emblem, C, C, 0.84)
        return jewel_sparkles(img, seed)
    if pack == "ivoire-grave":
        img = velvet(seed, (24, 70, 54), (4, 20, 14))
        img = halo(img, C, C, 440, (255, 244, 214), 110)
        place(img, engrave(emblem, (252, 240, 214), (120, 86, 50)), C, C, 0.86)
        return jewel_sparkles(img, seed)
    if pack == "jade-astral":
        img = velvet(seed, (20, 96, 70), (2, 28, 20))
        img = halo(img, C, C, 470, (120, 255, 190), 120)
        place(img, tint(emblem, (40, 190, 130), 0.3), C, C, 0.84)
        return jewel_sparkles(img, seed, symbols=True)
    raise KeyError(pack)


PW, PH = S, S * 3 // 2


def portrait_pack(pack, card_id, emblem, seed):
    tone, gem, _ = CARDS[card_id]
    if pack == "classique-joaillier":
        img = background(tone, seed, PW, PH)
        d = ImageDraw.Draw(img)
        for k in range(14):  # soie
            y0 = 150 + k * 140
            pts = [(x, y0 + math.sin(x / 160 + k) * 60) for x in range(0, PW, 16)]
            d.line(pts, fill=(255, 255, 255, 40), width=10)
        img = halo(img, PW // 2, PH // 2, 520, (255, 240, 220), 110)
        place(img, emblem, PW // 2, PH // 2, 0.92)
        frame(img, gem, inset=40, w=44)
        return img
    if pack == "derniere-manche":
        inner, outer = TONES[tone]
        img = Image.new("RGBA", (PW, PH), (250, 238, 210, 255))
        d = ImageDraw.Draw(img)
        split = int(PH * 0.62)
        d.rectangle([40, 40, PW - 40, split - 20], fill=(*outer, 255))
        d.rectangle([40, split + 20, PW - 40, PH - 40], fill=(*inner, 255))
        for y in range(60, split - 30, 34):  # trame demi-teinte
            for x in range(60 + (y // 34 % 2) * 17, PW - 60, 34):
                d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=(*lerp(outer, (255, 255, 255), 0.25), 255))
        for k in range(28):  # traits de vitesse
            a = math.pi * 2 * k / 28
            d.line([(PW / 2 + math.cos(a) * 470, split / 2 + math.sin(a) * 470), (PW / 2 + math.cos(a) * 900, split / 2 + math.sin(a) * 900)], fill=(255, 255, 255, 255), width=8)
        d.rectangle([40, 40, PW - 40, split - 20], outline=(10, 10, 14), width=18)
        d.rectangle([40, split + 20, PW - 40, PH - 40], outline=(10, 10, 14), width=18)
        place(img, outline(emblem), PW // 2, split // 2 + 20, 0.86)
        for k in range(5):  # main de cartes dans la case du bas
            c = playing_card(230, 330, "front" if k % 2 else "back", "♥♠♦♣♥"[k], "AKQJ7"[k], red=k % 2 == 1 and k != 3)
            place(img, outline(c, width=8), PW // 2 + (k - 2) * 170, split + (PH - split) // 2 + 40 + abs(k - 2) * 24, 1.0, (2 - k) * 12)
        return img
    if pack == "double-vue":
        img = Image.new("RGBA", (PW, PH), (242, 86, 44, 255))
        d = ImageDraw.Draw(img)
        d.polygon([(0, 0), (PW, 0), (0, PH)], fill=(36, 70, 184))
        mid = PH // 2
        d.rectangle([0, mid - 120, PW, mid + 120], fill=(250, 200, 40))
        for x in range(-60, PW + 60, 120):  # bande en zigzag
            d.polygon([(x, mid - 120), (x + 60, mid), (x + 120, mid - 120)], fill=(20, 20, 26))
            d.polygon([(x, mid + 120), (x + 60, mid), (x + 120, mid + 120)], fill=(36, 70, 184))
        top = Image.new("RGBA", (PW, PH), (0, 0, 0, 0))
        place(top, outline(emblem, width=10), PW // 2, mid // 2 - 20, 0.7)
        img = Image.alpha_composite(img, top)
        img = Image.alpha_composite(img, top.rotate(180))
        d = ImageDraw.Draw(img)
        d.rectangle([20, 20, PW - 20, PH - 20], outline=(20, 20, 26), width=22)
        return img
    if pack == "fenetre-sur-le-wouri":
        img = radial((252, 214, 150), (40, 120, 120), PW, PH, power=1.0, cy=0.3)
        d = ImageDraw.Draw(img)
        d.ellipse([PW // 2 - 150, 380, PW // 2 + 150, 680], fill=(240, 110, 60))  # soleil
        paper = [((44, 110, 90), 980), ((30, 90, 76), 1080), ((22, 70, 64), 1180)]
        for k, (col, base) in enumerate(paper):  # collines de papier découpé
            sh = Image.new("RGBA", (PW, PH), (0, 0, 0, 0))
            pts = [(0, PH)] + [(x, base + math.sin(x / (260 - k * 40) + k) * 70) for x in range(0, PW + 20, 20)] + [(PW, PH)]
            ImageDraw.Draw(sh).polygon([(x + 12, y + 16) for x, y in pts], fill=(0, 0, 0, 90))
            img = Image.alpha_composite(img, sh.filter(ImageFilter.GaussianBlur(10)))
            ImageDraw.Draw(img).polygon(pts, fill=col)
        d = ImageDraw.Draw(img)
        for k in range(6):  # le fleuve en bandes de papier
            y = 1450 + k * 120
            pts = [(0, PH)] + [(x, y + math.sin(x / 120 + k) * 26) for x in range(0, PW + 20, 20)] + [(PW, PH)]
            d.polygon(pts, fill=lerp((60, 140, 190), (20, 60, 110), k / 5))
        for side in (-1, 1):  # palétuviers en silhouette
            x0 = PW // 2 + side * 560
            d.polygon([(x0 - 40, 1300), (x0 + 40, 1300), (x0 + 20, 520), (x0 - 20, 520)], fill=(40, 60, 40))
            d.ellipse([x0 - 300, 260, x0 + 300, 700], fill=(54, 96, 60))
            d.ellipse([x0 - 200, 380, x0 + 260, 760], fill=(70, 120, 70))
        cut = outline(emblem, (250, 244, 230), 12)
        sh = Image.new("RGBA", (PW, PH), (0, 0, 0, 0))
        place(sh, cut, PW // 2 + 20, 1060 + 28, 0.82)
        r, g, b, a = sh.split()
        sh = Image.merge("RGBA", (r.point(lambda v: 0), g.point(lambda v: 0), b.point(lambda v: 0), a.point(lambda v: int(v * 0.45))))
        img = Image.alpha_composite(img, sh.filter(ImageFilter.GaussianBlur(14)))
        place(img, cut, PW // 2, 1060, 0.82)
        return img
    raise KeyError(pack)


SQUARE_PACKS = ["ndop-mystique", "bronze-ancestral", "email-arcane", "ivoire-grave", "jade-astral"]
PORTRAIT_PACKS = ["classique-joaillier", "derniere-manche", "double-vue", "fenetre-sur-le-wouri"]
BUDGETS = [(720, "", 115_000), (256, "-256", 28_000), (128, "-128", 12_000)]


def save(img, folder, card_id, portrait=False):
    folder.mkdir(parents=True, exist_ok=True)
    rgb = img.convert("RGB")
    for size, suffix, budget in BUDGETS:
        small = rgb.resize((size, size * 3 // 2 if portrait else size), Image.LANCZOS)
        quality = 86
        path = folder / f"{card_id}{suffix}.webp"
        while True:
            small.save(path, "WEBP", quality=quality, method=6)
            if path.stat().st_size <= budget or quality <= 20:
                break
            quality -= 6
        assert path.stat().st_size <= budget, path


if __name__ == "__main__":
    only = sys.argv[2:] or list(CARDS)
    for index, card_id in enumerate(only):
        tone, gem, _ = CARDS[card_id]
        emblem = emblem_layer(card_id)
        img = background(tone, index + 11)
        img.alpha_composite(emblem)
        d = ImageDraw.Draw(img)
        rnd = random.Random(card_id)
        for _ in range(5):
            sparkle(d, rnd.randrange(140, S - 140), rnd.randrange(140, S - 140), rnd.randrange(18, 34), 200)
        frame(img, gem)
        save(img, OUT / "v2", card_id)
        for pack in SQUARE_PACKS:
            save(square_pack(pack, card_id, emblem, index + 3), OUT / "packs" / pack, card_id)
        for pack in PORTRAIT_PACKS:
            save(portrait_pack(pack, card_id, emblem, index + 5), OUT / "packs" / pack, card_id, portrait=True)
        print("ok", card_id, flush=True)
