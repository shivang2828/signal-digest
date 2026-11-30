const { Router } = require('express');
const signals = require('../controllers/signal.controller');
const { validateSignal, validateListQuery, validateId } = require('../middleware/validateSignal');

const router = Router();
router.post('/', validateSignal, signals.create);
router.get('/', validateListQuery, signals.list);
router.get('/:id', validateId, signals.get);

module.exports = router;
