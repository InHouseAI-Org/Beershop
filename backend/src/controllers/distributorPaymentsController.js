const pool = require('../config/database');
const db = require('../models/data');

/**
 * Get distributor ledger (orders + payments) with date range support
 * Query params: start_date, end_date (optional, defaults to all time)
 */
const getDistributorLedger = async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params; // distributor ID
    const { start_date, end_date } = req.query;
    const organisationId = req.user.organisationId;

    if (!organisationId) {
      return res.status(400).json({ error: 'Organisation ID required' });
    }

    // Verify distributor belongs to organization
    const distributor = await db.getDistributorById(id);
    if (!distributor || distributor.organisation_id !== organisationId) {
      return res.status(404).json({ error: 'Distributor not found' });
    }

    // Calculate opening balance for the date range
    // Opening balance = distributor.opening_balance + sum(all transactions before start_date)
    let openingBalance = parseFloat(distributor.opening_balance || 0);

    if (start_date) {
      // Get all transactions (orders + all payment types) before start_date
      const beforeStartQuery = `
        SELECT COALESCE(SUM(debit_amount - credit_amount), 0) as net_change
        FROM distributor_ledger
        WHERE distributor_id = $1
          AND organisation_id = $2
          AND transaction_date < $3
      `;

      const beforeStartResult = await client.query(beforeStartQuery, [id, organisationId, start_date]);
      const netChange = parseFloat(beforeStartResult.rows[0].net_change || 0);
      openingBalance += netChange;
    }

    // Build ledger query with optional date filters
    let ledgerQuery = `
      SELECT * FROM distributor_ledger
      WHERE distributor_id = $1 AND organisation_id = $2
    `;
    const queryParams = [id, organisationId];
    let paramIndex = 3;

    if (start_date) {
      ledgerQuery += ` AND transaction_date >= $${paramIndex}`;
      queryParams.push(start_date);
      paramIndex++;
    }

    if (end_date) {
      ledgerQuery += ` AND transaction_date <= $${paramIndex}`;
      queryParams.push(end_date);
      paramIndex++;
    }

    ledgerQuery += ` ORDER BY transaction_date ASC, created_at ASC`;

    const result = await client.query(ledgerQuery, queryParams);

    // Calculate running balance
    let runningBalance = openingBalance;
    console.log(`[Ledger] Starting with opening balance: ${openingBalance}`);

    const transactionsWithBalance = result.rows.map((transaction, index) => {
      const debit = parseFloat(transaction.debit_amount || transaction.debit || 0);
      const credit = parseFloat(transaction.credit_amount || transaction.credit || 0);
      runningBalance += (debit - credit);

      if (index < 3) {
        console.log(`[Ledger] Transaction ${index + 1}: debit=${debit}, credit=${credit}, running=${runningBalance}`);
      }

      return {
        ...transaction,
        running_balance: runningBalance
      };
    });

    console.log(`[Ledger] Final closing balance: ${runningBalance}`);
    console.log(`[Ledger] Returning ${transactionsWithBalance.length} transactions`);

    res.json({
      openingBalance,
      closingBalance: runningBalance,
      transactions: transactionsWithBalance
    });
  } catch (error) {
    console.error('Error fetching distributor ledger:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

/**
 * Get unpaid bills for a distributor
 */
const getUnpaidBills = async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params; // distributor ID
    const organisationId = req.user.organisationId;

    if (!organisationId) {
      return res.status(400).json({ error: 'Organisation ID required' });
    }

    // Verify distributor belongs to organization
    const distributor = await db.getDistributorById(id);
    if (!distributor || distributor.organisation_id !== organisationId) {
      return res.status(404).json({ error: 'Distributor not found' });
    }

    // Get all orders with bill numbers (exclude orders without bill numbers)
    const ordersQuery = `
      SELECT
        o.id,
        o.order_date,
        o.bill_number,
        (
          SELECT COALESCE(SUM((item->>'total')::DECIMAL), 0)
          FROM jsonb_array_elements(o.order_data) as item
        ) + COALESCE(o.tax, 0) + COALESCE(o.misc, 0) + COALESCE(o.tcs, 0) + COALESCE(o.tds, 0) - COALESCE(o.discount, 0) - COALESCE(o.scheme, 0) as total_amount,
        COALESCE(
          (SELECT SUM(amount) FROM distributor_payments WHERE order_id = o.id),
          0
        ) as paid_amount
      FROM orders o
      WHERE o.distributor_id = $1 AND o.organisation_id = $2 AND o.bill_number IS NOT NULL
      ORDER BY o.order_date DESC
    `;

    const result = await client.query(ordersQuery, [id, organisationId]);

    // Calculate remaining amount for each order
    const bills = result.rows.map(row => ({
      ...row,
      remaining_amount: parseFloat(row.total_amount) - parseFloat(row.paid_amount),
      is_fully_paid: parseFloat(row.total_amount) - parseFloat(row.paid_amount) <= 0
    }));

    res.json(bills);
  } catch (error) {
    console.error('Error fetching unpaid bills:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

/**
 * Get opening balance payment limit for a distributor
 * Returns the maximum amount that can be paid as "opening_balance_payment"
 * Formula: opening_balance + sum(orders without bill_number)
 */
const getOpeningBalanceLimit = async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params; // distributor ID
    const organisationId = req.user.organisationId;

    if (!organisationId) {
      return res.status(400).json({ error: 'Organisation ID required' });
    }

    // Verify distributor belongs to organization
    const distributor = await db.getDistributorById(id);
    if (!distributor || distributor.organisation_id !== organisationId) {
      return res.status(404).json({ error: 'Distributor not found' });
    }

    // Get sum of all orders without bill numbers
    const unloggedOrdersQuery = `
      SELECT COALESCE(SUM(
        (
          SELECT COALESCE(SUM((item->>'total')::DECIMAL), 0)
          FROM jsonb_array_elements(o.order_data) as item
        ) + COALESCE(o.tax, 0) + COALESCE(o.misc, 0) + COALESCE(o.tcs, 0) + COALESCE(o.tds, 0) - COALESCE(o.discount, 0) - COALESCE(o.scheme, 0)
      ), 0) as unlogged_total
      FROM orders o
      WHERE o.distributor_id = $1
        AND o.organisation_id = $2
        AND o.bill_number IS NULL
    `;

    const unloggedResult = await client.query(unloggedOrdersQuery, [id, organisationId]);
    const unloggedTotal = parseFloat(unloggedResult.rows[0].unlogged_total || 0);

    // Get sum of all opening_balance_payment type payments already made
    const paidAgainstOpeningQuery = `
      SELECT COALESCE(SUM(amount), 0) as total_paid
      FROM distributor_payments
      WHERE distributor_id = $1
        AND organisation_id = $2
        AND payment_type = 'opening_balance_payment'
    `;

    const paidResult = await client.query(paidAgainstOpeningQuery, [id, organisationId]);
    const totalPaid = parseFloat(paidResult.rows[0].total_paid || 0);

    const openingBalance = parseFloat(distributor.opening_balance || 0);
    const maxLimit = openingBalance + unloggedTotal;
    const remainingLimit = maxLimit - totalPaid;

    console.log(`[Opening Balance Limit] Distributor ID: ${id}`);
    console.log(`[Opening Balance Limit] Opening Balance: ${openingBalance}`);
    console.log(`[Opening Balance Limit] Unlogged Orders Total: ${unloggedTotal}`);
    console.log(`[Opening Balance Limit] Total Paid (opening_balance_payment): ${totalPaid}`);
    console.log(`[Opening Balance Limit] Max Limit: ${maxLimit}`);
    console.log(`[Opening Balance Limit] Remaining Limit: ${remainingLimit}`);

    res.json({
      opening_balance: openingBalance,
      unlogged_orders_total: unloggedTotal,
      max_limit: maxLimit,
      total_paid: totalPaid,
      remaining_limit: Math.max(0, remainingLimit)
    });
  } catch (error) {
    console.error('Error fetching opening balance limit:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

/**
 * Make payment towards a bill or advance
 */
const makePayment = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { distributorId, paymentType, amount, paymentFrom, billNumber, orderId, notes, paymentDate } = req.body;
    const organisationId = req.user.organisationId;
    const createdBy = req.user.id;

    // Validate required fields
    if (!distributorId || !paymentType || !amount || !paymentFrom) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Distributor ID, payment type, amount, and payment source are required'
      });
    }

    // Validate payment type
    if (!['order_payment', 'advance', 'opening_balance_payment'].includes(paymentType)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Payment type must be "order_payment", "advance", or "opening_balance_payment"'
      });
    }

    // Validate payment source
    if (!['cash_balance', 'bank_balance', 'gala_balance'].includes(paymentFrom)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Payment source must be cash_balance, bank_balance, or gala_balance'
      });
    }

    const paymentAmount = parseFloat(amount);
    if (paymentAmount <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Amount must be greater than 0' });
    }

    // Verify distributor belongs to organization
    const distributor = await db.getDistributorById(distributorId, client);
    if (!distributor || distributor.organisation_id !== organisationId) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Distributor not found' });
    }

    // Validate opening_balance_payment doesn't exceed limit
    if (paymentType === 'opening_balance_payment') {
      // Calculate limit: opening_balance + sum(orders without bill_number)
      const unloggedOrdersQuery = `
        SELECT COALESCE(SUM(
          (
            SELECT COALESCE(SUM((item->>'total')::DECIMAL), 0)
            FROM jsonb_array_elements(o.order_data) as item
          ) + COALESCE(o.tax, 0) + COALESCE(o.misc, 0) + COALESCE(o.tcs, 0) + COALESCE(o.tds, 0) - COALESCE(o.discount, 0) - COALESCE(o.scheme, 0)
        ), 0) as unlogged_total
        FROM orders o
        WHERE o.distributor_id = $1
          AND o.organisation_id = $2
          AND o.bill_number IS NULL
      `;

      const unloggedResult = await client.query(unloggedOrdersQuery, [distributorId, organisationId]);
      const unloggedTotal = parseFloat(unloggedResult.rows[0].unlogged_total || 0);

      // Get sum of all opening_balance_payment type payments already made
      const paidAgainstOpeningQuery = `
        SELECT COALESCE(SUM(amount), 0) as total_paid
        FROM distributor_payments
        WHERE distributor_id = $1
          AND organisation_id = $2
          AND payment_type = 'opening_balance_payment'
      `;

      const paidResult = await client.query(paidAgainstOpeningQuery, [distributorId, organisationId]);
      const totalPaid = parseFloat(paidResult.rows[0].total_paid || 0);

      const openingBalance = parseFloat(distributor.opening_balance || 0);
      const maxLimit = openingBalance + unloggedTotal;
      const remainingLimit = maxLimit - totalPaid;

      if (paymentAmount > remainingLimit) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Payment exceeds opening balance limit. Maximum allowed: ₹${remainingLimit.toFixed(2)} (Opening Balance: ₹${openingBalance.toFixed(2)} + Unlogged Orders: ₹${unloggedTotal.toFixed(2)} - Already Paid: ₹${totalPaid.toFixed(2)})`
        });
      }
    }

    // Check if sufficient balance available
    const orgBalances = await db.getOrganisationBalances(organisationId, client);
    let currentBalance = parseFloat(orgBalances[paymentFrom.replace('_balance', '_balance')] || 0);

    if (paymentAmount > currentBalance) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Insufficient balance. Available: ₹${currentBalance.toFixed(2)}, Required: ₹${paymentAmount.toFixed(2)}`
      });
    }

    // Insert payment record
    const insertQuery = `
      INSERT INTO distributor_payments (
        organisation_id, distributor_id, order_id, payment_type,
        amount, payment_from, bill_number, payment_date, notes, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *
    `;

    const values = [
      organisationId,
      distributorId,
      orderId || null,
      paymentType,
      paymentAmount,
      paymentFrom,
      billNumber || null,
      paymentDate || null,
      notes || null,
      createdBy
    ];

    const result = await client.query(insertQuery, values);
    const paymentRecord = result.rows[0];

    // Create balance_transaction entry
    const username = req.user.username;
    const effectivePaymentDate = paymentDate || new Date().toISOString().split('T')[0];

    await client.query(
      `INSERT INTO balance_transactions (
        organisation_id, transaction_type, account,
        debit_amount, credit_amount, transaction_date,
        description, notes, reference_id, reference_table, created_by_username
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        organisationId,
        'distributor_payment',
        paymentFrom,
        paymentAmount,
        0,
        effectivePaymentDate,
        `Payment to ${distributor.name} - ₹${paymentAmount} (${paymentType})`,
        notes,
        paymentRecord.id,
        'distributor_payments',
        username
      ]
    );

    // Deduct from organization balance
    const balanceUpdate = {};
    balanceUpdate[paymentFrom.replace('_balance', 'Balance')] = -paymentAmount;
    await db.incrementOrganisationBalances(organisationId, balanceUpdate, client);

    // The trigger will automatically update distributor.amount_outstanding

    // Get updated distributor
    const updatedDistributor = await db.getDistributorById(distributorId, client);

    await client.query('COMMIT');

    res.status(201).json({
      message: 'Payment recorded successfully',
      payment: result.rows[0],
      distributor: updatedDistributor,
      newBalance: currentBalance - paymentAmount
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error making payment:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

/**
 * Get all payments for a distributor
 */
const getPaymentHistory = async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params; // distributor ID
    const organisationId = req.user.organisationId;

    if (!organisationId) {
      return res.status(400).json({ error: 'Organisation ID required' });
    }

    // Verify distributor belongs to organization
    const distributor = await db.getDistributorById(id);
    if (!distributor || distributor.organisation_id !== organisationId) {
      return res.status(404).json({ error: 'Distributor not found' });
    }

    const query = `
      SELECT
        dp.*,
        o.order_date,
        a.username as created_by_name
      FROM distributor_payments dp
      LEFT JOIN orders o ON dp.order_id = o.id
      LEFT JOIN admins a ON dp.created_by = a.id
      WHERE dp.distributor_id = $1 AND dp.organisation_id = $2
      ORDER BY dp.payment_date DESC, dp.created_at DESC
    `;

    const result = await client.query(query, [id, organisationId]);

    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching payment history:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

/**
 * Delete a distributor payment
 * Refunds the payment amount to organization balance and updates distributor outstanding
 */
const deletePayment = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { id } = req.params; // payment ID
    const organisationId = req.user.organisationId;

    if (!organisationId) {
      return res.status(400).json({ error: 'Organisation ID required' });
    }

    // Get payment record to restore balance
    const paymentQuery = 'SELECT * FROM distributor_payments WHERE id = $1 AND organisation_id = $2';
    const paymentResult = await client.query(paymentQuery, [id, organisationId]);

    if (paymentResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Payment not found' });
    }

    const payment = paymentResult.rows[0];

    console.log(`[Delete Payment] Deleting payment ID: ${id}, Amount: ₹${payment.amount}, From: ${payment.payment_from}`);

    // Delete balance_transaction record
    await client.query(
      'DELETE FROM balance_transactions WHERE reference_id = $1 AND reference_table = $2',
      [id, 'distributor_payments']
    );

    // Delete payment record
    await client.query('DELETE FROM distributor_payments WHERE id = $1', [id]);

    // Restore balance (add back what was deducted)
    const balanceUpdate = {};
    const balanceField = payment.payment_from.replace('_balance', 'Balance');
    balanceUpdate[balanceField] = parseFloat(payment.amount);
    await db.incrementOrganisationBalances(organisationId, balanceUpdate, client);

    console.log(`[Delete Payment] Restored ₹${payment.amount} to ${payment.payment_from}`);

    // Get updated distributor (trigger will automatically recalculate amount_outstanding)
    const updatedDistributor = await db.getDistributorById(payment.distributor_id, client);

    await client.query('COMMIT');

    res.json({
      message: 'Payment deleted successfully',
      refundedAmount: parseFloat(payment.amount),
      refundedTo: payment.payment_from,
      distributor: updatedDistributor
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error deleting payment:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

module.exports = {
  getDistributorLedger,
  getUnpaidBills,
  getOpeningBalanceLimit,
  makePayment,
  getPaymentHistory,
  deletePayment
};
