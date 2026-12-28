import { describe, expect, it } from 'vitest';
import { resumeKindForFile } from '@/ui/resume-file';

describe('resumeKindForFile', () => {
  it('detects PDF by mime or extension', () => {
    expect(resumeKindForFile(new File(['x'], 'a.pdf'))).toBe('pdf');
    expect(resumeKindForFile(new File(['x'], 'a.bin', { type: 'application/pdf' }))).toBe('pdf');
  });

  it('detects DOCX by extension', () => {
    expect(resumeKindForFile(new File(['x'], 'resume.DOCX'))).toBe('docx');
  });

  it('rejects unsupported files', () => {
    expect(() => resumeKindForFile(new File(['x'], 'resume.txt', { type: 'text/plain' }))).toThrow(
      '仅支持 PDF 或 DOCX',
    );
  });
});
