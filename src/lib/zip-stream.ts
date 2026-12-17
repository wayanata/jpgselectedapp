/**
 * Streams a ZIP archive without holding it in memory: each file's bytes pass
 * straight through. Files are stored, not compressed (photos and videos are
 * already compressed). CRCs and sizes go in a data descriptor after each file,
 * and ZIP64 fields are written only for a file or an archive past 4 GB.
 */

export type ZipSource = {
  stream: ReadableStream<Uint8Array>;
  /** Byte size when known up front; a file of 4 GB or more needs it. */
  size?: number;
};

export type ZipEntry = {
  name: string;
  /** Called when the entry's turn comes; resolve null to leave it out. */
  open: () => Promise<ZipSource | null>;
};

const ZIP64_AT = 0xffffffff; // sizes and offsets from here on need ZIP64 fields
const SEE_ZIP64 = 0xffffffff; // marker: the real value is in the ZIP64 field
const FLAGS = 0x0808; // bit 3: sizes follow the data; bit 11: UTF-8 names

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(crc: number, data: Uint8Array) {
  let c = ~crc;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return ~c >>> 0;
}

type DosTime = { time: number; date: number };

function dosTime(d: Date): DosTime {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

type Written = {
  name: Uint8Array;
  offset: number;
  zip64: boolean;
  crc: number;
  size: number;
};

function localHeader(name: Uint8Array, zip64: boolean, t: DosTime) {
  const extra = zip64 ? 20 : 0;
  const b = new Uint8Array(30 + name.length + extra);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0x04034b50, true);
  v.setUint16(4, zip64 ? 45 : 20, true);
  v.setUint16(6, FLAGS, true);
  v.setUint16(10, t.time, true);
  v.setUint16(12, t.date, true);
  if (zip64) {
    v.setUint32(18, SEE_ZIP64, true);
    v.setUint32(22, SEE_ZIP64, true);
  }
  v.setUint16(26, name.length, true);
  v.setUint16(28, extra, true);
  b.set(name, 30);
  if (zip64) {
    // ZIP64 field with zero sizes: the real ones follow in the data descriptor.
    v.setUint16(30 + name.length, 0x0001, true);
    v.setUint16(32 + name.length, 16, true);
  }
  return b;
}

function dataDescriptor(f: Written) {
  const b = new Uint8Array(f.zip64 ? 24 : 16);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0x08074b50, true);
  v.setUint32(4, f.crc, true);
  if (f.zip64) {
    v.setBigUint64(8, BigInt(f.size), true);
    v.setBigUint64(16, BigInt(f.size), true);
  } else {
    v.setUint32(8, f.size, true);
    v.setUint32(12, f.size, true);
  }
  return b;
}

function centralHeader(f: Written, t: DosTime) {
  const bigSize = f.size >= ZIP64_AT;
  const bigOffset = f.offset >= ZIP64_AT;
  const fields = (bigSize ? 2 : 0) + (bigOffset ? 1 : 0);
  const extra = fields ? 4 + 8 * fields : 0;
  const version = f.zip64 || fields ? 45 : 20;
  const b = new Uint8Array(46 + f.name.length + extra);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0x02014b50, true);
  v.setUint16(4, version, true);
  v.setUint16(6, version, true);
  v.setUint16(8, FLAGS, true);
  v.setUint16(12, t.time, true);
  v.setUint16(14, t.date, true);
  v.setUint32(16, f.crc, true);
  v.setUint32(20, bigSize ? SEE_ZIP64 : f.size, true);
  v.setUint32(24, bigSize ? SEE_ZIP64 : f.size, true);
  v.setUint16(28, f.name.length, true);
  v.setUint16(30, extra, true);
  v.setUint32(42, bigOffset ? SEE_ZIP64 : f.offset, true);
  b.set(f.name, 46);
  if (fields) {
    let p = 46 + f.name.length;
    v.setUint16(p, 0x0001, true);
    v.setUint16(p + 2, 8 * fields, true);
    p += 4;
    if (bigSize) {
      v.setBigUint64(p, BigInt(f.size), true);
      v.setBigUint64(p + 8, BigInt(f.size), true);
      p += 16;
    }
    if (bigOffset) v.setBigUint64(p, BigInt(f.offset), true);
  }
  return b;
}

function endRecords(count: number, cdOffset: number, cdSize: number) {
  const zip64 = count >= 0xffff || cdOffset >= ZIP64_AT || cdSize >= ZIP64_AT;
  const b = new Uint8Array((zip64 ? 76 : 0) + 22);
  const v = new DataView(b.buffer);
  let p = 0;
  if (zip64) {
    v.setUint32(0, 0x06064b50, true); // ZIP64 end of central directory
    v.setBigUint64(4, BigInt(44), true);
    v.setUint16(12, 45, true);
    v.setUint16(14, 45, true);
    v.setBigUint64(24, BigInt(count), true);
    v.setBigUint64(32, BigInt(count), true);
    v.setBigUint64(40, BigInt(cdSize), true);
    v.setBigUint64(48, BigInt(cdOffset), true);
    v.setUint32(56, 0x07064b50, true); // ...and its locator
    v.setBigUint64(64, BigInt(cdOffset + cdSize), true);
    v.setUint32(72, 1, true);
    p = 76;
  }
  v.setUint32(p, 0x06054b50, true);
  v.setUint16(p + 8, Math.min(count, 0xffff), true);
  v.setUint16(p + 10, Math.min(count, 0xffff), true);
  v.setUint32(p + 12, cdSize >= ZIP64_AT ? SEE_ZIP64 : cdSize, true);
  v.setUint32(p + 16, cdOffset >= ZIP64_AT ? SEE_ZIP64 : cdOffset, true);
  return b;
}

export function zipStream(
  entries: ZipEntry[],
  now = new Date()
): ReadableStream<Uint8Array> {
  const t = dosTime(now);
  const utf8 = new TextEncoder();
  const written: Written[] = [];
  let offset = 0;
  let next = 0;
  let current:
    | (Written & { reader: ReadableStreamDefaultReader<Uint8Array> })
    | null = null;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const emit = (chunk: Uint8Array) => {
        controller.enqueue(chunk);
        offset += chunk.length;
      };
      for (;;) {
        if (current) {
          const { done, value } = await current.reader.read();
          if (!done) {
            current.crc = crc32(current.crc, value);
            current.size += value.length;
            if (current.size >= ZIP64_AT && !current.zip64) {
              throw new Error("A file passed 4 GB without its size known up front");
            }
            emit(value);
            return;
          }
          emit(dataDescriptor(current));
          const { name, offset: at, zip64, crc, size } = current;
          written.push({ name, offset: at, zip64, crc, size });
          current = null;
          continue;
        }
        if (next < entries.length) {
          const entry = entries[next++];
          const source = await entry.open();
          if (!source) continue;
          const name = utf8.encode(entry.name);
          const zip64 = (source.size ?? 0) >= ZIP64_AT;
          current = {
            name,
            offset,
            zip64,
            crc: 0,
            size: 0,
            reader: source.stream.getReader(),
          };
          emit(localHeader(name, zip64, t));
          return;
        }
        const cdOffset = offset;
        for (const f of written) emit(centralHeader(f, t));
        emit(endRecords(written.length, cdOffset, offset - cdOffset));
        controller.close();
        return;
      }
    },
    async cancel(reason) {
      await current?.reader.cancel(reason);
    },
  });
}

/**
 * File names for a flat ZIP: no folder separators or characters Windows refuses,
 * and no duplicates (compared case-insensitively, like Mac and Windows disks).
 */
export function safeEntryNames(names: string[]) {
  const seen = new Set<string>();
  return names.map((raw) => {
    const clean = raw.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim() || "file";
    const dot = clean.lastIndexOf(".");
    const stem = dot > 0 ? clean.slice(0, dot) : clean;
    const ext = dot > 0 ? clean.slice(dot) : "";
    let name = clean;
    for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${stem} (${n})${ext}`;
    seen.add(name.toLowerCase());
    return name;
  });
}

/** Content-Disposition for a download, with a plain-ASCII fallback name. */
export function attachmentHeader(filename: string) {
  const fallback = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
