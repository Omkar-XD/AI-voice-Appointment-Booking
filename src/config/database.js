
const mysql = require("mysql2/promise");

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  charset: "utf8mb4",

  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,

  // Local development only.
  // Prefer TLS or a trusted server public key in production.
  ssl: undefined,
  enableKeepAlive: true,
  allowPublicKeyRetrieval: true,
});

module.exports = pool;
