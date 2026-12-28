export type ResumeInput =
  | { kind: 'text'; text: string }
  | { kind: 'pdf' | 'docx'; file: File };

export interface ResumeParsers {
  pdf(buffer: ArrayBuffer): Promise<string>;
  docx(buffer: ArrayBuffer): Promise<string>;
}

async function loadPdfjs() {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

export async function extractPdfText(buffer: ArrayBuffer): Promise<string> {
  const pdfjs = await loadPdfjs();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  try {
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ');
      pages.push(text);
    }
    return pages.join('\n').trim();
  } finally {
    await loadingTask.destroy();
  }
}

export async function extractDocxText(buffer: ArrayBuffer): Promise<string> {
  const mammoth = (await import('mammoth/mammoth.browser')).default;
  const result = await mammoth.extractRawText({ arrayBuffer: buffer });
  return result.value.trim();
}

export const defaultResumeParsers: ResumeParsers = {
  pdf: extractPdfText,
  docx: extractDocxText,
};

export async function extractResumeText(
  input: ResumeInput,
  parsers: ResumeParsers = defaultResumeParsers,
): Promise<string> {
  if (input.kind === 'text') {
    const text = input.text.trim();
    if (!text) throw new Error('简历文本为空');
    return text;
  }
  const buffer = await input.file.arrayBuffer();
  const text = input.kind === 'pdf' ? await parsers.pdf(buffer) : await parsers.docx(buffer);
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('未能从简历中提取到文本，请确认文件不是扫描件或图片');
  }
  return trimmed;
}
