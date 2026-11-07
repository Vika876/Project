// Потоковый ZIP (без сжатия — mp4 и так сжат). Без зависимостей.
import fs from 'node:fs';
import zlib from 'node:zlib';

function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/**
 * entries: [{ name, path } | { name, data: Buffer }]
 * Пишет архив в writable-поток (например, res).
 */
export async function streamZip(out, entries) {
  let offset = 0;
  const central = [];
  const { time, date } = dosTime(new Date());

  const write = (buf) =>
    new Promise((resolve, reject) => {
      offset += buf.length;
      if (out.write(buf)) resolve();
      else out.once('drain', resolve);
      out.once('error', reject);
    });

  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const start = offset;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0808, 6); // data descriptor + UTF-8 имена
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt16LE(name.length, 26);
    await write(local);
    await write(name);

    let crc = 0;
    let size = 0;
    if (e.data) {
      crc = zlib.crc32(e.data);
      size = e.data.length;
      await write(e.data);
    } else {
      for await (const chunk of fs.createReadStream(e.path, { highWaterMark: 1 << 20 })) {
        crc = zlib.crc32(chunk, crc);
        size += chunk.length;
        await write(chunk);
      }
    }
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(0x08074b50, 0);
    dd.writeUInt32LE(crc >>> 0, 4);
    dd.writeUInt32LE(size, 8);
    dd.writeUInt32LE(size, 12);
    await write(dd);
    central.push({ name, crc, size, start });
  }

  const cdStart = offset;
  for (const c of central) {
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(20, 6);
    h.writeUInt16LE(0x0808, 8);
    h.writeUInt16LE(0, 10);
    h.writeUInt16LE(time, 12);
    h.writeUInt16LE(date, 14);
    h.writeUInt32LE(c.crc >>> 0, 16);
    h.writeUInt32LE(c.size, 20);
    h.writeUInt32LE(c.size, 24);
    h.writeUInt16LE(c.name.length, 28);
    h.writeUInt32LE(c.start, 42);
    await write(h);
    await write(c.name);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(offset - cdStart, 12);
  end.writeUInt32LE(cdStart, 16);
  await write(end);
  out.end();
}
