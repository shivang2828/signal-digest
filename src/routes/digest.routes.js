const { Router } = require('express');
const digest = require('../controllers/digest.controller');
const validateDigestQuery = require('../middleware/validateDigest');

const router = Router();
router.get('/', validateDigestQuery, digest.show);

module.exports = router;
