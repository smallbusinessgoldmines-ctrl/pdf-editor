/**
 * Security Manager - PDF System Security and Compliance
 * 
 * Handles file scanning, sandbox execution, permission enforcement, encryption, and audit logging.
 */

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { RateLimiterMemory } = require('rate-limiter-flexible');
const { v4: uuidv4 } = require('uuid');

class SecurityManager {
  constructor(auditLogger, config) {
    this.auditLogger = auditLogger;
    this.config = config || {};
    this.status = 'initialized';
    
    // Security configuration
    this.securityConfig = {
      jwtSecret: this.config.get('jwt_secret') || uuidv4(),
      jwtExpiresIn: this.config.get('jwt_expires_in') || '24h',
      bcryptRounds: 10,
      maxFileSize: 50 * 1024 * 1024, // 50MB
      allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/gif'],
      forbiddenExtensions: ['.exe', '.bat', '.cmd', '.sh', '.js', '.php', '.html'],
      rateLimit: {
        windowMs: 15 * 60 * 1000, // 15 minutes
        maxRequests: 100 // limit each IP to 100 requests per windowMs
      },
      permissions: {
        guest: ['read:public'],
        user: ['read:public', 'read:private', 'write:own', 'delete:own'],
        editor: ['read:public', 'read:private', 'write:own', 'write:shared', 'delete:own'],
        admin: ['*'] // All permissions
      }
    };
    
    // Rate limiter
    this.rateLimiter = new RateLimiterMemory({
      points: this.securityConfig.rateLimit.maxRequests,
      duration: this.securityConfig.rateLimit.windowMs / 1000
    });
    
    // User sessions
    this.sessions = new Map();
    
    // File sanitization rules
    this.sanitizationRules = {
      maxFileNameLength: 255,
      allowedCharacters: /^[a-zA-Z0-9._-]+$/,
      maxUploadSize: this.securityConfig.maxFileSize
    };
    
    // Virus scanning would integrate with an external service
    this.virusScanningEnabled = true;
    this.virusScanner = null; // Would be initialized with actual scanner
  }

  /**
   * Initialize security manager
   */
  async initialize() {
    try {
      // Initialize virus scanner (placeholder)
      this.virusScanner = {
        scan: async (filePath) => {
          // Placeholder - would integrate with ClamAV, Windows Defender, or cloud service
          console.log(`[VIRUS SCAN] Scanning file: ${filePath}`);
          return { clean: true, viruses: [], scanTime: 100 };
        }
      };
      
      this.status = 'ready';
      this.auditLogger.logSystemEvent('SECURITY_INITIALIZED', {
        jwtSecretLength: this.securityConfig.jwtSecret.length,
        rateLimit: this.securityConfig.rateLimit,
        permissions: Object.keys(this.securityConfig.permissions)
      });
      
      return true;
    } catch (error) {
      this.auditLogger.logError('SECURITY_INITIALIZATION_FAILED', error);
      throw error;
    }
  }

  /**
   * Get security manager status
   */
  getStatus() {
    return {
      status: this.status,
      config: {
        rateLimit: this.securityConfig.rateLimit,
        permissions: Object.keys(this.securityConfig.permissions),
        virusScanning: this.virusScanningEnabled
      },
      activeSessions: this.sessions.size
    };
  }

  /**
   * Authenticate user
   */
  async authenticate(username, password) {
    try {
      // In a real implementation, this would check against a user database
      // For now, we'll use a placeholder authentication
      
      const user = await this._getUserByUsername(username);
      
      if (!user) {
        await this._logFailedLogin(username);
        throw new Error('Invalid username or password');
      }
      
      const isValidPassword = await bcrypt.compare(password, user.passwordHash);
      
      if (!isValidPassword) {
        await this._logFailedLogin(username);
        throw new Error('Invalid username or password');
      }
      
      // Create JWT token
      const token = jwt.sign(
        {
          userId: user.id,
          username: user.username,
          role: user.role,
          permissions: this.securityConfig.permissions[user.role] || []
        },
        this.securityConfig.jwtSecret,
        { expiresIn: this.securityConfig.jwtExpiresIn }
      );
      
      // Create session
      const sessionId = uuidv4();
      const session = {
        id: sessionId,
        userId: user.id,
        username: user.username,
        role: user.role,
        token,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      };
      
      this.sessions.set(sessionId, session);
      this.sessions.set(token, session); // Also index by token
      
      this.auditLogger.logSecurityEvent('USER_AUTHENTICATED', {
        username,
        userId: user.id,
        role: user.role,
        sessionId
      });
      
      return {
        success: true,
        token,
        sessionId,
        user: {
          id: user.id,
          username: user.username,
          role: user.role,
          permissions: this.securityConfig.permissions[user.role]
        }
      };
    } catch (error) {
      this.auditLogger.logSecurityEvent('AUTHENTICATION_FAILED', {
        username,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Validate JWT token
   */
  async validateToken(token) {
    try {
      if (!token) {
        throw new Error('No token provided');
      }
      
      const decoded = jwt.verify(token, this.securityConfig.jwtSecret);
      
      // Check if session exists
      const session = this.sessions.get(token);
      
      if (!session) {
        throw new Error('Invalid session');
      }
      
      // Check if token is expired
      if (new Date(decoded.exp * 1000) < new Date()) {
        throw new Error('Token expired');
      }
      
      return {
        success: true,
        userId: decoded.userId,
        username: decoded.username,
        role: decoded.role,
        permissions: decoded.permissions || []
      };
    } catch (error) {
      this.auditLogger.logSecurityEvent('TOKEN_VALIDATION_FAILED', {
        error: error.message
      });
      throw new Error(`Invalid token: ${error.message}`);
    }
  }

  /**
   * Check user permissions
   */
  async checkPermissions(token, requiredPermission) {
    try {
      const user = await this.validateToken(token);
      
      // Check if user has the required permission
      if (user.permissions.includes('*') || user.permissions.includes(requiredPermission)) {
        return true;
      }
      
      this.auditLogger.logSecurityEvent('PERMISSION_DENIED', {
        userId: user.userId,
        username: user.username,
        role: user.role,
        requiredPermission
      });
      
      return false;
    } catch (error) {
      this.auditLogger.logSecurityEvent('PERMISSION_CHECK_FAILED', {
        error: error.message,
        requiredPermission
      });
      return false;
    }
  }

  /**
   * Rate limit check
   */
  async checkRateLimit(ipAddress) {
    try {
      if (!ipAddress) {
        return true; // No rate limiting for unknown IPs
      }
      
      const res = await this.rateLimiter.consume(ipAddress);
      
      return {
        allowed: true,
        remainingPoints: res.remainingPoints,
        msBeforeNext: res.msBeforeNext
      };
    } catch (error) {
      this.auditLogger.logSecurityEvent('RATE_LIMIT_EXCEEDED', {
        ipAddress,
        error: error.message
      });
      
      return {
        allowed: false,
        error: 'Rate limit exceeded',
        retryAfter: this.securityConfig.rateLimit.windowMs
      };
    }
  }

  /**
   * Scan file for viruses and malware
   */
  async scanFile(filePath, fileBuffer) {
    try {
      if (!this.virusScanningEnabled) {
        return {
          clean: true,
          viruses: [],
          scanTime: 0,
          message: 'Virus scanning disabled'
        };
      }
      
      // Scan using the configured virus scanner
      const result = await this.virusScanner.scan(filePath || fileBuffer);
      
      if (!result.clean) {
        this.auditLogger.logSecurityEvent('VIRUS_DETECTED', {
          filePath,
          viruses: result.viruses,
          scanTime: result.scanTime
        });
      } else {
        this.auditLogger.logSecurityEvent('FILE_CLEAN', {
          filePath,
          scanTime: result.scanTime
        });
      }
      
      return result;
    } catch (error) {
      this.auditLogger.logError('VIRUS_SCAN_FAILED', error, { filePath });
      throw error;
    }
  }

  /**
   * Sanitize filename
   */
  sanitizeFilename(filename) {
    try {
      if (!filename) {
        return 'unnamed_' + Date.now();
      }
      
      // Remove forbidden extensions
      const baseName = path.basename(filename);
      const ext = path.extname(filename).toLowerCase();
      
      if (this.securityConfig.forbiddenExtensions.includes(ext)) {
        filename = baseName.replace(new RegExp(ext + '$', 'i'), '') + '.txt';
      }
      
      // Remove path information
      filename = path.basename(filename);
      
      // Limit length
      if (filename.length > this.sanitizationRules.maxFileNameLength) {
        const ext = path.extname(filename);
        filename = filename.substring(0, this.sanitizationRules.maxFileNameLength - ext.length) + ext;
      }
      
      // Replace invalid characters
      filename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      
      // Ensure filename is not empty
      if (!filename || filename === '.' || filename === '..') {
        filename = 'unnamed_' + Date.now();
      }
      
      return filename;
    } catch (error) {
      this.auditLogger.logError('FILENAME_SANITIZATION_FAILED', error, { filename });
      return 'sanitized_' + Date.now();
    }
  }

  /**
   * Validate file type and size
   */
  async validateFile(file) {
    try {
      const { buffer, size, mimetype, name } = file;
      
      // Check file size
      if (size > this.securityConfig.maxFileSize) {
        throw new Error(`File size exceeds maximum limit of ${this.securityConfig.maxFileSize / (1024 * 1024)}MB`);
      }
      
      // Check MIME type
      if (!this.securityConfig.allowedMimeTypes.includes(mimetype)) {
        throw new Error(`File type ${mimetype} is not allowed`);
      }
      
      // Check file extension
      const ext = path.extname(name).toLowerCase();
      if (this.securityConfig.forbiddenExtensions.includes(ext)) {
        throw new Error(`File extension ${ext} is not allowed`);
      }
      
      // Sanitize filename
      const sanitizedName = this.sanitizeFilename(name);
      
      // Scan for viruses
      if (this.virusScanningEnabled) {
        const scanResult = await this.scanFile(null, buffer);
        if (!scanResult.clean) {
          throw new Error(`Virus detected: ${scanResult.viruses.join(', ')}`);
        }
      }
      
      return {
        valid: true,
        file: {
          buffer,
          size,
          mimetype,
          originalName: name,
          name: sanitizedName,
          extension: path.extname(sanitizedName)
        }
      };
    } catch (error) {
      this.auditLogger.logSecurityEvent('FILE_VALIDATION_FAILED', {
        error: error.message,
        fileName: file?.name,
        fileSize: file?.size
      });
      throw error;
    }
  }

  /**
   * Encrypt data
   */
  async encryptData(data, key) {
    try {
      // In a real implementation, use proper encryption
      const crypto = require('crypto');
      const algorithm = 'aes-256-cbc';
      const iv = crypto.randomBytes(16);
      
      const cipher = crypto.createCipher(algorithm, key);
      let encrypted = cipher.update(data, 'utf8', 'hex');
      encrypted += cipher.final('hex');
      
      return {
        encrypted,
        iv: iv.toString('hex'),
        algorithm
      };
    } catch (error) {
      this.auditLogger.logError('ENCRYPTION_FAILED', error);
      throw error;
    }
  }

  /**
   * Decrypt data
   */
  async decryptData(encryptedData, key, iv) {
    try {
      const crypto = require('crypto');
      const algorithm = 'aes-256-cbc';
      
      const decipher = crypto.createDecipher(algorithm, key);
      decipher.setIV(Buffer.from(iv, 'hex'));
      let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      
      return decrypted;
    } catch (error) {
      this.auditLogger.logError('DECRYPTION_FAILED', error);
      throw error;
    }
  }

  /**
   * Create password hash
   */
  async hashPassword(password) {
    try {
      return await bcrypt.hash(password, this.securityConfig.bcryptRounds);
    } catch (error) {
      this.auditLogger.logError('PASSWORD_HASHING_FAILED', error);
      throw error;
    }
  }

  /**
   * Generate secure random string
   */
  generateSecureString(length = 32) {
    try {
      const crypto = require('crypto');
      return crypto.randomBytes(length).toString('hex').substring(0, length);
    } catch (error) {
      this.auditLogger.logError('SECURE_STRING_GENERATION_FAILED', error);
      return uuidv4().replace(/-/g, '').substring(0, length);
    }
  }

  /**
   * Invalidate session
   */
  async invalidateSession(tokenOrSessionId) {
    try {
      const session = this.sessions.get(tokenOrSessionId);
      
      if (session) {
        this.sessions.delete(tokenOrSessionId);
        if (session.token) {
          this.sessions.delete(session.token);
        }
        
        this.auditLogger.logSecurityEvent('SESSION_INVALIDATED', {
          userId: session.userId,
          username: session.username,
          sessionId: session.id
        });
      }
      
      return true;
    } catch (error) {
      this.auditLogger.logError('SESSION_INVALIDATION_FAILED', error);
      throw error;
    }
  }

  // ========================================================================
  // PRIVATE HELPER METHODS
  // ========================================================================

  async _getUserByUsername(username) {
    // In a real implementation, this would query a database
    // For now, we'll use a placeholder user system
    
    const placeholderUsers = {
      admin: {
        id: 'admin_001',
        username: 'admin',
        passwordHash: await bcrypt.hash('admin123', 10), // Default password for demo
        role: 'admin',
        createdAt: new Date().toISOString()
      },
      editor: {
        id: 'editor_001',
        username: 'editor',
        passwordHash: await bcrypt.hash('editor123', 10),
        role: 'editor',
        createdAt: new Date().toISOString()
      },
      user: {
        id: 'user_001',
        username: 'user',
        passwordHash: await bcrypt.hash('user123', 10),
        role: 'user',
        createdAt: new Date().toISOString()
      }
    };
    
    return placeholderUsers[username] || null;
  }

  async _logFailedLogin(username) {
    this.auditLogger.logSecurityEvent('LOGIN_ATTEMPT_FAILED', {
      username,
      timestamp: new Date().toISOString(),
      ipAddress: 'unknown'
    });
  }
}

// Add path for Node.js
const path = require('path');

module.exports = { SecurityManager };
