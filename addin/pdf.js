/* pdf.js — converts letter HTML to a PDF blob URL using html2canvas + jsPDF */

async function letterToPdfBlobUrl(htmlString) {
  // Render the HTML into a hidden iframe so styles are applied correctly
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:794px;height:1123px;border:none;';
  document.body.appendChild(iframe);

  await new Promise(resolve => {
    iframe.onload = resolve;
    iframe.srcdoc = htmlString;
  });

  // Small delay to allow fonts/images to settle
  await new Promise(r => setTimeout(r, 400));

  const canvas = await html2canvas(iframe.contentDocument.body, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    width: 794,
    windowWidth: 794
  });

  document.body.removeChild(iframe);

  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();

  const imgData = canvas.toDataURL('image/jpeg', 0.95);
  const imgH = (canvas.height * pageW) / canvas.width;

  // Handle multi-page letters
  let yOffset = 0;
  while (yOffset < imgH) {
    if (yOffset > 0) pdf.addPage();
    pdf.addImage(imgData, 'JPEG', 0, -yOffset, pageW, imgH);
    yOffset += pageH;
  }

  const pdfBlob = pdf.output('blob');
  return URL.createObjectURL(pdfBlob);
}

async function letterToPdfBase64(htmlString) {
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:794px;height:1123px;border:none;';
  document.body.appendChild(iframe);

  await new Promise(resolve => {
    iframe.onload = resolve;
    iframe.srcdoc = htmlString;
  });

  await new Promise(r => setTimeout(r, 400));

  const canvas = await html2canvas(iframe.contentDocument.body, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    width: 794,
    windowWidth: 794
  });

  document.body.removeChild(iframe);

  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();

  const imgData = canvas.toDataURL('image/jpeg', 0.95);
  const imgH = (canvas.height * pageW) / canvas.width;

  let yOffset = 0;
  while (yOffset < imgH) {
    if (yOffset > 0) pdf.addPage();
    pdf.addImage(imgData, 'JPEG', 0, -yOffset, pageW, imgH);
    yOffset += pageH;
  }

  return pdf.output('datauristring').split(',')[1];
}
