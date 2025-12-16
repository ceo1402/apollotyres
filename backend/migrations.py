"""
Apollo Tyres Vision System - Database Migration Module
======================================================

Simple migration system for SQLite that:
- Tracks schema versions
- Applies migrations in order
- Supports rollback
- Handles existing data gracefully
"""

import os
import sqlite3
import json
from datetime import datetime
from typing import List, Dict, Any, Optional, Callable
from dataclasses import dataclass

from logger import setup_logger

logger = setup_logger("apollo.migrations")

DATABASE_PATH = os.path.join(os.path.dirname(__file__), "apollo.db")


@dataclass
class Migration:
    """Represents a database migration"""
    version: int
    name: str
    up: str  # SQL to apply migration
    down: str  # SQL to rollback migration
    

# Migration definitions - add new migrations here
MIGRATIONS: List[Migration] = [
    Migration(
        version=1,
        name="initial_schema",
        up="""
            -- Users table
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT DEFAULT 'viewer',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                last_login TIMESTAMP
            );
            
            -- Detections table
            CREATE TABLE IF NOT EXISTS detections (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                tyre_id TEXT,
                plc_instruction TEXT,
                detection_result TEXT,
                confidence REAL,
                marks_detected INTEGER,
                marks_expected INTEGER,
                defects_found TEXT,
                image_path TEXT,
                processing_time_ms REAL,
                sent_to_plc INTEGER DEFAULT 0,
                metadata TEXT
            );
            
            -- System logs table
            CREATE TABLE IF NOT EXISTS system_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                level TEXT,
                message TEXT,
                source TEXT
            );
            
            -- Sessions table
            CREATE TABLE IF NOT EXISTS sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                token TEXT UNIQUE NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                expires_at TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id)
            );
            
            -- Calibration profiles table
            CREATE TABLE IF NOT EXISTS calibration_profiles (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT,
                is_active INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                version INTEGER DEFAULT 1,
                auto_calibrated INTEGER DEFAULT 0,
                camera_distance_from_tyre REAL DEFAULT 300,
                camera_angle REAL DEFAULT 90,
                camera_fov REAL DEFAULT 60,
                camera_reference_image_path TEXT,
                camera_marked_position_x REAL,
                camera_marked_position_y REAL,
                paint_diameter_mm REAL DEFAULT 12,
                paint_diameter_tolerance_mm REAL DEFAULT 1.5,
                paint_circularity_threshold REAL DEFAULT 0.85,
                paint_fill_completeness_percent REAL DEFAULT 90,
                paint_color_tolerance_hue REAL DEFAULT 15,
                paint_color_tolerance_saturation REAL DEFAULT 30,
                paint_min_contrast_ratio REAL DEFAULT 3.0,
                quality_edge_sharpness_min REAL DEFAULT 0.7,
                quality_bleed_tolerance_percent REAL DEFAULT 5,
                quality_position_accuracy_mm REAL DEFAULT 2,
                quality_size_variance_percent REAL DEFAULT 15,
                color_calibration TEXT
            );
            
            -- Calibration samples table
            CREATE TABLE IF NOT EXISTS calibration_samples (
                id TEXT PRIMARY KEY,
                profile_id TEXT NOT NULL,
                sample_type TEXT NOT NULL,
                image_path TEXT NOT NULL,
                uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                analyzed INTEGER DEFAULT 0,
                analysis_result TEXT,
                FOREIGN KEY (profile_id) REFERENCES calibration_profiles(id) ON DELETE CASCADE
            );
            
            -- PLC logs table
            CREATE TABLE IF NOT EXISTS plc_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                direction TEXT,
                message_type TEXT,
                payload TEXT,
                response TEXT,
                success INTEGER
            );
            
            -- Allowed defects table
            CREATE TABLE IF NOT EXISTS allowed_defects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                defect_type TEXT NOT NULL,
                defect_value REAL,
                tolerance_adjustment REAL,
                description TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                created_by TEXT
            );
            
            -- System settings table
            CREATE TABLE IF NOT EXISTS system_settings (
                key TEXT PRIMARY KEY,
                value TEXT,
                description TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """,
        down="""
            DROP TABLE IF EXISTS system_settings;
            DROP TABLE IF EXISTS allowed_defects;
            DROP TABLE IF EXISTS plc_logs;
            DROP TABLE IF EXISTS calibration_samples;
            DROP TABLE IF EXISTS calibration_profiles;
            DROP TABLE IF EXISTS sessions;
            DROP TABLE IF EXISTS system_logs;
            DROP TABLE IF EXISTS detections;
            DROP TABLE IF EXISTS users;
        """
    ),
    Migration(
        version=2,
        name="add_rate_limiting",
        up="""
            -- Rate limiting table
            CREATE TABLE IF NOT EXISTS rate_limits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_ip TEXT NOT NULL,
                endpoint TEXT NOT NULL,
                request_count INTEGER DEFAULT 1,
                window_start TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(client_ip, endpoint)
            );
            
            CREATE INDEX IF NOT EXISTS idx_rate_limits_ip_endpoint 
            ON rate_limits(client_ip, endpoint);
            
            CREATE INDEX IF NOT EXISTS idx_rate_limits_window 
            ON rate_limits(window_start);
        """,
        down="""
            DROP INDEX IF EXISTS idx_rate_limits_window;
            DROP INDEX IF EXISTS idx_rate_limits_ip_endpoint;
            DROP TABLE IF EXISTS rate_limits;
        """
    ),
    Migration(
        version=3,
        name="add_cached_state",
        up="""
            -- Cached state for offline mode
            CREATE TABLE IF NOT EXISTS cached_state (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                expires_at TIMESTAMP
            );
            
            CREATE INDEX IF NOT EXISTS idx_cached_state_expires 
            ON cached_state(expires_at);
        """,
        down="""
            DROP INDEX IF EXISTS idx_cached_state_expires;
            DROP TABLE IF EXISTS cached_state;
        """
    ),
    Migration(
        version=4,
        name="add_video_settings",
        up="""
            -- Video stream settings
            INSERT OR IGNORE INTO system_settings (key, value, description) 
            VALUES ('video_quality', '80', 'JPEG quality for video stream (1-100)');
            
            INSERT OR IGNORE INTO system_settings (key, value, description) 
            VALUES ('video_fps', '15', 'Target FPS for video stream');
            
            INSERT OR IGNORE INTO system_settings (key, value, description) 
            VALUES ('video_resolution', '720p', 'Video stream resolution (480p, 720p, 1080p)');
            
            INSERT OR IGNORE INTO system_settings (key, value, description) 
            VALUES ('adaptive_quality', 'true', 'Enable adaptive quality based on client bandwidth');
        """,
        down="""
            DELETE FROM system_settings WHERE key IN (
                'video_quality', 'video_fps', 'video_resolution', 'adaptive_quality'
            );
        """
    ),
    Migration(
        version=5,
        name="add_detection_indexes",
        up="""
            -- Performance indexes for detections
            CREATE INDEX IF NOT EXISTS idx_detections_timestamp 
            ON detections(timestamp);
            
            CREATE INDEX IF NOT EXISTS idx_detections_result 
            ON detections(detection_result);
            
            CREATE INDEX IF NOT EXISTS idx_detections_tyre_id 
            ON detections(tyre_id);
            
            -- Performance indexes for logs
            CREATE INDEX IF NOT EXISTS idx_system_logs_timestamp 
            ON system_logs(timestamp);
            
            CREATE INDEX IF NOT EXISTS idx_system_logs_level 
            ON system_logs(level);
        """,
        down="""
            DROP INDEX IF EXISTS idx_system_logs_level;
            DROP INDEX IF EXISTS idx_system_logs_timestamp;
            DROP INDEX IF EXISTS idx_detections_tyre_id;
            DROP INDEX IF EXISTS idx_detections_result;
            DROP INDEX IF EXISTS idx_detections_timestamp;
        """
    ),
]


def get_connection() -> sqlite3.Connection:
    """Get database connection with proper settings"""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")  # Better concurrent access
    return conn


def ensure_migrations_table(conn: sqlite3.Connection):
    """Create migrations tracking table if it doesn't exist"""
    conn.execute("""
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    conn.commit()


def get_current_version(conn: sqlite3.Connection) -> int:
    """Get the current schema version"""
    try:
        cursor = conn.execute(
            "SELECT MAX(version) as version FROM schema_migrations"
        )
        row = cursor.fetchone()
        return row["version"] if row and row["version"] else 0
    except sqlite3.OperationalError:
        return 0


def get_applied_migrations(conn: sqlite3.Connection) -> List[int]:
    """Get list of applied migration versions"""
    try:
        cursor = conn.execute(
            "SELECT version FROM schema_migrations ORDER BY version"
        )
        return [row["version"] for row in cursor.fetchall()]
    except sqlite3.OperationalError:
        return []


def apply_migration(conn: sqlite3.Connection, migration: Migration) -> bool:
    """Apply a single migration"""
    logger.info(f"Applying migration v{migration.version}: {migration.name}")
    
    try:
        # Execute migration SQL
        conn.executescript(migration.up)
        
        # Record migration
        conn.execute(
            "INSERT INTO schema_migrations (version, name) VALUES (?, ?)",
            (migration.version, migration.name)
        )
        conn.commit()
        
        logger.info(f"Migration v{migration.version} applied successfully")
        return True
        
    except Exception as e:
        conn.rollback()
        logger.error(f"Migration v{migration.version} failed: {e}")
        raise


def rollback_migration(conn: sqlite3.Connection, migration: Migration) -> bool:
    """Rollback a single migration"""
    logger.info(f"Rolling back migration v{migration.version}: {migration.name}")
    
    try:
        # Execute rollback SQL
        conn.executescript(migration.down)
        
        # Remove migration record
        conn.execute(
            "DELETE FROM schema_migrations WHERE version = ?",
            (migration.version,)
        )
        conn.commit()
        
        logger.info(f"Migration v{migration.version} rolled back successfully")
        return True
        
    except Exception as e:
        conn.rollback()
        logger.error(f"Rollback of v{migration.version} failed: {e}")
        raise


def migrate(target_version: Optional[int] = None) -> Dict[str, Any]:
    """
    Run all pending migrations up to target_version.
    If target_version is None, run all migrations.
    
    Returns:
        Dict with migration results
    """
    conn = get_connection()
    ensure_migrations_table(conn)
    
    current_version = get_current_version(conn)
    applied = get_applied_migrations(conn)
    
    if target_version is None:
        target_version = max(m.version for m in MIGRATIONS)
    
    results = {
        "initial_version": current_version,
        "target_version": target_version,
        "migrations_applied": [],
        "migrations_rolled_back": [],
        "final_version": current_version,
        "success": True,
        "error": None
    }
    
    try:
        if target_version > current_version:
            # Apply migrations forward
            for migration in sorted(MIGRATIONS, key=lambda m: m.version):
                if migration.version > current_version and migration.version <= target_version:
                    if migration.version not in applied:
                        apply_migration(conn, migration)
                        results["migrations_applied"].append(migration.version)
        
        elif target_version < current_version:
            # Rollback migrations
            for migration in sorted(MIGRATIONS, key=lambda m: m.version, reverse=True):
                if migration.version <= current_version and migration.version > target_version:
                    if migration.version in applied:
                        rollback_migration(conn, migration)
                        results["migrations_rolled_back"].append(migration.version)
        
        results["final_version"] = get_current_version(conn)
        
    except Exception as e:
        results["success"] = False
        results["error"] = str(e)
        logger.error(f"Migration failed: {e}")
    
    finally:
        conn.close()
    
    return results


def check_migrations() -> Dict[str, Any]:
    """
    Check migration status without applying anything.
    
    Returns:
        Dict with current status and pending migrations
    """
    conn = get_connection()
    ensure_migrations_table(conn)
    
    current_version = get_current_version(conn)
    applied = get_applied_migrations(conn)
    
    pending = [
        {"version": m.version, "name": m.name}
        for m in MIGRATIONS
        if m.version not in applied
    ]
    
    conn.close()
    
    return {
        "current_version": current_version,
        "latest_version": max(m.version for m in MIGRATIONS) if MIGRATIONS else 0,
        "applied_migrations": applied,
        "pending_migrations": pending,
        "is_up_to_date": len(pending) == 0
    }


def init_database():
    """
    Initialize database and run all migrations.
    Call this on application startup.
    """
    logger.info("Initializing database...")
    
    status = check_migrations()
    logger.info(f"Current schema version: {status['current_version']}")
    
    if not status["is_up_to_date"]:
        logger.info(f"Found {len(status['pending_migrations'])} pending migrations")
        result = migrate()
        
        if result["success"]:
            logger.info(f"Database migrated to version {result['final_version']}")
        else:
            logger.error(f"Migration failed: {result['error']}")
            raise RuntimeError(f"Database migration failed: {result['error']}")
    else:
        logger.info("Database schema is up to date")
    
    # Insert default settings if not present
    _insert_default_settings()
    
    return status


def _insert_default_settings():
    """Insert default system settings if they don't exist"""
    conn = get_connection()
    
    default_settings = [
        ('auto_delete_enabled', 'true', 'Enable automatic deletion of old data'),
        ('auto_delete_threshold_gb', '200', 'Threshold in GB to trigger auto-deletion'),
        ('auto_delete_days_to_keep', '30', 'Days of data to retain'),
        ('notification_email', '', 'Email for system notifications'),
        ('plc_timeout_seconds', '5', 'PLC communication timeout'),
        ('camera_warmup_frames', '10', 'Frames to skip on camera startup'),
        ('inspection_retry_count', '2', 'Number of inspection retries on failure'),
        ('export_format', 'csv', 'Default data export format'),
        ('log_retention_days', '90', 'Days to retain system logs'),
        ('heartbeat_timeout_seconds', '3', 'Seconds before heartbeat timeout alert'),
    ]
    
    for key, value, desc in default_settings:
        conn.execute("""
            INSERT OR IGNORE INTO system_settings (key, value, description) 
            VALUES (?, ?, ?)
        """, (key, value, desc))
    
    conn.commit()
    conn.close()


if __name__ == "__main__":
    import sys
    
    if len(sys.argv) > 1:
        command = sys.argv[1]
        
        if command == "status":
            status = check_migrations()
            print(json.dumps(status, indent=2))
        
        elif command == "migrate":
            target = int(sys.argv[2]) if len(sys.argv) > 2 else None
            result = migrate(target)
            print(json.dumps(result, indent=2))
        
        elif command == "rollback":
            if len(sys.argv) < 3:
                print("Usage: python migrations.py rollback <version>")
                sys.exit(1)
            target = int(sys.argv[2])
            result = migrate(target)
            print(json.dumps(result, indent=2))
        
        else:
            print(f"Unknown command: {command}")
            print("Usage: python migrations.py [status|migrate|rollback <version>]")
            sys.exit(1)
    else:
        # Default: run migrations
        init_database()
