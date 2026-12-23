// Startup file for cPanel's "Setup Node.js App", which loads the app instead of running `npm start`.
import('./src/server.js').then((m) => m.start());
