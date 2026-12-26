const db = require('../models/data');
const pool = require('../config/database');

// Create new expense
const createExpense = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { expenseName, description, expenseFrom, expenseAmount, date } = req.body;
    const organisationId = req.user.organisationId;
    const username = req.user.username;

    if (!expenseName || !expenseFrom || !expenseAmount) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Please provide expenseName, expenseFrom, and expenseAmount'
      });
    }

    // Validate expenseFrom enum
    const validExpenseFrom = ['cash_balance', 'bank_balance', 'gala_balance'];
    if (!validExpenseFrom.includes(expenseFrom)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'expenseFrom must be one of: cash_balance, bank_balance, gala_balance'
      });
    }

    // Validate expenseAmount is positive
    const amount = parseFloat(expenseAmount);
    if (amount <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'expenseAmount must be greater than 0' });
    }

    // Get current organisation balances to check if sufficient funds are available
    const orgBalances = await db.getOrganisationBalances(organisationId, client);
    if (!orgBalances) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Organisation not found' });
    }

    // Check if sufficient balance is available
    let currentBalance = 0;
    let balanceName = '';
    if (expenseFrom === 'cash_balance') {
      currentBalance = parseFloat(orgBalances.cash_balance || 0);
      balanceName = 'Cash Balance';
    } else if (expenseFrom === 'bank_balance') {
      currentBalance = parseFloat(orgBalances.bank_balance || 0);
      balanceName = 'Bank Balance';
    } else if (expenseFrom === 'gala_balance') {
      currentBalance = parseFloat(orgBalances.gala_balance || 0);
      balanceName = 'Gala Balance';
    }

    if (amount > currentBalance) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Insufficient ${balanceName}. Available: ₹${currentBalance.toFixed(2)}, Required: ₹${amount.toFixed(2)}`
      });
    }

    const expense = await db.createExpense({
      organisationId,
      expenseName,
      description,
      expenseFrom,
      expenseAmount: amount,
      date
    }, client);

    // Create balance_transaction entry
    await client.query(
      `INSERT INTO balance_transactions (
        organisation_id, transaction_type, account,
        debit_amount, credit_amount, transaction_date,
        description, reference_id, reference_table, created_by_username
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        organisationId,
        'expense',
        expenseFrom,
        amount,
        0,
        date || new Date().toISOString().split('T')[0],
        `${expenseName}${description ? ' - ' + description : ''}`,
        expense.id,
        'expenses',
        username
      ]
    );

    // Deduct expense amount from the selected balance
    const balanceUpdate = {};
    if (expenseFrom === 'cash_balance') {
      balanceUpdate.cashBalance = -amount;
    } else if (expenseFrom === 'bank_balance') {
      balanceUpdate.bankBalance = -amount;
    } else if (expenseFrom === 'gala_balance') {
      balanceUpdate.galaBalance = -amount;
    }
    await db.incrementOrganisationBalances(organisationId, balanceUpdate, client);

    await client.query('COMMIT');
    res.status(201).json({
      ...expense,
      previousBalance: currentBalance,
      newBalance: currentBalance - amount
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

// Get all expenses for an organisation
const getExpenses = async (req, res) => {
  try {
    const organisationId = req.user.organisationId;
    const expenses = await db.getExpensesByOrganisationId(organisationId);
    res.json(expenses);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get single expense
const getExpenseById = async (req, res) => {
  try {
    const { id } = req.params;
    const expense = await db.getExpenseById(id);

    if (!expense) {
      return res.status(404).json({ error: 'Expense not found' });
    }

    if (expense.organisation_id !== req.user.organisationId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json(expense);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Update expense
const updateExpense = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { id } = req.params;
    const { expenseName, description, expenseFrom, expenseAmount, date } = req.body;
    const organisationId = req.user.organisationId;
    const username = req.user.username;

    // Get the existing expense first
    const existingExpense = await db.getExpenseById(id, client);
    if (!existingExpense) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Expense not found' });
    }

    // Check if expense belongs to user's organisation
    if (existingExpense.organisation_id !== organisationId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Access denied' });
    }

    const updates = {};
    if (expenseName) updates.expenseName = expenseName;
    if (description !== undefined) updates.description = description;
    if (date) updates.date = date;

    // Handle balance changes if expenseFrom or expenseAmount changed
    const oldAmount = parseFloat(existingExpense.expense_amount || 0);
    const oldFrom = existingExpense.expense_from;
    const newAmount = expenseAmount !== undefined ? parseFloat(expenseAmount) : oldAmount;
    const newFrom = expenseFrom || oldFrom;

    // Validate new values
    if (expenseFrom) {
      const validExpenseFrom = ['cash_balance', 'bank_balance', 'gala_balance'];
      if (!validExpenseFrom.includes(expenseFrom)) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: 'expenseFrom must be one of: cash_balance, bank_balance, gala_balance'
        });
      }
      updates.expenseFrom = expenseFrom;
    }
    if (expenseAmount !== undefined) {
      if (newAmount <= 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'expenseAmount must be greater than 0' });
      }
      updates.expenseAmount = newAmount;
    }

    // If amount or source changed, update balances
    if (expenseAmount !== undefined || expenseFrom) {
      // Get current organisation balances
      const orgBalances = await db.getOrganisationBalances(organisationId, client);
      if (!orgBalances) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Organisation not found' });
      }

      // First, add back the old expense amount to the old balance
      const addBackUpdate = {};
      if (oldFrom === 'cash_balance') {
        addBackUpdate.cashBalance = oldAmount;
      } else if (oldFrom === 'bank_balance') {
        addBackUpdate.bankBalance = oldAmount;
      } else if (oldFrom === 'gala_balance') {
        addBackUpdate.galaBalance = oldAmount;
      }
      await db.incrementOrganisationBalances(organisationId, addBackUpdate, client);

      // Get updated balances
      const updatedOrgBalances = await db.getOrganisationBalances(organisationId, client);

      // Check if sufficient balance for new expense
      let currentBalance = 0;
      let balanceName = '';
      if (newFrom === 'cash_balance') {
        currentBalance = parseFloat(updatedOrgBalances.cash_balance || 0);
        balanceName = 'Cash Balance';
      } else if (newFrom === 'bank_balance') {
        currentBalance = parseFloat(updatedOrgBalances.bank_balance || 0);
        balanceName = 'Bank Balance';
      } else if (newFrom === 'gala_balance') {
        currentBalance = parseFloat(updatedOrgBalances.gala_balance || 0);
        balanceName = 'Gala Balance';
      }

      if (newAmount > currentBalance) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Insufficient ${balanceName}. Available: ₹${currentBalance.toFixed(2)}, Required: ₹${newAmount.toFixed(2)}`
        });
      }

      // Deduct new expense amount from the new balance
      const deductUpdate = {};
      if (newFrom === 'cash_balance') {
        deductUpdate.cashBalance = -newAmount;
      } else if (newFrom === 'bank_balance') {
        deductUpdate.bankBalance = -newAmount;
      } else if (newFrom === 'gala_balance') {
        deductUpdate.galaBalance = -newAmount;
      }
      await db.incrementOrganisationBalances(organisationId, deductUpdate, client);

      // Delete old balance_transaction entry and create new one
      await client.query(
        `DELETE FROM balance_transactions
         WHERE reference_id = $1 AND reference_table = 'expenses'`,
        [id]
      );

      await client.query(
        `INSERT INTO balance_transactions (
          organisation_id, transaction_type, account,
          debit_amount, credit_amount, transaction_date,
          description, reference_id, reference_table, created_by_username
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          organisationId,
          'expense',
          newFrom,
          newAmount,
          0,
          date || existingExpense.date,
          `${expenseName || existingExpense.expense_name}${(description !== undefined ? description : existingExpense.description) ? ' - ' + (description !== undefined ? description : existingExpense.description) : ''}`,
          id,
          'expenses',
          username
        ]
      );
    } else if (expenseName || description !== undefined || date) {
      await client.query(
        `UPDATE balance_transactions
         SET transaction_date = $1,
             description = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE reference_id = $3 AND reference_table = 'expenses'`,
        [
          date || existingExpense.date,
          `${expenseName || existingExpense.expense_name}${(description !== undefined ? description : existingExpense.description) ? ' - ' + (description !== undefined ? description : existingExpense.description) : ''}`,
          id
        ]
      );
    }

    const updatedExpense = await db.updateExpense(id, updates, client);

    await client.query('COMMIT');
    res.json(updatedExpense);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

// Delete expense
const deleteExpense = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { id } = req.params;
    const organisationId = req.user.organisationId;

    // Get the existing expense first to refund the balance
    const existingExpense = await db.getExpenseById(id, client);
    if (!existingExpense) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Expense not found' });
    }

    // Check if expense belongs to user's organisation
    if (existingExpense.organisation_id !== organisationId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Access denied' });
    }

    // Delete balance_transaction entry (could be 'expenses' or linked via recurring_expense_payments)
    await client.query(
      `DELETE FROM balance_transactions
       WHERE (reference_id = $1 AND reference_table = 'expenses')
          OR (reference_table = 'recurring_expense_payments' AND reference_id IN (
                SELECT id FROM recurring_expense_payments WHERE expense_id = $1
              ))`,
      [id]
    );

    // Add back the expense amount to the balance before deleting
    const amount = parseFloat(existingExpense.expense_amount || 0);
    const expenseFrom = existingExpense.expense_from;

    const balanceUpdate = {};
    if (expenseFrom === 'cash_balance') {
      balanceUpdate.cashBalance = amount;
    } else if (expenseFrom === 'bank_balance') {
      balanceUpdate.bankBalance = amount;
    } else if (expenseFrom === 'gala_balance') {
      balanceUpdate.galaBalance = amount;
    }
    await db.incrementOrganisationBalances(organisationId, balanceUpdate, client);

    const success = await db.deleteExpense(id, client);

    if (!success) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Expense not found' });
    }

    await client.query('COMMIT');
    res.json({ message: 'Expense deleted successfully' });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

module.exports = {
  createExpense,
  getExpenses,
  getExpenseById,
  updateExpense,
  deleteExpense
};
