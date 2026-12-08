'use strict';
const express = require('express');

// Samler de offentlige sider. Hver fil har sit eget område og giver en router tilbage;
// adresserne afprøves i den rækkefølge, filerne står i her.
const OMRAADER = [
  require('./site'),
  require('./katalog'),
  require('./vareside'),
  require('./forespoergsel'),
  require('./soeg'),
  require('./tilbud'),
  require('./fest'),
  require('./erhverv'),
  require('./inspiration'),
];

module.exports = function publicRoutes() {
  const r = express.Router();
  for (const omraade of OMRAADER) r.use(omraade());
  return r;
};
