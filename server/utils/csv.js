"use strict";

// Spreadsheet applications interpret formula-like text even after leading whitespace.
function csvCell(value, separator = ";") {
  let text = String(value ?? "");
  const probe = text.replace(/^[\s\u200b-\u200d\u2060]+/u, "");
  if (/^[=+\-@]/.test(probe) || /^[\t\r]/.test(text)) text = "'" + text;
  return text.includes(separator) || /["\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

module.exports = { csvCell };
