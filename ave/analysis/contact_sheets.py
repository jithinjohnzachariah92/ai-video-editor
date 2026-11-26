"""Grid images of labelled thumbnails, so the agent (and you) can see many clips at once."""
import math

from ave.workspace_paths import FONTS

BACKGROUND = (18, 18, 18)
PLACEHOLDER = (40, 40, 40)


def _fonts():
    from PIL import ImageFont
    try:
        return (ImageFont.truetype(str(FONTS / "Poppins-Medium.ttf"), 18),
                ImageFont.truetype(str(FONTS / "Poppins-Bold.ttf"), 28))
    except OSError:
        default = ImageFont.load_default()
        return default, default


def contact_sheet(items, out_path, columns=6, tile_width=384, title=None):
    """items: [(image_path, label)]. Returns out_path, or None when there is nothing to draw."""
    from PIL import Image, ImageDraw
    if not items:
        return None
    tiles = []
    for path, label in items:
        try:
            image = Image.open(path).convert("RGB")
            image.thumbnail((tile_width, tile_width))
        except OSError:
            image = Image.new("RGB", (tile_width, tile_width * 9 // 16), PLACEHOLDER)
        tiles.append((image, label))

    tile_height = max(image.height for image, _ in tiles)
    rows = math.ceil(len(tiles) / columns)
    header = 50 if title else 0
    sheet = Image.new("RGB", (columns * (tile_width + 8) + 8, header + rows * (tile_height + 44) + 8), BACKGROUND)
    draw = ImageDraw.Draw(sheet)
    small, big = _fonts()
    if title:
        draw.text((12, 10), title, fill=(255, 255, 255), font=big)
    for k, (image, label) in enumerate(tiles):
        x = 8 + (k % columns) * (tile_width + 8)
        y = header + 8 + (k // columns) * (tile_height + 44)
        sheet.paste(image, (x + (tile_width - image.width) // 2, y))
        draw.text((x + 2, y + tile_height + 6), label[:44], fill=(230, 230, 230), font=small)
    sheet.save(out_path, quality=88)
    return out_path
