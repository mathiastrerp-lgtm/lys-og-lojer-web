'use strict';
const { createApp } = require('./src/app');

const port = Number(process.env.PORT || 3000);
const app = createApp();

if (!app.locals.adminPassword) {
  console.warn('[advarsel] ADMIN_PASSWORD er ikke sat – administrationen kan ikke bruges, før den er sat.');
}

app.listen(port, () => {
  console.log(`Lys og Løjer kører på http://localhost:${port}`);
});
