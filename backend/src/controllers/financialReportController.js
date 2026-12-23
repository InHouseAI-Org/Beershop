const pool = require('../config/database');
const { createTimer } = require('../utils/timing');

/**
 * Convert Date or ISO/date string to YYYY-MM-DD using local calendar components
 * without UTC timezone shift.
 */
const toYMD = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const str = String(value);
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const round2 = (num) => Math.round((Number(num || 0) + Number.EPSILON) * 100) / 100;

/**
 * Safely query optional tables that may not exist in older database setups.
 */
const safeQuery = async (client, queryText, params, fallbackRows = []) => {
  try {
    const res = await client.query(queryText, params);
    return res.rows;
  } catch (err) {
    // 42P01 = undefined_table, 42703 = undefined_column
    if (err.code === '42P01' || err.code === '42703') {
      return fallbackRows;
    }
    throw err;
  }
};

const formatPaidFrom = (account) => {
  if (account === 'cash_balance') return 'Cash Balance';
  if (account === 'bank_balance') return 'Bank Balance';
  if (account === 'gala_balance') return 'Gala Balance';
  return account || '-';
};

/**
 * GET /api/financial-report?month=YYYY-MM|all
 * Returns accounting Net Profit, Expenses breakdown, Daily detail rows,
 * Itemized expenses, and Cash/Bank/Gala balance summary for the selected month.
 */
const getFinancialReport = async (req, res) => {
  const timer = createTimer('GET /api/financial-report');
  const client = await pool.connect();

  try {
    const organisationId = req.user.organisationId;
    if (!organisationId) {
      return res.status(400).json({ error: 'Organisation ID required' });
    }

    const requestedMonth = req.query.month ? String(req.query.month).trim() : '';

    // 1. Fetch organisation info & balances
    const orgResult = await client.query(
      `SELECT id, organisation_name,
              cash_balance, bank_balance, gala_balance,
              cash_opening_balance, bank_opening_balance, gala_opening_balance
       FROM organisations
       WHERE id = $1`,
      [organisationId]
    );

    if (orgResult.rows.length === 0) {
      return res.status(404).json({ error: 'Organisation not found' });
    }

    const org = orgResult.rows[0];

    // 2. Discover all months that have financial activity
    const monthsSet = new Set();
    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    monthsSet.add(currentMonthKey);

    const monthDiscoveryQueries = [
      `SELECT DISTINCT TO_CHAR(date, 'YYYY-MM') AS m FROM sales WHERE organisation_id = $1 AND status = 'approved' AND date IS NOT NULL`,
      `SELECT DISTINCT TO_CHAR(date, 'YYYY-MM') AS m FROM expenses WHERE organisation_id = $1 AND date IS NOT NULL`,
      `SELECT DISTINCT TO_CHAR(de.expense_date, 'YYYY-MM') AS m
       FROM daily_expenses de
       LEFT JOIN sales s ON de.sale_id = s.id
       WHERE de.organisation_id = $1 AND (de.sale_id IS NULL OR s.status = 'approved') AND de.expense_date IS NOT NULL`,
      `SELECT DISTINCT TO_CHAR(transaction_date, 'YYYY-MM') AS m FROM miscellaneous_income WHERE organisation_id = $1 AND transaction_date IS NOT NULL`,
      `SELECT DISTINCT TO_CHAR(transaction_date, 'YYYY-MM') AS m FROM balance_transactions WHERE organisation_id = $1 AND transaction_date IS NOT NULL`,
      `SELECT DISTINCT TO_CHAR(amortization_date, 'YYYY-MM') AS m FROM prepaid_expense_amortizations WHERE organisation_id = $1 AND amortization_date IS NOT NULL`
    ];

    for (const q of monthDiscoveryQueries) {
      const rows = await safeQuery(client, q, [organisationId]);
      rows.forEach((r) => {
        if (r.m && /^\d{4}-\d{2}$/.test(r.m)) {
          monthsSet.add(r.m);
        }
      });
    }

    const availableMonths = Array.from(monthsSet).sort((a, b) => b.localeCompare(a));

    let selectedMonth = currentMonthKey;
    if (requestedMonth === 'all') {
      selectedMonth = 'all';
    } else if (/^\d{4}-\d{2}$/.test(requestedMonth)) {
      selectedMonth = requestedMonth;
    } else if (availableMonths.length > 0) {
      selectedMonth = availableMonths[0];
    }

    let startDate = null;
    let endDate = null;
    if (selectedMonth !== 'all') {
      const [year, monthNum] = selectedMonth.split('-').map(Number);
      const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
      startDate = `${year}-${String(monthNum).padStart(2, '0')}-01`;
      endDate = `${year}-${String(monthNum).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    }

    // 3. Fetch products for sale_price & effective buy price (buy_price > 0 else average_buy_price)
    const productsResult = await client.query(
      `SELECT id, product_name, sale_price, buy_price, average_buy_price
       FROM products
       WHERE organisation_id = $1`,
      [organisationId]
    );
    const productMap = new Map();
    productsResult.rows.forEach((p) => {
      const buyPrice = parseFloat(p.buy_price || 0);
      const avgBuyPrice = parseFloat(p.average_buy_price || 0);
      productMap.set(p.id, {
        name: p.product_name,
        salePrice: parseFloat(p.sale_price || 0),
        buyPrice: buyPrice > 0 ? buyPrice : avgBuyPrice
      });
    });

    // 4. Fetch approved sales in range
    let salesQuery = `
      SELECT id, date, sale, cash_collected, upi, miscellaneous, miscellaneous_cash, miscellaneous_upi, credit, credit_taken
      FROM sales
      WHERE organisation_id = $1 AND status = 'approved'
    `;
    const salesParams = [organisationId];
    if (startDate && endDate) {
      salesQuery += ` AND date >= $2 AND date <= $3`;
      salesParams.push(startDate, endDate);
    }
    salesQuery += ` ORDER BY date ASC, created_at ASC`;
    const salesRows = (await client.query(salesQuery, salesParams)).rows;

    // 5. Fetch daily expenses (only from approved sales or standalone)
    let dailyExpQuery = `
      SELECT de.id, de.sale_id, de.name, de.description, de.amount, de.expense_date
      FROM daily_expenses de
      LEFT JOIN sales s ON de.sale_id = s.id
      WHERE de.organisation_id = $1
        AND (de.sale_id IS NULL OR s.status = 'approved')
    `;
    const dailyExpParams = [organisationId];
    if (startDate && endDate) {
      dailyExpQuery += ` AND de.expense_date >= $2 AND de.expense_date <= $3`;
      dailyExpParams.push(startDate, endDate);
    }
    dailyExpQuery += ` ORDER BY de.expense_date ASC, de.created_at ASC`;
    const dailyExpRows = (await client.query(dailyExpQuery, dailyExpParams)).rows;

    // 6. Fetch general expenses (including recurring expense payments which write into expenses)
    let genExpQuery = `
      SELECT e.id, e.expense_name, e.description, e.expense_from, e.expense_amount, e.date,
             CASE WHEN rep.id IS NOT NULL THEN true ELSE false END AS is_recurring
      FROM expenses e
      LEFT JOIN recurring_expense_payments rep ON rep.expense_id = e.id
      WHERE e.organisation_id = $1
    `;
    const genExpParams = [organisationId];
    if (startDate && endDate) {
      genExpQuery += ` AND e.date >= $2 AND e.date <= $3`;
      genExpParams.push(startDate, endDate);
    }
    genExpQuery += ` ORDER BY e.date ASC, e.created_at ASC`;
    const genExpRows = await safeQuery(client, genExpQuery, genExpParams, null);

    // Fallback if recurring_expense_payments table doesn't exist
    let finalGenExpRows = genExpRows;
    if (genExpRows === null) {
      let plainExpQuery = `
        SELECT id, expense_name, description, expense_from, expense_amount, date, false AS is_recurring
        FROM expenses
        WHERE organisation_id = $1
      `;
      if (startDate && endDate) {
        plainExpQuery += ` AND date >= $2 AND date <= $3`;
      }
      plainExpQuery += ` ORDER BY date ASC, created_at ASC`;
      finalGenExpRows = (await client.query(plainExpQuery, genExpParams)).rows;
    }

    // 7. Fetch prepaid expense amortizations (non-cash recognized periodic expense)
    let prepaidAmortQuery = `
      SELECT pea.id, pea.amortization_date, pea.amount, pea.period_number,
             pea.period_start_date, pea.period_end_date,
             re.expense_name AS recurring_name
      FROM prepaid_expense_amortizations pea
      JOIN prepaid_expenses pe ON pea.prepaid_expense_id = pe.id
      JOIN recurring_expenses re ON pe.recurring_expense_id = re.id
      WHERE pea.organisation_id = $1
    `;
    const prepaidParams = [organisationId];
    if (startDate && endDate) {
      prepaidAmortQuery += ` AND pea.amortization_date >= $2 AND pea.amortization_date <= $3`;
      prepaidParams.push(startDate, endDate);
    }
    prepaidAmortQuery += ` ORDER BY pea.amortization_date ASC`;
    const prepaidAmortRows = await safeQuery(client, prepaidAmortQuery, prepaidParams);

    // 8. Fetch miscellaneous income
    let miscIncomeQuery = `
      SELECT id, name, description, amount, account, transaction_date
      FROM miscellaneous_income
      WHERE organisation_id = $1
    `;
    const miscParams = [organisationId];
    if (startDate && endDate) {
      miscIncomeQuery += ` AND transaction_date >= $2 AND transaction_date <= $3`;
      miscParams.push(startDate, endDate);
    }
    miscIncomeQuery += ` ORDER BY transaction_date ASC, created_at ASC`;
    const miscIncomeRows = await safeQuery(client, miscIncomeQuery, miscParams);

    // 9. Fetch balance account summary (opening, inflows, outflows, closing for selected period)
    const accounts = ['cash_balance', 'bank_balance', 'gala_balance'];
    const baseOpening = {
      cash_balance: parseFloat(org.cash_opening_balance || 0),
      bank_balance: parseFloat(org.bank_opening_balance || 0),
      gala_balance: parseFloat(org.gala_opening_balance || 0)
    };
    const liveCurrent = {
      cash_balance: parseFloat(org.cash_balance || 0),
      bank_balance: parseFloat(org.bank_balance || 0),
      gala_balance: parseFloat(org.gala_balance || 0)
    };

    const openingByAccount = { ...baseOpening };
    if (startDate) {
      const beforeRows = await safeQuery(
        client,
        `SELECT account, COALESCE(SUM(credit_amount - debit_amount), 0) AS net_change
         FROM balance_transactions
         WHERE organisation_id = $1 AND transaction_date < $2
         GROUP BY account`,
        [organisationId, startDate]
      );
      beforeRows.forEach((r) => {
        if (openingByAccount.hasOwnProperty(r.account)) {
          openingByAccount[r.account] += parseFloat(r.net_change || 0);
        }
      });
    }

    let periodTxnQuery = `
      SELECT account,
             COALESCE(SUM(credit_amount), 0) AS inflows,
             COALESCE(SUM(debit_amount), 0) AS outflows
      FROM balance_transactions
      WHERE organisation_id = $1
    `;
    const periodTxnParams = [organisationId];
    if (startDate && endDate) {
      periodTxnQuery += ` AND transaction_date >= $2 AND transaction_date <= $3`;
      periodTxnParams.push(startDate, endDate);
    }
    periodTxnQuery += ` GROUP BY account`;
    const periodTxnRows = await safeQuery(client, periodTxnQuery, periodTxnParams);

    const periodMovementByAccount = {
      cash_balance: { inflows: 0, outflows: 0 },
      bank_balance: { inflows: 0, outflows: 0 },
      gala_balance: { inflows: 0, outflows: 0 }
    };
    periodTxnRows.forEach((r) => {
      if (periodMovementByAccount[r.account]) {
        periodMovementByAccount[r.account] = {
          inflows: parseFloat(r.inflows || 0),
          outflows: parseFloat(r.outflows || 0)
        };
      }
    });

    const cashSummaryAccounts = accounts.map((acc) => {
      const opening = openingByAccount[acc];
      const inflows = periodMovementByAccount[acc].inflows;
      const outflows = periodMovementByAccount[acc].outflows;
      const netChange = inflows - outflows;
      const closing = opening + netChange;
      return {
        account: acc,
        label: formatPaidFrom(acc),
        openingBalance: round2(opening),
        inflows: round2(inflows),
        outflows: round2(outflows),
        netChange: round2(netChange),
        closingBalance: round2(closing),
        liveBalance: round2(liveCurrent[acc])
      };
    });

    const cashTotals = cashSummaryAccounts.reduce(
      (acc, row) => {
        acc.openingBalance = round2(acc.openingBalance + row.openingBalance);
        acc.inflows = round2(acc.inflows + row.inflows);
        acc.outflows = round2(acc.outflows + row.outflows);
        acc.netChange = round2(acc.netChange + row.netChange);
        acc.closingBalance = round2(acc.closingBalance + row.closingBalance);
        acc.liveBalance = round2(acc.liveBalance + row.liveBalance);
        return acc;
      },
      { openingBalance: 0, inflows: 0, outflows: 0, netChange: 0, closingBalance: 0, liveBalance: 0 }
    );

    // 10. Aggregate daily financial rows & itemized expenses
    const dailyMap = new Map();
    const ensureDay = (dateKey) => {
      if (!dailyMap.has(dateKey)) {
        dailyMap.set(dateKey, {
          date: dateKey,
          productSales: 0,
          extraSales: 0,
          miscIncome: 0,
          totalRevenue: 0,
          cogs: 0,
          grossProfit: 0,
          dailyExpenses: 0,
          generalExpenses: 0,
          prepaidAmortized: 0,
          totalExpenses: 0,
          netProfit: 0,
          cashCollected: 0,
          upiCollected: 0,
          totalCashCollection: 0,
          creditGiven: 0,
          creditCollectedOnShop: 0
        });
      }
      return dailyMap.get(dateKey);
    };

    // Process approved sales
    salesRows.forEach((sale) => {
      const dateKey = toYMD(sale.date);
      if (!dateKey) return;
      const day = ensureDay(dateKey);

      let saleRevenue = 0;
      let saleCogs = 0;
      if (Array.isArray(sale.sale)) {
        sale.sale.forEach((item) => {
          const qty = parseFloat(item.sale || 0);
          if (!qty) return;
          const prod = productMap.get(item.product_id);
          if (prod) {
            saleRevenue += qty * prod.salePrice;
            saleCogs += qty * prod.buyPrice;
          }
        });
      }

      const miscCash = parseFloat(sale.miscellaneous_cash || 0);
      const miscUpi = parseFloat(sale.miscellaneous_upi || 0);
      const fallbackMisc = (miscCash === 0 && miscUpi === 0) ? parseFloat(sale.miscellaneous || 0) : 0;
      const extraSales = miscCash + miscUpi + fallbackMisc;

      const creditGiven = Array.isArray(sale.credit)
        ? sale.credit.reduce((sum, c) => sum + parseFloat(c.creditgiven || 0), 0)
        : 0;

      const creditCollectedOnShop = Array.isArray(sale.credit_taken)
        ? sale.credit_taken.reduce((sum, c) => sum + parseFloat(c.amount || 0), 0)
        : 0;

      day.productSales += saleRevenue;
      day.extraSales += extraSales;
      day.cogs += saleCogs;
      day.cashCollected += parseFloat(sale.cash_collected || 0);
      day.upiCollected += parseFloat(sale.upi || 0);
      day.creditGiven += creditGiven;
      day.creditCollectedOnShop += creditCollectedOnShop;
    });

    // Process miscellaneous income
    miscIncomeRows.forEach((inc) => {
      const dateKey = toYMD(inc.transaction_date);
      if (!dateKey) return;
      const day = ensureDay(dateKey);
      day.miscIncome += parseFloat(inc.amount || 0);
    });

    const expenseItems = [];

    // Process daily expenses
    dailyExpRows.forEach((exp) => {
      const dateKey = toYMD(exp.expense_date);
      if (!dateKey) return;
      const amt = parseFloat(exp.amount || 0);
      const day = ensureDay(dateKey);
      day.dailyExpenses += amt;

      expenseItems.push({
        id: `daily-${exp.id}`,
        date: dateKey,
        name: exp.name,
        category: 'Daily Expense (Sales)',
        paidFrom: 'Gala (Daily Sale)',
        description: exp.description || '',
        amount: round2(amt)
      });
    });

    // Process general & recurring expenses
    finalGenExpRows.forEach((exp) => {
      const dateKey = toYMD(exp.date);
      if (!dateKey) return;
      const amt = parseFloat(exp.expense_amount || 0);
      const day = ensureDay(dateKey);
      day.generalExpenses += amt;

      expenseItems.push({
        id: `exp-${exp.id}`,
        date: dateKey,
        name: exp.expense_name,
        category: exp.is_recurring ? 'Recurring Expense' : 'General Expense',
        paidFrom: formatPaidFrom(exp.expense_from),
        description: exp.description || '',
        amount: round2(amt)
      });
    });

    // Process prepaid expense amortizations
    prepaidAmortRows.forEach((amort) => {
      const dateKey = toYMD(amort.amortization_date);
      if (!dateKey) return;
      const amt = parseFloat(amort.amount || 0);
      const day = ensureDay(dateKey);
      day.prepaidAmortized += amt;

      expenseItems.push({
        id: `prepaid-${amort.id}`,
        date: dateKey,
        name: `${amort.recurring_name} (Prepaid Period #${amort.period_number || 1})`,
        category: 'Prepaid Amortized',
        paidFrom: 'Prepaid Asset',
        description: amort.period_start_date && amort.period_end_date
          ? `Coverage: ${toYMD(amort.period_start_date)} to ${toYMD(amort.period_end_date)}`
          : '',
        amount: round2(amt)
      });
    });

    // Sort expense items chronologically by date
    expenseItems.sort((a, b) => a.date.localeCompare(b.date));

    // Finalize per-day totals and compute overall period totals
    const summary = {
      productSales: 0,
      extraSales: 0,
      miscIncome: 0,
      totalRevenue: 0,
      cogs: 0,
      grossProfit: 0,
      dailyExpenses: 0,
      generalExpenses: 0,
      prepaidAmortized: 0,
      totalExpenses: 0,
      netProfit: 0,
      profitMarginPct: 0,
      cashCollected: 0,
      upiCollected: 0,
      totalCashCollection: 0,
      creditGiven: 0,
      creditCollectedOnShop: 0,
      regularCreditCollected: 0,
      distributorPaymentsPaid: 0
    };

    const dailyRows = Array.from(dailyMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((day) => {
        const totalRevenue = day.productSales + day.extraSales + day.miscIncome;
        const grossProfit = totalRevenue - day.cogs;
        const totalExpenses = day.dailyExpenses + day.generalExpenses + day.prepaidAmortized;
        const netProfit = grossProfit - totalExpenses;
        const totalCashCollection = day.cashCollected + day.upiCollected;

        summary.productSales += day.productSales;
        summary.extraSales += day.extraSales;
        summary.miscIncome += day.miscIncome;
        summary.totalRevenue += totalRevenue;
        summary.cogs += day.cogs;
        summary.grossProfit += grossProfit;
        summary.dailyExpenses += day.dailyExpenses;
        summary.generalExpenses += day.generalExpenses;
        summary.prepaidAmortized += day.prepaidAmortized;
        summary.totalExpenses += totalExpenses;
        summary.netProfit += netProfit;
        summary.cashCollected += day.cashCollected;
        summary.upiCollected += day.upiCollected;
        summary.totalCashCollection += totalCashCollection;
        summary.creditGiven += day.creditGiven;
        summary.creditCollectedOnShop += day.creditCollectedOnShop;

        return {
          date: day.date,
          productSales: round2(day.productSales),
          extraSales: round2(day.extraSales),
          miscIncome: round2(day.miscIncome),
          totalRevenue: round2(totalRevenue),
          cogs: round2(day.cogs),
          grossProfit: round2(grossProfit),
          dailyExpenses: round2(day.dailyExpenses),
          generalExpenses: round2(day.generalExpenses),
          prepaidAmortized: round2(day.prepaidAmortized),
          totalExpenses: round2(totalExpenses),
          netProfit: round2(netProfit),
          cashCollected: round2(day.cashCollected),
          upiCollected: round2(day.upiCollected),
          totalCashCollection: round2(totalCashCollection),
          creditGiven: round2(day.creditGiven),
          creditCollectedOnShop: round2(day.creditCollectedOnShop)
        };
      });

    // Additional cash-flow context: regular credit collections & distributor payments
    let regCreditQuery = `
      SELECT COALESCE(SUM(amount_collected), 0) AS total
      FROM credit_collection_history
      WHERE organisation_id = $1
        AND transaction_type = 'collected'
        AND (collection_type IS NULL OR collection_type = 'regular')
    `;
    const regCreditParams = [organisationId];
    if (startDate && endDate) {
      regCreditQuery += ` AND CAST(collected_at AS DATE) >= $2 AND CAST(collected_at AS DATE) <= $3`;
      regCreditParams.push(startDate, endDate);
    }
    const regCreditRows = await safeQuery(client, regCreditQuery, regCreditParams);
    summary.regularCreditCollected = round2(regCreditRows[0]?.total || 0);

    let distPayQuery = `
      SELECT COALESCE(SUM(amount), 0) AS total
      FROM distributor_payments
      WHERE organisation_id = $1
    `;
    const distPayParams = [organisationId];
    if (startDate && endDate) {
      distPayQuery += ` AND payment_date >= $2 AND payment_date <= $3`;
      distPayParams.push(startDate, endDate);
    }
    const distPayRows = await safeQuery(client, distPayQuery, distPayParams);
    summary.distributorPaymentsPaid = round2(distPayRows[0]?.total || 0);

    Object.keys(summary).forEach((k) => {
      if (k !== 'profitMarginPct') {
        summary[k] = round2(summary[k]);
      }
    });
    summary.profitMarginPct = summary.totalRevenue > 0
      ? round2((summary.netProfit / summary.totalRevenue) * 100)
      : 0;

    timer.finish();
    res.json({
      organisationName: org.organisation_name,
      selectedMonth,
      dateRange: { startDate, endDate },
      availableMonths,
      summary,
      cashSummary: {
        accounts: cashSummaryAccounts,
        totals: cashTotals
      },
      dailyRows,
      expenseItems
    });
  } catch (error) {
    timer.finish();
    console.error('Error generating financial report:', error);
    res.status(500).json({ error: 'Failed to generate financial report' });
  } finally {
    client.release();
  }
};

module.exports = { getFinancialReport };
