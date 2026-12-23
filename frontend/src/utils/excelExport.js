import * as XLSX from 'xlsx';

const round2 = (num) => Math.round((Number(num || 0) + Number.EPSILON) * 100) / 100;

/**
 * Export Monthly Financial Report (Summary, Daily Breakdown, Itemized Expenses, Cash & Balances)
 * to a multi-sheet .xlsx Excel workbook.
 */
export const exportFinancialReportToExcel = (reportData, monthLabel) => {
  const { organisationName, selectedMonth, summary, cashSummary, dailyRows, expenseItems } = reportData;

  const wb = XLSX.utils.book_new();

  // Sheet 1: Summary
  const summarySheetData = [
    ['Financial Report - Expenses, Profit & Total Cash'],
    ['Organisation', organisationName || 'Beershop'],
    ['Period', monthLabel],
    ['Generated On', new Date().toLocaleString()],
    [],
    ['INCOME & PROFIT SUMMARY', 'Amount (INR)'],
    ['Product Sales Revenue', round2(summary.productSales)],
    ['Extra Sales (Chakhna / Bag)', round2(summary.extraSales)],
    ['Miscellaneous Income', round2(summary.miscIncome)],
    ['Total Revenue', round2(summary.totalRevenue)],
    ['Cost of Goods Sold (COGS)', round2(summary.cogs)],
    ['Gross Profit (Revenue - COGS)', round2(summary.grossProfit)],
    [],
    ['EXPENSES SUMMARY', 'Amount (INR)'],
    ['Daily Expenses (Sales)', round2(summary.dailyExpenses)],
    ['General & Recurring Expenses', round2(summary.generalExpenses)],
    ['Prepaid Expenses Amortized', round2(summary.prepaidAmortized)],
    ['Total Expenses', round2(summary.totalExpenses)],
    [],
    ['NET PROFIT', 'Amount (INR)'],
    ['Net Profit (Gross Profit - Total Expenses)', round2(summary.netProfit)],
    ['Profit Margin (%)', `${round2(summary.profitMarginPct)}%`],
    [],
    ['CASH & COLLECTION SUMMARY', 'Amount (INR)'],
    ['Sales Cash Collected', round2(summary.cashCollected)],
    ['Sales UPI Collected', round2(summary.upiCollected)],
    ['Total Sales Cash + UPI Collection', round2(summary.totalCashCollection)],
    ['Credit Given (Sales)', round2(summary.creditGiven)],
    ['Credit Collected on Shop', round2(summary.creditCollectedOnShop)],
    ['Regular Credit Collected', round2(summary.regularCreditCollected)],
    ['Distributor Payments Paid', round2(summary.distributorPaymentsPaid)],
    ['Month Closing Cash + Bank + Gala', round2(cashSummary.totals.closingBalance)],
    ['Current Live Cash + Bank + Gala', round2(cashSummary.totals.liveBalance)]
  ];

  const summaryWs = XLSX.utils.aoa_to_sheet(summarySheetData);
  summaryWs['!cols'] = [{ wch: 42 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Summary');

  // Sheet 2: Daily Breakdown
  const dailyHeader = [
    'Date',
    'Product Sales (INR)',
    'Extra Sales (INR)',
    'Misc Income (INR)',
    'Total Revenue (INR)',
    'COGS (INR)',
    'Gross Profit (INR)',
    'Daily Expenses (INR)',
    'General & Recurring Exp (INR)',
    'Prepaid Amortized (INR)',
    'Total Expenses (INR)',
    'Net Profit (INR)',
    'Cash Collected (INR)',
    'UPI Collected (INR)',
    'Total Collection (INR)',
    'Credit Given (INR)'
  ];

  const dailyBody = dailyRows.map((row) => [
    row.date,
    round2(row.productSales),
    round2(row.extraSales),
    round2(row.miscIncome),
    round2(row.totalRevenue),
    round2(row.cogs),
    round2(row.grossProfit),
    round2(row.dailyExpenses),
    round2(row.generalExpenses),
    round2(row.prepaidAmortized),
    round2(row.totalExpenses),
    round2(row.netProfit),
    round2(row.cashCollected),
    round2(row.upiCollected),
    round2(row.totalCashCollection),
    round2(row.creditGiven)
  ]);

  const dailyTotals = [
    'TOTAL',
    round2(summary.productSales),
    round2(summary.extraSales),
    round2(summary.miscIncome),
    round2(summary.totalRevenue),
    round2(summary.cogs),
    round2(summary.grossProfit),
    round2(summary.dailyExpenses),
    round2(summary.generalExpenses),
    round2(summary.prepaidAmortized),
    round2(summary.totalExpenses),
    round2(summary.netProfit),
    round2(summary.cashCollected),
    round2(summary.upiCollected),
    round2(summary.totalCashCollection),
    round2(summary.creditGiven)
  ];

  const dailyWs = XLSX.utils.aoa_to_sheet([dailyHeader, ...dailyBody, dailyTotals]);
  dailyWs['!cols'] = [
    { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 16 },
    { wch: 18 }, { wch: 14 }, { wch: 16 }, { wch: 18 },
    { wch: 24 }, { wch: 20 }, { wch: 18 }, { wch: 16 },
    { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 16 }
  ];
  XLSX.utils.book_append_sheet(wb, dailyWs, 'Daily Breakdown');

  // Sheet 3: Itemized Expenses
  const expHeader = ['Date', 'Expense Name', 'Category', 'Paid From', 'Description', 'Amount (INR)'];
  const expBody = expenseItems.map((item) => [
    item.date,
    item.name,
    item.category,
    item.paidFrom,
    item.description || '-',
    round2(item.amount)
  ]);
  const expTotals = ['TOTAL', '', '', '', `${expenseItems.length} items`, round2(summary.totalExpenses)];

  const expWs = XLSX.utils.aoa_to_sheet([expHeader, ...expBody, expTotals]);
  expWs['!cols'] = [
    { wch: 14 }, { wch: 30 }, { wch: 22 }, { wch: 20 }, { wch: 36 }, { wch: 16 }
  ];
  XLSX.utils.book_append_sheet(wb, expWs, 'Itemized Expenses');

  // Sheet 4: Cash & Balances
  const cashHeader = [
    'Account',
    'Opening Balance (INR)',
    'Inflows / Credits (INR)',
    'Outflows / Debits (INR)',
    'Net Change (INR)',
    'Month Closing Balance (INR)',
    'Current Live Balance (INR)'
  ];
  const cashBody = cashSummary.accounts.map((acc) => [
    acc.label,
    round2(acc.openingBalance),
    round2(acc.inflows),
    round2(acc.outflows),
    round2(acc.netChange),
    round2(acc.closingBalance),
    round2(acc.liveBalance)
  ]);
  cashBody.push([
    'TOTAL CASH & BALANCES',
    round2(cashSummary.totals.openingBalance),
    round2(cashSummary.totals.inflows),
    round2(cashSummary.totals.outflows),
    round2(cashSummary.totals.netChange),
    round2(cashSummary.totals.closingBalance),
    round2(cashSummary.totals.liveBalance)
  ]);

  const cashWs = XLSX.utils.aoa_to_sheet([cashHeader, ...cashBody]);
  cashWs['!cols'] = [
    { wch: 24 }, { wch: 22 }, { wch: 22 }, { wch: 22 }, { wch: 18 }, { wch: 26 }, { wch: 24 }
  ];
  XLSX.utils.book_append_sheet(wb, cashWs, 'Cash & Balances');

  const safeMonth = (selectedMonth || 'report').replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.writeFile(wb, `Financial_Report_${safeMonth}.xlsx`);
};
