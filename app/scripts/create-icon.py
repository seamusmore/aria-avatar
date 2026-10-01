"""Build Aria's small, high-contrast A mark with standard-library PNG encoding."""
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'assets'
OUT.mkdir(exist_ok=True)

def polygon(x, y, points):
    inside = False
    for (ax, ay), (bx, by) in zip(points, points[1:] + points[:1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            inside = not inside
    return inside

def chunk(name, data):
    return struct.pack('>I', len(data)) + name + data + struct.pack('>I', zlib.crc32(name + data))

def png(size):
    rows = bytearray()
    shapes = [[(22, 47), (13, 47), (27, 16), (37, 16), (51, 47), (42, 47), (32, 24)],
              [(22, 36), (42, 36), (44, 42), (20, 42)]]
    for y in range(size):
        rows.append(0)
        for x in range(size):
            samples = []
            for sy in range(4):
                for sx in range(4):
                    u, v = (x + (sx + .5) / 4) * 64 / size, (y + (sy + .5) / 4) * 64 / size
                    if (u - 32) ** 2 + (v - 32) ** 2 > 30 ** 2:
                        continue
                    samples.append((255, 255, 255) if any(polygon(u, v, p) for p in shapes) else (107, 78, 195))
            rows.extend([round(sum(c[i] for c in samples) / len(samples)) if samples else 0 for i in range(3)])
            rows.append(round(255 * len(samples) / 16))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>2I5B', size, size, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')

sizes = [16, 20, 24, 32, 48, 64, 256]
images = [png(size) for size in sizes]
(OUT / 'aria.png').write_bytes(images[-1])
offset = 6 + 16 * len(sizes)
entries = bytearray()
for size, data in zip(sizes, images):
    entries.extend(struct.pack('<4B2H2I', size % 256, size % 256, 0, 0, 1, 32, len(data), offset))
    offset += len(data)
(OUT / 'aria.ico').write_bytes(struct.pack('<3H', 0, 1, len(sizes)) + entries + b''.join(images))
print('Created aria.png and multi-resolution aria.ico')
