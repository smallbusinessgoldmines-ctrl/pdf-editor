/**
 * PDF Editor System - Main Entry Point
 * 
 * This is the production-ready PDF editor system with full capabilities
 * including creation, editing, OCR, annotations, signatures, and more.
 */

const { PDFEngine } = require('./core/pdfEngine');
const { StorageManager } = require('./storage/storageManager');
const { SecurityManager } = require('./security/securityManager');
const { OCRManager } = require('./ocr/ocrManager');
const { AuditLogger } = require('./audit/auditLogger');
const { AdminManager } = require('./admin/adminManager');
const { APIServer } = require('./api/server');
const { FileValidator } = require('./utils/fileValidator');
const { ConfigManager } = require('./utils/configManager');

class PDFEditorSystem {
  constructor() {
    this.config = ConfigManager.getInstance();
    this.auditLogger = new AuditLogger();
    this.securityManager = new SecurityManager(this.auditLogger);
    this.storageManager = new StorageManager(this.config, this.auditLogger);
    this.pdfEngine = new PDFEngine(this.storageManager, this.auditLogger);
    this.ocrManager = new OCRManager(this.config, this.auditLogger);
    this.adminManager = new AdminManager(this.config, this.securityManager, this.auditLogger);
    this.fileValidator = new FileValidator(this.config, this.securityManager);
    this.apiServer = new APIServer(
      this.pdfEngine,
      this.storageManager,
      this.securityManager,
      this.ocrManager,
      this.adminManager,
      this.fileValidator,
      this.auditLogger,
      this.config
    );
  }

  /**
   * Initialize the PDF Editor System
   */
  async initialize() {
    try {
      console.log('Initializing PDF Editor System...');
      
      // Initialize configuration
      await this.config.initialize();
      
      // Initialize storage
      await this.storageManager.initialize();
      
      // Initialize security
      await this.securityManager.initialize();
      
      // Initialize OCR
      await this.ocrManager.initialize();
      
      // Initialize audit logger
      await this.auditLogger.initialize();
      
      // Initialize admin manager
      await this.adminManager.initialize();
      
      // Start API server
      await this.apiServer.start();
      
      console.log('PDF Editor System initialized successfully!');
      console.log(`API Server running on port ${this.config.get('port')}`);
      console.log(`Environment: ${this.config.get('environment')}`);
      console.log(`Max file size: ${this.config.get('max_file_size')}`);
      
      this.auditLogger.logSystemEvent('SYSTEM_INITIALIZED', {
        message: 'PDF Editor System started successfully',
        port: this.config.get('port'),
        environment: this.config.get('environment')
      });
      
      return true;
    } catch (error) {
      console.error('Failed to initialize PDF Editor System:', error);
      this.auditLogger.logError('SYSTEM_INITIALIZATION_FAILED', error);
      throw error;
    }
  }

  /**
   * Shutdown the PDF Editor System gracefully
   */
  async shutdown() {
    try {
      console.log('Shutting down PDF Editor System...');
      
      // Stop API server
      await this.apiServer.stop();
      
      // Shutdown OCR manager
      await this.ocrManager.shutdown();
      
      // Shutdown storage manager
      await this.storageManager.shutdown();
      
      // Shutdown audit logger
      await this.auditLogger.shutdown();
      
      this.auditLogger.logSystemEvent('SYSTEM_SHUTDOWN', {
        message: 'PDF Editor System shutdown completed'
      });
      
      console.log('PDF Editor System shutdown completed!');
      return true;
    } catch (error) {
      console.error('Error during shutdown:', error);
      this.auditLogger.logError('SYSTEM_SHUTDOWN_FAILED', error);
      throw error;
    }
  }

  /**
   * Get system health status
   */
  getHealthStatus() {
    return {
      system: 'PDF Editor System',
      version: '1.0.0',
      status: 'healthy',
      timestamp: new Date().toISOString(),
      components: {
        pdfEngine: this.pdfEngine.getStatus(),
        storageManager: this.storageManager.getStatus(),
        securityManager: this.securityManager.getStatus(),
        ocrManager: this.ocrManager.getStatus(),
        auditLogger: this.auditLogger.getStatus(),
        adminManager: this.adminManager.getStatus(),
        apiServer: this.apiServer.getStatus()
      },
      configuration: this.config.getPublicConfig()
    };
  }
}

// Create and export singleton instance
const pdfEditorSystem = new PDFEditorSystem();

// Handle graceful shutdown
process.on('SIGINT', async () => {
  console.log('\nReceived SIGINT. Shutting down...');
  await pdfEditorSystem.shutdown();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\nReceived SIGTERM. Shutting down...');
  await pdfEditorSystem.shutdown();
  process.exit(0);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  pdfEditorSystem.auditLogger.logError('UNCAUGHT_EXCEPTION', error);
  pdfEditorSystem.shutdown().then(() => process.exit(1));
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  pdfEditorSystem.auditLogger.logError('UNHANDLED_REJECTION', {
    promise,
    reason,
    stack: reason?.stack
  });
});

module.exports = { PDFEditorSystem, pdfEditorSystem };

// Start the system if this file is run directly
if (require.main === module) {
  pdfEditorSystem.initialize().catch((error) => {
    console.error('Failed to start PDF Editor System:', error);
    process.exit(1);
  });
}
