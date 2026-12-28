import { describe, expect, it, vi } from 'vitest';
import { extractResumeText } from '@/services/resume-extract';

describe('extractResumeText', () => {
  it('accepts and trims pasted text', async () => {
    await expect(extractResumeText({ kind: 'text', text: '  Java 后端  ' })).resolves.toBe('Java 后端');
  });

  it('rejects empty pasted text', async () => {
    await expect(extractResumeText({ kind: 'text', text: '   ' })).rejects.toThrow('简历文本为空');
  });

  it('dispatches PDF and DOCX files to injected parsers', async () => {
    const parsers = {
      pdf: vi.fn(async () => '  pdf text  '),
      docx: vi.fn(async () => '  docx text  '),
    };
    const pdf = new File(['x'], 'cv.pdf', { type: 'application/pdf' });
    const docx = new File(['x'], 'cv.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    await expect(extractResumeText({ kind: 'pdf', file: pdf }, parsers)).resolves.toBe('pdf text');
    await expect(extractResumeText({ kind: 'docx', file: docx }, parsers)).resolves.toBe('docx text');
    expect(parsers.pdf).toHaveBeenCalledTimes(1);
    expect(parsers.docx).toHaveBeenCalledTimes(1);
  });

  it('rejects empty extracted text', async () => {
    const parsers = {
      pdf: vi.fn(async () => '   '),
      docx: vi.fn(async () => '   '),
    };
    const pdf = new File(['x'], 'cv.pdf', { type: 'application/pdf' });
    await expect(extractResumeText({ kind: 'pdf', file: pdf }, parsers)).rejects.toThrow('未能从简历中提取到文本');
  });
});
