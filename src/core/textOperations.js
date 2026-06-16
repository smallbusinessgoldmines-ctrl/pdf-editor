/**
 * Text Operations - PDF Text Manipulation
 */

const { v4: uuidv4 } = require('uuid');
const fs = require('fs').promises;
const path = require('path');
const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');

class TextOperations {
  constructor(storageManager, auditLogger, pdfEngine) {
    this.storageManager = storageManager;
    this.auditLogger = auditLogger;
    this.pdfEngine = pdfEngine;
  }

  /**
   * Edit text in PDF
   */
  async editText(fileId, pageNumber, textOptions) {
    const operationId = uuidv4();
    this.auditLogger.logOperationStart('EDIT_TEXT', operationId, { fileId, pageNumber, textOptions });
    
    try {
      const fileInfo = await this.storageManager.getFileInfo(fileId);
      if (!fileInfo) throw new Error(`File not found: ${fileId}`);
      
      const pdfBytes = await fs.readFile(fileInfo.path);
      const pdfDoc = await PDFDocument.load(pdfBytes);
      const pages = pdfDoc.getPages();
      
      if (pageNumber < 1 || pageNumber > pages.length) {
        throw new Error(`Page number ${pageNumber} is out of range (1-${pages.length})`);
      }
      
      const page = pages[pageNumber - 1];
      const { newText, font, size = 12, color, x = 50, y = 50 } = textOptions;
      
      // Add new text (direct text editing is complex in PDFs)
      page.drawText(newText || ' ', {
        x, y, size,
        font: pdfDoc.getFont(StandardFonts[font] || StandardFonts.Helvetica),
        color: rgb(color?.r || 0, color?.g || 0, color?.b || 0)
      });
      
      const modifiedPdfBytes = await pdfDoc.save();
      const newFileId = uuidv4();
      const newFileName = `edited_${fileId}_${Date.now()}.pdf`;
      const newFilePath = path.join(this.storageManager.tempDir, newFileName);
      
      await fs.writeFile(newFilePath, modifiedPdfBytes);
      
      const newFileInfo = {
        id: newFileId, name: newFileName, path: newFilePath,
        size: modifiedPdfBytes.length, pageCount: pdfDoc.getPageCount(),
        createdAt: new Date().toISOString(), type: 'pdf',
        parentFileId: fileId, operation: 'edit_text',
        operations: [
          ...(fileInfo.operations || []),
          { type: 'edit_text', timestamp: new Date().toISOString(), pageNumber, textOptions, operationId }
        ]
      };
      
      await this.storageManager.registerFile(newFileInfo);
      
      this.auditLogger.logOperationSuccess('EDIT_TEXT', operationId, {
        fileId, newFileId, pageNumber, textOptions, newSize: modifiedPdfBytes.length
      });
      
      return { success: true, fileId: newFileId, fileName: newFileName, filePath: newFilePath,
        pageCount: pdfDoc.getPageCount(), size: modifiedPdfBytes.length };
    } catch (error) {
      this.auditLogger.logOperationError('EDIT_TEXT', operationId, error, { fileId, pageNumber, textOptions });
      throw new Error(`Failed to edit text: ${error.message}`);
    }
  }

  /**
   * Add text to PDF
   */
  async addText(fileId, pageNumber, textOptions) {
    const operationId = uuidv4();
    this.auditLogger.logOperationStart('ADD_TEXT', operationId, { fileId, pageNumber, textOptions });
    
    try {
      const fileInfo = await this.storageManager.getFileInfo(fileId);
      if (!fileInfo) throw new Error(`File not found: ${fileId}`);
      
      const pdfBytes = await fs.readFile(fileInfo.path);
      const pdfDoc = await PDFDocument.load(pdfBytes);
      const pages = pdfDoc.getPages();
      
      if (pageNumber < 1 || pageNumber > pages.length) {
        throw new Error(`Page number ${pageNumber} is out of range (1-${pages.length})`);
      }
      
      const page = pages[pageNumber - 1];
      const { text, x = 50, y = 50, font = 'Helvetica', size = 12, color = { r: 0, g: 0, b: 0 } } = textOptions;
      
      page.drawText(text, {
        x, y, size,
        font: pdfDoc.getFont(StandardFonts[font] || StandardFonts.Helvetica),
        color: rgb(color.r, color.g, color.b)
      });
      
      const modifiedPdfBytes = await pdfDoc.save();
      const newFileId = uuidv4();
      const newFileName = `with_text_${fileId}_${Date.now()}.pdf`;
      const newFilePath = path.join(this.storageManager.tempDir, newFileName);
      
      await fs.writeFile(newFilePath, modifiedPdfBytes);
      
      const newFileInfo = {
        id: newFileId, name: newFileName, path: newFilePath,
        size: modifiedPdfBytes.length, pageCount: pdfDoc.getPageCount(),
        createdAt: new Date().toISOString(), type: 'pdf',
        parentFileId: fileId, operation: 'add_text',
        operations: [
          ...(fileInfo.operations || []),
          { type: 'add_text', timestamp: new Date().toISOString(), pageNumber, textOptions, operationId }
        ]
      };
      
      await this.storageManager.registerFile(newFileInfo);
      
      this.auditLogger.logOperationSuccess('ADD_TEXT', operationId, {
        fileId, newFileId, pageNumber, textLength: text.length, newSize: modifiedPdfBytes.length
      });
      
      return { success: true, fileId: newFileId, fileName: newFileName, filePath: newFilePath,
        pageCount: pdfDoc.getPageCount(), size: modifiedPdfBytes.length };
    } catch (error) {
      this.auditLogger.logOperationError('ADD_TEXT', operationId, error, { fileId, pageNumber, textOptions });
      throw new Error(`Failed to add text: ${error.message}`);
    }
  }

  /**
   * Extract text from PDF
   */
  async extractText(fileId, options = {}) {
    const operationId = uuidv4();
    this.auditLogger.logOperationStart('EXTRACT_TEXT', operationId, { fileId, options });
    
    try {
      const fileInfo = await this.storageManager.getFileInfo(fileId);
      if (!fileInfo) throw new Error(`File not found: ${fileId}`);
      
      const pdfBuffer = await fs.readFile(fileInfo.path);
      const pdfParse = require('pdf-parse');
      const data = await pdfParse(pdfBuffer);
      
      const text = data.text;
      const pageText = text.split('\n\n');
      const metadata = {
        author: data.info?.Author, title: data.info?.Title,
        subject: data.info?.Subject, keywords: data.info?.Keywords
      };
      
      this.auditLogger.logOperationSuccess('EXTRACT_TEXT', operationId, {
        fileId, characterCount: text.length, pageCount: pageText.length, metadata
      });
      
      return {
        success: true, fileId, text, pageText, metadata,
        characterCount: text.length,
        wordCount: text.split(/\s+/).filter(word => word.length > 0).length,
        pageCount: pageText.length
      };
    } catch (error) {
      this.auditLogger.logOperationError('EXTRACT_TEXT', operationId, error, { fileId, options });
      throw new Error(`Failed to extract text: ${error.message}`);
    }
  }
}

module.exports = { TextOperations };
