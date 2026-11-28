// Shows what a test photo reveals, then strips it. All values are made-up examples; the image is a plain test pattern.
import fs from 'node:fs';
import { readExif, makeExif, inject, strip } from './exif.js';

const dir = new URL('./sample/', import.meta.url);
const base = fs.readFileSync(new URL('base.jpg', dir));
const INFO = { make: 'ExampleCam', model: 'EX-1', software: 'ExampleOS 1.0', orientation: 6, dateTime: '2026:11:20 18:42:07',
  lat: 48.858370, lon: 2.294481, altitude: 35.5, gpsDate: '2026:11:20' };

const photo = inject(base, makeExif(INFO));
fs.writeFileSync(new URL('photo-with-metadata.jpg', dir), photo);
const before = readExif(photo);
const clean = strip(photo);
fs.writeFileSync(new URL('photo-stripped.jpg', dir), clean);
const after = readExif(clean);

console.log('BEFORE: fields readable by anyone with the file');
for (const [k, v] of Object.entries(before.fields)) console.log('  ' + k.padEnd(18), JSON.stringify(v));
console.log(`  decoded location: ${before.gps.lat.toFixed(6)}, ${before.gps.lon.toFixed(6)}`);
console.log(`AFTER strip: ${Object.keys(after.fields).length} fields, location: ${after.gps}`);
console.log(`image bytes identical to the original: ${clean.equals(base)}  (file size ${photo.length} -> ${clean.length} bytes)`);

fs.writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify({
  fieldsBefore: Object.keys(before.fields).length, fieldsAfter: Object.keys(after.fields).length,
  gpsBefore: before.gps, gpsAfter: after.gps, identicalToOriginal: clean.equals(base), bytesBefore: photo.length, bytesAfter: clean.length,
}, null, 2));
