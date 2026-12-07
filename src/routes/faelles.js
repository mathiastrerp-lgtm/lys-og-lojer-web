'use strict';

// Hjælpere, som flere af rutefilerne bruger.

// Databasen hører til appen og hentes fra den aktuelle forespørgsel.
const db = (req) => req.app.locals.db;

module.exports = { db };
