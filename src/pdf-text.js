// Turns a pdf.js document into page texts with one line per visual line.
// Shared by the browser app and the Node tests, so both read the syllabus the same way.

export async function extractPages(pdfDocument) {
  const pages = [];
  for (let number = 1; number <= pdfDocument.numPages; number += 1) {
    const page = await pdfDocument.getPage(number);
    const content = await page.getTextContent();
    pages.push({page: number, text: linesFromItems(content.items).join('\n')});
  }
  return pages;
}

export function linesFromItems(items) {
  const rows = [];
  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    const y = Math.round(item.transform[5]);
    const x = item.transform[4];
    let row = rows.find(candidate => Math.abs(candidate.y - y) <= 2);
    if (!row) {
      row = {y, parts: []};
      rows.push(row);
    }
    row.parts.push({x, str: item.str, width: item.width || 0});
  }
  rows.sort((a, b) => b.y - a.y);
  return rows
    .map(row => {
      row.parts.sort((a, b) => a.x - b.x);
      let line = '';
      let end = null;
      for (const part of row.parts) {
        if (end !== null && part.x - end > 1.5 && !line.endsWith(' ') && !part.str.startsWith(' ')) line += ' ';
        line += part.str;
        end = part.x + part.width;
      }
      return line.replace(/\s+/g, ' ').trim();
    })
    .filter(Boolean);
}
