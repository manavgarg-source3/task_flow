module.exports = {
  apps: [
    {
      name: 'taskflow-backend',
      cwd: __dirname,
      script: 'dist/server.js',
      env: {
        NODE_ENV: 'development',
        PORT: 4001,
      },
      windowsHide: true,
    },
    {
      name: 'taskflow-worker',
      cwd: __dirname,
      script: 'dist/worker.js',
      env: {
        NODE_ENV: 'development',
      },
      windowsHide: true,
    },
    {
      name: 'taskflow-ngrok',
      script: 'C:\\Windows\\System32\\cmd.exe',
      args: '/c ngrok http 4001',
      interpreter: 'none',
      windowsHide: true,
    },
  ],
};
