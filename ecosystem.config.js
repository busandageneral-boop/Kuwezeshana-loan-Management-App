// PM2 (keeps the app running on a VPS): pm2 start ecosystem.config.js && pm2 save
module.exports = { apps: [{ name: 'kuwezeshana', script: 'server.js', instances: 1, autorestart: true, max_memory_restart: '400M', env: { NODE_ENV: 'production' } }] };
