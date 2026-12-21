// Independent photo & metadata audit tests (Task C — Relevo Gemini).
// Fabricates byte-by-byte JPEG, PNG and WebP fixtures (no real user photos).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ErrorSaneado, sanear } from './metadatos.ts';
import { prepararArchivo } from './archivos.ts';
import { leer as leerExif } from '../exif.ts';

// medios.ts reads localStorage at module load time via perfil.ts; provide a minimal stub before dynamic import.
if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, String(v)); },
      removeItem: (k: string) => { mem.delete(k); },
      clear: () => { mem.clear(); },
      key: (i: number) => Array.from(mem.keys())[i] ?? null,
      get length() { return mem.size; },
    },
  });
}

const {
  ErrorMedio,
  guardar: guardarMedio,
  leer: leerMedio,
  ocupacion: ocupacionMedios,
  sha256,
} = await import('../medios.ts');

const enc = (s: string) => new TextEncoder().encode(s);

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const len = payload.length + 2;
  return concat(new Uint8Array([0xff, marker, (len >> 8) & 0xff, len & 0xff]), payload);
}

// Minimal valid SOS + compressed scan bytes + EOI
const MIN_DQT = jpegSegment(0xdb, new Uint8Array([0x00, 0x01, 0x02, 0x03]));
const MIN_SOF0 = jpegSegment(0xc0, new Uint8Array([0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00]));
const MIN_SOS_AND_SCAN = concat(
  jpegSegment(0xda, new Uint8Array([0x01, 0x01, 0x00, 0x00, 0x3f, 0x00])),
  new Uint8Array([0xaa, 0xff, 0x00, 0xbb, 0xcc]), // includes stuffed 0xFF 0x00 inside scan
);
const SOI = new Uint8Array([0xff, 0xd8]);
const EOI = new Uint8Array([0xff, 0xd9]);

/** Builds a rich EXIF APP1 payload with Orientation, Artist, DateTimeOriginal, GPS IFD and embedded IFD1 thumbnail. */
function buildRichExifPayload(orientation: number, endian: 'II' | 'MM' = 'MM'): Uint8Array {
  const le = endian === 'II';
  const u16 = (v: number) => (le ? [v & 0xff, (v >> 8) & 0xff] : [(v >> 8) & 0xff, v & 0xff]);
  const u32 = (v: number) =>
    le
      ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff]
      : [(v >>> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];

  const artistStr = enc('SECRETO_AUTOR_TEST\0');
  const dateStr = enc('2026:12:20 08:15:00\0');
  const gpsSecret = enc('GPS_LAT_43.12345_LON_-3.98765\0');
  const embeddedThumb = concat(SOI, new Uint8Array([0xff, 0xfe, 0x00, 0x0a]), enc('THUMBNAIL'), EOI);

  // TIFF header (8 bytes): endian, 42, IFD0 offset = 8
  // IFD0: 3 entries (Orientation=0x0112, Artist=0x013B, DateTime=0x0132) -> 2 + 3*12 + 4 = 42 bytes
  // Data starts at offset 8 + 42 = 50
  const artistOff = 50;
  const dateOff = artistOff + artistStr.length;
  const gpsOff = dateOff + dateStr.length;
  const thumbOff = gpsOff + gpsSecret.length;

  const tiff = concat(
    enc(endian),
    new Uint8Array([...u16(42), ...u32(8)]),
    new Uint8Array([
      ...u16(3),
      // Orientation (tag 0x0112, type SHORT=3, count=1, value=orientation)
      ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0,
      // Artist (tag 0x013B, type ASCII=2)
      ...u16(0x013b), ...u16(2), ...u32(artistStr.length), ...u32(artistOff),
      // DateTime (tag 0x0132, type ASCII=2)
      ...u16(0x0132), ...u16(2), ...u32(dateStr.length), ...u32(dateOff),
      // Next IFD offset = 0 (we still append GPS marker & embedded thumbnail bytes inside APP1)
      ...u32(0),
    ]),
    artistStr,
    dateStr,
    gpsSecret,
    embeddedThumb,
  );
  return concat(enc('Exif\0\0'), tiff);
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/** Parses every JPEG segment marker from sanitized output for strict allowlist verification. */
function listJpegMarkers(b: Uint8Array): { marker: number; payload: Uint8Array }[] {
  assert.equal(b[0], 0xff);
  assert.equal(b[1], 0xd8);
  const out: { marker: number; payload: Uint8Array }[] = [];
  let i = 2;
  while (i + 1 < b.length) {
    assert.equal(b[i], 0xff, `expected marker at ${i}`);
    const m = b[i + 1];
    if (m === 0xd9) {
      out.push({ marker: m, payload: new Uint8Array() });
      assert.equal(i + 2, b.length, 'bytes found after EOI');
      break;
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    const payload = b.subarray(i + 4, i + 2 + len);
    out.push({ marker: m, payload });
    if (m === 0xda) {
      let fin = i + 2 + len;
      while (fin + 1 < b.length) {
        if (b[fin] === 0xff && b[fin + 1] !== 0x00 && !(b[fin + 1] >= 0xd0 && b[fin + 1] <= 0xd7) && b[fin + 1] !== 0xff) break;
        fin += 1;
      }
      i = fin;
    } else {
      i += 2 + len;
    }
  }
  return out;
}

function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  const len = data.length;
  const header = new Uint8Array([
    (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff,
    ...enc(type),
  ]);
  const crc = new Uint8Array([0, 0, 0, 0]);
  return concat(header, data, crc);
}

function buildWebpChunk(type: string, data: Uint8Array): Uint8Array {
  const len = data.length;
  const header = concat(enc(type), new Uint8Array([len & 0xff, (len >> 8) & 0xff, (len >> 16) & 0xff, (len >>> 24) & 0xff]));
  return len % 2 === 1 ? concat(header, data, new Uint8Array([0])) : concat(header, data);
}

function buildWebp(chunks: Uint8Array[]): Uint8Array {
  const body = concat(...chunks);
  const total = 4 + body.length;
  return concat(
    enc('RIFF'),
    new Uint8Array([total & 0xff, (total >> 8) & 0xff, (total >> 16) & 0xff, (total >>> 24) & 0xff]),
    enc('WEBP'),
    body,
  );
}

describe('Gemini · Fotografías: orientaciones EXIF y saneado byte a byte (metadatos.ts)', () => {
  it('conserva exactamente las 8 orientaciones EXIF (1–8) en orden Intel (II) y Motorola (MM) sin ningún otro metadato', () => {
    for (const endian of ['II', 'MM'] as const) {
      for (let orient = 1; orient <= 8; orient++) {
        const raw = concat(
          SOI,
          jpegSegment(0xe1, buildRichExifPayload(orient, endian)),
          MIN_DQT,
          MIN_SOF0,
          MIN_SOS_AND_SCAN,
          EOI,
        );
        const res = sanear(raw);
        assert.equal(res.formato, 'image/jpeg');
        assert.equal(res.quitados, 1);

        // Byte-by-byte verification: none of the sensitive strings or embedded thumbnail survive
        assert.equal(indexOfBytes(res.bytes, enc('SECRETO_AUTOR_TEST')), -1);
        assert.equal(indexOfBytes(res.bytes, enc('2026:12:20')), -1);
        assert.equal(indexOfBytes(res.bytes, enc('GPS_LAT_43')), -1);
        assert.equal(indexOfBytes(res.bytes, enc('THUMBNAIL')), -1);

        const markers = listJpegMarkers(res.bytes);
        const app1s = markers.filter((m) => m.marker === 0xe1);
        if (orient === 1) {
          assert.equal(app1s.length, 0, `orient=1 (${endian}) should not emit APP1`);
        } else {
          assert.equal(app1s.length, 1, `orient=${orient} (${endian}) should emit exactly one 34-byte APP1`);
          assert.equal(app1s[0].payload.length, 32); // 34 bytes minus 2-byte length field
          // Byte 25 of payload holds the orientation value in our MM 1-entry TIFF
          assert.equal(app1s[0].payload[25], orient);
        }
      }
    }
  });

  it('elimina GPS, fecha, autor, miniatura EXIF, XMP, IPTC, comentarios y bytes tras EOI', () => {
    const xmp = concat(enc('http://ns.adobe.com/xap/1.0/\0'), enc('<x:xmpmeta>SECRETO_XMP_GPS_43.2</x:xmpmeta>'));
    const iptc = concat(enc('Photoshop 3.0\0'), enc('SECRETO_IPTC_AUTOR'));
    const comment = enc('SECRETO_COMENTARIO_CAMPO');
    const trailingMotionVideo = concat(enc('ftypmp42SECRETO_VIDEO_MOVIMIENTO_GPS'), SOI, enc('MPF_EXIF'), EOI);

    const raw = concat(
      SOI,
      jpegSegment(0xe0, concat(enc('JFIF\0'), new Uint8Array([1, 1, 0, 0, 1, 0, 1, 0, 0]))),
      jpegSegment(0xe1, buildRichExifPayload(6, 'II')),
      jpegSegment(0xe1, xmp),
      jpegSegment(0xed, iptc),
      jpegSegment(0xfe, comment),
      MIN_DQT,
      MIN_SOF0,
      MIN_SOS_AND_SCAN,
      EOI,
      trailingMotionVideo,
    );

    const res = sanear(raw);
    assert.equal(res.formato, 'image/jpeg');
    // 4 stripped segments (EXIF, XMP, IPTC, COM) + 1 trailing payload after EOI = 5
    assert.equal(res.quitados, 5);

    for (const secret of [
      'SECRETO_AUTOR_TEST',
      '2026:12:20',
      'GPS_LAT_43',
      'THUMBNAIL',
      'SECRETO_XMP_GPS',
      'SECRETO_IPTC_AUTOR',
      'SECRETO_COMENTARIO_CAMPO',
      'SECRETO_VIDEO_MOVIMIENTO',
      'MPF_EXIF',
    ]) {
      assert.equal(indexOfBytes(res.bytes, enc(secret)), -1, `leaked ${secret}`);
    }

    const markers = listJpegMarkers(res.bytes);
    const allowed = new Set([0xe0, 0xe1, 0xdb, 0xc0, 0xda, 0xd9]);
    for (const m of markers) {
      assert.ok(allowed.has(m.marker), `unexpected marker 0x${m.marker.toString(16)}`);
    }
  });

  it(
    'G-C-02: APP0 con extensión JFXX (miniatura incrustada o datos arbitrarios) debe eliminarse en sanearJpeg',
    {},
    () => {
      const jfxx = concat(enc('JFXX\0'), new Uint8Array([0x10]), SOI, enc('SECRETO_MINI_JFXX'), EOI);
      const raw = concat(SOI, jpegSegment(0xe0, jfxx), MIN_DQT, MIN_SOF0, MIN_SOS_AND_SCAN, EOI);
      const res = sanear(raw);
      assert.equal(indexOfBytes(res.bytes, enc('SECRETO_MINI_JFXX')), -1);
    },
  );

  it('PNG: conserva solo chunks permitidos, elimina tEXt/iTXt/eXIf/tIME/privados y corta tras IEND', () => {
    const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const raw = concat(
      sig,
      buildPngChunk('IHDR', new Uint8Array(13)),
      buildPngChunk('tEXt', enc('Author\0SECRETO_PNG_AUTOR')),
      buildPngChunk('iTXt', enc('XML:com.adobe.xmp\0SECRETO_PNG_XMP')),
      buildPngChunk('eXIf', enc('MM\0*SECRETO_PNG_GPS')),
      buildPngChunk('tIME', new Uint8Array([0x07, 0xea, 12, 20, 10, 0, 0])),
      buildPngChunk('IDAT', new Uint8Array([1, 2, 3, 4])),
      buildPngChunk('IEND', new Uint8Array()),
      enc('SECRETO_TRAS_IEND'),
    );
    const res = sanear(raw);
    assert.equal(res.formato, 'image/png');
    assert.equal(res.quitados, 4);
    for (const secret of ['SECRETO_PNG_AUTOR', 'SECRETO_PNG_XMP', 'SECRETO_PNG_GPS', 'SECRETO_TRAS_IEND']) {
      assert.equal(indexOfBytes(res.bytes, enc(secret)), -1, `leaked ${secret}`);
    }
  });

  it('WebP: elimina EXIF y XMP y apaga los bits 0x0C de VP8X', () => {
    const vp8xPayload = new Uint8Array(10);
    vp8xPayload[0] = 0x10 | 0x08 | 0x04; // ALPH + EXIF + XMP
    const raw = buildWebp([
      buildWebpChunk('VP8X', vp8xPayload),
      buildWebpChunk('VP8 ', new Uint8Array([0x11, 0x22, 0x33, 0x44])),
      buildWebpChunk('EXIF', enc('SECRETO_WEBP_EXIF')),
      buildWebpChunk('XMP ', enc('SECRETO_WEBP_XMP')),
    ]);
    const res = sanear(raw);
    assert.equal(res.formato, 'image/webp');
    assert.equal(res.quitados, 2);
    assert.equal(indexOfBytes(res.bytes, enc('SECRETO_WEBP_EXIF')), -1);
    assert.equal(indexOfBytes(res.bytes, enc('SECRETO_WEBP_XMP')), -1);
    // VP8X flags byte is at offset 12 (RIFF header) + 8 (chunk header) = 20
    assert.equal(res.bytes[20] & 0x0c, 0);
    assert.equal(res.bytes[20] & 0x10, 0x10);
  });
});

describe('Gemini · Fotografías: imágenes dañadas, truncadas y formatos no soportados', () => {
  it('rechaza JPEG truncado, sin EOI, sin imagen (sin SOS), PNG truncado, WebP truncado y formatos no saneables (HEIC/GIF/vacío)', async () => {
    const cases: [string, Uint8Array][] = [
      ['vacío', new Uint8Array()],
      ['HEIC simulado', concat(new Uint8Array([0, 0, 0, 24]), enc('ftypheic00000000mif1heic'))],
      ['GIF89a', enc('GIF89a\x01\x00\x01\x00\x00\x00\x00;')],
      ['JPEG sin EOI', concat(SOI, MIN_DQT, MIN_SOF0, MIN_SOS_AND_SCAN)],
      ['JPEG sin datos de imagen (SOI+EOI)', concat(SOI, MIN_DQT, EOI)],
      ['JPEG con segmento truncado', concat(SOI, new Uint8Array([0xff, 0xe1, 0x00, 0x50, 1, 2, 3]))],
      ['PNG sin IEND', concat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), buildPngChunk('IHDR', new Uint8Array(13)))],
      ['WebP con chunk truncado', concat(enc('RIFF'), new Uint8Array([40, 0, 0, 0]), enc('WEBP'), enc('VP8 '), new Uint8Array([50, 0, 0, 0, 1, 2]))],
    ];

    for (const [name, bytes] of cases) {
      assert.throws(() => sanear(bytes), ErrorSaneado, `expected ErrorSaneado for ${name}`);
      const prep = await prepararArchivo(new Blob([bytes], { type: 'image/jpeg' }), 'StillImage', 'image/jpeg', async () => new Uint8Array([1]));
      assert.equal(prep.original, null, `${name} must not produce original`);
      assert.equal(prep.mini, null, `${name} must not produce mini`);
      assert.ok(prep.motivo && prep.motivo.length > 0, `${name} must return a reason`);
    }
  });

  it('prepararArchivo pasa al miniaturista solo los bytes YA saneados y tolera miniaturista que devuelve null', async () => {
    const raw = concat(SOI, jpegSegment(0xe1, buildRichExifPayload(3, 'MM')), MIN_DQT, MIN_SOF0, MIN_SOS_AND_SCAN, EOI);
    let receivedByMini: Uint8Array | null = null;
    const ok = await prepararArchivo(new Blob([raw], { type: 'image/jpeg' }), 'StillImage', 'image/jpeg', async (b) => {
      receivedByMini = new Uint8Array(await b.arrayBuffer());
      return new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    });
    assert.ok(ok.original && ok.original.saneado);
    assert.ok(ok.mini && ok.mini.saneado);
    assert.ok(receivedByMini);
    assert.equal(indexOfBytes(receivedByMini, enc('SECRETO_AUTOR_TEST')), -1, 'miniaturista must receive already-sanitized bytes');

    const sinMini = await prepararArchivo(new Blob([raw], { type: 'image/jpeg' }), 'StillImage', 'image/jpeg', async () => null);
    assert.ok(sinMini.original);
    assert.equal(sinMini.mini, null);
  });

  it('exif.leer nunca lanza ante ficheros dañados o vacíos y devuelve null', async () => {
    assert.equal(await leerExif(new Blob([new Uint8Array()])), null);
    assert.equal(await leerExif(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x99])])), null);
  });
});

describe('Gemini · Fotografías: OPFS, cuota agotada, escritura interrumpida y recuperación (medios.ts)', () => {
  function createMockOpfs(opts: { supportsMove: boolean; failWriteWith?: Error }) {
    const files = new Map<string, Uint8Array>();
    const makeHandle = (name: string) => {
      const h: Record<string, unknown> = {
        kind: 'file',
        name,
        async getFile() {
          const data = files.get(name) ?? new Uint8Array();
          return new File([data], name);
        },
        async createWritable() {
          let buf: Uint8Array = new Uint8Array();
          return {
            async write(chunk: ArrayBuffer | Uint8Array) {
              if (opts.failWriteWith) {
                // Simulate partial write before quota error
                files.set(name, new Uint8Array([1, 2, 3]));
                throw opts.failWriteWith;
              }
              buf = chunk instanceof Uint8Array ? chunk.slice() : new Uint8Array(chunk.slice(0));
            },
            async close() {
              files.set(name, buf);
            },
          };
        },
      };
      if (opts.supportsMove) {
        h.move = async (dest: string) => {
          const data = files.get(name) ?? new Uint8Array();
          files.delete(name);
          files.set(dest, data);
        };
      }
      return h;
    };

    const dir = {
      async getDirectoryHandle(_n: string, _o?: { create?: boolean }) {
        return dir;
      },
      async getFileHandle(name: string, o?: { create?: boolean }) {
        if (!files.has(name)) {
          if (o?.create) files.set(name, new Uint8Array());
          else throw new DOMException('NotFoundError', 'NotFoundError');
        }
        return makeHandle(name);
      },
      async removeEntry(name: string) {
        files.delete(name);
      },
      async *values() {
        for (const name of files.keys()) yield makeHandle(name);
      },
    };
    return { files, dir };
  }

  function withMockOpfs(dir: unknown, fn: () => Promise<void>) {
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { storage: { getDirectory: async () => dir } },
    });
    return fn().finally(() => {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
    });
  }

  it('cuota agotada (QuotaExceededError) durante escritura limpia el .parcial y no deja fichero corrupto bajo el hash', async () => {
    const quotaErr = new DOMException('Quota exceeded', 'QuotaExceededError');
    const mock = createMockOpfs({ supportsMove: true, failWriteWith: quotaErr });
    await withMockOpfs(mock.dir, async () => {
      const payload = concat(SOI, MIN_DQT, MIN_SOF0, MIN_SOS_AND_SCAN, EOI);
      const h = await sha256(payload.buffer);
      await assert.rejects(() => guardarMedio(new Blob([payload], { type: 'image/jpeg' })), ErrorMedio);
      assert.equal(mock.files.has(h), false, 'must not leave final hash file');
      assert.equal(mock.files.has(`${h}.parcial`), false, 'must clean up .parcial file');
    });
  });

  it('muchas fotos (25 fotos distintas + duplicado) en OPFS se deduplican por SHA-256 y cuadran en ocupacion()', async () => {
    const mock = createMockOpfs({ supportsMove: true });
    await withMockOpfs(mock.dir, async () => {
      let expectedBytes = 0;
      let firstPhoto: Uint8Array | null = null;
      for (let i = 0; i < 25; i++) {
        const photo = concat(SOI, jpegSegment(0xfe, enc(`foto-sintetica-${i}`)), MIN_DQT, MIN_SOF0, MIN_SOS_AND_SCAN, EOI);
        if (i === 0) firstPhoto = photo;
        expectedBytes += photo.length;
        const g = await guardarMedio(new Blob([photo], { type: 'image/jpeg' }));
        assert.equal(g.bytes, photo.length);
      }
      // Re-saving photo 0 must deduplicate
      await guardarMedio(new Blob([firstPhoto!], { type: 'image/jpeg' }));
      const occ = await ocupacionMedios();
      assert.equal(occ.ficheros, 25);
      assert.equal(occ.bytes, expectedBytes);
    });
  });

  it(
    'G-C-01: leer(hash) debe verificar el SHA-256 y detectar un fichero truncado tras cierre abrupto sin move()',
    {},
    async () => {
      const mock = createMockOpfs({ supportsMove: false });
      await withMockOpfs(mock.dir, async () => {
        const photo = concat(SOI, MIN_DQT, MIN_SOF0, MIN_SOS_AND_SCAN, EOI);
        const expectedHash = await sha256(photo.buffer);
        // Simulate abrupt crash leaving truncated bytes directly under <hash>
        mock.files.set(expectedHash, photo.subarray(0, 5));
        const readBack = await leerMedio(expectedHash);
        // Expected: leer() detects hash mismatch and returns null (or rejects), instead of returning truncated bytes
        assert.equal(readBack, null);
      });
    },
  );
});
