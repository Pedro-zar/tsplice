const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

function read(name) {
  return fs.readFileSync(path.join(__dirname, name), "utf8");
}

function compress(text) {
  return zlib.gzipSync(text);
}

module.exports = { read };
