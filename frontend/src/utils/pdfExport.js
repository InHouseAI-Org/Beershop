import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  getOrderItemsTotal,
  getEffectiveOrderDiscountPercent,
  calculateOrderGrandTotal,
  formatDiscountHeading
} from './orderDiscount.js';

const formatPdfCurrency = (amount) => {
  const num = parseFloat(amount || 0);
  const absFormatted = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return `${num < 0 ? '-' : ''}Rs. ${absFormatted}`;
};

/**
 * Export credit holder history to PDF
 * @param {Object} creditHolder - The credit holder object
 * @param {Array} history - Array of transaction history records
 */
export const exportCreditHistoryToPDF = (creditHolder, history) => {
  // Create new PDF document
  const doc = new jsPDF();

  // Set document properties
  doc.setProperties({
    title: `Credit History - ${creditHolder.name}`,
    subject: 'Credit Ledger Report',
    author: 'Beershop Management System',
    keywords: 'credit, ledger, history',
    creator: 'Beershop Admin'
  });

  // Add title
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('Credit Ledger Report', 14, 20);

  // Add generation date
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generated on: ${new Date().toLocaleString()}`, 14, 28);

  // Add credit holder details section
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Credit Holder Details', 14, 40);

  // Credit holder info
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  const holderDetails = [
    ['Name:', creditHolder.name],
    ['Phone:', creditHolder.phone || 'N/A'],
    ['Address:', creditHolder.address || 'N/A'],
    ['Current Outstanding:', formatPdfCurrency(creditHolder.amount_payable || 0)]
  ];

  autoTable(doc, {
    startY: 45,
    head: [],
    body: holderDetails,
    theme: 'plain',
    styles: { fontSize: 10 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 50 },
      1: { cellWidth: 130 }
    },
    margin: { left: 14 }
  });

  // Calculate summary statistics
  const totalGiven = history
    .filter(r => (r.transaction_type || 'collected') === 'given')
    .reduce((sum, record) => sum + parseFloat(record.amount_collected), 0);

  const totalCollected = history
    .filter(r => (r.transaction_type || 'collected') === 'collected')
    .reduce((sum, record) => sum + parseFloat(record.amount_collected), 0);

  // Add summary section
  let currentY = doc.lastAutoTable.finalY + 10;
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Summary', 14, currentY);

  currentY += 5;
  const summaryData = [
    ['Total Credit Given:', formatPdfCurrency(totalGiven)],
    ['Total Credit Collected:', formatPdfCurrency(totalCollected)],
    ['Current Outstanding:', formatPdfCurrency(creditHolder.amount_payable || 0)]
  ];

  autoTable(doc, {
    startY: currentY,
    head: [],
    body: summaryData,
    theme: 'plain',
    styles: { fontSize: 10 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 50 },
      1: { cellWidth: 50, fontStyle: 'bold', textColor: [0, 0, 0] }
    },
    margin: { left: 14 }
  });

  // Add transaction history section
  currentY = doc.lastAutoTable.finalY + 15;
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(`Transaction History (${history.length} records)`, 14, currentY);

  // Prepare transaction data
  const transactionData = history.map(record => {
    const transactionType = record.transaction_type || 'collected';
    const isGiven = transactionType === 'given';
    const collectedInDisplay = record.collected_in === 'cash_balance' ? 'Cash' :
      record.collected_in === 'bank_balance' ? 'Bank' :
      record.collected_in === 'gala_balance' ? 'Gala' : '-';

    return [
      new Date(record.collected_at).toLocaleString(),
      isGiven ? 'Credit Given' : 'Credit Collected',
      `${isGiven ? '+' : '-'}${formatPdfCurrency(record.amount_collected)}`,
      !isGiven ? collectedInDisplay : '-',
      formatPdfCurrency(record.previous_outstanding),
      formatPdfCurrency(record.new_outstanding),
      record.collected_by_name || 'Unknown'
    ];
  });

  // Add transaction table
  autoTable(doc, {
    startY: currentY + 5,
    head: [['Date & Time', 'Type', 'Amount', 'Collected In', 'Prev. Balance', 'New Balance', 'User']],
    body: transactionData,
    theme: 'striped',
    headStyles: {
      fillColor: [41, 128, 185],
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 9
    },
    styles: {
      fontSize: 8,
      cellPadding: 3
    },
    columnStyles: {
      0: { cellWidth: 35 },
      1: { cellWidth: 30 },
      2: { cellWidth: 25, halign: 'right' },
      3: { cellWidth: 20, halign: 'center' },
      4: { cellWidth: 25, halign: 'right' },
      5: { cellWidth: 25, halign: 'right' },
      6: { cellWidth: 25 }
    },
    margin: { left: 14, right: 14 },
    didParseCell: function(data) {
      // Color code transaction types
      if (data.column.index === 2 && data.section === 'body') {
        const cellValue = data.cell.text[0];
        if (cellValue.startsWith('+')) {
          data.cell.styles.textColor = [220, 53, 69]; // Red for credit given
        } else if (cellValue.startsWith('-')) {
          data.cell.styles.textColor = [76, 175, 80]; // Green for credit collected
        }
      }
    }
  });

  // Add footer
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `Page ${i} of ${pageCount}`,
      doc.internal.pageSize.width / 2,
      doc.internal.pageSize.height - 10,
      { align: 'center' }
    );
  }

  // Save the PDF
  const fileName = `Credit_History_${creditHolder.name.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`;
  doc.save(fileName);
};

/**
 * Export Monthly Financial Report (Expenses, Profit & Total Cash) to PDF
 */
export const exportFinancialReportToPDF = (reportData, monthLabel) => {
  const doc = new jsPDF({ orientation: 'landscape' });
  const { organisationName, selectedMonth, summary, cashSummary, dailyRows, expenseItems } = reportData;

  doc.setProperties({
    title: `Financial Report - ${monthLabel}`,
    subject: 'Monthly Expenses, Profit & Cash Report',
    author: 'Beershop Management System',
    creator: 'Beershop Admin'
  });

  // Title Header
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text(`Financial Report - ${monthLabel}`, 14, 18);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Organisation: ${organisationName || 'Beershop'} | Period: ${monthLabel} | Generated: ${new Date().toLocaleString()}`,
    14,
    25
  );

  // 1. Executive Financial Summary Table
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text('1. Profit & Cash Summary', 14, 34);

  const summaryRows = [
    ['Product Sales Revenue', formatPdfCurrency(summary.productSales), 'Daily Expenses (Sales)', formatPdfCurrency(summary.dailyExpenses)],
    ['Extra Sales (Chakhna/Bag)', formatPdfCurrency(summary.extraSales), 'General & Recurring Expenses', formatPdfCurrency(summary.generalExpenses)],
    ['Miscellaneous Income', formatPdfCurrency(summary.miscIncome), 'Prepaid Expenses Amortized', formatPdfCurrency(summary.prepaidAmortized)],
    ['Total Revenue', formatPdfCurrency(summary.totalRevenue), 'Total Expenses', formatPdfCurrency(summary.totalExpenses)],
    ['Cost of Goods Sold (COGS)', formatPdfCurrency(summary.cogs), 'Net Profit (Gross - Expenses)', `${formatPdfCurrency(summary.netProfit)} (${summary.profitMarginPct}%)`],
    ['Gross Profit (Revenue - COGS)', formatPdfCurrency(summary.grossProfit), 'Closing Cash + Bank + Gala', formatPdfCurrency(cashSummary.totals.closingBalance)]
  ];

  autoTable(doc, {
    startY: 38,
    head: [['Income & Margin', 'Amount', 'Expenses, Profit & Cash', 'Amount']],
    body: summaryRows,
    theme: 'grid',
    headStyles: { fillColor: [0, 0, 0], textColor: 255, fontStyle: 'bold', fontSize: 9 },
    styles: { fontSize: 9, cellPadding: 3 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 70 },
      1: { halign: 'right', cellWidth: 62 },
      2: { fontStyle: 'bold', cellWidth: 75 },
      3: { halign: 'right', fontStyle: 'bold', cellWidth: 62 }
    },
    margin: { left: 14, right: 14 }
  });

  // 2. Daily Financial Breakdown Table
  let currentY = doc.lastAutoTable.finalY + 10;
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(`2. Daily Financial Breakdown (${dailyRows.length} days)`, 14, currentY);

  const dailyBody = dailyRows.map((row) => [
    row.date,
    formatPdfCurrency(row.productSales),
    formatPdfCurrency(row.extraSales + row.miscIncome),
    formatPdfCurrency(row.totalRevenue),
    formatPdfCurrency(row.cogs),
    formatPdfCurrency(row.dailyExpenses),
    formatPdfCurrency(row.generalExpenses + row.prepaidAmortized),
    formatPdfCurrency(row.totalExpenses),
    formatPdfCurrency(row.netProfit),
    formatPdfCurrency(row.cashCollected),
    formatPdfCurrency(row.upiCollected),
    formatPdfCurrency(row.totalCashCollection)
  ]);

  const dailyTotalsRow = [
    'TOTAL',
    formatPdfCurrency(summary.productSales),
    formatPdfCurrency(summary.extraSales + summary.miscIncome),
    formatPdfCurrency(summary.totalRevenue),
    formatPdfCurrency(summary.cogs),
    formatPdfCurrency(summary.dailyExpenses),
    formatPdfCurrency(summary.generalExpenses + summary.prepaidAmortized),
    formatPdfCurrency(summary.totalExpenses),
    formatPdfCurrency(summary.netProfit),
    formatPdfCurrency(summary.cashCollected),
    formatPdfCurrency(summary.upiCollected),
    formatPdfCurrency(summary.totalCashCollection)
  ];

  autoTable(doc, {
    startY: currentY + 4,
    head: [[
      'Date', 'Prod. Sales', 'Extra/Misc', 'Total Rev.', 'COGS',
      'Daily Exp.', 'Gen. Exp.', 'Total Exp.', 'Net Profit',
      'Cash Coll.', 'UPI Coll.', 'Total Coll.'
    ]],
    body: dailyBody.length > 0 ? [...dailyBody, dailyTotalsRow] : [['No daily records for this period', '', '', '', '', '', '', '', '', '', '', '']],
    theme: 'striped',
    headStyles: { fillColor: [33, 37, 41], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
    styles: { fontSize: 7.5, cellPadding: 2.2 },
    columnStyles: {
      0: { cellWidth: 21 },
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
      8: { halign: 'right', fontStyle: 'bold' },
      9: { halign: 'right' },
      10: { halign: 'right' },
      11: { halign: 'right', fontStyle: 'bold' }
    },
    margin: { left: 14, right: 14 },
    didParseCell: (data) => {
      if (dailyBody.length > 0 && data.section === 'body' && data.row.index === dailyBody.length) {
        data.cell.styles.fillColor = [0, 0, 0];
        data.cell.styles.textColor = [255, 255, 255];
        data.cell.styles.fontStyle = 'bold';
      }
    }
  });

  // 3. Itemized Expenses Table
  currentY = doc.lastAutoTable.finalY + 10;
  if (currentY > doc.internal.pageSize.height - 40) {
    doc.addPage();
    currentY = 18;
  }
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(`3. Itemized Expenses (${expenseItems.length} entries)`, 14, currentY);

  const expenseBody = expenseItems.map((item) => [
    item.date,
    item.name,
    item.category,
    item.paidFrom,
    item.description || '-',
    formatPdfCurrency(item.amount)
  ]);

  const expenseTotalRow = [
    'TOTAL EXPENSES', '', '', '', `${expenseItems.length} items`, formatPdfCurrency(summary.totalExpenses)
  ];

  autoTable(doc, {
    startY: currentY + 4,
    head: [['Date', 'Expense Name', 'Category', 'Paid From', 'Description', 'Amount']],
    body: expenseBody.length > 0 ? [...expenseBody, expenseTotalRow] : [['No expenses recorded for this period', '', '', '', '', '']],
    theme: 'striped',
    headStyles: { fillColor: [183, 28, 28], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 2.5 },
    columnStyles: {
      0: { cellWidth: 26 },
      1: { cellWidth: 58, fontStyle: 'bold' },
      2: { cellWidth: 40 },
      3: { cellWidth: 36 },
      4: { cellWidth: 74 },
      5: { halign: 'right', cellWidth: 35, fontStyle: 'bold' }
    },
    margin: { left: 14, right: 14 },
    didParseCell: (data) => {
      if (expenseBody.length > 0 && data.section === 'body' && data.row.index === expenseBody.length) {
        data.cell.styles.fillColor = [183, 28, 28];
        data.cell.styles.textColor = [255, 255, 255];
        data.cell.styles.fontStyle = 'bold';
      }
    }
  });

  // 4. Cash & Balance Account Summary Table
  currentY = doc.lastAutoTable.finalY + 10;
  if (currentY > doc.internal.pageSize.height - 40) {
    doc.addPage();
    currentY = 18;
  }
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text('4. Cash & Balance Account Summary', 14, currentY);

  const cashBody = cashSummary.accounts.map((acc) => [
    acc.label,
    formatPdfCurrency(acc.openingBalance),
    formatPdfCurrency(acc.inflows),
    formatPdfCurrency(acc.outflows),
    formatPdfCurrency(acc.netChange),
    formatPdfCurrency(acc.closingBalance),
    formatPdfCurrency(acc.liveBalance)
  ]);

  cashBody.push([
    'TOTAL CASH & BALANCES',
    formatPdfCurrency(cashSummary.totals.openingBalance),
    formatPdfCurrency(cashSummary.totals.inflows),
    formatPdfCurrency(cashSummary.totals.outflows),
    formatPdfCurrency(cashSummary.totals.netChange),
    formatPdfCurrency(cashSummary.totals.closingBalance),
    formatPdfCurrency(cashSummary.totals.liveBalance)
  ]);

  autoTable(doc, {
    startY: currentY + 4,
    head: [['Account', 'Opening Balance', 'Inflows (Credits)', 'Outflows (Debits)', 'Net Change', 'Month Closing', 'Current Live Balance']],
    body: cashBody,
    theme: 'grid',
    headStyles: { fillColor: [21, 101, 192], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 3 },
    columnStyles: {
      0: { fontStyle: 'bold' },
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
      6: { halign: 'right', fontStyle: 'bold' }
    },
    margin: { left: 14, right: 14 },
    didParseCell: (data) => {
      if (data.section === 'body' && data.row.index === cashBody.length - 1) {
        data.cell.styles.fillColor = [13, 71, 161];
        data.cell.styles.textColor = [255, 255, 255];
        data.cell.styles.fontStyle = 'bold';
      }
    }
  });

  // Page footer
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `Page ${i} of ${pageCount}`,
      doc.internal.pageSize.width / 2,
      doc.internal.pageSize.height - 8,
      { align: 'center' }
    );
  }

  const safeMonth = (selectedMonth || 'report').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`Financial_Report_${safeMonth}.pdf`);
};

/**
 * Export an individual Purchase Order Bill to PDF showing itemized products, discount %, and bill totals
 * @param {Object} order - The order object
 * @param {Object|string} distributorOrName - Distributor object or distributor name string
 * @param {Array} products - Optional list of product objects for name lookup
 */
export const exportOrderBillToPDF = (order, distributorOrName, products = []) => {
  if (!order) return;

  const doc = new jsPDF();
  const distributorName =
    typeof distributorOrName === 'string'
      ? distributorOrName
      : (distributorOrName?.name || order.distributor_name || 'Unknown');

  const items = Array.isArray(order.order_data) ? order.order_data : [];
  const itemsTotal = getOrderItemsTotal(items);
  const tax = parseFloat(order.tax || 0);
  const misc = parseFloat(order.misc || 0);
  const scheme = parseFloat(order.scheme || 0);
  const discount = parseFloat(order.discount || 0);
  const discountPercent = getEffectiveOrderDiscountPercent(order);
  const tcs = parseFloat(order.tcs || 0);
  const tds = parseFloat(order.tds || 0);
  const grandTotal = calculateOrderGrandTotal(order);

  const orderDateText = order.order_date
    ? new Date(order.order_date).toLocaleDateString()
    : 'N/A';
  const paymentDateText = order.payment_outstanding_date
    ? new Date(order.payment_outstanding_date).toLocaleDateString()
    : 'Not Set';

  const getProductName = (item) => {
    if (item?.product_name) return item.product_name;
    const match = products.find((p) => p.id === item?.product_id);
    return match ? match.product_name : 'Unknown Product';
  };

  doc.setProperties({
    title: `Order Bill - ${order.bill_number || order.id || 'Bill'}`,
    subject: 'Purchase Order Bill',
    author: 'Beershop Management System',
    creator: 'Beershop Admin'
  });

  // Header
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('Purchase Order Bill', 14, 18);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generated on: ${new Date().toLocaleString()}`, 14, 25);

  // Bill Metadata Table
  autoTable(doc, {
    startY: 31,
    head: [],
    body: [
      ['Bill Number:', order.bill_number || 'N/A', 'Order Date:', orderDateText],
      ['Distributor:', distributorName, 'Payment Due:', paymentDateText]
    ],
    theme: 'grid',
    styles: { fontSize: 9.5, cellPadding: 3 },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [245, 247, 250], cellWidth: 32 },
      1: { cellWidth: 59 },
      2: { fontStyle: 'bold', fillColor: [245, 247, 250], cellWidth: 32 },
      3: { cellWidth: 59 }
    },
    margin: { left: 14, right: 14 }
  });

  // Order Items Table
  let currentY = doc.lastAutoTable.finalY + 9;
  doc.setFontSize(12.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`Order Items (${items.length})`, 14, currentY);

  const itemRows = items.map((item, idx) => {
    const qty = parseFloat(item?.qty || 0);
    const buyPrice = parseFloat(item?.buy_price || 0);
    const lineTotal =
      item?.qty !== undefined && item?.qty !== '' && item?.buy_price !== undefined && item?.buy_price !== ''
        ? qty * buyPrice
        : parseFloat(item?.total || 0);
    return [
      String(idx + 1),
      getProductName(item),
      qty.toFixed(2),
      formatPdfCurrency(buyPrice),
      formatPdfCurrency(lineTotal)
    ];
  });

  autoTable(doc, {
    startY: currentY + 4,
    head: [['#', 'Product', 'Qty', 'Buy Price', 'Total']],
    body: itemRows.length > 0 ? itemRows : [['-', 'No items recorded', '-', '-', formatPdfCurrency(0)]],
    theme: 'striped',
    headStyles: { fillColor: [25, 118, 210], textColor: 255, fontStyle: 'bold', fontSize: 9.5 },
    styles: { fontSize: 9.5, cellPadding: 3 },
    columnStyles: {
      0: { halign: 'center', cellWidth: 14 },
      1: { fontStyle: 'bold' },
      2: { halign: 'right', cellWidth: 24 },
      3: { halign: 'right', cellWidth: 34 },
      4: { halign: 'right', cellWidth: 38, fontStyle: 'bold' }
    },
    margin: { left: 14, right: 14 }
  });

  // Bill Amount Breakdown Table
  currentY = doc.lastAutoTable.finalY + 10;
  if (currentY > doc.internal.pageSize.height - 75) {
    doc.addPage();
    currentY = 18;
  }

  doc.setFontSize(12.5);
  doc.setFont('helvetica', 'bold');
  doc.text('Bill Summary', 14, currentY);

  const discountLabel = `(-) ${formatDiscountHeading(discount, discountPercent)}`;
  const summaryRows = [
    ['Items Subtotal', formatPdfCurrency(itemsTotal)],
    ['(+) Tax', `+${formatPdfCurrency(tax)}`],
    ['(+) Miscellaneous', `+${formatPdfCurrency(misc)}`],
    ['(-) Scheme', `-${formatPdfCurrency(scheme)}`],
    [discountLabel, `-${formatPdfCurrency(discount)}`],
    ['(+) TCS', `+${formatPdfCurrency(tcs)}`],
    ['(+) TDS', `+${formatPdfCurrency(tds)}`],
    ['Grand Total', formatPdfCurrency(grandTotal)]
  ];

  autoTable(doc, {
    startY: currentY + 4,
    head: [['Particulars', 'Amount']],
    body: summaryRows,
    theme: 'grid',
    headStyles: { fillColor: [55, 71, 79], textColor: 255, fontStyle: 'bold', fontSize: 9.5 },
    styles: { fontSize: 10, cellPadding: 3.5 },
    columnStyles: {
      0: { fontStyle: 'bold' },
      1: { halign: 'right', fontStyle: 'bold', cellWidth: 50 }
    },
    margin: { left: 14, right: 14 },
    didParseCell: (data) => {
      if (data.section === 'body' && data.row.index === 4 && discount > 0) {
        data.cell.styles.textColor = [230, 81, 0];
      }
      if (data.section === 'body' && data.row.index === summaryRows.length - 1) {
        data.cell.styles.fillColor = [232, 245, 233];
        data.cell.styles.textColor = [27, 94, 32];
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fontSize = 11;
      }
    }
  });

  // Remarks
  if (order.remarks) {
    currentY = doc.lastAutoTable.finalY + 9;
    if (currentY > doc.internal.pageSize.height - 30) {
      doc.addPage();
      currentY = 18;
    }
    doc.setFontSize(10.5);
    doc.setFont('helvetica', 'bold');
    doc.text('Remarks:', 14, currentY);
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    const remarkLines = doc.splitTextToSize(String(order.remarks), 180);
    doc.text(remarkLines, 14, currentY + 5);
  }

  // Page footer
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `Page ${i} of ${pageCount}`,
      doc.internal.pageSize.width / 2,
      doc.internal.pageSize.height - 8,
      { align: 'center' }
    );
  }

  const safeBill = String(order.bill_number || order.id || 'order').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`Order_Bill_${safeBill}.pdf`);
};
