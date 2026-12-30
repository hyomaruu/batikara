package config

import (
	"fmt"
	"strings"
	"time"

	"github.com/spf13/viper"
)

// Config adalah konfigurasi aplikasi (env/config file via viper).
// Semua nilai punya default yang aman untuk jalan lokal; override via
// environment variable berprefix APP_ atau file config.yaml bila ada.
type Config struct {
	Port         int           `mapstructure:"port" json:"port"`
	Host         string        `mapstructure:"host" json:"host"`
	BaseDomain   string        `mapstructure:"base_domain" json:"base_domain"`
	DataDir      string        `mapstructure:"data_dir" json:"data_dir"`
	RootDir      string        `mapstructure:"root_dir" json:"-"` // lokasi index.html/static; kosong = deteksi cwd
	LogLevel     string        `mapstructure:"log_level" json:"log_level"`
	ShutdownWait time.Duration `mapstructure:"shutdown_wait" json:"shutdown_wait"`
	ReadTimeout  time.Duration `mapstructure:"read_timeout" json:"read_timeout"`
	WriteTimeout time.Duration `mapstructure:"write_timeout" json:"write_timeout"`
	IdleTimeout  time.Duration `mapstructure:"idle_timeout" json:"idle_timeout"`
	WorkerPoll   time.Duration `mapstructure:"worker_poll" json:"worker_poll"`
	WorkerCount  int           `mapstructure:"worker_count" json:"worker_count"`
}

// Load membaca konfigurasi dari env APP_* dan file config opsional.
func Load() (Config, error) {
	v := viper.New()
	v.SetEnvPrefix("APP")
	v.SetEnvKeyReplacer(strings.NewReplacer(".", "_"))
	v.AutomaticEnv()

	v.SetDefault("port", 8080)
	v.SetDefault("host", "")
	v.SetDefault("base_domain", "")
	v.SetDefault("data_dir", ".")
	v.SetDefault("root_dir", "")
	v.SetDefault("log_level", "info")
	v.SetDefault("shutdown_wait", 15*time.Second)
	v.SetDefault("read_timeout", 15*time.Second)
	v.SetDefault("write_timeout", 30*time.Second)
	v.SetDefault("idle_timeout", 60*time.Second)
	v.SetDefault("worker_poll", 2*time.Second)
	v.SetDefault("worker_count", 1)

	cfgFile := v.GetString("config")
	if cfgFile != "" {
		v.SetConfigFile(cfgFile)
		if err := v.ReadInConfig(); err != nil {
			return Config{}, fmt.Errorf("config file: %w", err)
		}
	}

	var cfg Config
	if err := v.Unmarshal(&cfg); err != nil {
		return Config{}, fmt.Errorf("unmarshal config: %w", err)
	}
	if cfg.Port <= 0 || cfg.Port > 65535 {
		return Config{}, fmt.Errorf("port tidak valid: %d", cfg.Port)
	}
	if cfg.WorkerCount < 1 {
		cfg.WorkerCount = 1
	}
	if cfg.WorkerPoll <= 0 {
		cfg.WorkerPoll = 2 * time.Second
	}
	if cfg.ShutdownWait <= 0 {
		cfg.ShutdownWait = 15 * time.Second
	}
	return cfg, nil
}

// Addr mengembalikan alamat listen server.
func (c Config) Addr() string {
	if c.Host == "" {
		return fmt.Sprintf(":%d", c.Port)
	}
	return fmt.Sprintf("%s:%d", c.Host, c.Port)
}

// DataPath mengembalikan path file utama data (data.json di data_dir).
// SQLite (data.db) dibuat di sebelahnya oleh store.
func (c Config) DataPath() string {
	dir := c.DataDir
	if dir == "" {
		dir = "."
	}
	return dir + "/data.json"
}
