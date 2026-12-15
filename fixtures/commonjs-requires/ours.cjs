const fs = require("fs");
const os = require("os");
const path = require("path");

function read(name) {
  return fs.readFileSync(path.join(__dirname, name), "utf8");
}

function tempDir() {
  return os.tmpdir();
}

module.exports = { read };
