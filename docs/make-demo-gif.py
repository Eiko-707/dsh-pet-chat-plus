"""把 docs 里的真实截图做成 15 秒 README 轮播 GIF。

截图由 harness/shots.js 用 Electron 渲染 chat-panel.js 生成（假数据，不含真实对话）。
"""
import os
from PIL import Image

DOCS = r"D:\my-first-project\dsh-pet-desktop-chat\docs"
OUT = os.path.join(DOCS, "screenshot-demo.gif")

ORDER = [
    "screenshot-light.png",
    "screenshot-slash.png",
    "screenshot-position.png",
    "screenshot-zoom.png",
    "screenshot-toast.png",
    "screenshot-night.png",
    "screenshot-sakura.png",
]

W, H = 392, 544          # 输出画布（比原图小一圈，压体积）
MS = 2100                # 7 帧 x 2.1 秒 ≈ 15 秒


def letterbox(path):
    img = Image.open(path).convert("RGB")
    scale = min(W / img.width, H / img.height)
    nw, nh = max(1, int(img.width * scale)), max(1, int(img.height * scale))
    img = img.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new("RGB", (W, H), (246, 248, 252))
    canvas.paste(img, ((W - nw) // 2, (H - nh) // 2))
    return canvas


frames = [letterbox(os.path.join(DOCS, n)) for n in ORDER if os.path.exists(os.path.join(DOCS, n))]
pal = frames[0].quantize(colors=200, method=Image.MEDIANCUT)
frames = [f.quantize(palette=pal, dither=Image.NONE) for f in frames]

frames[0].save(
    OUT, save_all=True, append_images=frames[1:], duration=MS, loop=0, optimize=True, disposal=2
)
print("frames", len(frames), "size", os.path.getsize(OUT))
