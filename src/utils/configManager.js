/**
 * Configuration Manager - System Configuration Management
 * 
 * Handles all system configuration including PDF editor settings, security settings, and more.
 */

const fs = require('fs').promises;
const path = require('path');

class ConfigManager {
  constructor() {
    this.status = 'initialized';
    this.config = {};
    this.loadedFromFile = false;
    this.configFilePath = path.join(process.cwd(), 'config.json');
    
    // Default configuration
    this.defaults = {
      // System settings
      port: process.env.PORT || 3000,
      environment: process.env.NODE_ENV || 'development',
      log_level: 'info',
      
      // Storage settings
      storage_dir: './storage',
      temp_dir: './storage/temp',
      upload_dir: './storage/uploads',
      max_file_size: 50 * 1024 * 1024, // 50MB
      max_storage_size: 10 * 1024 * 1024 * 1024, // 10GB
      
      // PDF Engine settings
      max_pages: 1000,
      default_page_size: 'A4',
      default_orientation: 'portrait',
      
      // Security settings
      jwt_secret: process.env.JWT_SECRET || null,
      jwt_expires_in: '24h',
      encryption_key: process.env.ENCRYPTION_KEY || null,
      rate_limiting_enabled: true,
      virus_scanning_enabled: true,
      
      // OCR settings
      ocr_enabled: true,
      ocr_language: 'eng',
      ocr_engine: 'tesseract',
      
      // API settings
      api_prefix: '/api/v1',
      cors_enabled: true,
      cors_origins: ['*'],
      
      // Audit logging settings
      audit_logging_enabled: true,
      audit_retention_days: 30,
      
      // Admin settings
      admin_enabled: true,
      default_admin_role: 'admin'
    };
  }

  /**
   * Get singleton instance
   */
  static getInstance() {
    if (!this.instance) {
      this.instance = new ConfigManager();
    }
    return this.instance;
  }

  /**
   * Initialize configuration manager
   */
  async initialize() {
    try {
      // Load configuration from file if it exists
      try {
        await this.loadConfig();
        this.loadedFromFile = true;
      } catch (fileError) {
        console.log('No config file found, using defaults');
      }
      
      // Override with environment variables
      this._overrideWithEnvironment();
      
      // Validate configuration
      this._validateConfig();
      
      this.status = 'ready';
      
      return true;
    } catch (error) {
      console.error('Failed to initialize config manager:', error);
      this.status = 'error';
      throw error;
    }
  }

  /**
   * Get configuration value
   */
  get(key, defaultValue = null) {
    try {
      const keys = key.split('.');
      let value = this.config;
      
      for (const k of keys) {
        if (value && typeof value === 'object' && value.hasOwnProperty(k)) {
          value = value[k];
        } else {
          // Try defaults
          let defaultValueCheck = this.defaults;
          for (const dk of keys) {
            if (defaultValueCheck && typeof defaultValueCheck === 'object' && defaultValueCheck.hasOwnProperty(dk)) {
              defaultValueCheck = defaultValueCheck[dk];
            } else {
              defaultValueCheck = null;
              break;
            }
          }
          return defaultValueCheck !== null ? defaultValueCheck : defaultValue;
        }
      }
      
      return value !== undefined ? value : defaultValue;
    } catch (error) {
      console.error(`Failed to get config key '${key}':`, error);
      return defaultValue;
    }
  }

  /**
   * Set configuration value
   */
  set(key, value) {
    try {
      const keys = key.split('.');
      let current = this.config;
      
      for (let i = 0; i < keys.length - 1; i++) {
        const k = keys[i];
        if (!current[k] || typeof current[k] !== 'object') {
          current[k] = {};
        }
        current = current[k];
      }
      
      current[keys[keys.length - 1]] = value;
      
      return true;
    } catch (error) {
      console.error(`Failed to set config key '${key}':`, error);
      return false;
    }
  }

  /**
   * Get all configuration
   */
  getAll() {
    return { ...this.defaults, ...this.config };
  }

  /**
   * Get public configuration (safe for client)
   */
  getPublicConfig() {
    try {
      const publicConfig = { ...this.getAll() };
      
      // Remove sensitive information
      delete publicConfig.jwt_secret;
      delete publicConfig.encryption_key;
      delete publicConfig.admin_password;
      
      return publicConfig;
    } catch (error) {
      console.error('Failed to get public config:', error);
      return {};
    }
  }

  /**
   * Load configuration from file
   */
  async loadConfig(filePath = null) {
    try {
      const targetPath = filePath || this.configFilePath;
      const content = await fs.readFile(targetPath, 'utf8');
      this.config = JSON.parse(content);
      
      return true;
    } catch (error) {
      console.error(`Failed to load config from ${filePath || this.configFilePath}:`, error);
      throw error;
    }
  }

  /**
   * Save configuration to file
   */
  async saveConfig(filePath = null) {
    try {
      const targetPath = filePath || this.configFilePath;
      const content = JSON.stringify(this.config, null, 2);
      
      await fs.writeFile(targetPath, content);
      
      return true;
    } catch (error) {
      console.error(`Failed to save config to ${filePath || this.configFilePath}:`, error);
      throw error;
    }
  }

  /**
   * Reset to defaults
   */
  resetToDefaults() {
    try {
      this.config = {};
      return true;
    } catch (error) {
      console.error('Failed to reset config to defaults:', error);
      return false;
    }
  }

  /**
   * Get system status
   */
  getStatus() {
    return {
      status: this.status,
      loadedFromFile: this.loadedFromFile,
      configFilePath: this.configFilePath,
      configCount: Object.keys({ ...this.defaults, ...this.config }).length
    };
  }

  // ========================================================================
  // PRIVATE HELPER METHODS
  // ========================================================================

  _overrideWithEnvironment() {
    try {
      // Map environment variables to config keys
      const envMapping = {
        'PORT': 'port',
        'NODE_ENV': 'environment',
        'JWT_SECRET': 'jwt_secret',
        'ENCRYPTION_KEY': 'encryption_key',
        'STORAGE_DIR': 'storage_dir',
        'MAX_FILE_SIZE': 'max_file_size',
        'OCR_ENABLED': 'ocr_enabled',
        'OCR_LANGUAGE': 'ocr_language'
      };
      
      for (const [envKey, configKey] of Object.entries(envMapping)) {
        if (process.env[envKey] !== undefined) {
          let value = process.env[envKey];
          
          // Convert numeric values
          if (['port', 'max_file_size'].includes(configKey)) {
            value = parseInt(value, 10);
          }
          
          // Convert boolean values
          if (['ocr_enabled', 'rate_limiting_enabled', 'virus_scanning_enabled'].includes(configKey)) {
            value = value.toLowerCase() === 'true' || value === '1';
          }
          
          this.config[configKey] = value;
        }
      }
      
      return true;
    } catch (error) {
      console.error('Failed to override config with environment:', error);
      return false;
    }
  }

  _validateConfig() {
    try {
      // Validate required configuration
      const required = ['port', 'environment'];
      
      for (const key of required) {
        if (this.get(key) === undefined || this.get(key) === null) {
          console.warn(`Required configuration key '${key}' is missing, using default`);
        }
      }
      
      // Validate data types
      if (typeof this.get('port') !== 'number') {
        this.set('port', parseInt(this.get('port'), 10) || 3000);
      }
      
      if (typeof this.get('max_file_size') !== 'number') {
        this.set('max_file_size', parseInt(this.get('max_file_size'), 10) || 50 * 1024 * 1024);
      }
      
      return true;
    } catch (error) {
      console.error('Failed to validate config:', error);
      return false;
    }
  }
}

// Initialize singleton instance
ConfigManager.instance = null;

module.exports = { ConfigManager };
