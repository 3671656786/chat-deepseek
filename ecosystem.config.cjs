module.exports = {
  apps: [
    {
      name: 'chat-deepseek',
      script: 'server/index.mjs',
      interpreter: process.execPath,
      cwd: __dirname,
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        PORT: process.env.PORT || 3000,
      },
      out_file: 'server/data/pm2-out.log',
      error_file: 'server/data/pm2-error.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
    },
  ],
}
