/* minizip.js — tiny ZIP writer (STORE method, no compression) so the whole app
   stays dependency-free and works offline. Icon bundles are a handful of small
   files, so skipping DEFLATE costs nothing meaningful. Produces a standard ZIP
   that `unzip`, macOS Archive Utility, and Android Studio all read. */
(function (global) {
  "use strict";

  var CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(buf) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function u16(v) { return new Uint8Array([v & 255, (v >>> 8) & 255]); }
  function u32(v) { return new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]); }

  function concat(chunks) {
    var len = 0, i;
    for (i = 0; i < chunks.length; i++) len += chunks[i].length;
    var out = new Uint8Array(len), pos = 0;
    for (i = 0; i < chunks.length; i++) { out.set(chunks[i], pos); pos += chunks[i].length; }
    return out;
  }

  // files: [{ name: string, data: Uint8Array | string }] -> Uint8Array (zip)
  function create(files) {
    var enc = new TextEncoder();
    var local = [], central = [], offset = 0;

    files.forEach(function (file) {
      var nameBytes = enc.encode(file.name);
      var data = file.data instanceof Uint8Array ? file.data : enc.encode(String(file.data));
      var crc = crc32(data);
      var header = concat([
        u32(0x04034b50), // local file header signature
        u16(20),         // version needed to extract
        u16(0x0800),     // general purpose flag: UTF-8 names
        u16(0),          // compression method: store
        u16(0), u16(0),  // mod time, mod date
        u32(crc),
        u32(data.length), // compressed size
        u32(data.length), // uncompressed size
        u16(nameBytes.length),
        u16(0)            // extra field length
      ]);
      local.push(header, nameBytes, data);

      central.push(concat([
        u32(0x02014b50), // central directory header signature
        u16(20), u16(20),
        u16(0x0800), u16(0),
        u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length),
        u16(nameBytes.length),
        u16(0), u16(0),  // extra, comment length
        u16(0), u16(0),  // disk number start, internal attrs
        u32(0),          // external attrs
        u32(offset)      // relative offset of local header
      ]), nameBytes);

      offset += header.length + nameBytes.length + data.length;
    });

    var centralBytes = concat(central);
    var eocd = concat([
      u32(0x06054b50), // end of central directory signature
      u16(0), u16(0),
      u16(files.length), u16(files.length),
      u32(centralBytes.length),
      u32(offset),     // offset of central directory
      u16(0)           // comment length
    ]);

    return concat([concat(local), centralBytes, eocd]);
  }

  global.AIE = global.AIE || {};
  global.AIE.zip = { create: create, crc32: crc32 };
})(window);
