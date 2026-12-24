#!/usr/bin/env python3
"""Pure-stdlib ISO/IEC 18004 QR code (Byte mode, EC level M) PNG generator.

Used by mobile release workflows to attach a scannable download QR code PNG
alongside release assets without installing third-party Python packages.
"""

from __future__ import annotations

import argparse
import binascii
import struct
import sys
import zlib
from pathlib import Path

# (total_codewords, ec_per_block, g1_blocks, g1_data_cw, g2_blocks, g2_data_cw)
# Error correction level M, versions 1..12 (supports up to 287 UTF-8 bytes).
_VERSION_SPECS_M: dict[int, tuple[int, int, int, int, int, int]] = {
    1: (26, 10, 1, 16, 0, 0),
    2: (44, 16, 1, 28, 0, 0),
    3: (70, 26, 1, 44, 0, 0),
    4: (100, 18, 2, 32, 0, 0),
    5: (134, 24, 2, 43, 0, 0),
    6: (172, 16, 4, 27, 0, 0),
    7: (196, 18, 4, 31, 0, 0),
    8: (242, 22, 2, 38, 2, 39),
    9: (292, 22, 3, 36, 2, 37),
    10: (346, 26, 4, 43, 1, 44),
    11: (404, 30, 1, 50, 4, 51),
    12: (466, 22, 6, 36, 2, 37),
}

_ALIGNMENT_COORDS: dict[int, list[int]] = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50],
    11: [6, 30, 54],
    12: [6, 32, 58],
}

# Precompute GF(256) exp/log tables with primitive polynomial 0x11D.
_GF_EXP = [0] * 512
_GF_LOG = [0] * 256
_x = 1
for _i in range(255):
    _GF_EXP[_i] = _x
    _GF_LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    _GF_EXP[_i] = _GF_EXP[_i - 255]


def _gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _GF_EXP[_GF_LOG[a] + _GF_LOG[b]]


def _rs_generator(degree: int) -> list[int]:
    poly = [1]
    for i in range(degree):
        root = _GF_EXP[i]
        nxt = [0] * (len(poly) + 1)
        for j, coeff in enumerate(poly):
            nxt[j] ^= coeff
            nxt[j + 1] ^= _gf_mul(coeff, root)
        poly = nxt
    return poly


def _rs_remainder(data: list[int], ec_len: int) -> list[int]:
    gen = _rs_generator(ec_len)
    rem = [0] * ec_len
    for byte in data:
        factor = byte ^ rem[0]
        rem = rem[1:] + [0]
        if factor != 0:
            for i in range(ec_len):
                rem[i] ^= _gf_mul(gen[i + 1], factor)
    return rem


def _select_version(byte_len: int) -> int:
    for version, (_, _, g1_b, g1_d, g2_b, g2_d) in _VERSION_SPECS_M.items():
        data_cw = g1_b * g1_d + g2_b * g2_d
        count_bits = 8 if version <= 9 else 16
        # Mode indicator (4 bits) + char count + payload bytes
        if 4 + count_bits + byte_len * 8 <= data_cw * 8:
            return version
    raise ValueError(f"Payload too large for QR versions 1..12 (EC M): {byte_len} bytes")


def _encode_data_codewords(payload: bytes, version: int) -> list[int]:
    _, _, g1_b, g1_d, g2_b, g2_d = _VERSION_SPECS_M[version]
    data_cw = g1_b * g1_d + g2_b * g2_d
    capacity_bits = data_cw * 8

    bits: list[int] = []

    def append_bits(value: int, width: int) -> None:
        for shift in range(width - 1, -1, -1):
            bits.append((value >> shift) & 1)

    # Byte mode = 0100
    append_bits(0b0100, 4)
    append_bits(len(payload), 8 if version <= 9 else 16)
    for b in payload:
        append_bits(b, 8)

    # Terminator (up to 4 zero bits)
    terminator = min(4, capacity_bits - len(bits))
    bits.extend([0] * terminator)
    # Pad to byte boundary
    while len(bits) % 8 != 0:
        bits.append(0)

    codewords = []
    for i in range(0, len(bits), 8):
        byte = 0
        for bit in bits[i : i + 8]:
            byte = (byte << 1) | bit
        codewords.append(byte)

    pad_bytes = (0xEC, 0x11)
    pad_idx = 0
    while len(codewords) < data_cw:
        codewords.append(pad_bytes[pad_idx])
        pad_idx ^= 1
    return codewords


def _interleave_blocks(data_cw: list[int], version: int) -> list[int]:
    _, ec_len, g1_b, g1_d, g2_b, g2_d = _VERSION_SPECS_M[version]
    data_blocks: list[list[int]] = []
    ec_blocks: list[list[int]] = []
    pos = 0
    for count, size in ((g1_b, g1_d), (g2_b, g2_d)):
        for _ in range(count):
            block = data_cw[pos : pos + size]
            pos += size
            data_blocks.append(block)
            ec_blocks.append(_rs_remainder(block, ec_len))

    result: list[int] = []
    max_data = max(len(b) for b in data_blocks)
    for i in range(max_data):
        for block in data_blocks:
            if i < len(block):
                result.append(block[i])
    for i in range(ec_len):
        for block in ec_blocks:
            result.append(block[i])
    return result


def _bch_format_bits(mask: int) -> int:
    # EC level M = 00
    data = (0b00 << 3) | mask
    rem = data << 10
    for bit in range(14, 9, -1):
        if rem & (1 << bit):
            rem ^= 0x537 << (bit - 10)
    return ((data << 10) | rem) ^ 0x5412


def _bch_version_bits(version: int) -> int:
    rem = version << 12
    for bit in range(17, 11, -1):
        if rem & (1 << bit):
            rem ^= 0x1F25 << (bit - 12)
    return (version << 12) | rem


def _build_base_matrix(version: int) -> tuple[list[list[int]], list[list[bool]]]:
    size = version * 4 + 17
    matrix = [[0] * size for _ in range(size)]
    function = [[False] * size for _ in range(size)]

    def set_fn(r: int, c: int, val: int) -> None:
        if 0 <= r < size and 0 <= c < size:
            matrix[r][c] = val
            function[r][c] = True

    def place_finder(top: int, left: int) -> None:
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                r, c = top + dr, left + dc
                if not (0 <= r < size and 0 <= c < size):
                    continue
                if dr in (-1, 7) or dc in (-1, 7):
                    set_fn(r, c, 0)
                elif dr in (0, 6) or dc in (0, 6) or (2 <= dr <= 4 and 2 <= dc <= 4):
                    set_fn(r, c, 1)
                else:
                    set_fn(r, c, 0)

    place_finder(0, 0)
    place_finder(0, size - 7)
    place_finder(size - 7, 0)

    # Timing patterns
    for i in range(8, size - 8):
        bit = 1 if i % 2 == 0 else 0
        set_fn(6, i, bit)
        set_fn(i, 6, bit)

    # Alignment patterns (skip only the three corners occupied by finder patterns;
    # centers on row 6 or col 6 legitimately overlap the timing pattern).
    coords = _ALIGNMENT_COORDS[version]
    for ri, r0 in enumerate(coords):
        for ci, c0 in enumerate(coords):
            if (ri == 0 and ci == 0) or (ri == 0 and ci == len(coords) - 1) or (ri == len(coords) - 1 and ci == 0):
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    val = 1 if max(abs(dr), abs(dc)) in (0, 2) else 0
                    set_fn(r0 + dr, c0 + dc, val)

    # Reserve format info areas and fixed dark module
    for i in range(9):
        if i != 6:
            set_fn(8, i, 0)
            set_fn(i, 8, 0)
    for i in range(8):
        set_fn(8, size - 1 - i, 0)
        set_fn(size - 1 - i, 8, 0)
    set_fn(4 * version + 9, 8, 1)

    # Version info areas for version >= 7
    if version >= 7:
        vbits = _bch_version_bits(version)
        for i in range(18):
            bit = (vbits >> i) & 1
            a = i // 3
            b = size - 11 + (i % 3)
            set_fn(a, b, bit)
            set_fn(b, a, bit)

    return matrix, function


def _place_codewords(matrix: list[list[int]], function: list[list[bool]], codewords: list[int]) -> None:
    size = len(matrix)
    bits: list[int] = []
    for cw in codewords:
        for shift in range(7, -1, -1):
            bits.append((cw >> shift) & 1)

    bit_idx = 0
    col = size - 1
    upward = True
    while col > 0:
        if col == 6:
            col -= 1
        rows = range(size - 1, -1, -1) if upward else range(size)
        for r in rows:
            for dc in (0, -1):
                c = col + dc
                if not function[r][c]:
                    matrix[r][c] = bits[bit_idx] if bit_idx < len(bits) else 0
                    bit_idx += 1
        col -= 2
        upward = not upward


def _mask_condition(mask: int, r: int, c: int) -> bool:
    if mask == 0:
        return (r + c) % 2 == 0
    if mask == 1:
        return r % 2 == 0
    if mask == 2:
        return c % 3 == 0
    if mask == 3:
        return (r + c) % 3 == 0
    if mask == 4:
        return ((r // 2) + (c // 3)) % 2 == 0
    if mask == 5:
        return ((r * c) % 2) + ((r * c) % 3) == 0
    if mask == 6:
        return (((r * c) % 2) + ((r * c) % 3)) % 2 == 0
    return (((r + c) % 2) + ((r * c) % 3)) % 2 == 0


def _write_format_info(matrix: list[list[int]], mask: int) -> None:
    size = len(matrix)
    fbits = _bch_format_bits(mask)
    # Bit 14..0 placed in standard order
    top_left_r = [8, 8, 8, 8, 8, 8, 8, 8, 7, 5, 4, 3, 2, 1, 0]
    top_left_c = [0, 1, 2, 3, 4, 5, 7, 8, 8, 8, 8, 8, 8, 8, 8]
    for i in range(15):
        bit = (fbits >> (14 - i)) & 1
        matrix[top_left_r[i]][top_left_c[i]] = bit
        if i < 7:
            matrix[size - 1 - i][8] = bit
        else:
            matrix[8][size - 15 + i] = bit


def _penalty(matrix: list[list[int]]) -> int:
    size = len(matrix)
    score = 0

    # Rule 1: runs of 5+ same-colored modules in rows and columns
    for r in range(size):
        run_color = matrix[r][0]
        run_len = 1
        for c in range(1, size):
            if matrix[r][c] == run_color:
                run_len += 1
            else:
                if run_len >= 5:
                    score += run_len - 2
                run_color = matrix[r][c]
                run_len = 1
        if run_len >= 5:
            score += run_len - 2

    for c in range(size):
        run_color = matrix[0][c]
        run_len = 1
        for r in range(1, size):
            if matrix[r][c] == run_color:
                run_len += 1
            else:
                if run_len >= 5:
                    score += run_len - 2
                run_color = matrix[r][c]
                run_len = 1
        if run_len >= 5:
            score += run_len - 2

    # Rule 2: 2x2 blocks of same color
    for r in range(size - 1):
        for c in range(size - 1):
            v = matrix[r][c]
            if v == matrix[r][c + 1] == matrix[r + 1][c] == matrix[r + 1][c + 1]:
                score += 3

    # Rule 3: finder-like patterns in rows and columns
    p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0]
    p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1]
    for r in range(size):
        row = matrix[r]
        for c in range(size - 10):
            seg = row[c : c + 11]
            if seg == p1 or seg == p2:
                score += 40
    for c in range(size):
        col = [matrix[r][c] for r in range(size)]
        for r in range(size - 10):
            seg = col[r : r + 11]
            if seg == p1 or seg == p2:
                score += 40

    # Rule 4: balance of dark modules
    dark = sum(sum(row) for row in matrix)
    total = size * size
    diff = abs(dark * 20 - total * 10)
    score += (diff // total) * 10
    return score


def encode_qr(text: str) -> list[list[int]]:
    payload = text.encode("utf-8")
    version = _select_version(len(payload))
    data_cw = _encode_data_codewords(payload, version)
    stream = _interleave_blocks(data_cw, version)
    base, function = _build_base_matrix(version)
    _place_codewords(base, function, stream)

    size = len(base)
    best_matrix: list[list[int]] | None = None
    best_score: int | None = None
    for mask in range(8):
        candidate = [row[:] for row in base]
        for r in range(size):
            for c in range(size):
                if not function[r][c] and _mask_condition(mask, r, c):
                    candidate[r][c] ^= 1
        _write_format_info(candidate, mask)
        score = _penalty(candidate)
        if best_score is None or score < best_score:
            best_score = score
            best_matrix = candidate

    assert best_matrix is not None
    return best_matrix


def render_png(matrix: list[list[int]], scale: int = 6, border: int = 4) -> bytes:
    if scale < 1 or border < 0:
        raise ValueError("scale must be >= 1 and border >= 0")
    modules = len(matrix)
    total_modules = modules + border * 2
    img_size = total_modules * scale

    rows = bytearray()
    white_row = bytes([255] * img_size)
    for mr in range(total_modules):
        r = mr - border
        if r < 0 or r >= modules:
            pixel_row = white_row
        else:
            row_bytes = bytearray([255] * img_size)
            src_row = matrix[r]
            for c, bit in enumerate(src_row):
                if bit:
                    x0 = (c + border) * scale
                    row_bytes[x0 : x0 + scale] = b"\x00" * scale
            pixel_row = bytes(row_bytes)
        for _ in range(scale):
            rows.append(0)  # PNG filter type 0 (None)
            rows.extend(pixel_row)

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = binascii.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", img_size, img_size, 8, 0, 0, 0, 0)
    idat = zlib.compress(bytes(rows), level=9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def write_qr_png(text: str, out_path: Path, scale: int = 6, border: int = 4) -> Path:
    png = render_png(encode_qr(text), scale=scale, border=border)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(png)
    return out_path


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate a QR code PNG for a URL.")
    parser.add_argument("text", help="Payload string to encode")
    parser.add_argument("--out", required=True, help="Destination PNG file path")
    parser.add_argument("--scale", type=int, default=6, help="Pixels per QR module")
    parser.add_argument("--border", type=int, default=4, help="Quiet zone width in modules")
    args = parser.parse_args()

    out = write_qr_png(args.text, Path(args.out), scale=args.scale, border=args.border)
    print(f"wrote {out} ({out.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
