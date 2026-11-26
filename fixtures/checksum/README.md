# Checksum golden vectors

Each record in `vectors.json` describes a generated image and the output from its corresponding host's offline checksum command. All offsets refer to bytes in the file. The vectors contain no firmware payload.

1. Allocate `size` bytes. Set byte `i` to `(i * multiplier) & 255`.
2. Apply `patches` in order. Decode each hexadecimal string into bytes at its offset.
3. If present, apply `referenceField` and retain a copy as the unedited original. It hashes to `sha256Original`. Apply `edits` to the working copy.
4. The working image now hashes to `sha256Input`. Apply the implementation's checksum fix. The unlisted Toyota builds require the retained original.
5. The expected output equals the working image with only `resultFields` overwritten. Compare every byte and verify `sha256Output`.

Regenerate from checkouts of the two Go projects with this command.

```sh
python3 fixtures/checksum/generate.py --toyota /path/to/YotaFlash --yamaha /path/to/YamaFlash
```

The generator invokes each host with `-image`, `-fix-checksum`, and `-out` in a temporary directory. The unlisted Toyota cases supply `-checksum-reference`. The Yamaha plain case adds a 64 KiB prefix for the host CLI, checks that the prefix is untouched, and removes it before hashing. The inputs are deterministic. Producing the current set used YotaFlash revision `e4d1d6d` and YamaFlash revision `f6853c5`.
