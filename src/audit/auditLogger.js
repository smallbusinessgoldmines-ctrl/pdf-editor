/**
 * Audit Logger - Comprehensive Logging System
 * 
 * Logs all PDF operations, security events, system events, and errors.
 */

const fs = require('fs').promises;
const path = require('path');
const winston = require('winston');
const { v4: uuidv4 } = require('uuid');

class AuditLogger {
  constructor() {
    this.status = 'initialized';
    this.logQueue = [];
    this.isProcessing = false;
    
    // Log directories
    this.logDir = path.join('logs');
    this.operationLogPath = path.join(this.logDir, 'operations.log');
    this.securityLogPath = path.join(this.logDir, 'security.log');
    this.systemLogPath = path.join(this.logDir, 'system.log');
    this.errorLogPath = path.join(this.logDir, 'errors.log');
    
    // Configure Winston logger
    this.logger = winston.createLogger({
      level: 'info',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.json()
      ),
      transports: [],
      exitOnError: false
    });
    
    // Log retention configuration
    this.retention = {
      maxFiles: 30,
      maxSize: 10 * 1024 * 1024, // 10MB per log file
      maxAge: 30 // days to keep logs
    };
    
    // Log statistics
    this.stats = {
      operations: 0,
      securityEvents: 0,
      systemEvents: 0,
      errors: 0,
      lastRotation: new Date()
    };
  }

  /**
   * Initialize audit logger
   */
  async initialize() {
    try {
      // Create log directory
      await this._ensureDirectoryExists(this.logDir);
      
      // Setup transports
      this._setupTransports();
      
      // Rotate logs if needed
      await this._rotateLogs();
      
      this.status = 'ready';
      
      // Log initialization
      this.logSystemEvent('AUDIT_LOGGER_INITIALIZED', {
        logDir: this.logDir,
        retention: this.retention
      });
      
      return true;
    } catch (error) {
      console.error('Failed to initialize audit logger:', error);
      this.status = 'error';
      throw error;
    }
  }

  /**
   * Shutdown audit logger
   */
  async shutdown() {
    try {
      // Flush any queued logs
      await this._flushQueue();
      
      // Close transports
      this.logger.clear();
      
      this.status = 'shutdown';
      
      // Final log
      await this._writeLogEntry('SYSTEM_SHUTDOWN', 'system', {
        message: 'Audit logger shutdown completed',
        timestamp: new Date().toISOString()
      });
      
      return true;
    } catch (error) {
      console.error('Error during audit logger shutdown:', error);
      throw error;
    }
  }

  /**
   * Get audit logger status
   */
  getStatus() {
    return {
      status: this.status,
      stats: this.stats,
      logFiles: [
        { name: 'operations.log', path: this.operationLogPath },
        { name: 'security.log', path: this.securityLogPath },
        { name: 'system.log', path: this.systemLogPath },
        { name: 'errors.log', path: this.errorLogPath }
      ],
      queueSize: this.logQueue.length
    };
  }

  /**
   * Log system event
   */
  logSystemEvent(eventType, data = {}, context = {}) {
    try {
      const logEntry = this._createLogEntry('SYSTEM_EVENT', eventType, data, context);
      this.logQueue.push(logEntry);
      this.stats.systemEvents++;
      
      // Process queue if not already processing
      if (!this.isProcessing) {
        this._processQueue();
      }
      
      return logEntry.id;
    } catch (error) {
      console.error('Failed to log system event:', error);
      return null;
    }
  }

  /**
   * Log security event
   */
  logSecurityEvent(eventType, data = {}, context = {}) {
    try {
      const logEntry = this._createLogEntry('SECURITY_EVENT', eventType, data, context);
      this.logQueue.push(logEntry);
      this.stats.securityEvents++;
      
      // Process queue if not already processing
      if (!this.isProcessing) {
        this._processQueue();
      }
      
      return logEntry.id;
    } catch (error) {
      console.error('Failed to log security event:', error);
      return null;
    }
  }

  /**
   * Log operation start
   */
  logOperationStart(operationType, operationId, data = {}, context = {}) {
    try {
      const logEntry = this._createLogEntry('OPERATION_START', operationType, {
        operationId,
        status: 'started',
        ...data
      }, context);
      
      this.logQueue.push(logEntry);
      this.stats.operations++;
      
      // Process queue if not already processing
      if (!this.isProcessing) {
        this._processQueue();
      }
      
      return logEntry.id;
    } catch (error) {
      console.error('Failed to log operation start:', error);
      return null;
    }
  }

  /**
   * Log operation success
   */
  logOperationSuccess(operationType, operationId, data = {}, context = {}) {
    try {
      const logEntry = this._createLogEntry('OPERATION_SUCCESS', operationType, {
        operationId,
        status: 'success',
        ...data
      }, context);
      
      this.logQueue.push(logEntry);
      this.stats.operations++;
      
      // Process queue if not already processing
      if (!this.isProcessing) {
        this._processQueue();
      }
      
      return logEntry.id;
    } catch (error) {
      console.error('Failed to log operation success:', error);
      return null;
    }
  }

  /**
   * Log operation error
   */
  logOperationError(operationType, operationId, error, data = {}, context = {}) {
    try {
      const errorData = this._extractErrorData(error);
      
      const logEntry = this._createLogEntry('OPERATION_ERROR', operationType, {
        operationId,
        status: 'error',
        error: errorData,
        ...data
      }, context);
      
      this.logQueue.push(logEntry);
      this.stats.operations++;
      this.stats.errors++;
      
      // Process queue if not already processing
      if (!this.isProcessing) {
        this._processQueue();
      }
      
      return logEntry.id;
    } catch (logError) {
      console.error('Failed to log operation error:', logError);
      console.error('Original error:', error);
      return null;
    }
  }

  /**
   * Log error
   */
  logError(errorType, error, context = {}) {
    try {
      const errorData = this._extractErrorData(error);
      
      const logEntry = this._createLogEntry('ERROR', errorType, {
        error: errorData,
        severity: 'high',
        ...context
      });
      
      this.logQueue.push(logEntry);
      this.stats.errors++;
      
      // Process queue if not already processing
      if (!this.isProcessing) {
        this._processQueue();
      }
      
      return logEntry.id;
    } catch (logError) {
      console.error('Failed to log error:', logError);
      console.error('Original error:', error);
      return null;
    }
  }

  /**
   * Search logs
   */
  async searchLogs(options = {}) {
    try {
      const { 
        type, 
        eventType, 
        startDate, 
        endDate, 
        limit = 100,
        page = 1,
        userId,
        fileId
      } = options;
      
      // In a real implementation, this would query the log database
      // For now, we'll return a placeholder result
      
      const results = [];
      const total = 0;
      
      return {
        success: true,
        results,
        total,
        page,
        pages: Math.ceil(total / limit)
      };
    } catch (error) {
      console.error('Failed to search logs:', error);
      throw error;
    }
  }

  /**
   * Get log statistics
   */
  async getLogStatistics(options = {}) {
    try {
      const { startDate, endDate } = options;
      
      // In a real implementation, this would analyze log files
      return {
        success: true,
        period: startDate ? `${startDate} to ${endDate || 'now'}` : 'all time',
        totalLogs: this.stats.operations + this.stats.securityEvents + this.stats.systemEvents + this.stats.errors,
        operations: this.stats.operations,
        securityEvents: this.stats.securityEvents,
        systemEvents: this.stats.systemEvents,
        errors: this.stats.errors,
        successRate: this.stats.operations > 0 
          ? ((this.stats.operations - this.stats.errors) / this.stats.operations * 100).toFixed(2) + '%'
          : 'N/A'
      };
    } catch (error) {
      console.error('Failed to get log statistics:', error);
      throw error;
    }
  }

  /**
   * Export logs
   */
  async exportLogs(options = {}) {
    try {
      const { 
        type, 
        eventType, 
        startDate, 
        endDate,
        format = 'json'
      } = options;
      
      // In a real implementation, this would export logs in the specified format
      
      const fileId = uuidv4();
      const fileName = `logs_export_${fileId}.${format}`;
      const filePath = path.join(this.logDir, fileName);
      
      // Create export file
      const exportData = {
        exportedAt: new Date().toISOString(),
        period: startDate ? `${startDate} to ${endDate || 'now'}` : 'all time',
        filters: { type, eventType },
        data: [] // Would contain actual log data
      };
      
      let content;
      if (format === 'json') {
        content = JSON.stringify(exportData, null, 2);
      } else if (format === 'csv') {
        content = this._formatAsCSV(exportData.data);
      } else {
        content = JSON.stringify(exportData, null, 2);
      }
      
      await fs.writeFile(filePath, content);
      
      return {
        success: true,
        fileId,
        fileName,
        filePath,
        size: content.length,
        format
      };
    } catch (error) {
      console.error('Failed to export logs:', error);
      throw error;
    }
  }

  // ========================================================================
  // PRIVATE HELPER METHODS
  // ========================================================================

  _createLogEntry(category, eventType, data = {}, context = {}) {
    const timestamp = new Date().toISOString();
    const date = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    
    return {
      id: uuidv4(),
      timestamp,
      date,
      category,
      eventType,
      data,
      context: {
        userAgent: context.userAgent || 'unknown',
        ipAddress: context.ipAddress || 'unknown',
        userId: context.userId || null,
        sessionId: context.sessionId || null,
        correlationId: context.correlationId || uuidv4(),
        ...context
      }
    };
  }

  _extractErrorData(error) {
    if (!error) return null;
    
    if (typeof error === 'string') {
      return {
        message: error,
        type: 'string'
      };
    }
    
    if (error instanceof Error) {
      return {
        message: error.message,
        name: error.name,
        stack: error.stack,
        type: 'Error'
      };
    }
    
    if (typeof error === 'object') {
      return {
        ...error,
        type: 'object'
      };
    }
    
    return {
      message: String(error),
      type: 'unknown'
    };
  }

  _setupTransports() {
    try {
      // Clear existing transports
      this.logger.clear();
      
      // Operation log transport
      this.logger.add(new winston.transports.File({
        filename: this.operationLogPath,
        level: 'info',
        maxsize: this.retention.maxSize,
        maxFiles: this.retention.maxFiles,
        tailable: true
      }));
      
      // Security log transport
      this.logger.add(new winston.transports.File({
        filename: this.securityLogPath,
        level: 'info',
        maxsize: this.retention.maxSize,
        maxFiles: this.retention.maxFiles,
        tailable: true
      }));
      
      // System log transport
      this.logger.add(new winston.transports.File({
        filename: this.systemLogPath,
        level: 'info',
        maxsize: this.retention.maxSize,
        maxFiles: this.retention.maxFiles,
        tailable: true
      }));
      
      // Error log transport
      this.logger.add(new winston.transports.File({
        filename: this.errorLogPath,
        level: 'error',
        maxsize: this.retention.maxSize,
        maxFiles: this.retention.maxFiles,
        tailable: true
      }));
      
      // Console transport for development
      if (process.env.NODE_ENV !== 'production') {
        this.logger.add(new winston.transports.Console({
          format: winston.format.combine(
            winston.format.colorize(),
            winston.format.simple()
          )
        }));
      }
      
    } catch (error) {
      console.error('Failed to setup transports:', error);
    }
  }

  async _processQueue() {
    if (this.isProcessing) return;
    
    this.isProcessing = true;
    
    try {
      while (this.logQueue.length > 0) {
        const logEntry = this.logQueue.shift();
        await this._writeLogEntry(logEntry);
      }
    } catch (error) {
      console.error('Error processing log queue:', error);
    } finally {
      this.isProcessing = false;
    }
  }

  async _flushQueue() {
    return new Promise((resolve, reject) => {
      const checkInterval = setInterval(() => {
        if (this.logQueue.length === 0 && !this.isProcessing) {
          clearInterval(checkInterval);
          resolve();
        }
      }, 100);
      
      // Force process queue
      if (this.logQueue.length > 0) {
        this._processQueue();
      }
      
      // Timeout after 5 seconds
      setTimeout(() => {
        clearInterval(checkInterval);
        reject(new Error('Timeout flushing log queue'));
      }, 5000);
    });
  }

  async _writeLogEntry(logEntry) {
    try {
      // Determine which log file based on category
      let logPath;
      switch (logEntry.category) {
        case 'OPERATION_START':
        case 'OPERATION_SUCCESS':
        case 'OPERATION_ERROR':
          logPath = this.operationLogPath;
          break;
        case 'SECURITY_EVENT':
          logPath = this.securityLogPath;
          break;
        case 'SYSTEM_EVENT':
        case 'SYSTEM_SHUTDOWN':
          logPath = this.systemLogPath;
          break;
        case 'ERROR':
          logPath = this.errorLogPath;
          break;
        default:
          logPath = this.systemLogPath;
      }
      
      // Use Winston to log
      const logLevel = logEntry.category === 'ERROR' ? 'error' : 'info';
      this.logger.log(logLevel, logEntry);
      
      return true;
    } catch (error) {
      console.error('Failed to write log entry:', error);
      console.error('Log entry:', logEntry);
      return false;
    }
  }

  async _rotateLogs() {
    try {
      // Check if rotation is needed
      const now = new Date();
      const lastRotation = this.stats.lastRotation || now;
      
      // Rotate daily
      if (now.getDate() !== lastRotation.getDate()) {
        this.stats.lastRotation = now;
        
        // In a real implementation, this would rotate the log files
        // Winston file transport handles rotation automatically based on maxsize/maxFiles
        
        this.logSystemEvent('LOG_ROTATION', {
          message: 'Daily log rotation performed',
          timestamp: now.toISOString()
        });
      }
      
      return true;
    } catch (error) {
      console.error('Failed to rotate logs:', error);
      return false;
    }
  }

  async _ensureDirectoryExists(dirPath) {
    try {
      await fs.access(dirPath);
    } catch (error) {
      await fs.mkdir(dirPath, { recursive: true });
    }
  }

  _formatAsCSV(data) {
    if (!data || data.length === 0) return '';
    
    // In a real implementation, convert log data to CSV format
    return 'timestamp,eventType,message\n' +
           data.map(item => `
"${item.timestamp || ''}","${item.eventType || ''}","${item.message || ''}"
`).join('');
  }
}

module.exports = { AuditLogger };
