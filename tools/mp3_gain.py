"""Raise or lower an MPEG-1 Layer III file's level without re-encoding it.

Every granule of every frame carries an 8-bit global_gain; adding n to it scales
the decoded signal by 2**(n/4), i.e. 1.5 dB per step. Nothing else in the file is
touched, so the audio data is the original encoder's and the change can be undone
by applying -n. Usage: mp3_gain.py IN OUT STEPS
"""
import struct, sys

BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
RATES = [44100, 48000, 32000]


def get_bits(buf, pos, n):
    v = 0
    for i in range(n):
        v = (v << 1) | ((buf[(pos + i) >> 3] >> (7 - ((pos + i) & 7))) & 1)
    return v


def set_bits(buf, pos, n, v):
    for i in range(n):
        bit = (v >> (n - 1 - i)) & 1
        byte, shift = (pos + i) >> 3, 7 - ((pos + i) & 7)
        buf[byte] = (buf[byte] & ~(1 << shift)) | (bit << shift)


def apply(data, steps):
    buf = bytearray(data)
    i = 0
    if buf[:3] == b'ID3':
        i = 10 + ((buf[6] << 21) | (buf[7] << 14) | (buf[8] << 7) | buf[9])
    frames = changed = clamped = 0
    while i + 4 <= len(buf):
        h = struct.unpack('>I', buf[i:i + 4])[0]
        if (h >> 21) != 0x7ff:
            i += 1
            continue
        version, layer = (h >> 19) & 3, (h >> 17) & 3
        bri, sri, pad = (h >> 12) & 15, (h >> 10) & 3, (h >> 9) & 1
        if version != 3 or layer != 1 or bri in (0, 15) or sri == 3:
            raise SystemExit(f'not MPEG-1 Layer III at byte {i}')
        size = 144 * BITRATES[bri] * 1000 // RATES[sri] + pad
        mono = ((h >> 6) & 3) == 3
        side = i + 4 + (0 if (h >> 16) & 1 else 2)
        side_len = 17 if mono else 32
        frame = bytes(buf[i:i + size])
        frames += 1
        # The encoder's info frame is silent and its tag is checksummed: leave it alone.
        if b'Xing' not in frame[:side - i + side_len + 8] and b'Info' not in frame[:side - i + side_len + 8]:
            channels = 1 if mono else 2
            base = side * 8 + 9 + (5 if mono else 3) + 4 * channels
            for granule in range(2):
                for ch in range(channels):
                    pos = base + (granule * channels + ch) * 59 + 21
                    old = get_bits(buf, pos, 8)
                    new = max(0, min(255, old + steps))
                    if new != old + steps:
                        clamped += 1
                    set_bits(buf, pos, 8, new)
                    changed += 1
        i += size
    return bytes(buf), frames, changed, clamped


if __name__ == '__main__':
    src, dst, steps = sys.argv[1], sys.argv[2], int(sys.argv[3])
    out, frames, changed, clamped = apply(open(src, 'rb').read(), steps)
    open(dst, 'wb').write(out)
    print(f'{src.split("/")[-1]}: {frames} frames, {changed} gain fields {steps:+d} steps ({steps * 1.5:+.1f} dB), {clamped} clamped')
