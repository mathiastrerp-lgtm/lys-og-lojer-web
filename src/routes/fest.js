'use strict';
const express = require('express');

// Pakkefinderen »Find pynt til min fest« (/fest) er taget ud: siden handler om sæsonpynt til private, butikker og
// virksomheder. Gamle links og bogmærker sender videre til tilbudsformularen.
module.exports = function festRoutes() {
  const r = express.Router();
  r.get('/fest', (req, res) => res.redirect(301, '/tilbud'));
  return r;
};
