// Read, write and strip EXIF metadata in JPEG files. Zero dependencies.
// Learning version: little-endian writer, reader for both byte orders, a handful of common tags.

const TAGS = {
  0x010f: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x0131: 'Software', 0x0132: 'DateTime',
  0x8769: 'ExifIFD', 0x8825: 'GPSIFD', 0x9003: 'DateTimeOriginal',
};
const GPS_TAGS = { 1: 'GPSLatitudeRef', 2: 'GPSLatitude', 3: 'GPSLongitudeRef', 4: 'GPSLongitude', 5: 'GPSAltitudeRef', 6: 'GPSAltitude', 0x1d: 'GPSDateStamp' };
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 };

// ---------- JPEG segments ----------
export function segments(jpeg) {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('not a JPEG');
  const out = []; let i = 2;
  while (i < jpeg.length) {
    if (jpeg[i] !== 0xff) throw new Error('bad marker at ' + i);
    const marker = jpeg[i + 1];
    if (marker === 0xd9) break;
    const len = jpeg.readUInt16BE(i + 2);
    out.push({ marker, start: i, end: i + 2 + len });
    if (marker === 0xda) break;                       // start of scan: the image data follows
    i += 2 + len;
  }
  return out;
}
const isExif = (jpeg, s) => s.marker === 0xe1 && jpeg.subarray(s.start + 4, s.start + 10).toString('latin1') === 'Exif\0\0';
const isXmp = (jpeg, s) => s.marker === 0xe1 && jpeg.subarray(s.start + 4, s.start + 33).toString('latin1').startsWith('http://ns.adobe.com/xap/1.0/');

// ---------- reading ----------
export function readExif(jpeg) {
  const seg = segments(jpeg).find((s) => isExif(jpeg, s));
  if (!seg) return { fields: {}, gps: null };
  const tiff = jpeg.subarray(seg.start + 10, seg.end);
  const le = tiff.toString('latin1', 0, 2) === 'II';
  const u16 = (o) => (le ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const u32 = (o) => (le ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
  const fields = {};

  function readIfd(off, names, into) {
    const n = u16(off);
    for (let k = 0; k < n; k++) {
      const e = off + 2 + k * 12, tag = u16(e), type = u16(e + 2), count = u32(e + 4);
      const size = (TYPE_SIZE[type] || 1) * count;
      const vo = size <= 4 ? e + 8 : u32(e + 8);
      let v;
      if (type === 2) v = tiff.toString('latin1', vo, vo + count).replace(/\0+$/, '');
      else if (type === 1) v = count === 1 ? tiff[vo] : [...tiff.subarray(vo, vo + count)];
      else if (type === 3) v = Array.from({ length: count }, (_, j) => u16(vo + j * 2));
      else if (type === 4) v = Array.from({ length: count }, (_, j) => u32(vo + j * 4));
      else if (type === 5) v = Array.from({ length: count }, (_, j) => { const d = u32(vo + j * 8 + 4); return d ? u32(vo + j * 8) / d : 0; });
      else continue;
      if (Array.isArray(v) && v.length === 1 && type !== 5) v = v[0];
      const name = names[tag];
      if (name === 'ExifIFD') readIfd(v, TAGS, into);
      else if (name === 'GPSIFD') readIfd(v, GPS_TAGS, into);
      else if (name) into[name] = v;
    }
  }
  readIfd(u32(4), TAGS, fields);

  let gps = null;
  if (fields.GPSLatitude && fields.GPSLongitude) {
    const dms = (a) => a[0] + a[1] / 60 + a[2] / 3600;
    gps = {
      lat: dms(fields.GPSLatitude) * (fields.GPSLatitudeRef === 'S' ? -1 : 1),
      lon: dms(fields.GPSLongitude) * (fields.GPSLongitudeRef === 'W' ? -1 : 1),
    };
  }
  return { fields, gps };
}

// ---------- writing (little endian) ----------
const rat = (x) => { const d = 1000000; return [Math.round(x * d), d]; };
function entryBytes(e) {
  // e = { tag, type, values }  -> { count, data(Buffer) }
  if (e.type === 2) { const b = Buffer.from(e.values + '\0', 'latin1'); return { count: b.length, data: b }; }
  const sz = TYPE_SIZE[e.type], vals = e.type === 5 ? e.values.flat() : e.values;
  const b = Buffer.alloc(e.type === 5 ? e.values.length * 8 : vals.length * sz);
  vals.forEach((v, i) => { if (e.type === 1) b[i] = v; else if (e.type === 3) b.writeUInt16LE(v, i * 2); else b.writeUInt32LE(v, i * 4); });
  return { count: e.type === 5 ? e.values.length : vals.length, data: b };
}
const ifdSize = (es) => 2 + es.length * 12 + 4 + es.reduce((s, e) => { const d = entryBytes(e).data.length; return s + (d > 4 ? d + (d & 1) : 0); }, 0);
function ifdBytes(es, base) {
  es = [...es].sort((a, b) => a.tag - b.tag);
  const head = Buffer.alloc(2 + es.length * 12 + 4); head.writeUInt16LE(es.length, 0);
  const extra = []; let off = base + head.length;
  es.forEach((e, k) => {
    const { count, data } = entryBytes(e), p = 2 + k * 12;
    head.writeUInt16LE(e.tag, p); head.writeUInt16LE(e.type, p + 2); head.writeUInt32LE(count, p + 4);
    if (data.length <= 4) data.copy(head, p + 8);
    else { head.writeUInt32LE(off, p + 8); const pad = data.length & 1 ? Buffer.concat([data, Buffer.alloc(1)]) : data; extra.push(pad); off += pad.length; }
  });
  return Buffer.concat([head, ...extra]);
}

// info = { make, model, software, orientation, dateTime, lat, lon, altitude, gpsDate }
export function makeExif(info) {
  const toDms = (x) => { x = Math.abs(x); const d = Math.floor(x), mf = (x - d) * 60, m = Math.floor(mf), s = (mf - m) * 60; return [[d, 1], [m, 1], rat(s)]; };
  const exif = [{ tag: 0x9003, type: 2, values: info.dateTime }];
  const gps = [
    { tag: 1, type: 2, values: info.lat >= 0 ? 'N' : 'S' }, { tag: 2, type: 5, values: toDms(info.lat) },
    { tag: 3, type: 2, values: info.lon >= 0 ? 'E' : 'W' }, { tag: 4, type: 5, values: toDms(info.lon) },
    { tag: 5, type: 1, values: [0] }, { tag: 6, type: 5, values: [rat(info.altitude)] },
    { tag: 0x1d, type: 2, values: info.gpsDate },
  ];
  const ifd0 = [
    { tag: 0x010f, type: 2, values: info.make }, { tag: 0x0110, type: 2, values: info.model },
    { tag: 0x0112, type: 3, values: [info.orientation || 1] }, { tag: 0x0131, type: 2, values: info.software },
    { tag: 0x0132, type: 2, values: info.dateTime },
    { tag: 0x8769, type: 4, values: [0] }, { tag: 0x8825, type: 4, values: [0] },
  ];
  const o0 = 8, oE = o0 + ifdSize(ifd0), oG = oE + ifdSize(exif);
  ifd0.find((e) => e.tag === 0x8769).values = [oE]; ifd0.find((e) => e.tag === 0x8825).values = [oG];
  const header = Buffer.from([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0]);
  const tiff = Buffer.concat([header, ifdBytes(ifd0, o0), ifdBytes(exif, oE), ifdBytes(gps, oG)]);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const seg = Buffer.alloc(4); seg[0] = 0xff; seg[1] = 0xe1; seg.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([seg, body]);
}

// Insert an EXIF segment right after the JPEG start marker (and after JFIF if present, as the spec asks).
export function inject(jpeg, exifSegment) {
  const first = segments(jpeg)[0];
  const at = first && first.marker === 0xe0 ? first.end : 2;
  return Buffer.concat([jpeg.subarray(0, at), exifSegment, jpeg.subarray(at)]);
}

// ---------- stripping ----------
// Removes the EXIF (APP1), XMP (APP1) and IPTC (APP13) segments. The image data itself is not touched or re-encoded.
// Note: the Orientation tag lives in EXIF, so a photo that relied on it may show rotated after stripping.
export function strip(jpeg) {
  const drop = segments(jpeg).filter((s) => isExif(jpeg, s) || isXmp(jpeg, s) || s.marker === 0xed);
  if (!drop.length) return Buffer.from(jpeg);
  const parts = []; let at = 0;
  for (const s of drop) { parts.push(jpeg.subarray(at, s.start)); at = s.end; }
  parts.push(jpeg.subarray(at));
  return Buffer.concat(parts);
}
