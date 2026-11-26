# SPDX-License-Identifier: GPL-3.0-or-later
"""Generate compact golden vectors using the two unmodified Go command-line tools."""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import tempfile
import zlib

FULL = 0x200000
APP = 0x10000
COMP = 0x1ffef8
FIXTURES = Path(__file__).resolve().parent


def sha(data):
    return hashlib.sha256(data).hexdigest()


def patch(offset, data):
    return {"offset": offset, "hex": data.hex()}


def make_image(size, multiplier, patches):
    pattern = bytes((i * multiplier) % 256 for i in range(256))
    image = bytearray((pattern * ((size + 255) // 256))[:size])
    for entry in patches:
        start = entry["offset"]
        payload = bytes.fromhex(entry["hex"])
        image[start:start + len(payload)] = payload
    return image


def toyota_patches(calibration, auxiliary):
    return [
        patch(0x100c, calibration.encode("ascii").ljust(17, b" ")),
        patch(0x3082, struct.pack("<H", auxiliary)),
    ]


def yamaha_patches(base):
    return [
        patch(0x1ffd08 - base, bytes.fromhex("1289c040") + b"BRLD"),
        patch(COMP - 8 - base, struct.pack("<II", APP, COMP - 1)),
    ]


def make_reference(image, engine):
    # Independent calculation prepares a valid synthetic unlisted reference
    # for the CLI's -checksum-reference path.
    original = bytearray(image)
    original[0x3080:0x3088] = bytes(8)
    adler = zlib.adler32(original)
    struct.pack_into("<I", original, 0x3084, adler)
    if engine:
        word_sum = sum(word[0] for word in struct.iter_unpack("<H", original))
        struct.pack_into("<H", original, 0x3080, (0xaa55 - word_sum) % 65536)
    return original


def generate(toyota, yamaha, temp):
    specs = [
        ("toyota-engine-2m", toyota, FULL, 1, toyota_patches("89663-04B82-", 0xbeef)),
        ("toyota-engine-1_5m", toyota, 0x180000, 1, toyota_patches("89663-04B04-", 0xbeef)),
        ("toyota-gearbox", toyota, 0x140000, 1, toyota_patches("89665-04070-A", 0xbeef)),
        ("toyota-unlisted-engine", toyota, FULL, 139, toyota_patches("89663-0E123-", 0)),
        ("toyota-unlisted-gearbox", toyota, 0x140000, 251, toyota_patches("89665-04013-", 0)),
        ("yamaha-full", yamaha, FULL, 7, yamaha_patches(0)),
        ("yamaha-plain", yamaha, FULL - APP, 7, yamaha_patches(APP)),
    ]
    vectors = []
    for name, host, size, multiplier, patches in specs:
        shape = "yamaha" if name.startswith("yamaha") else "toyota"
        cli = "yamaflash" if shape == "yamaha" else "yotaflash"
        plain = name == "yamaha-plain"
        vector = {"name": name, "size": size, "multiplier": multiplier, "patches": list(patches)}
        data = make_image(size, multiplier, patches)
        input_path = temp / (name + "-input.bin")
        output_path = temp / (name + "-output.bin")
        args = ["go", "run", "./cmd/" + cli, "-image", str(input_path), "-fix-checksum", "-out", str(output_path)]
        if "unlisted" in name:
            ref = make_reference(data, "engine" in name)
            ref_patch = patch(0x3080, ref[0x3080:0x3088])
            ref_path = temp / (name + "-original.bin")
            ref_path.write_bytes(ref)
            args.extend(["-checksum-reference", str(ref_path)])
            vector["referenceField"] = ref_patch
            vector["sha256Original"] = sha(ref)
            data = bytearray(ref)
            edits = [patch(0x40001, b"\xee\x55\xbe"), patch(0x90002, b"\xa1")]
            for edit in edits:
                payload = bytes.fromhex(edit["hex"])
                data[edit["offset"]:edit["offset"] + len(payload)] = payload
            vector["edits"] = edits
        # The host CLI expects a full Yamaha dump even for an application BIN.
        input_path.write_bytes((bytes(APP) if plain else b"") + data)
        subprocess.run(args, cwd=host, check=True, stdout=subprocess.DEVNULL)
        output = output_path.read_bytes()
        if plain:
            assert output[:APP] == bytes(APP)
            output = output[APP:]
        assert len(data) == len(output)
        fields = [(COMP - (APP if plain else 0), 4)] if shape == "yamaha" else [(0x3080, 2), (0x3084, 4)]
        expected = bytearray(data)
        vector["resultFields"] = []
        for offset, length in fields:
            expected[offset:offset + length] = output[offset:offset + length]
            vector["resultFields"].append(patch(offset, output[offset:offset + length]))
        assert expected == output, "Go changed a byte outside the expected checksum fields"
        vector["sha256Input"] = sha(data)
        vector["sha256Output"] = sha(output)
        vectors.append(vector)
    return vectors


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--toyota", type=Path, required=True, help="YotaFlash checkout")
    cli.add_argument("--yamaha", type=Path, required=True, help="YamaFlash checkout")
    options = cli.parse_args()
    with tempfile.TemporaryDirectory() as work:
        vectors = generate(options.toyota.resolve(), options.yamaha.resolve(), Path(work))
    (FIXTURES / "vectors.json").write_text(json.dumps(vectors, indent=2) + "\n")
