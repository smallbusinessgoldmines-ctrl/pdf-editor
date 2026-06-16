/**
 * Admin Manager - Administrator Controls and Management
 * 
 * Handles administrator rights, system configuration, user management, and platform controls.
 */

const { v4: uuidv4 } = require('uuid');

class AdminManager {
  constructor(config, securityManager, auditLogger) {
    this.config = config;
    this.securityManager = securityManager;
    this.auditLogger = auditLogger;
    this.status = 'initialized';
    
    // Admin configuration
    this.adminConfig = {
      enabled: this.config.get('admin_enabled', true),
      defaultRole: this.config.get('default_admin_role', 'admin'),
      permissions: {
        manage_users: true,
        manage_system: true,
        view_logs: true,
        export_data: true,
        configure_pdf_editor: true,
        manage_templates: true,
        view_statistics: true,
        manage_backups: true
      }
    };
    
    // System statistics
    this.stats = {
      userCount: 0,
      activeSessions: 0,
      totalFiles: 0,
      totalOperations: 0,
      storageUsed: 0,
      uptime: 0
    };
    
    // System settings
    this.settings = {
      pdfEditor: {
        enabled: true,
        maxFileSize: this.config.get('max_file_size'),
        fileSizeLimits: {
          free: 10 * 1024 * 1024,
          premium: 100 * 1024 * 1024,
          enterprise: 500 * 1024 * 1024
        },
        ocrEnabled: this.config.get('ocr_enabled', true),
        advancedEditing: true,
        batchProcessing: true
      },
      storage: {
        maxStorageSize: this.config.get('max_storage_size'),
        tempStorageEnabled: true,
        autoCleanup: true,
        retentionDays: 30
      },
      security: {
        rateLimiting: this.config.get('rate_limiting_enabled', true),
        virusScanning: this.config.get('virus_scanning_enabled', true),
        ipWhitelisting: false,
        twoFactorAuth: false
      }
    };
    
    // Start uptime counter
    this.startTime = new Date();
  }

  /**
   * Initialize admin manager
   */
  async initialize() {
    try {
      // Load initial statistics
      await this._loadStatistics();
      
      this.status = 'ready';
      this.auditLogger.logSystemEvent('ADMIN_MANAGER_INITIALIZED', {
        enabled: this.adminConfig.enabled,
        defaultRole: this.adminConfig.defaultRole
      });
      
      return true;
    } catch (error) {
      this.auditLogger.logError('ADMIN_MANAGER_INITIALIZATION_FAILED', error);
      throw error;
    }
  }

  /**
   * Get admin manager status
   */
  getStatus() {
    return {
      status: this.status,
      config: this.adminConfig,
      stats: this.stats,
      enabled: this.adminConfig.enabled
    };
  }

  /**
   * Check if user is admin
   */
  async isAdmin(token) {
    try {
      const user = await this.securityManager.validateToken(token);
      
      if (!user) {
        return false;
      }
      
      // Check if user has admin role or admin permissions
      return user.role === 'admin' || 
             user.permissions.includes('manage_system') ||
             user.permissions.includes('*');
    } catch (error) {
      this.auditLogger.logSecurityEvent('ADMIN_CHECK_FAILED', {
        error: error.message
      });
      return false;
    }
  }

  /**
   * Check user permission for admin action
   */
  async checkAdminPermission(token, permission) {
    try {
      const user = await this.securityManager.validateToken(token);
      
      if (!user) {
        return false;
      }
      
      // Check admin status
      const isAdminUser = user.role === 'admin' || user.permissions.includes('*');
      
      if (isAdminUser) {
        return true;
      }
      
      // Check specific permission
      if (user.permissions.includes(permission)) {
        return true;
      }
      
      this.auditLogger.logSecurityEvent('ADMIN_PERMISSION_DENIED', {
        userId: user.userId,
        username: user.username,
        role: user.role,
        requiredPermission: permission
      });
      
      return false;
    } catch (error) {
      this.auditLogger.logError('ADMIN_PERMISSION_CHECK_FAILED', error);
      return false;
    }
  }

  /**
   * Enable or disable PDF editor
   */
  async enablePDFEditor(enabled, token) {
    try {
      // Check admin permission
      const hasPermission = await this.checkAdminPermission(token, 'configure_pdf_editor');
      
      if (!hasPermission) {
        throw new Error('Unauthorized: Admin permission required');
      }
      
      this.settings.pdfEditor.enabled = enabled;
      
      this.auditLogger.logSystemEvent('PDF_EDITOR_TOGGLED', {
        enabled,
        changedBy: token ? 'admin' : 'system'
      });
      
      return {
        success: true,
        enabled,
        message: `PDF Editor ${enabled ? 'enabled' : 'disabled'} successfully`
      };
    } catch (error) {
      this.auditLogger.logError('PDF_EDITOR_TOGGLE_FAILED', error);
      throw error;
    }
  }

  /**
   * Set file size limits
   */
  async setFileSizeLimits(limits, token) {
    try {
      // Check admin permission
      const hasPermission = await this.checkAdminPermission(token, 'configure_pdf_editor');
      
      if (!hasPermission) {
        throw new Error('Unauthorized: Admin permission required');
      }
      
      this.settings.pdfEditor.fileSizeLimits = {
        ...this.settings.pdfEditor.fileSizeLimits,
        ...limits
      };
      
      this.auditLogger.logSystemEvent('FILE_SIZE_LIMITS_UPDATED', {
        limits,
        changedBy: token ? 'admin' : 'system'
      });
      
      return {
        success: true,
        limits: this.settings.pdfEditor.fileSizeLimits,
        message: 'File size limits updated successfully'
      };
    } catch (error) {
      this.auditLogger.logError('FILE_SIZE_LIMITS_UPDATE_FAILED', error);
      throw error;
    }
  }

  /**
   * Configure OCR engine
   */
  async configureOCREngine(config, token) {
    try {
      // Check admin permission
      const hasPermission = await this.checkAdminPermission(token, 'configure_pdf_editor');
      
      if (!hasPermission) {
        throw new Error('Unauthorized: Admin permission required');
      }
      
      this.settings.pdfEditor.ocrEnabled = config.enabled !== undefined ? config.enabled : this.settings.pdfEditor.ocrEnabled;
      
      if (config.language) {
        this.config.set('ocr_language', config.language);
      }
      
      if (config.engine) {
        this.config.set('ocr_engine', config.engine);
      }
      
      this.auditLogger.logSystemEvent('OCR_ENGINE_CONFIGURED', {
        config,
        changedBy: token ? 'admin' : 'system'
      });
      
      return {
        success: true,
        ocrConfig: {
          enabled: this.settings.pdfEditor.ocrEnabled,
          language: this.config.get('ocr_language'),
          engine: this.config.get('ocr_engine')
        },
        message: 'OCR engine configured successfully'
      };
    } catch (error) {
      this.auditLogger.logError('OCR_ENGINE_CONFIGURATION_FAILED', error);
      throw error;
    }
  }

  /**
   * Manage export settings
   */
  async manageExportSettings(settings, token) {
    try {
      // Check admin permission
      const hasPermission = await this.checkAdminPermission(token, 'configure_pdf_editor');
      
      if (!hasPermission) {
        throw new Error('Unauthorized: Admin permission required');
      }
      
      // In a real implementation, this would configure export settings
      // such as allowed export formats, quality settings, etc.
      
      this.auditLogger.logSystemEvent('EXPORT_SETTINGS_UPDATED', {
        settings,
        changedBy: token ? 'admin' : 'system'
      });
      
      return {
        success: true,
        settings,
        message: 'Export settings updated successfully'
      };
    } catch (error) {
      this.auditLogger.logError('EXPORT_SETTINGS_UPDATE_FAILED', error);
      throw error;
    }
  }

  /**
   * Control watermarking
   */
  async controlWatermarking(settings, token) {
    try {
      // Check admin permission
      const hasPermission = await this.checkAdminPermission(token, 'configure_pdf_editor');
      
      if (!hasPermission) {
        throw new Error('Unauthorized: Admin permission required');
      }
      
      // In a real implementation, this would control watermark settings
      
      this.auditLogger.logSystemEvent('WATERMARK_SETTINGS_UPDATED', {
        settings,
        changedBy: token ? 'admin' : 'system'
      });
      
      return {
        success: true,
        settings,
        message: 'Watermark settings updated successfully'
      };
    } catch (error) {
      this.auditLogger.logError('WATERMARK_SETTINGS_UPDATE_FAILED', error);
      throw error;
    }
  }

  /**
   * Set storage rules
   */
  async setStorageRules(rules, token) {
    try {
      // Check admin permission
      const hasPermission = await this.checkAdminPermission(token, 'manage_system');
      
      if (!hasPermission) {
        throw new Error('Unauthorized: Admin permission required');
      }
      
      this.settings.storage = {
        ...this.settings.storage,
        ...rules
      };
      
      this.auditLogger.logSystemEvent('STORAGE_RULES_UPDATED', {
        rules,
        changedBy: token ? 'admin' : 'system'
      });
      
      return {
        success: true,
        storageRules: this.settings.storage,
        message: 'Storage rules updated successfully'
      };
    } catch (error) {
      this.auditLogger.logError('STORAGE_RULES_UPDATE_FAILED', error);
      throw error;
    }
  }

  /**
   * Manage PDF templates
   */
  async manageTemplates(template, token) {
    try {
      // Check admin permission
      const hasPermission = await this.checkAdminPermission(token, 'manage_templates');
      
      if (!hasPermission) {
        throw new Error('Unauthorized: Admin permission required');
      }
      
      // In a real implementation, this would create/update/delete templates
      
      this.auditLogger.logSystemEvent('TEMPLATE_MANAGED', {
        template: template ? { id: template.id, name: template.name } : null,
        action: template ? (template.id ? 'update' : 'create') : 'delete',
        changedBy: token ? 'admin' : 'system'
      });
      
      return {
        success: true,
        template,
        message: 'Template managed successfully'
      };
    } catch (error) {
      this.auditLogger.logError('TEMPLATE_MANAGEMENT_FAILED', error);
      throw error;
    }
  }

  /**
   * Access PDF logs
   */
  async accessPDFLogs(options = {}, token) {
    try {
      // Check admin permission
      const hasPermission = await this.checkAdminPermission(token, 'view_logs');
      
      if (!hasPermission) {
        throw new Error('Unauthorized: Admin permission required');
      }
      
      const { 
        type = 'all', 
        startDate, 
        endDate, 
        limit = 100, 
        page = 1
      } = options;
      
      const logs = await this.auditLogger.searchLogs(options);
      
      this.auditLogger.logSystemEvent('PDF_LOGS_ACCESS', {
        options,
        accessedBy: token ? 'admin' : 'system'
      });
      
      return {
        success: true,
        logs,
        message: 'PDF logs retrieved successfully'
      };
    } catch (error) {
      this.auditLogger.logError('PDF_LOGS_ACCESS_FAILED', error);
      throw error;
    }
  }

  /**
   * Get system statistics
   */
  async getSystemStatistics(options = {}, token) {
    try {
      // Check if admin or if statistics are public
      if (token) {
        const isAdminUser = await this.isAdmin(token);
        if (!isAdminUser) {
          // Return limited statistics for non-admin users
          return {
            success: true,
            stats: {
              uptime: this._getUptime(),
              userCount: this.stats.userCount,
              activeSessions: this.stats.activeSessions
            },
            message: 'System statistics retrieved (limited view)'
          };
        }
      }
      
      // Full statistics for admin
      const stats = {
        system: {
          uptime: this._getUptime(),
          environment: this.config.get('environment'),
          version: '1.0.0'
        },
        users: {
          total: this.stats.userCount,
          activeSessions: this.stats.activeSessions
        },
        files: {
          total: this.stats.totalFiles,
          totalOperations: this.stats.totalOperations,
          storageUsed: this.stats.storageUsed
        },
        pdfEditor: this.settings.pdfEditor,
        storage: this.settings.storage,
        security: this.settings.security
      };
      
      this.auditLogger.logSystemEvent('SYSTEM_STATISTICS_ACCESS', {
        accessedBy: token ? 'admin' : 'public'
      });
      
      return {
        success: true,
        stats,
        message: 'System statistics retrieved successfully'
      };
    } catch (error) {
      this.auditLogger.logError('SYSTEM_STATISTICS_ACCESS_FAILED', error);
      throw error;
    }
  }

  /**
   * Get audit logs
   */
  async getAuditLogs(options = {}, token) {
    try {
      // Check admin permission
      const hasPermission = await this.checkAdminPermission(token, 'view_logs');
      
      if (!hasPermission) {
        throw new Error('Unauthorized: Admin permission required');
      }
      
      const logs = await this.auditLogger.getLogStatistics(options);
      
      this.auditLogger.logSystemEvent('AUDIT_LOGS_ACCESS', {
        options,
        accessedBy: token ? 'admin' : 'system'
      });
      
      return {
        success: true,
        logs,
        message: 'Audit logs retrieved successfully'
      };
    } catch (error) {
      this.auditLogger.logError('AUDIT_LOGS_ACCESS_FAILED', error);
      throw error;
    }
  }

  /**
   * Update system statistics
   */
  async updateStatistics(statsUpdate) {
    try {
      this.stats = { ...this.stats, ...statsUpdate };
      
      this.auditLogger.logSystemEvent('STATISTICS_UPDATED', {
        update: statsUpdate
      });
      
      return true;
    } catch (error) {
      this.auditLogger.logError('STATISTICS_UPDATE_FAILED', error);
      return false;
    }
  }

  // ========================================================================
  // PRIVATE HELPER METHODS
  // ========================================================================

  async _loadStatistics() {
    try {
      // In a real implementation, this would load from database
      // For now, we'll use default values
      this.stats = {
        userCount: 0,
        activeSessions: 0,
        totalFiles: 0,
        totalOperations: 0,
        storageUsed: 0,
        uptime: 0
      };
      
      return true;
    } catch (error) {
      console.error('Failed to load statistics:', error);
      return false;
    }
  }

  _getUptime() {
    try {
      const now = new Date();
      const uptimeMs = now - this.startTime;
      
      // Format as human readable
      const seconds = Math.floor(uptimeMs / 1000);
      const minutes = Math.floor(seconds / 60);
      const hours = Math.floor(minutes / 60);
      const days = Math.floor(hours / 24);
      
      return {
        ms: uptimeMs,
        seconds,
        minutes,
        hours,
        days,
        formatted: days > 0 
          ? `${days}d ${hours % 24}h ${minutes % 60}m`
          : hours > 0 
            ? `${hours}h ${minutes % 60}m`
            : `${minutes}m ${seconds % 60}s`
      };
    } catch (error) {
      return { ms: 0, seconds: 0, minutes: 0, hours: 0, days: 0, formatted: '0s' };
    }
  }
}

module.exports = { AdminManager };
