import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readExif, makeExif, inject, strip, segments } from './exif.js';

const base = fs.readFileSync(new URL('./sample/base.jpg', import.meta.url));   // a plain test pattern, no metadata
// Made-up example values (a public landmark's coordinates), not a real person's photo.
const INFO = { make: 'ExampleCam', model: 'EX-1', software: 'ExampleOS 1.0', orientation: 6, dateTime: '2026:11:20 18:42:07',
  lat: 48.858370, lon: 2.294481, altitude: 35.5, gpsDate: '2026:11:20' };
const withMeta = inject(base, makeExif(INFO));

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };

t('the plain test image has no metadata', () => {
  const r = readExif(base);
  assert.deepEqual(r.fields, {}); assert.equal(r.gps, null);
});
t('a written EXIF block reads back exactly (text fields)', () => {
  const { fields } = readExif(withMeta);
  assert.equal(fields.Make, 'ExampleCam'); assert.equal(fields.Model, 'EX-1'); assert.equal(fields.Software, 'ExampleOS 1.0');
  assert.equal(fields.DateTimeOriginal, '2026:11:20 18:42:07'); assert.equal(fields.Orientation, 6);
});
t('GPS coordinates read back to within 1e-6 degrees', () => {
  const { gps } = readExif(withMeta);
  assert.ok(Math.abs(gps.lat - 48.858370) < 1e-6 && Math.abs(gps.lon - 2.294481) < 1e-6, JSON.stringify(gps));
});
t('southern and western hemispheres come out negative', () => {
  const { gps } = readExif(inject(base, makeExif({ ...INFO, lat: -33.8568, lon: -70.25 })));
  assert.ok(gps.lat < 0 && gps.lon < 0);
  assert.ok(Math.abs(gps.lat + 33.8568) < 1e-6 && Math.abs(gps.lon + 70.25) < 1e-6);
});
t('the photo still starts and ends like a JPEG after injecting', () => {
  assert.equal(withMeta[0], 0xff); assert.equal(withMeta[1], 0xd8);
  assert.equal(withMeta[withMeta.length - 2], 0xff); assert.equal(withMeta[withMeta.length - 1], 0xd9);
});
t('strip removes every field and the coordinates', () => {
  const r = readExif(strip(withMeta));
  assert.deepEqual(r.fields, {}); assert.equal(r.gps, null);
});
t('strip gives back the original image byte for byte (nothing re-encoded)', () => {
  assert.ok(strip(withMeta).equals(base));
});
t('strip on a file with no metadata changes nothing', () => assert.ok(strip(base).equals(base)));
t('the GPS text really is gone from the stripped bytes', () => {
  assert.ok(withMeta.includes('Exif'));
  assert.ok(!strip(withMeta).includes('Exif'));
});
t('a big-endian EXIF block is read too', () => {
  // hand-built: Make = "Big" in a big-endian TIFF
  const tiff = Buffer.concat([Buffer.from([0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8]), Buffer.from([0, 1]), Buffer.from([0x01, 0x0f, 0, 2, 0, 0, 0, 4, 0x42, 0x69, 0x67, 0]), Buffer.alloc(4)]);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const seg = Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255]);
  assert.equal(readExif(inject(base, Buffer.concat([seg, body]))).fields.Make, 'Big');
});
t('non-JPEG input is rejected', () => assert.throws(() => readExif(Buffer.from('hello'))));
t('segments stop at the image data', () => assert.equal(segments(withMeta).at(-1).marker, 0xda));

console.log(`\n${n} tests passed`);
