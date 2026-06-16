/**
 * File Validator - File Validation and Sanitization
 * 
 * Validates uploaded files for security and compliance.
 */

const fs = require('fs').promises;
const path = require('path');
const { v4: uuidv4 } = require('uuid');

class FileValidator {
  constructor(config, securityManager) {
    this.config = config;
    this.securityManager = securityManager;
    this.status = 'initialized';
    
    // Validation rules
    this.rules = {
      maxFileSize: this.config.get('max_file_size') || 50 * 1024 * 1024,
      allowedExtensions: ['.pdf', '.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp'],
      forbiddenExtensions: ['.exe', '.bat', '.cmd', '.sh', '.js', '.php', '.html', '.htm', '.svg'],
      allowedMimeTypes: [
        'application/pdf',
        'image/jpeg',
        'image/png',
        'image/gif',
        'image/bmp',
        'image/webp'
      ],
      maxFilenameLength: 255,
      minFilenameLength: 1
    };
    
    // File type detection
    this.magicNumbers = {
      'application/pdf': Buffer.from('%PDF', 'ascii'),
      'image/jpeg': Buffer.from('\xFF\xD8\xFF', 'binary'),
      'image/png': Buffer.from('\x89PNG\r\n\x1A\n', 'binary'),
      'image/gif': Buffer.from(['GIF87a', 'GIF89a'].map(s => Buffer.from(s, 'ascii'))),
      'image/bmp': Buffer.from('BM', 'ascii')
    };
  }

  /**
   * Initialize file validator
   */
  async initialize() {
    try {
      this.status = 'ready';
      return true;
    } catch (error) {
      console.error('Failed to initialize file validator:', error);
      this.status = 'error';
      throw error;
    }
  }

  /**
   * Get validator status
   */
  getStatus() {
    return {
      status: this.status,
      rules: this.rules,
      supportedTypes: this.rules.allowedMimeTypes,
      supportedExtensions: this.rules.allowedExtensions
    };
  }

  /**
   * Validate file for upload
   */
  async validateFile(file, options = {}) {
    const { 
      allowAllTypes = false, 
      maxSize = null,
      allowedExtensions = null,
      allowedMimeTypes = null
    } = options;
    
    try {
      if (!file) {
        throw new Error('No file provided for validation');
      }
      
      // Extract file information
      const fileInfo = this._extractFileInfo(file);
      
      // Validate file size
      await this._validateFileSize(fileInfo, maxSize);
      
      // Validate file extension
      await this._validateFileExtension(fileInfo, allowedExtensions);
      
      // Validate MIME type
      await this._validateMimeType(fileInfo, allowAllTypes, allowedMimeTypes);
      
      // Validate file content (magic number)
      await this._validateMagicNumber(fileInfo);
      
      // Scan for viruses
      await this._scanForViruses(fileInfo);
      
      // Sanitize filename
      fileInfo.sanitizedName = this.securityManager.sanitizeFilename(fileInfo.name);
      
      // Generate unique filename
      fileInfo.uniqueName = this._generateUniqueFilename(fileInfo.sanitizedName);
      
      return {
        valid: true,
        file: fileInfo,
        message: 'File validation passed'
      };
    } catch (error) {
      return {
        valid: false,
        file: file,
        error: error.message,
        code: error.code,
        message: `File validation failed: ${error.message}`
      };
    }
  }

  /**
   * Validate file buffer
   */
  async validateBuffer(buffer, filename = 'file', options = {}) {
    try {
      const file = {
        buffer,
        size: buffer.length,
        name: filename,
        mimetype: this._detectMimeType(buffer)
      };
      
      return await this.validateFile(file, options);
    } catch (error) {
      return {
        valid: false,
        error: error.message,
        message: `Buffer validation failed: ${error.message}`
      };
    }
  }

  /**
   * Validate file path
   */
  async validatePath(filePath, options = {}) {
    try {
      const stats = await fs.stat(filePath);
      
      if (!stats.isFile()) {
        throw new Error('Path is not a file');
      }
      
      const buffer = await fs.readFile(filePath);
      return await this.validateBuffer(buffer, path.basename(filePath), options);
    } catch (error) {
      return {
        valid: false,
        path: filePath,
        error: error.message,
        message: `File path validation failed: ${error.message}`
      };
    }
  }

  /**
   * Check if file is a PDF
   */
  async isPDF(file) {
    try {
      const fileInfo = this._extractFileInfo(file);
      
      // Check extension
      const ext = path.extname(fileInfo.name).toLowerCase();
      if (ext !== '.pdf') {
        return false;
      }
      
      // Check MIME type
      if (fileInfo.mimetype !== 'application/pdf') {
        return false;
      }
      
      // Check magic number
      const buffer = file.buffer || (await fs.readFile(file.path || fileInfo.name));
      const header = buffer.slice(0, 4);
      if (!header.equals(Buffer.from('%PDF', 'ascii'))) {
        return false;
      }
      
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * Get file validation report
   */
  async getValidationReport(file) {
    try {
      const fileInfo = this._extractFileInfo(file);
      const report = {
        filename: fileInfo.name,
        originalFilename: file.name || fileInfo.name,
        size: fileInfo.size,
        mimetype: fileInfo.mimetype,
        extension: path.extname(fileInfo.name),
        checks: {},
        valid: true,
        issues: []
      };
      
      // Size check
      const sizeResult = await this._validateFileSize(fileInfo);
      report.checks.size = {
        passed: true,
        maxSize: this.rules.maxFileSize,
        actualSize: fileInfo.size
      };
      
      // Extension check
      const extResult = await this._validateFileExtension(fileInfo);
      report.checks.extension = {
        passed: true,
        allowedExtensions: this.rules.allowedExtensions,
        actualExtension: path.extname(fileInfo.name)
      };
      
      // MIME type check
      const mimeResult = await this._validateMimeType(fileInfo);
      report.checks.mimetype = {
        passed: true,
        allowedMimeTypes: this.rules.allowedMimeTypes,
        actualMimeType: fileInfo.mimetype
      };
      
      // Magic number check
      const magicResult = await this._validateMagicNumber(fileInfo);
      report.checks.magicNumber = {
        passed: true,
        detected: magicResult.detectedType,
        expected: fileInfo.mimetype
      };
      
      // Virus scan
      const scanResult = await this._scanForViruses(fileInfo);
      report.checks.virusScan = {
        passed: scanResult.clean,
        viruses: scanResult.viruses,
        scanTime: scanResult.scanTime
      };
      
      return report;
    } catch (error) {
      return {
        filename: file.name || 'unknown',
        valid: false,
        error: error.message,
        issues: [error.message]
      };
    }
  }

  // ========================================================================
  // PRIVATE HELPER METHODS
  // ========================================================================

  _extractFileInfo(file) {
    try {
      const name = file.name || file.path || 'unknown';
      const basename = path.basename(name);
      const size = file.size || (file.buffer ? file.buffer.length : 0);
      const mimetype = file.mimetype || file.type || this._detectMimeType(file.buffer);
      
      return {
        name: basename,
        originalName: name,
        path: file.path,
        buffer: file.buffer,
        size,
        mimetype
      };
    } catch (error) {
      throw new Error(`Failed to extract file info: ${error.message}`);
    }
  }

  _detectMimeType(buffer) {
    try {
      if (!buffer) return 'application/octet-stream';
      
      const header = buffer.slice(0, 8);
      
      // Check magic numbers
      for (const [mimeType, magicNumbers] of Object.entries(this.magicNumbers)) {
        const magicArray = Array.isArray(magicNumbers) ? magicNumbers : [magicNumbers];
        
        for (const magic of magicArray) {
          if (header.slice(0, magic.length).equals(magic)) {
            return mimeType;
          }
        }
      }
      
      return 'application/octet-stream';
    } catch (error) {
      return 'application/octet-stream';
    }
  }

  async _validateFileSize(fileInfo, maxSize = null) {
    try {
      const effectiveMaxSize = maxSize || this.rules.maxFileSize;
      
      if (fileInfo.size > effectiveMaxSize) {
        throw {
          code: 'FILE_TOO_LARGE',
          message: `File size (${fileInfo.size} bytes) exceeds maximum limit of ${effectiveMaxSize} bytes`
        };
      }
      
      if (fileInfo.size === 0) {
        throw {
          code: 'FILE_EMPTY',
          message: 'File is empty'
        };
      }
      
      return true;
    } catch (error) {
      throw error;
    }
  }

  async _validateFileExtension(fileInfo, allowedExtensions = null) {
    try {
      const effectiveExtensions = allowedExtensions || this.rules.allowedExtensions;
      const ext = path.extname(fileInfo.name).toLowerCase();
      
      if (!effectiveExtensions.includes(ext)) {
        throw {
          code: 'INVALID_EXTENSION',
          message: `File extension '${ext}' is not allowed. Allowed: ${effectiveExtensions.join(', ')}`
        };
      }
      
      // Check forbidden extensions
      if (this.rules.forbiddenExtensions.includes(ext)) {
        throw {
          code: 'FORBIDDEN_EXTENSION',
          message: `File extension '${ext}' is forbidden`
        };
      }
      
      return true;
    } catch (error) {
      throw error;
    }
  }

  async _validateMimeType(fileInfo, allowAllTypes = false, allowedMimeTypes = null) {
    try {
      const effectiveMimeTypes = allowedMimeTypes || this.rules.allowedMimeTypes;
      
      if (allowAllTypes) {
        return true;
      }
      
      if (!fileInfo.mimetype) {
        fileInfo.mimetype = this._detectMimeType(fileInfo.buffer);
      }
      
      if (!effectiveMimeTypes.includes(fileInfo.mimetype)) {
        throw {
          code: 'INVALID_MIME_TYPE',
          message: `File type '${fileInfo.mimetype}' is not allowed. Allowed: ${effectiveMimeTypes.join(', ')}`
        };
      }
      
      return true;
    } catch (error) {
      throw error;
    }
  }

  async _validateMagicNumber(fileInfo) {
    try {
      const buffer = fileInfo.buffer || (await fs.readFile(fileInfo.path || fileInfo.name));
      const detectedType = this._detectMimeType(buffer);
      
      // If MIME type detection from magic number doesn't match the provided type, it might be suspicious
      if (fileInfo.mimetype && detectedType !== fileInfo.mimetype) {
        console.warn(`MIME type mismatch: provided '${fileInfo.mimetype}', detected '${detectedType}'`);
      }
      
      return { detectedType, valid: true };
    } catch (error) {
      throw {
        code: 'MAGIC_NUMBER_VALIDATION_FAILED',
        message: `Failed to validate file magic number: ${error.message}`
      };
    }
  }

  async _scanForViruses(fileInfo) {
    try {
      if (this.securityManager && this.securityManager.virusScanningEnabled) {
        const buffer = fileInfo.buffer || (await fs.readFile(fileInfo.path || fileInfo.name));
        return await this.securityManager.scanFile(null, buffer);
      }
      
      return {
        clean: true,
        viruses: [],
        scanTime: 0,
        message: 'Virus scanning disabled'
      };
    } catch (error) {
      throw {
        code: 'VIRUS_SCAN_FAILED',
        message: `Failed to scan for viruses: ${error.message}`
      };
    }
  }

  _generateUniqueFilename(originalFilename) {
    try {
      const timestamp = Date.now();
      const ext = path.extname(originalFilename);
      const basename = path.basename(originalFilename, ext);
      
      // Sanitize basename
      const sanitized = basename.replace(/[^a-zA-Z0-9._-]/g, '_');
      
      return `${timestamp}_${sanitized}${ext}`;
    } catch (error) {
      return `${Date.now()}_${uuidv4()}`;
    }
  }
}

module.exports = { FileValidator };
