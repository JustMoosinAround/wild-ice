# Makes site/icons/share.jpg, the 1200x630 picture shown when a Wild Ice link is shared.
# Usage: python tools/share_image.py path/to/Montserrat[wght].ttf site/icons/share.jpg
# (Montserrat: https://fonts.google.com/specimen/Montserrat, OFL.) Run from the repo root.
import sys
from PIL import Image, ImageChops, ImageDraw, ImageFont
font_path, out = sys.argv[1], sys.argv[2]
W, H, BG = 1200, 630, (4, 9, 12)
img = Image.new("RGB", (W, H), BG)
# right: Skilak satellite photo, fading into the dark on its left edge
ph = Image.open("site/learn/skilak-bare-ice.jpg").convert("RGB")
pw = 700; ph = ph.resize((pw, int(ph.height * pw / ph.width)), Image.LANCZOS)
top = (ph.height - H) // 2 if ph.height > H else 0
ph = ph.crop((0, top, pw, top + H)) if ph.height >= H else ph.resize((int(pw * H / ph.height), H), Image.LANCZOS).crop((0, 0, pw, H))
mask = Image.new("L", (pw, H), 255); md = ImageDraw.Draw(mask)
for x in range(320):
    md.line([(x, 0), (x, H)], fill=int(255 * (x / 320) ** 1.8))
img.paste(ph, (W - pw, 0), mask)
# left: icon, name, line
icon = Image.open("site/icons/icon-512.png").convert("RGB").resize((240, 240), Image.LANCZOS)
box = (55, 80, 295, 320)
img.paste(ImageChops.lighter(img.crop(box), icon), box)  # the icon's black square melts into the background
def font(size, wght):
    f = ImageFont.truetype(font_path, size)
    try: f.set_variation_by_axes([wght])
    except Exception: pass
    return f
d = ImageDraw.Draw(img)
x, y = 78, 330
title = "WILD ICE"; f = font(78, 600); cx = x
for ch in title:  # letterspaced like the app header
    d.text((cx, y), ch, font=f, fill=(236, 244, 247)); cx += d.textlength(ch, font=f) + 10
f2 = font(32, 500)
d.text((x, y + 108), "Skateable lake ice in", font=f2, fill=(160, 205, 215))
d.text((x, y + 150), "Southcentral Alaska", font=f2, fill=(160, 205, 215))
img.save(out, "JPEG", quality=85, optimize=True, progressive=True)
