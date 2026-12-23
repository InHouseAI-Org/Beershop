const db = require('../models/data');
const { createTimer } = require('../utils/timing');

const getAllDistributors = async (req, res) => {
  const timer = createTimer('GET /api/distributors');
  try {
    const organisationId = req.user.organisationId;

    if (!organisationId) {
      return res.status(400).json({ error: 'Organisation ID required' });
    }

    const distributors = await timer.measureDb(() => db.getDistributorsByOrganisationId(organisationId));
    timer.finish();
    res.json(distributors);
  } catch (error) {
    timer.finish();
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  }
};

const getDistributor = async (req, res) => {
  try {
    const { id } = req.params;
    const distributor = await db.getDistributorById(id);

    if (!distributor) {
      return res.status(404).json({ error: 'Distributor not found' });
    }

    // Check if distributor belongs to user's organisation
    if (distributor.organisation_id !== req.user.organisationId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json(distributor);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  }
};

const createDistributor = async (req, res) => {
  try {
    const { name, amountOutstanding, openingBalance } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Please provide name' });
    }

    const organisationId = req.user.organisationId;

    // Check for duplicate distributor name in same organization
    const existingDistributors = await db.getDistributorsByOrganisationId(organisationId);
    const duplicate = existingDistributors.find(
      d => d.name.toLowerCase().trim() === name.toLowerCase().trim()
    );

    if (duplicate) {
      return res.status(409).json({
        error: 'A distributor with this name already exists in your organization | इस नाम का वितरक पहले से मौजूद है'
      });
    }

    const newDistributor = await db.createDistributor({
      organisationId,
      name,
      amountOutstanding: amountOutstanding || 0,
      openingBalance: openingBalance || 0
    });

    res.status(201).json(newDistributor);
  } catch (error) {
    console.error(error);
    // Check for database unique constraint violation
    if (error.code === '23505' && error.constraint === 'unique_distributor_name_per_org') {
      return res.status(409).json({
        error: 'A distributor with this name already exists in your organization | इस नाम का वितरक पहले से मौजूद है'
      });
    }
    res.status(500).json({ error: 'Server error' });
  }
};

const updateDistributor = async (req, res) => {
  try {
    const { id } = req.params;
    const { name } = req.body;

    const distributor = await db.getDistributorById(id);

    if (!distributor) {
      return res.status(404).json({ error: 'Distributor not found' });
    }

    // Check if distributor belongs to user's organisation
    if (distributor.organisation_id !== req.user.organisationId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Check for duplicate name if name is being updated
    if (name !== undefined && name.toLowerCase().trim() !== distributor.name.toLowerCase().trim()) {
      const existingDistributors = await db.getDistributorsByOrganisationId(req.user.organisationId);
      const duplicate = existingDistributors.find(
        d => d.id !== id && d.name.toLowerCase().trim() === name.toLowerCase().trim()
      );

      if (duplicate) {
        return res.status(409).json({
          error: 'A distributor with this name already exists in your organization | इस नाम का वितरक पहले से मौजूद है'
        });
      }
    }

    // Only allow updating name - amountOutstanding is automatically managed
    const updates = {};
    if (name !== undefined) updates.name = name;

    const updatedDistributor = await db.updateDistributor(id, updates);
    res.json(updatedDistributor);
  } catch (error) {
    console.error(error);
    // Check for database unique constraint violation
    if (error.code === '23505' && error.constraint === 'unique_distributor_name_per_org') {
      return res.status(409).json({
        error: 'A distributor with this name already exists in your organization | इस नाम का वितरक पहले से मौजूद है'
      });
    }
    res.status(500).json({ error: 'Server error' });
  }
};

const deleteDistributor = async (req, res) => {
  try {
    const { id } = req.params;

    const distributor = await db.getDistributorById(id);

    if (!distributor) {
      return res.status(404).json({ error: 'Distributor not found' });
    }

    // Check if distributor belongs to user's organisation
    if (distributor.organisation_id !== req.user.organisationId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await db.deleteDistributor(id);
    res.json({ message: 'Distributor deleted successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  }
};

const payDistributor = async (req, res) => {
  const pool = require('../config/database');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { distributorId, amountPaid, paidFrom, paymentDate } = req.body;

    if (!distributorId || !amountPaid || !paidFrom) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Distributor ID, amount paid, and payment source are required' });
    }

    // Validate paidFrom enum
    const validPaidFrom = ['cash_balance', 'bank_balance', 'gala_balance'];
    if (!validPaidFrom.includes(paidFrom)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'paidFrom must be one of: cash_balance, bank_balance, gala_balance'
      });
    }

    const amount = parseFloat(amountPaid);
    if (amount <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Amount paid must be greater than 0' });
    }

    const distributor = await db.getDistributorById(distributorId, client);

    if (!distributor) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Distributor not found' });
    }

    // Check if distributor belongs to user's organisation
    if (distributor.organisation_id !== req.user.organisationId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Access denied' });
    }

    const currentOutstanding = parseFloat(distributor.amount_outstanding || 0);

    if (amount > currentOutstanding) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Amount paid (₹${amount.toFixed(2)}) cannot exceed outstanding (₹${currentOutstanding.toFixed(2)})`
      });
    }

    // Get current organisation balances to check if sufficient funds are available
    const orgBalances = await db.getOrganisationBalances(req.user.organisationId, client);
    if (!orgBalances) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Organisation not found' });
    }

    // Check if sufficient balance is available
    let currentBalance = 0;
    let balanceName = '';
    if (paidFrom === 'cash_balance') {
      currentBalance = parseFloat(orgBalances.cash_balance || 0);
      balanceName = 'Cash Balance';
    } else if (paidFrom === 'bank_balance') {
      currentBalance = parseFloat(orgBalances.bank_balance || 0);
      balanceName = 'Bank Balance';
    } else if (paidFrom === 'gala_balance') {
      currentBalance = parseFloat(orgBalances.gala_balance || 0);
      balanceName = 'Gala Balance';
    }

    if (amount > currentBalance) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Insufficient ${balanceName}. Available: ₹${currentBalance.toFixed(2)}, Required: ₹${amount.toFixed(2)}`
      });
    }

    const effectiveDate = paymentDate || new Date().toISOString().split('T')[0];

    // IMPORTANT: Use NEW distributor_payments table, not old payment_history
    // The database trigger will automatically update distributor.amount_outstanding
    const insertQuery = `
      INSERT INTO distributor_payments (
        organisation_id, distributor_id, payment_type, amount, payment_from, payment_date, created_by, notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `;

    const paymentResult = await client.query(insertQuery, [
      req.user.organisationId,
      distributorId,
      'advance', // Treat as advance since no bill number specified in old API
      amount,
      paidFrom,
      effectiveDate,
      req.user.id,
      'Recorded via distributor payment'
    ]);

    const paymentRecord = paymentResult.rows[0];

    // Record balance_transaction entry so Balance Ledger stays in sync
    await client.query(
      `INSERT INTO balance_transactions (
        organisation_id, transaction_type, account,
        debit_amount, credit_amount, transaction_date,
        description, notes, reference_id, reference_table, created_by_username
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        req.user.organisationId,
        'distributor_payment',
        paidFrom,
        amount,
        0,
        effectiveDate,
        `Payment to ${distributor.name} - ₹${amount} (advance)`,
        null,
        paymentRecord.id,
        'distributor_payments',
        req.user.username
      ]
    );

    // Deduct payment amount from the selected balance
    const balanceUpdate = {};
    if (paidFrom === 'cash_balance') {
      balanceUpdate.cashBalance = -amount;
    } else if (paidFrom === 'bank_balance') {
      balanceUpdate.bankBalance = -amount;
    } else if (paidFrom === 'gala_balance') {
      balanceUpdate.galaBalance = -amount;
    }
    await db.incrementOrganisationBalances(req.user.organisationId, balanceUpdate, client);

    // Trigger will auto-update distributor.amount_outstanding
    // Fetch updated distributor to get new outstanding
    const updatedDistributor = await db.getDistributorById(distributorId, client);
    const newOutstanding = parseFloat(updatedDistributor.amount_outstanding || 0);

    await client.query('COMMIT');
    res.json({
      message: 'Payment recorded successfully',
      distributor: updatedDistributor,
      amountPaid: amount,
      previousOutstanding: currentOutstanding,
      newOutstanding: newOutstanding,
      paidFrom: paidFrom,
      newBalance: currentBalance - amount
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error recording distributor payment:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

const getDistributorPaymentHistory = async (req, res) => {
  try {
    const organisationId = req.user.organisationId;

    if (!organisationId) {
      return res.status(400).json({ error: 'Organisation ID required' });
    }

    const history = await db.getDistributorPaymentHistoryByOrganisation(organisationId);
    res.json(history);
  } catch (error) {
    console.error('Error fetching distributor payment history:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

const getDistributorHistory = async (req, res) => {
  try {
    const { id } = req.params;
    const distributor = await db.getDistributorById(id);

    if (!distributor) {
      return res.status(404).json({ error: 'Distributor not found' });
    }

    // Check if distributor belongs to user's organisation
    if (distributor.organisation_id !== req.user.organisationId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const history = await db.getDistributorPaymentHistoryByDistributor(id);
    res.json(history);
  } catch (error) {
    console.error('Error fetching distributor history:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

module.exports = { getAllDistributors, getDistributor, createDistributor, updateDistributor, deleteDistributor, payDistributor, getDistributorPaymentHistory, getDistributorHistory };
