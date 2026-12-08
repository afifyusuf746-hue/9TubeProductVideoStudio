export function productDescription(row) {
  if (row.seoDescription && String(row.seoDescription).trim()) {
    return String(row.seoDescription).trim();
  }
  const title = String(row.title || '').trim();
  if (!title) return '';
  const isPt = row.narrationLang === 'pt-BR' || row.country === 'BR';
  const sections = [title];
  if (row.price) {
    sections.push((isPt ? 'Preço listado na planilha: ' : 'Price listed in the spreadsheet: ') + row.price);
  }
  if (row.link) {
    try {
      const url = new URL(row.link);
      if (['https:', 'http:'].includes(url.protocol)) {
        sections.push(
          isPt
            ? 'Posso ganhar uma comissão se você comprar através deste link de afiliado, sem custo adicional para você.\nVer produto: ' + row.link
            : 'I may earn a commission if you buy through this affiliate link, at no extra cost to you.\nView the product: ' + row.link
        );
      }
    } catch { /* An invalid product link cannot be used in the description. */ }
  }
  sections.push(isPt ? 'Os preços e a disponibilidade estão sujeitos a alterações.' : 'Pricing and availability are subject to change.');
  return sections.join('\n\n');
}

export function productFilename(row, index) {
  return String(index + 1).padStart(2, '0') + '-' + row.title.replace(/[^a-z0-9]+/gi, '-').slice(0, 60);
}

export function descriptionPanel(row, index) {
  const description = productDescription(row);
  if (!description) return null;
  const panel = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Deskripsi video';
  const content = document.createElement('pre');
  content.textContent = description;
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Salin deskripsi';
  const feedback = document.createElement('small');
  feedback.setAttribute('role', 'status');
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(description);
      feedback.textContent = 'Deskripsi disalin.';
    } catch {
      feedback.textContent = 'Pilih teks di atas untuk menyalin atau unduh file TXT.';
    }
  };
  const download = document.createElement('a');
  download.className = 'save';
  download.textContent = 'Unduh TXT';
  download.download = productFilename(row, index) + '.txt';
  download.href = 'data:text/plain;charset=utf-8,' + encodeURIComponent(description);
  panel.append(summary, content, copy, download, feedback);
  return panel;
}
