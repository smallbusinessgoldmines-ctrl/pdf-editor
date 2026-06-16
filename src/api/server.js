/**
 * API Server - RESTful API for PDF Editor System
 * 
 * Provides endpoints for all PDF operations, authentication, and administration.
 */

const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const helmet = require('helmet');
const fileUpload = require('express-fileupload');
const path = require('path');
const fs = require('fs').promises;

class APIServer {
  constructor(pdfEngine, storageManager, securityManager, ocrManager, adminManager, fileValidator, auditLogger, config) {
    this.pdfEngine = pdfEngine;
    this.storageManager = storageManager;
    this.securityManager = securityManager;
    this.ocrManager = ocrManager;
    this.adminManager = adminManager;
    this.fileValidator = fileValidator;
    this.auditLogger = auditLogger;
    this.config = config;
    
    this.app = express();
    this.server = null;
    this.port = this.config.get('port') || 3000;
    this.apiPrefix = this.config.get('api_prefix') || '/api/v1';
    this.status = 'initialized';
    
    // Middleware configuration
    this._configureMiddleware();
    
    // Route configuration
    this._configureRoutes();
    
    // Error handling
    this._configureErrorHandling();
  }

  /**
   * Get server status
   */
  getStatus() {
    return {
      status: this.status,
      port: this.port,
      apiPrefix: this.apiPrefix,
      uptime: this.server ? process.uptime() : 0
    };
  }

  /**
   * Start the API server
   */
  async start() {
    try {
      this.status = 'starting';
      
      // Initialize all components
      await this.pdfEngine.storageManager.initialize();
      await this.securityManager.initialize();
      await this.auditLogger.initialize();
      await this.adminManager.initialize();
      
      // Create server
      this.server = this.app.listen(this.port, () => {
        this.status = 'running';
        console.log(`API Server started on port ${this.port}`);
        console.log(`API Documentation: http://localhost:${this.port}${this.apiPrefix}/docs`);
        
        this.auditLogger.logSystemEvent('API_SERVER_STARTED', {
          port: this.port,
          apiPrefix: this.apiPrefix,
          timestamp: new Date().toISOString()
        });
      });
      
      // Setup graceful shutdown
      this.server.on('close', () => {
        this.status = 'stopped';
        this.auditLogger.logSystemEvent('API_SERVER_STOPPED', {
          timestamp: new Date().toISOString()
        });
      });
      
      this.server.on('error', (error) => {
        this.status = 'error';
        this.auditLogger.logError('API_SERVER_ERROR', error);
      });
      
      return true;
    } catch (error) {
      this.status = 'error';
      this.auditLogger.logError('API_SERVER_START_FAILED', error);
      throw error;
    }
  }

  /**
   * Stop the API server
   */
  async stop() {
    try {
      if (this.server) {
        this.server.close();
        this.server = null;
      }
      
      this.status = 'stopped';
      return true;
    } catch (error) {
      this.auditLogger.logError('API_SERVER_STOP_FAILED', error);
      throw error;
    }
  }

  /**
   * Configure middleware
   */
  _configureMiddleware() {
    try {
      // Security middleware
      this.app.use(helmet());
      
      // CORS configuration
      const corsOptions = {
        origin: this.config.get('cors_origins') || '*',
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept'],
        credentials: true,
        optionsSuccessStatus: 200
      };
      
      this.app.use(cors(corsOptions));
      
      // Body parsing
      this.app.use(bodyParser.json({ limit: '10mb' }));
      this.app.use(bodyParser.urlencoded({ extended: true, limit: '10mb' }));
      
      // File upload
      this.app.use(fileUpload({
        limits: { fileSize: this.config.get('max_file_size') || 50 * 1024 * 1024 },
        abortOnLimit: true,
        responseOnLimit: 'File size limit exceeded'
      }));
      
      // Request logging
      this.app.use(this._requestLogger.bind(this));
      
      // Rate limiting
      this.app.use(this._rateLimiter.bind(this));
      
      // Authentication middleware
      this.app.use(this._authenticateRequest.bind(this));
      
      // Static files
      this.app.use('/uploads', express.static(path.join(process.cwd(), 'storage', 'uploads')));
      
    } catch (error) {
      console.error('Failed to configure middleware:', error);
      throw error;
    }
  }

  /**
   * Configure routes
   */
  _configureRoutes() {
    try {
      // Health check endpoint
      this.app.get('/health', this._handleHealthCheck.bind(this));
      
      // API info endpoint
      this.app.get(`${this.apiPrefix}/`, this._handleAPIInfo.bind(this));
      this.app.get(`${this.apiPrefix}/info`, this._handleAPIInfo.bind(this));
      
      // Authentication routes
      this.app.post(`${this.apiPrefix}/auth/login`, this._handleLogin.bind(this));
      this.app.post(`${this.apiPrefix}/auth/logout`, this._handleLogout.bind(this));
      this.app.get(`${this.apiPrefix}/auth/validate`, this._handleValidateToken.bind(this));
      
      // PDF creation and upload routes
      this.app.post(`${this.apiPrefix}/pdf/create`, this._handleCreatePDF.bind(this));
      this.app.post(`${this.apiPrefix}/pdf/upload`, this._handleUploadPDF.bind(this));
      this.app.post(`${this.apiPrefix}/pdf/import`, this._handleImportPDF.bind(this));
      
      // PDF text operations routes
      this.app.put(`${this.apiPrefix}/pdf/:id/edit-text`, this._handleEditText.bind(this));
      this.app.post(`${this.apiPrefix}/pdf/:id/add-text`, this._handleAddText.bind(this));
      this.app.get(`${this.apiPrefix}/pdf/:id/extract-text`, this._handleExtractText.bind(this));
      
      // PDF information routes
      this.app.get(`${this.apiPrefix}/pdf/:id/info`, this._handleGetPDFInfo.bind(this));
      this.app.get(`${this.apiPrefix}/pdf/:id/content`, this._handleGetPDFContent.bind(this));
      
      // System routes
      this.app.get(`${this.apiPrefix}/system/health`, this._handleHealthCheck.bind(this));
      this.app.get(`${this.apiPrefix}/system/config`, this._handleGetSystemConfig.bind(this));
      this.app.get(`${this.apiPrefix}/system/stats`, this._handleGetSystemStats.bind(this));
      
      // Admin routes
      this.app.post(`${this.apiPrefix}/admin/enable-pdf-editor`, this._handleAdminEnablePDFEditor.bind(this));
      this.app.post(`${this.apiPrefix}/admin/set-file-limits`, this._handleAdminSetFileLimits.bind(this));
      this.app.get(`${this.apiPrefix}/admin/logs`, this._handleAdminGetLogs.bind(this));
      this.app.get(`${this.apiPrefix}/admin/stats`, this._handleAdminGetStats.bind(this));
      
      // OCR routes
      this.app.post(`${this.apiPrefix}/pdf/:id/enable-ocr`, this._handleEnableOCR.bind(this));
      this.app.get(`${this.apiPrefix}/pdf/:id/ocr-text`, this._handleOCRExtractText.bind(this));
      
      // Test route
      this.app.get('/test', (req, res) => {
        res.json({ message: 'PDF Editor API is running!', timestamp: new Date().toISOString() });
      });
      
      // Fallback for 404
      this.app.use('*', this._handleNotFound.bind(this));
      
    } catch (error) {
      console.error('Failed to configure routes:', error);
      throw error;
    }
  }

  /**
   * Configure error handling
   */
  _configureErrorHandling() {
    try {
      // Global error handler
      this.app.use((error, req, res, next) => {
        this.auditLogger.logError('API_ERROR', error, {
          path: req.path,
          method: req.method,
          ip: req.ip
        });
        
        const statusCode = error.statusCode || 500;
        const message = error.message || 'Internal Server Error';
        
        res.status(statusCode).json({
          success: false,
          error: {
            code: statusCode,
            message,
            details: process.env.NODE_ENV === 'development' ? error.stack : null
          }
        });
      });
      
    } catch (error) {
      console.error('Failed to configure error handling:', error);
      throw error;
    }
  }

  // ========================================================================
  // REQUEST HANDLERS
  // ========================================================================

  /**
   * Request logger middleware
   */
  async _requestLogger(req, res, next) {
    try {
      const startTime = Date.now();
      const logData = {
        method: req.method,
        path: req.path,
        ip: req.ip,
        userAgent: req.headers['user-agent'],
        userId: req.user?.userId || null,
        username: req.user?.username || null
      };
      
      // Log request start
      this.auditLogger.logSystemEvent('REQUEST_STARTED', {
        ...logData,
        timestamp: new Date().toISOString()
      });
      
      // Add finish listener for response logging
      res.on('finish', () => {
        const duration = Date.now() - startTime;
        this.auditLogger.logSystemEvent('REQUEST_COMPLETED', {
          ...logData,
          statusCode: res.statusCode,
          duration,
          timestamp: new Date().toISOString()
        });
      });
      
      next();
    } catch (error) {
      next();
    }
  }

  /**
   * Rate limiter middleware
   */
  async _rateLimiter(req, res, next) {
    try {
      if (req.path.startsWith(this.apiPrefix)) {
        const ip = req.ip || req.connection.remoteAddress;
        const rateLimitResult = await this.securityManager.checkRateLimit(ip);
        
        if (!rateLimitResult.allowed) {
          return res.status(429).json({
            success: false,
            error: {
              code: 429,
              message: rateLimitResult.error || 'Too many requests',
              retryAfter: rateLimitResult.retryAfter || 900
            }
          });
        }
        
        // Add rate limit headers
        res.set({
          'X-RateLimit-Limit': this.securityManager.securityConfig.rateLimit.maxRequests,
          'X-RateLimit-Remaining': rateLimitResult.remainingPoints || 0,
          'X-RateLimit-Reset': Math.ceil((rateLimitResult.msBeforeNext || 0) / 1000)
        });
      }
      
      next();
    } catch (error) {
      next();
    }
  }

  /**
   * Authentication middleware
   */
  async _authenticateRequest(req, res, next) {
    try {
      // Skip authentication for public routes
      const publicRoutes = [
        `${this.apiPrefix}/`,
        `${this.apiPrefix}/info`,
        `${this.apiPrefix}/health`,
        `${this.apiPrefix}/auth/login`,
        `${this.apiPrefix}/auth/logout`,
        `${this.apiPrefix}/auth/validate`,
        '/health',
        '/test'
      ];
      
      if (publicRoutes.some(route => req.path.startsWith(route) || req.path === route)) {
        return next();
      }
      
      // Extract token from header
      const authHeader = req.headers.authorization || req.headers.Authorization;
      
      if (!authHeader) {
        return res.status(401).json({
          success: false,
          error: {
            code: 401,
            message: 'Authentication required'
          }
        });
      }
      
      const token = authHeader.startsWith('Bearer ') 
        ? authHeader.substring(7) 
        : authHeader;
      
      if (!token) {
        return res.status(401).json({
          success: false,
          error: {
            code: 401,
            message: 'Invalid authorization header format. Use: Bearer <token>'
          }
        });
      }
      
      // Validate token
      const user = await this.securityManager.validateToken(token);
      
      if (!user.success) {
        return res.status(401).json({
          success: false,
          error: {
            code: 401,
            message: user.error || 'Invalid token'
          }
        });
      }
      
      // Attach user to request
      req.user = user;
      req.token = token;
      
      next();
    } catch (error) {
      res.status(401).json({
        success: false,
        error: {
          code: 401,
          message: 'Authentication failed'
        }
      });
    }
  }

  /**
   * Handle health check
   */
  async _handleHealthCheck(req, res) {
    try {
      const healthStatus = {
        system: 'PDF Editor System',
        version: '1.0.0',
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        components: {
          pdfEngine: this.pdfEngine.getStatus(),
          storageManager: this.storageManager.getStatus(),
          securityManager: this.securityManager.getStatus(),
          auditLogger: this.auditLogger.getStatus(),
          adminManager: this.adminManager.getStatus()
        },
        environment: this.config.get('environment'),
        port: this.port
      };
      
      res.json({ success: true, health: healthStatus });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle API info
   */
  async _handleAPIInfo(req, res) {
    try {
      const apiInfo = {
        name: 'PDF Editor API',
        version: '1.0.0',
        description: 'Production-Ready PDF Editor System API',
        baseUrl: `${req.protocol}://${req.get('host')}${this.apiPrefix}`,
        endpoints: {
          authentication: {
            login: `POST ${this.apiPrefix}/auth/login`,
            logout: `POST ${this.apiPrefix}/auth/logout`,
            validate: `GET ${this.apiPrefix}/auth/validate`
          },
          pdf: {
            create: `POST ${this.apiPrefix}/pdf/create`,
            upload: `POST ${this.apiPrefix}/pdf/upload`,
            import: `POST ${this.apiPrefix}/pdf/import`,
            editText: `PUT ${this.apiPrefix}/pdf/:id/edit-text`,
            addText: `POST ${this.apiPrefix}/pdf/:id/add-text`,
            extractText: `GET ${this.apiPrefix}/pdf/:id/extract-text`,
            getInfo: `GET ${this.apiPrefix}/pdf/:id/info`,
            getContent: `GET ${this.apiPrefix}/pdf/:id/content`,
            enableOCR: `POST ${this.apiPrefix}/pdf/:id/enable-ocr`,
            ocrText: `GET ${this.apiPrefix}/pdf/:id/ocr-text`
          },
          admin: {
            enablePDFEditor: `POST ${this.apiPrefix}/admin/enable-pdf-editor`,
            setFileLimits: `POST ${this.apiPrefix}/admin/set-file-limits`,
            getLogs: `GET ${this.apiPrefix}/admin/logs`,
            getStats: `GET ${this.apiPrefix}/admin/stats`
          },
          system: {
            health: `GET ${this.apiPrefix}/system/health`,
            config: `GET ${this.apiPrefix}/system/config`,
            stats: `GET ${this.apiPrefix}/system/stats`
          }
        },
        capabilities: this.pdfEngine.capabilities,
        configuration: this.config.getPublicConfig()
      };
      
      res.json({ success: true, api: apiInfo });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle login
   */
  async _handleLogin(req, res) {
    try {
      const { username, password } = req.body;
      
      if (!username || !password) {
        return res.status(400).json({
          success: false,
          error: {
            code: 400,
            message: 'Username and password are required'
          }
        });
      }
      
      const result = await this.securityManager.authenticate(username, password);
      
      if (!result.success) {
        return res.status(401).json({
          success: false,
          error: {
            code: 401,
            message: result.error || 'Authentication failed'
          }
        });
      }
      
      res.json({ success: true, ...result });
    } catch (error) {
      this.auditLogger.logOperationError('LOGIN', null, error, { username });
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle logout
   */
  async _handleLogout(req, res) {
    try {
      const token = req.headers.authorization?.replace('Bearer ', '') || req.body.token;
      
      if (token) {
        await this.securityManager.invalidateSession(token);
      }
      
      res.json({ success: true, message: 'Logged out successfully' });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle validate token
   */
  async _handleValidateToken(req, res) {
    try {
      const token = req.headers.authorization?.replace('Bearer ', '') || req.query.token;
      
      if (!token) {
        return res.status(400).json({
          success: false,
          error: {
            code: 400,
            message: 'Token is required'
          }
        });
      }
      
      const result = await this.securityManager.validateToken(token);
      
      if (!result.success) {
        return res.status(401).json({
          success: false,
          error: {
            code: 401,
            message: result.error || 'Invalid token'
          }
        });
      }
      
      res.json({ success: true, ...result });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle create PDF
   */
  async _handleCreatePDF(req, res) {
    try {
      const options = req.body || {};
      const result = await this.pdfEngine.createNewPDF(options);
      
      if (!result.success) {
        return res.status(400).json({ success: false, error: result.error || 'Failed to create PDF' });
      }
      
      res.status(201).json({ success: true, result });
    } catch (error) {
      this.auditLogger.logOperationError('CREATE_PDF', null, error, { options: req.body });
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle upload PDF
   */
  async _handleUploadPDF(req, res) {
    try {
      if (!req.files || !req.files.file) {
        return res.status(400).json({
          success: false,
          error: {
            code: 400,
            message: 'No file uploaded'
          }
        });
      }
      
      const file = req.files.file;
      
      // Validate file
      const validation = await this.fileValidator.validateFile(file);
      
      if (!validation.valid) {
        return res.status(400).json({
          success: false,
          error: {
            code: 400,
            message: validation.message || 'File validation failed',
            details: validation.error
          }
        });
      }
      
      // Upload PDF
      const result = await this.pdfEngine.uploadPDF(validation.file);
      
      if (!result.success) {
        return res.status(400).json({ success: false, error: result.error || 'Failed to upload PDF' });
      }
      
      res.status(201).json({ success: true, result });
    } catch (error) {
      this.auditLogger.logOperationError('UPLOAD_PDF', null, error, { 
        files: req.files ? Object.keys(req.files) : [] 
      });
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle import PDF from URL
   */
  async _handleImportPDF(req, res) {
    try {
      const { url, options } = req.body;
      
      if (!url) {
        return res.status(400).json({
          success: false,
          error: {
            code: 400,
            message: 'URL is required'
          }
        });
      }
      
      const result = await this.pdfEngine.importFromURL(url, options || {});
      
      if (!result.success) {
        return res.status(400).json({ success: false, error: result.error || 'Failed to import PDF' });
      }
      
      res.status(201).json({ success: true, result });
    } catch (error) {
      this.auditLogger.logOperationError('IMPORT_FROM_URL', null, error, { url: req.body.url });
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle edit text
   */
  async _handleEditText(req, res) {
    try {
      const { id } = req.params;
      const { pageNumber, textOptions } = req.body;
      
      if (!pageNumber || !textOptions) {
        return res.status(400).json({
          success: false,
          error: {
            code: 400,
            message: 'pageNumber and textOptions are required'
          }
        });
      }
      
      // Initialize TextOperations if not available
      const { TextOperations } = require('../core/textOperations');
      const textOps = new TextOperations(this.storageManager, this.auditLogger, this.pdfEngine);
      
      const result = await textOps.editText(id, parseInt(pageNumber), textOptions);
      
      if (!result.success) {
        return res.status(400).json({ success: false, error: result.error || 'Failed to edit text' });
      }
      
      res.json({ success: true, result });
    } catch (error) {
      this.auditLogger.logOperationError('EDIT_TEXT', null, error, { 
        fileId: req.params.id, 
        pageNumber: req.body.pageNumber 
      });
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle add text
   */
  async _handleAddText(req, res) {
    try {
      const { id } = req.params;
      const { pageNumber, textOptions } = req.body;
      
      if (!pageNumber || !textOptions) {
        return res.status(400).json({
          success: false,
          error: {
            code: 400,
            message: 'pageNumber and textOptions are required'
          }
        });
      }
      
      const { TextOperations } = require('../core/textOperations');
      const textOps = new TextOperations(this.storageManager, this.auditLogger, this.pdfEngine);
      
      const result = await textOps.addText(id, parseInt(pageNumber), textOptions);
      
      if (!result.success) {
        return res.status(400).json({ success: false, error: result.error || 'Failed to add text' });
      }
      
      res.json({ success: true, result });
    } catch (error) {
      this.auditLogger.logOperationError('ADD_TEXT', null, error, { 
        fileId: req.params.id, 
        pageNumber: req.body.pageNumber 
      });
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle extract text
   */
  async _handleExtractText(req, res) {
    try {
      const { id } = req.params;
      
      const { TextOperations } = require('../core/textOperations');
      const textOps = new TextOperations(this.storageManager, this.auditLogger, this.pdfEngine);
      
      const result = await textOps.extractText(id);
      
      if (!result.success) {
        return res.status(404).json({ success: false, error: result.error || 'PDF not found or text extraction failed' });
      }
      
      res.json({ success: true, result });
    } catch (error) {
      this.auditLogger.logOperationError('EXTRACT_TEXT', null, error, { fileId: req.params.id });
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle get PDF info
   */
  async _handleGetPDFInfo(req, res) {
    try {
      const { id } = req.params;
      
      const result = await this.pdfEngine.getPDFInfo(id);
      
      if (!result) {
        return res.status(404).json({ success: false, error: 'PDF not found' });
      }
      
      res.json({ success: true, result });
    } catch (error) {
      this.auditLogger.logOperationError('GET_PDF_INFO', null, error, { fileId: req.params.id });
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle get PDF content
   */
  async _handleGetPDFContent(req, res) {
    try {
      const { id } = req.params;
      
      const result = await this.storageManager.getFileContent(id);
      
      if (!result || !result.content) {
        return res.status(404).json({ success: false, error: 'PDF not found' });
      }
      
      // Set appropriate headers for PDF download
      res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${result.fileInfo.name || id}.pdf"`,
        'Content-Length': result.content.length
      });
      
      res.send(result.content);
    } catch (error) {
      this.auditLogger.logOperationError('GET_PDF_CONTENT', null, error, { fileId: req.params.id });
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle enable OCR
   */
  async _handleEnableOCR(req, res) {
    try {
      const { id } = req.params;
      const { ocrOptions } = req.body;
      
      const result = await this.pdfEngine.enableOCR(id, ocrOptions || {});
      
      if (!result.success) {
        return res.status(400).json({ success: false, error: result.error || 'Failed to enable OCR' });
      }
      
      res.json({ success: true, result });
    } catch (error) {
      this.auditLogger.logOperationError('ENABLE_OCR', null, error, { fileId: req.params.id });
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle OCR extract text
   */
  async _handleOCRExtractText(req, res) {
    try {
      const { id } = req.params;
      
      const { TextOperations } = require('../core/textOperations');
      const textOps = new TextOperations(this.storageManager, this.auditLogger, this.pdfEngine);
      
      const result = await textOps.extractText(id);
      
      if (!result.success) {
        return res.status(404).json({ success: false, error: result.error || 'PDF not found' });
      }
      
      res.json({ success: true, result });
    } catch (error) {
      this.auditLogger.logOperationError('OCR_EXTRACT_TEXT', null, error, { fileId: req.params.id });
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle admin enable PDF editor
   */
  async _handleAdminEnablePDFEditor(req, res) {
    try {
      const { enabled } = req.body;
      const token = req.headers.authorization?.replace('Bearer ', '');
      
      const result = await this.adminManager.enablePDFEditor(enabled !== undefined ? enabled : true, token);
      
      if (!result.success) {
        return res.status(403).json({ success: false, error: result.error || 'Unauthorized or failed to update setting' });
      }
      
      res.json({ success: true, result });
    } catch (error) {
      this.auditLogger.logError('ADMIN_ENABLE_PDF_EDITOR_FAILED', error);
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle admin set file limits
   */
  async _handleAdminSetFileLimits(req, res) {
    try {
      const { limits } = req.body;
      const token = req.headers.authorization?.replace('Bearer ', '');
      
      if (!limits) {
        return res.status(400).json({
          success: false,
          error: {
            code: 400,
            message: 'Limits configuration is required'
          }
        });
      }
      
      const result = await this.adminManager.setFileSizeLimits(limits, token);
      
      if (!result.success) {
        return res.status(403).json({ success: false, error: result.error || 'Unauthorized or failed to update limits' });
      }
      
      res.json({ success: true, result });
    } catch (error) {
      this.auditLogger.logError('ADMIN_SET_FILE_LIMITS_FAILED', error);
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle admin get logs
   */
  async _handleAdminGetLogs(req, res) {
    try {
      const { type, startDate, endDate, limit, page } = req.query;
      const token = req.headers.authorization?.replace('Bearer ', '');
      
      const result = await this.adminManager.accessPDFLogs({
        type,
        startDate,
        endDate,
        limit: limit ? parseInt(limit) : undefined,
        page: page ? parseInt(page) : undefined
      }, token);
      
      if (!result.success) {
        return res.status(403).json({ success: false, error: result.error || 'Unauthorized or failed to get logs' });
      }
      
      res.json({ success: true, result });
    } catch (error) {
      this.auditLogger.logError('ADMIN_GET_LOGS_FAILED', error);
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle admin get stats
   */
  async _handleAdminGetStats(req, res) {
    try {
      const { options } = req.query;
      const token = req.headers.authorization?.replace('Bearer ', '');
      
      const result = await this.adminManager.getSystemStatistics(options ? JSON.parse(options) : {}, token);
      
      if (!result.success) {
        return res.status(403).json({ success: false, error: result.error || 'Unauthorized or failed to get stats' });
      }
      
      res.json({ success: true, result });
    } catch (error) {
      this.auditLogger.logError('ADMIN_GET_STATS_FAILED', error);
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle get system config
   */
  async _handleGetSystemConfig(req, res) {
    try {
      const config = this.config.getPublicConfig();
      res.json({ success: true, config });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle get system stats
   */
  async _handleGetSystemStats(req, res) {
    try {
      const result = await this.adminManager.getSystemStatistics({}, null);
      res.json({ success: true, stats: result.stats });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Handle not found
   */
  async _handleNotFound(req, res) {
    try {
      res.status(404).json({
        success: false,
        error: {
          code: 404,
          message: 'Endpoint not found',
          path: req.path
        }
      });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }
}

module.exports = { APIServer };
