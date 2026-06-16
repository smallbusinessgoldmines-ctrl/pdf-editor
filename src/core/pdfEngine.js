/**
 * PDF Engine - Core PDF Manipulation System
 * 
 * Handles core PDF operations including creation, upload, and basic manipulation.
 */

const { v4: uuidv4 } = require('uuid');
const fs = require('fs').promises;
const path = require('path');
const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');
const pdfParse = require('pdf-parse');
const PDFKit = require('pdfkit');

class PDFEngine {
  constructor(storageManager, auditLogger) {
    this.storageManager = storageManager;
    this.auditLogger = auditLogger;
    this.status = 'initialized';
    
    this.capabilities = {
      maxPages: 1000,
      maxFileSize: 50 * 1024 * 1024,
      supportedFormats: ['pdf', 'jpg', 'jpeg', 'png', 'docx', 'txt', 'html'],
      supportedImageFormats: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp']
    };
  }

  getStatus() {
    return { status: this.status, capabilities: this.capabilities };
  }

  /**
   * Create a new blank PDF
   */
  async createNewPDF(options = {}) {
    const operationId = uuidv4();
    this.auditLogger.logOperationStart('CREATE_PDF', operationId, { options });
    
    try {
      const { pageCount = 1, pageSize = 'A4', orientation = 'portrait', margin = 50, backgroundColor = '#FFFFFF' } = options;
      
      const pdfBytes = await this._createBlankPDF(pageCount, pageSize, orientation, margin, backgroundColor);
      const fileId = uuidv4();
      const fileName = `new_document_${fileId}.pdf`;
      const filePath = path.join(this.storageManager.tempDir, fileName);
      
      await fs.writeFile(filePath, pdfBytes);
      
      const fileInfo = {
        id: fileId,
        name: fileName,
        path: filePath,
        size: pdfBytes.length,
        pageCount,
        createdAt: new Date().toISOString(),
        type: 'pdf',
        operations: []
      };
      
      await this.storageManager.registerFile(fileInfo);
      
      this.auditLogger.logOperationSuccess('CREATE_PDF', operationId, {
        fileId, fileName, pageCount, size: pdfBytes.length
      });
      
      return { success: true, fileId, fileName, filePath, pageCount, size: pdfBytes.length };
    } catch (error) {
      this.auditLogger.logOperationError('CREATE_PDF', operationId, error, { options });
      throw new Error(`Failed to create PDF: ${error.message}`);
    }
  }

  /**
   * Upload PDF file
   */
  async uploadPDF(file, options = {}) {
    const operationId = uuidv4();
    this.auditLogger.logOperationStart('UPLOAD_PDF', operationId, { fileName: file.name, fileSize: file.size });
    
    try {
      if (!file || !file.buffer) throw new Error('No file buffer provided');
      if (file.size > this.capabilities.maxFileSize) {
        throw new Error(`File size exceeds maximum limit of ${this.capabilities.maxFileSize / (1024 * 1024)}MB`);
      }
      
      const fileExtension = path.extname(file.name).toLowerCase().replace('.', '');
      if (fileExtension !== 'pdf') throw new Error('Only PDF files are supported');
      
      const fileId = uuidv4();
      const timeStamp = Date.now();
      const fileName = `${timeStamp}_${fileId}.pdf`;
      const filePath = path.join(this.storageManager.uploadDir, fileName);
      
      await fs.writeFile(filePath, file.buffer);
      const fileInfo = await this._extractPDFInfo(filePath);
      
      fileInfo.id = fileId;
      fileInfo.name = fileName;
      fileInfo.path = filePath;
      fileInfo.originalName = file.name;
      fileInfo.size = file.size;
      fileInfo.createdAt = new Date().toISOString();
      fileInfo.uploadedAt = new Date().toISOString();
      fileInfo.type = 'pdf';
      fileInfo.operations = [];
      
      await this.storageManager.registerFile(fileInfo);
      
      this.auditLogger.logOperationSuccess('UPLOAD_PDF', operationId, {
        fileId, fileName, originalName: file.name, pageCount: fileInfo.pageCount, size: fileInfo.size
      });
      
      return { success: true, fileId, fileName, filePath, ...fileInfo };
    } catch (error) {
      this.auditLogger.logOperationError('UPLOAD_PDF', operationId, error, { fileName: file?.name, fileSize: file?.size });
      throw new Error(`Failed to upload PDF: ${error.message}`);
    }
  }

  /**
   * Get PDF information
   */
  async getPDFInfo(fileId) {
    const fileInfo = await this.storageManager.getFileInfo(fileId);
    if (!fileInfo) throw new Error(`File not found: ${fileId}`);
    return fileInfo;
  }

  // ========================================================================
  // PRIVATE HELPER METHODS
  // ========================================================================

  async _createBlankPDF(pageCount, pageSize, orientation, margin, backgroundColor) {
    return new Promise((resolve, reject) => {
      const doc = new PDFKit({ size: pageSize, layout: orientation, margins: { top: margin, right: margin, bottom: margin, left: margin } });
      const buffers = [];
      
      doc.on('data', buffers.push.bind(buffers));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);
      
      for (let i = 0; i < pageCount; i++) {
        if (i > 0) doc.addPage({ size: pageSize, layout: orientation });
        if (backgroundColor !== '#FFFFFF') {
          const { r, g, b } = this._hexToRgb(backgroundColor) || { r: 1, g: 1, b: 1 };
          doc.save().fillColor(r, g, b).rect(0, 0, doc.page.width, doc.page.height).fill().restore();
        }
      }
      doc.end();
    });
  }

  async _extractPDFInfo(filePath) {
    try {
      const buffer = await fs.readFile(filePath);
      const data = await pdfParse(buffer);
      return {
        pageCount: data.numpages,
        author: data.info?.Author || null,
        title: data.info?.Title || null,
        subject: data.info?.Subject || null,
        keywords: data.info?.Keywords || null,
        creator: data.info?.Creator || null,
        producer: data.info?.Producer || null
      };
    } catch (error) {
      return { pageCount: 0, author: null, title: null, subject: null, keywords: null, creator: null, producer: null };
    }
  }

  _hexToRgb(hex) {
    if (!hex || typeof hex !== 'string') return { r: 0, g: 0, b: 0 };
    hex = hex.replace(/^#/, '');
    let r, g, b;
    if (hex.length === 3) {
      r = parseInt(hex[0] + hex[0], 16) / 255;
      g = parseInt(hex[1] + hex[1], 16) / 255;
      b = parseInt(hex[2] + hex[2], 16) / 255;
    } else if (hex.length === 6) {
      r = parseInt(hex.substring(0, 2), 16) / 255;
      g = parseInt(hex.substring(2, 4), 16) / 255;
      b = parseInt(hex.substring(4, 6), 16) / 255;
    } else {
      return { r: 0, g: 0, b: 0 };
    }
    return { r, g, b };
  }
}

module.exports = { PDFEngine };
