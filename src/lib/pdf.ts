import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.js';

// Use the bundled worker from the legacy build of v3
import pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.js?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

export async function extractTextFromPdf(file: File): Promise<string> {
  console.log("Starting PDF extraction (v3 legacy build) for:", file.name);
  try {
    const arrayBuffer = await file.arrayBuffer();
    const data = new Uint8Array(arrayBuffer);
    
    const loadingTask = pdfjsLib.getDocument({ 
      data,
      useWorkerFetch: false,
      isEvalSupported: false,
      disableRange: true,
      disableStream: true,
      disableAutoFetch: true
    });
    
    const pdf = await loadingTask.promise;
    console.log("PDF loaded, pages:", pdf.numPages);
    
    let fullText = '';

    for (let i = 1; i <= pdf.numPages; i++) {
      console.log(`Extracting page ${i}...`);
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item: any) => item.str || '')
        .join(' ');
      fullText += pageText + '\n';
    }

    console.log("Extraction complete, text length:", fullText.length);
    return fullText;
  } catch (error) {
    console.error("Detailed PDF extraction error:", error);
    throw error;
  }
}
