"""Vetoriza a logo Minas Tchê a partir do PNG (marching squares + Douglas-Peucker).

Uso: python3 -I trace_logo.py <logo.png> <saida_dir>
Gera: minas-tche-logo.svg (anel + monograma) e minas-tche-monograma.svg.
"""
import sys
import numpy as np
from PIL import Image

src, out_dir = sys.argv[1], sys.argv[2]

rgb = np.asarray(Image.open(src).convert('RGB')).astype(float)
lum = 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]
BG = 0.2126 * 0xD8 + 0.7152 * 0x4B + 0.0722 * 0x37
FG = 0.2126 * 0x23 + 0.7152 * 0x23 + 0.0722 * 0x23
ink = np.clip((BG - lum) / (BG - FG), 0, 1)
# Remove a moldura/bordas da imagem (fora do círculo da logo)
H, W = ink.shape
yy, xx = np.mgrid[0:H, 0:W]
ink[(np.hypot(xx - 800, yy - 605) > 470)] = 0
d = np.pad(ink, 1)  # borda zero fecha os contornos
LEVEL = 0.5

# ---------- marching squares ----------
tl, tr = d[:-1, :-1], d[:-1, 1:]
bl, br = d[1:, :-1], d[1:, 1:]
case = ((tl >= LEVEL) * 8 + (tr >= LEVEL) * 4 + (br >= LEVEL) * 2 + (bl >= LEVEL) * 1).astype(np.int8)
cells = np.argwhere((case != 0) & (case != 15))


def edge_point(key):
    kind, i, j = key
    if kind == 'h':  # entre (i,j) e (i,j+1)
        a, b = d[i, j], d[i, j + 1]
        t = (LEVEL - a) / (b - a)
        return (j + t - 0.5, i - 0.5)  # -0.5 desfaz o pad; +0.5 centro do pixel => -1+0.5
    a, b = d[i, j], d[i + 1, j]
    t = (LEVEL - a) / (b - a)
    return (j - 0.5, i + t - 0.5)


TABLE = {
    1: [('L', 'B')], 2: [('B', 'R')], 3: [('L', 'R')], 4: [('T', 'R')], 6: [('T', 'B')],
    7: [('L', 'T')], 8: [('L', 'T')], 9: [('T', 'B')], 11: [('T', 'R')], 12: [('L', 'R')],
    13: [('B', 'R')], 14: [('L', 'B')],
}
segments = []
for i, j in cells:
    c = int(case[i, j])
    keys = {'T': ('h', i, j), 'B': ('h', i + 1, j), 'L': ('v', i, j), 'R': ('v', i, j + 1)}
    if c in (5, 10):
        center = (d[i, j] + d[i, j + 1] + d[i + 1, j] + d[i + 1, j + 1]) / 4 >= LEVEL
        if c == 5:
            pairs = [('L', 'T'), ('B', 'R')] if center else [('L', 'B'), ('T', 'R')]
        else:
            pairs = [('T', 'R'), ('L', 'B')] if center else [('L', 'T'), ('B', 'R')]
    else:
        pairs = TABLE[c]
    for a, b in pairs:
        segments.append((keys[a], keys[b]))

adj = {}
for idx, (a, b) in enumerate(segments):
    adj.setdefault(a, []).append(idx)
    adj.setdefault(b, []).append(idx)

used = np.zeros(len(segments), bool)
loops = []
for start in range(len(segments)):
    if used[start]:
        continue
    used[start] = True
    first, cur = segments[start]
    pts = [first]
    while cur != first:
        pts.append(cur)
        nxt = [s for s in adj[cur] if not used[s]]
        if not nxt:
            break
        s = nxt[0]
        used[s] = True
        a, b = segments[s]
        cur = b if a == cur else a
    loops.append(np.array([edge_point(k) for k in pts]))


# ---------- simplificação ----------
def rdp(pts, eps):
    keep = np.zeros(len(pts), bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        s, e = stack.pop()
        if e <= s + 1:
            continue
        a, b = pts[s], pts[e]
        seg = b - a
        n = np.hypot(*seg)
        rel = pts[s + 1:e] - a
        dist = np.abs(seg[0] * rel[:, 1] - seg[1] * rel[:, 0]) / n if n else np.hypot(rel[:, 0], rel[:, 1])
        k = int(np.argmax(dist))
        if dist[k] > eps:
            m = s + 1 + k
            keep[m] = True
            stack += [(s, m), (m, e)]
    return pts[keep]


def simplify_closed(pts, eps):
    far = int(np.argmax(np.hypot(*(pts - pts[0]).T)))
    a = rdp(pts[: far + 1], eps)
    b = rdp(np.vstack([pts[far:], pts[:1]]), eps)
    return np.vstack([a[:-1], b[:-1]])


def area(p):
    x, y = p[:, 0], p[:, 1]
    return 0.5 * abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1)))


loops = [l for l in loops if len(l) > 8 and area(l) > 6]
cent = np.array([l.mean(axis=0) for l in loops])
r0 = np.hypot(cent[:, 0] - 800, cent[:, 1] - 605)
mono = [l for l, r in zip(loops, r0) if r < 260]
ring = [l for l, r in zip(loops, r0) if r >= 260]

# Centro real do anel: ajuste de círculo (Kasa) nos centróides das letras
rc = np.array([l.mean(axis=0) for l in ring])
A = np.c_[rc[:, 0], rc[:, 1], np.ones(len(rc))]
sol = np.linalg.lstsq(A, -(rc[:, 0] ** 2 + rc[:, 1] ** 2), rcond=None)[0]
cx, cy = -sol[0] / 2, -sol[1] / 2
r_mid = np.sqrt(cx ** 2 + cy ** 2 - sol[2])
r_out = max(np.hypot(*(l - [cx, cy]).T).max() for l in ring)

S = 190 / r_out  # anel externo com raio 190 num viewBox de 400


def to_path(loops_, eps):
    parts = []
    for l in loops_:
        p = simplify_closed(l, eps)
        p = (p - [cx, cy]) * S
        parts.append('M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in p) + 'Z')
    return ''.join(parts)


mono_d = to_path(mono, 1.1)
ring_d = to_path(ring, 0.35)

logo = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="-200 -200 400 400" role="img" aria-labelledby="t">
  <title id="t">Minas Tchê · Restaurante &amp; Pizzaria</title>
  <!-- Redesenhado a partir do PNG oficial. Centro do anel em (0,0): gire #ring com rotate(). -->
  <g id="ring" fill="currentColor" fill-rule="evenodd"><path d="{ring_d}"/></g>
  <g id="monogram" fill="currentColor" fill-rule="evenodd"><path d="{mono_d}"/></g>
</svg>
'''
open(f'{out_dir}/minas-tche-logo.svg', 'w').write(logo)

mp = np.vstack([(simplify_closed(l, 1.1) - [cx, cy]) * S for l in mono])
x0, y0 = mp.min(axis=0) - 4
x1, y1 = mp.max(axis=0) + 4
mono_svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0:.1f} {y0:.1f} {x1 - x0:.1f} {y1 - y0:.1f}" role="img" aria-label="Minas Tchê">
  <path fill="currentColor" fill-rule="evenodd" d="{mono_d}"/>
</svg>
'''
open(f'{out_dir}/minas-tche-monograma.svg', 'w').write(mono_svg)

nv_mono = sum(len(simplify_closed(l, 1.1)) for l in mono)
print(f'centro=({cx:.1f},{cy:.1f}) r_meio={r_mid:.1f} r_ext={r_out:.1f} escala={S:.4f}')
print(f'monograma: {len(mono)} contornos, {nv_mono} vértices | anel: {len(ring)} contornos')
print(f'tamanhos: logo={len(logo)} B, monograma={len(mono_svg)} B')
