'use strict';
const fs = require('node:fs');

// Hjælpere, som flere af rutefilerne bruger.

// Databasen hører til appen og hentes fra den aktuelle forespørgsel.
const db = (req) => req.app.locals.db;

const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
// Begynder filen som et JPG-, PNG-, WebP- eller GIF-billede? Kun filens første 12 bytes læses.
function isImageFile(file) {
  const head = Buffer.alloc(12);
  let n = 0;
  try {
    const fd = fs.openSync(file, 'r');
    try { n = fs.readSync(fd, head, 0, 12, 0); } finally { fs.closeSync(fd); }
  } catch {
    return false;
  }
  const b = head.subarray(0, n);
  const ascii = (from, to) => b.subarray(from, to).toString('latin1');
  return (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) // JPG
    || b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) // PNG
    || (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') // WebP
    || ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a'; // GIF
}

module.exports = { db, IMAGE_TYPES, isImageFile };
