export const plannerTables = [
    // A shared row serializes planner writes, including decisions based on the absence of a date or setup.
    `CREATE TABLE IF NOT EXISTS planner_write_lock (
        id TINYINT UNSIGNED PRIMARY KEY,
        revision BIGINT UNSIGNED NOT NULL DEFAULT 1
    ) ENGINE=InnoDB`,
    "INSERT IGNORE INTO planner_write_lock (id) VALUES (1)",
    `CREATE TABLE IF NOT EXISTS planner_players (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        discord_id VARCHAR(20) NULL
    ) ENGINE=InnoDB`,
    `CREATE TABLE IF NOT EXISTS planner_characters (
        id CHAR(36) PRIMARY KEY,
        player_id INT UNSIGNED NOT NULL,
        name VARCHAR(25) NOT NULL,
        class_id TINYINT UNSIGNED NOT NULL,
        roles VARCHAR(16) NOT NULL,
        is_main BOOLEAN NOT NULL,
        FOREIGN KEY (player_id) REFERENCES planner_players(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS planner_days (
        day DATE PRIMARY KEY
    ) ENGINE=InnoDB`,
    `CREATE TABLE IF NOT EXISTS planner_attendance (
        day DATE NOT NULL,
        player_id INT UNSIGNED NOT NULL,
        status ENUM('absent', 'attended', 'benched', 'none') NOT NULL,
        character_id CHAR(36),
        character_name VARCHAR(25),
        note TEXT NOT NULL,
        revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
        PRIMARY KEY (day, player_id),
        FOREIGN KEY (day) REFERENCES planner_days(day) ON DELETE CASCADE,
        FOREIGN KEY (player_id) REFERENCES planner_players(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS planner_setups (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        title VARCHAR(120) NOT NULL,
        day DATE NOT NULL,
        start_time TIME NOT NULL DEFAULT '00:00:00',
        group_count TINYINT UNSIGNED NOT NULL,
        locked BOOLEAN NOT NULL DEFAULT 0,
        discord_channel VARCHAR(41) NULL,
        discord_post_id VARCHAR(20) NULL,
        discord_post_revision INT UNSIGNED NULL,
        INDEX (day)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS planner_slots (
        setup_id INT UNSIGNED NOT NULL,
        position TINYINT UNSIGNED NOT NULL,
        player_id INT UNSIGNED NOT NULL,
        character_id CHAR(36) NOT NULL,
        name VARCHAR(25) NOT NULL,
        class_id TINYINT UNSIGNED NOT NULL,
        roles VARCHAR(16) NOT NULL,
        main_name VARCHAR(25),
        role ENUM('tank', 'dps', 'heal') NOT NULL,
        PRIMARY KEY (setup_id, position),
        UNIQUE KEY (setup_id, player_id),
        FOREIGN KEY (setup_id) REFERENCES planner_setups(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];
