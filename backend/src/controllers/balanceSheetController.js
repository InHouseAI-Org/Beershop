const pool = require('../config/database');

/**
 * Get balance sheet data for organization
 */
const getBalanceSheet = async (req, res) => {
  const client = await pool.connect();
  try {
    const organisationId = req.user.organisationId;

    if (!organisationId) {
      return res.status(400).json({ error: 'Organisation ID required' });
    }

    // Get organization balances (cash, bank, gala)
    const balancesQuery = `
      SELECT cash_balance, bank_balance, gala_balance
      FROM organisations
      WHERE id = $1
    `;
    const balancesResult = await client.query(balancesQuery, [organisationId]);
    const balances = balancesResult.rows[0] || { cash_balance: 0, bank_balance: 0, gala_balance: 0 };

    // Get inventory value (sum of all inventory items: qty * buy_price)
    // Use buy_price if > 0, otherwise fall back to average_buy_price
    const inventoryQuery = `
      SELECT COALESCE(SUM(i.qty * COALESCE(NULLIF(p.buy_price, 0), p.average_buy_price, 0)), 0) as inventory_value
      FROM inventory i
      JOIN products p ON i.product_id = p.id
      WHERE i.organisation_id = $1
    `;
    const inventoryResult = await client.query(inventoryQuery, [organisationId]);
    const inventoryValue = parseFloat(inventoryResult.rows[0].inventory_value || 0);

    // Get scheme to be availed (sum of all active schemes)
    const schemesQuery = `
      SELECT COALESCE(SUM(scheme_value), 0) as schemes_to_be_availed
      FROM schemes
      WHERE organisation_id = $1
        AND status = 'active'
    `;
    const schemesResult = await client.query(schemesQuery, [organisationId]);
    const schemesToBeAvailed = parseFloat(schemesResult.rows[0].schemes_to_be_availed || 0);

    // Get credit to be collected (sum of credit holders' payable amount)
    const creditQuery = `
      SELECT COALESCE(SUM(amount_payable), 0) as credit_to_collect
      FROM credit_holders
      WHERE organisation_id = $1
    `;
    const creditResult = await client.query(creditQuery, [organisationId]);
    const creditToCollect = parseFloat(creditResult.rows[0].credit_to_collect || 0);

    // Get prepaid expenses value (current asset - amount paid in advance)
    const prepaidExpensesQuery = `
      SELECT COALESCE(SUM(remaining_value), 0) as prepaid_expenses_value
      FROM prepaid_expenses
      WHERE organisation_id = $1
        AND coverage_end_date >= CURRENT_DATE
        AND remaining_value > 0
    `;
    const prepaidExpensesResult = await client.query(prepaidExpensesQuery, [organisationId]);
    const prepaidExpensesValue = parseFloat(prepaidExpensesResult.rows[0].prepaid_expenses_value || 0);

    // Get amount payable to distributors (sum of distributor outstanding)
    const distributorsQuery = `
      SELECT COALESCE(SUM(amount_outstanding), 0) as amount_payable
      FROM distributors
      WHERE organisation_id = $1
    `;
    const distributorsResult = await client.query(distributorsQuery, [organisationId]);
    const amountPayable = parseFloat(distributorsResult.rows[0].amount_payable || 0);

    // Get recurring expenses for current month and remaining financial year without overlap
    // Financial year in India: April 1st to March 31st
    const today = new Date();
    const monthEndUtc = new Date(Date.UTC(today.getFullYear(), today.getMonth() + 1, 0));
    const fyEndYear = today.getMonth() >= 3 ? today.getFullYear() + 1 : today.getFullYear();
    const fyEndUtc = new Date(Date.UTC(fyEndYear, 2, 31));

    const recurringQuery = `
      SELECT
        re.expense_amount,
        re.recurrence_type,
        re.recurrence_frequency,
        re.next_due_date
      FROM recurring_expenses re
      WHERE re.organisation_id = $1
        AND re.is_active = true
    `;
    const recurringResult = await client.query(recurringQuery, [organisationId]);

    const parseUtcDate = (val) => {
      if (val instanceof Date) {
        return new Date(Date.UTC(val.getFullYear(), val.getMonth(), val.getDate()));
      }
      const [y, m, d] = String(val).split('T')[0].split('-').map(Number);
      return new Date(Date.UTC(y, m - 1, d));
    };

    let monthlyRecurring = 0;
    let yearlyRecurring = 0;

    recurringResult.rows.forEach(expense => {
      const amount = parseFloat(expense.expense_amount || 0);
      const frequency = Math.max(1, parseInt(expense.recurrence_frequency || 1, 10));
      if (!expense.next_due_date || amount <= 0) return;

      let occ = parseUtcDate(expense.next_due_date);
      let iterations = 0;

      while (occ <= fyEndUtc && iterations < 500) {
        if (occ <= monthEndUtc) {
          // Due in current month (or overdue unpaid from earlier)
          monthlyRecurring += amount;
        } else {
          // Due in remaining months of financial year after current month
          yearlyRecurring += amount;
        }

        if (expense.recurrence_type === 'weekly') {
          occ.setUTCDate(occ.getUTCDate() + (7 * frequency));
        } else if (expense.recurrence_type === 'monthly') {
          occ.setUTCMonth(occ.getUTCMonth() + frequency);
        } else if (expense.recurrence_type === 'yearly') {
          occ.setUTCFullYear(occ.getUTCFullYear() + frequency);
        } else {
          break;
        }
        iterations++;
      }
    });

    // Calculate totals
    const totalAssets =
      inventoryValue +
      schemesToBeAvailed +
      parseFloat(balances.bank_balance || 0) +
      parseFloat(balances.cash_balance || 0) +
      parseFloat(balances.gala_balance || 0) +
      creditToCollect +
      prepaidExpensesValue;

    const totalLiabilities =
      amountPayable +
      monthlyRecurring +
      yearlyRecurring;

    const netWorth = totalAssets - totalLiabilities;

    res.json({
      assets: {
        inventoryValue,
        schemesToBeAvailed,
        bankBalance: parseFloat(balances.bank_balance || 0),
        cashBalance: parseFloat(balances.cash_balance || 0),
        galaBalance: parseFloat(balances.gala_balance || 0),
        creditToCollect,
        prepaidExpenses: prepaidExpensesValue,
        total: totalAssets
      },
      liabilities: {
        amountPayable,
        monthlyRecurring,
        yearlyRecurring,
        total: totalLiabilities
      },
      netWorth,
      asOfDate: new Date().toISOString().split('T')[0]
    });
  } catch (error) {
    console.error('Error fetching balance sheet:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
};

module.exports = {
  getBalanceSheet
};
