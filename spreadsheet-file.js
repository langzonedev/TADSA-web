export const spreadsheetMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function isExcelPrinterSetting(path) {
  return /^xl\/printerSettings\/printerSettings[0-9]+\.bin$/i.test(path);
}

// A supplier's clickable web link is distinct from a workbook data connection.
// Keep the original bytes and never evaluate workbook formulas inside the CRM.
export function inspectSpreadsheetPart(path, xml) {
  if (/^xl\/(?:externalLinks|macrosheets|dialogsheets|activeX|queryTables)\/|^xl\/connections\.xml$|vbaProject/i.test(path)) {
    throw Error('Use an XLSX workbook without macros or external data connections.');
  }
  if (xml === undefined) return;
  if (path === '[Content_Types].xml') {
    if (!/ContentType\s*=\s*["']application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet\.main\+xml["']/i.test(xml) ||
        /macroEnabled|macrosheet|vbaProject|activeX|oleObject|externalLink|queryTable|spreadsheetml\.connections/i.test(xml)) {
      throw Error('Choose a standard .xlsx workbook without macros or external data connections.');
    }
  }
  if (path.endsWith('.rels')) {
    const relationships = xml.match(/<(?:[\w.-]+:)?Relationship\b[^>]*>/gi) ?? [];
    for (const relationship of relationships) {
      if (!/\bTargetMode\s*=\s*["']External["']/i.test(relationship)) continue;
      if (!/\bType\s*=\s*["']https?:\/\/[^"']+\/hyperlink["']/i.test(relationship) ||
          !/\bTarget\s*=\s*["']https?:\/\/[^"'\s]+["']/i.test(relationship)) {
        throw Error('The workbook contains an unsupported external link.');
      }
    }
  }
}
