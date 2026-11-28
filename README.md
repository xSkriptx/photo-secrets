# photo-secrets

Day 10. A photo file is not only pixels. JPEGs can carry hidden metadata (EXIF): the device, the time, and often GPS coordinates. This reads it, and strips it. Zero dependencies, Node 18+.

All values in the demo are made-up examples on a plain test pattern. No real photo is used.

## What it does

- `readExif(jpeg)` lists the metadata fields and decodes GPS into decimal latitude/longitude.
- `makeExif(info)` + `inject(jpeg, exif)` builds a test photo with metadata (so the demo needs no real photo).
- `strip(jpeg)` removes the EXIF, XMP and IPTC segments **without touching or re-encoding the image data**.

## Results (`npm run simulate`)

- Test photo: 13 metadata fields, including GPS latitude and longitude read back to 6 decimal places.
- After `strip`: 0 fields, no coordinates, and the output is **byte-for-byte identical** to the original image (tested).

## Honest limits

- Learning version: common tags only, little-endian writer, JPEG only (not HEIC, PNG or video).
- Whether an app or site removes metadata when you upload varies. This project does not test any specific app. Check yours with a test photo.
- The Orientation tag lives in EXIF. Stripping it can make a photo that relied on it show rotated.
- Metadata is not the only thing a photo can give away: the picture itself (street signs, views) can too.

## Run

```
npm test
npm run simulate
```

MIT
