export function resumeKindForFile(file: File): 'pdf' | 'docx' {
  const name = file.name.toLowerCase();
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    name.endsWith('.docx')
  ) {
    return 'docx';
  }
  throw new Error('仅支持 PDF 或 DOCX 文件');
}
