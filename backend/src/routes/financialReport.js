const express = require('express');
const router = express.Router();
const { getFinancialReport } = require('../controllers/financialReportController');
const { authMiddleware, adminOnly } = require('../middleware/auth');

router.use(authMiddleware);
router.use(adminOnly);

router.get('/', getFinancialReport);

module.exports = router;
