import React, { useState, useEffect } from 'react';
import api from '../../utils/api';
import { Package, Calendar, Trash2, Plus, Download } from 'lucide-react';
import MobileTable from '../common/MobileTable';
import CustomDropdown from '../common/CustomDropdown';
import DeleteConfirmModal from '../common/DeleteConfirmModal';
import { exportOrderBillToPDF } from '../../utils/pdfExport';
import {
  getOrderItemsTotal,
  calculateDiscountPercentFromAmount,
  getEffectiveOrderDiscountPercent,
  formatPercentNumber,
  formatDiscountHeading,
  calculateOrderGrandTotal,
  syncDiscountFields
} from '../../utils/orderDiscount';

const OrdersTab = () => {
  const [orders, setOrders] = useState([]);
  const [distributors, setDistributors] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showOrderForm, setShowOrderForm] = useState(false);
  const [showOrderDetails, setShowOrderDetails] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [editingOrder, setEditingOrder] = useState(null);
  const [lastSalesReportDate, setLastSalesReportDate] = useState(null);
  const [orderDateWarning, setOrderDateWarning] = useState('');
  const [formData, setFormData] = useState({
    distributorId: '',
    orderDate: new Date().toISOString().split('T')[0],
    billNumber: '',
    orderData: [],
    tax: '',
    misc: '',
    discountPercent: '',
    discount: '',
    scheme: '',
    tcs: '',
    tds: '',
    paymentOutstandingDate: '',
    remarks: ''
  });
  const [discountInputMode, setDiscountInputMode] = useState('percent');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [success, setSuccess] = useState('');

  useEffect(() => {
    fetchOrders();
    fetchDistributors();
    fetchProducts();
    fetchLastSalesReportDate();
  }, []);

  const fetchOrders = async () => {
    try {
      const response = await api.get('/orders');
      setOrders(response.data);
      setError('');
    } catch (err) {
      setError('Failed to fetch orders');
    } finally {
      setLoading(false);
    }
  };

  const fetchDistributors = async () => {
    try {
      const response = await api.get('/distributors');
      setDistributors(response.data);
    } catch (err) {
      console.error('Failed to fetch distributors');
    }
  };

  const fetchProducts = async () => {
    try {
      const response = await api.get('/products');
      setProducts(response.data);
    } catch (err) {
      console.error('Failed to fetch products');
    }
  };

  const fetchLastSalesReportDate = async () => {
    try {
      const response = await api.get('/sales');
      const sales = response.data;

      if (sales && sales.length > 0) {
        // Find the most recent approved sale
        const approvedSales = sales.filter(sale => sale.status === 'approved' || !sale.status);

        if (approvedSales.length > 0) {
          // Sort by date descending and get the most recent
          const sortedSales = approvedSales.sort((a, b) => new Date(b.date) - new Date(a.date));
          const lastSaleDate = new Date(sortedSales[0].date);
          setLastSalesReportDate(lastSaleDate.toISOString().split('T')[0]);
        } else {
          // No approved sales found - allow orders from 30 days ago
          const defaultMinDate = new Date();
          defaultMinDate.setDate(defaultMinDate.getDate() - 30);
          setLastSalesReportDate(defaultMinDate.toISOString().split('T')[0]);
        }
      } else {
        // No sales reports at all - allow orders from 30 days ago
        const defaultMinDate = new Date();
        defaultMinDate.setDate(defaultMinDate.getDate() - 30);
        setLastSalesReportDate(defaultMinDate.toISOString().split('T')[0]);
      }
    } catch (err) {
      console.error('Failed to fetch last sales report date');
      // If error, allow orders from 30 days ago
      const defaultMinDate = new Date();
      defaultMinDate.setDate(defaultMinDate.getDate() - 30);
      setLastSalesReportDate(defaultMinDate.toISOString().split('T')[0]);
    }
  };

  const handleOpenOrderForm = (order = null) => {
    if (order) {
      setEditingOrder(order);
      const orderItems = order.order_data || [];
      const itemsTotal = getOrderItemsTotal(orderItems);
      const storedPct = parseFloat(order.discount_percent || 0);
      const storedDiscount = parseFloat(order.discount || 0);
      let initialDiscountPercent = '';
      let initialMode = 'percent';

      if (storedPct > 0) {
        initialDiscountPercent = storedPct.toFixed(2);
        initialMode = 'percent';
      } else if (storedDiscount > 0 && itemsTotal > 0) {
        initialDiscountPercent = calculateDiscountPercentFromAmount(itemsTotal, storedDiscount).toFixed(2);
        initialMode = 'amount';
      }

      setDiscountInputMode(initialMode);
      setFormData({
        distributorId: order.distributor_id,
        orderDate: order.order_date ? new Date(order.order_date).toISOString().split('T')[0] : '',
        billNumber: order.bill_number || '',
        orderData: orderItems,
        tax: order.tax || '',
        misc: order.misc || '',
        discountPercent: initialDiscountPercent,
        discount: storedDiscount > 0 ? storedDiscount.toFixed(2) : '',
        scheme: order.scheme || '',
        tcs: order.tcs || '',
        tds: order.tds || '',
        paymentOutstandingDate: order.payment_outstanding_date ? new Date(order.payment_outstanding_date).toISOString().split('T')[0] : '',
        remarks: order.remarks || ''
      });
    } else {
      setEditingOrder(null);
      setDiscountInputMode('percent');
      const todayDate = new Date().toISOString().split('T')[0];
      setFormData({
        distributorId: '',
        orderDate: todayDate,
        billNumber: '',
        orderData: [],
        tax: '',
        misc: '',
        discountPercent: '',
        discount: '',
        scheme: '',
        tcs: '',
        tds: '',
        paymentOutstandingDate: '',
        remarks: ''
      });
      // Check for gaps when opening new order form
      checkOrderDateGap(todayDate);
    }
    setError('');
    setOrderDateWarning('');
    setShowOrderForm(true);
  };

  const handleCloseOrderForm = () => {
    setShowOrderForm(false);
    setEditingOrder(null);
    setOrderDateWarning('');
    setDiscountInputMode('percent');
    setFormData({
      distributorId: '',
      orderDate: new Date().toISOString().split('T')[0],
      billNumber: '',
      orderData: [],
      tax: '',
      misc: '',
      discountPercent: '',
      discount: '',
      scheme: '',
      tcs: '',
      tds: '',
      paymentOutstandingDate: '',
      remarks: ''
    });
  };

  const handleShowOrderDetails = (order) => {
    setSelectedOrder(order);
    setShowOrderDetails(true);
  };

  const handleCloseOrderDetails = () => {
    setShowOrderDetails(false);
    setSelectedOrder(null);
  };

  const applyOrderDataUpdate = (nextOrderData) => {
    setFormData((prev) => ({
      ...prev,
      orderData: nextOrderData,
      ...syncDiscountFields(nextOrderData, prev, discountInputMode)
    }));
  };

  const addOrderItem = () => {
    applyOrderDataUpdate([...formData.orderData, { product_id: '', qty: '', buy_price: '' }]);
  };

  const updateOrderItem = (index, field, value) => {
    const updated = formData.orderData.map((item, i) => {
      if (i !== index) return item;
      const nextItem = { ...item, [field]: value };
      if (field === 'product_id' && value) {
        const selectedProduct = products.find((p) => p.id === value);
        if (selectedProduct && selectedProduct.buy_price) {
          nextItem.buy_price = selectedProduct.buy_price;
        }
      }
      return nextItem;
    });
    applyOrderDataUpdate(updated);
  };

  const removeOrderItem = (index) => {
    applyOrderDataUpdate(formData.orderData.filter((_, i) => i !== index));
  };

  const handleDiscountPercentChange = (value) => {
    setDiscountInputMode('percent');
    setFormData((prev) => ({
      ...prev,
      ...syncDiscountFields(prev.orderData, { ...prev, discountPercent: value }, 'percent')
    }));
  };

  const handleDiscountAmountChange = (value) => {
    setDiscountInputMode('amount');
    setFormData((prev) => ({
      ...prev,
      ...syncDiscountFields(prev.orderData, { ...prev, discount: value }, 'amount')
    }));
  };

  const checkOrderDateGap = (selectedDate) => {
    if (!lastSalesReportDate || !selectedDate) {
      setOrderDateWarning('');
      return;
    }

    const orderDate = new Date(selectedDate);
    orderDate.setHours(0, 0, 0, 0);
    const lastReportDate = new Date(lastSalesReportDate);
    lastReportDate.setHours(0, 0, 0, 0);

    // Calculate the number of days between last sales report and order date
    const daysDiff = Math.floor((orderDate - lastReportDate) / (1000 * 60 * 60 * 24));

    if (daysDiff > 1) {
      // There's a gap - list the missing dates
      const missingDates = [];
      for (let i = 1; i < daysDiff; i++) {
        const missingDate = new Date(lastReportDate);
        missingDate.setDate(missingDate.getDate() + i);
        missingDates.push(missingDate.toLocaleDateString());
      }

      setOrderDateWarning(
        `⚠️ Warning: You won't be able to fill sales reports for ${missingDates.join(', ')} as they are between the last sales report (${lastReportDate.toLocaleDateString()}) and this order date.`
      );
    } else {
      setOrderDateWarning('');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    // Validate distributor and order items (for both creating and editing)
    if (!formData.distributorId) {
      setError('Please select a distributor');
      return;
    }

    if (formData.orderData.length === 0) {
      setError('Please add at least one order item');
      return;
    }

    // Validate all items have required fields
    const invalidItem = formData.orderData.find(item =>
      !item.product_id || !item.qty || !item.buy_price
    );

    if (invalidItem) {
      setError('Please fill all fields for each order item');
      return;
    }

    if (formData.discountPercent !== '' && formData.discountPercent !== undefined) {
      const pct = parseFloat(formData.discountPercent);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        setError('Discount percentage must be between 0 and 100');
        return;
      }
    }

    if (formData.discount !== '' && formData.discount !== undefined) {
      const amt = parseFloat(formData.discount);
      if (!Number.isFinite(amt) || amt < 0) {
        setError('Discount amount cannot be negative');
        return;
      }
    }

    try {
      // Calculate totals for order items
      const orderDataWithTotals = formData.orderData.map(item => ({
        ...item,
        total: (parseFloat(item.qty || 0) * parseFloat(item.buy_price || 0)).toFixed(2)
      }));

      // Send all fields for both create and edit
      const submitData = {
        distributorId: formData.distributorId,
        orderData: orderDataWithTotals,
        orderDate: formData.orderDate,
        billNumber: formData.billNumber,
        tax: formData.tax,
        misc: formData.misc,
        discountPercent: formData.discountPercent,
        discount: formData.discount,
        scheme: formData.scheme,
        tcs: formData.tcs,
        tds: formData.tds,
        paymentOutstandingDate: formData.paymentOutstandingDate,
        remarks: formData.remarks
      };

      console.log('Submitting order data:', submitData);

      if (editingOrder) {
        await api.put(`/orders/${editingOrder.id}`, submitData);
      } else {
        await api.post('/orders', submitData);
      }
      await fetchOrders();
      handleCloseOrderForm();
    } catch (err) {
      setError(err.response?.data?.error || 'Operation failed');
    }
  };

  const handleDeleteOrder = (order) => {
    console.log('Delete button clicked for order:', order);
    setDeleteTarget(order);
    setShowDeleteConfirm(true);
  };

  const confirmDeleteOrder = async () => {
    if (!deleteTarget) return;

    setIsDeleting(true);
    setError('');

    try {
      await api.delete(`/orders/${deleteTarget.id}`);
      setSuccess(`Order ${deleteTarget.bill_number} deleted successfully`);

      // Refresh orders
      await fetchOrders();

      setShowDeleteConfirm(false);
      setDeleteTarget(null);

      // Clear success message after 3 seconds
      setTimeout(() => setSuccess(''), 3000);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to delete order');
    } finally {
      setIsDeleting(false);
    }
  };

  const getDistributorName = (distributorId) => {
    const distributor = distributors.find(d => d.id === distributorId);
    return distributor ? distributor.name : 'Unknown';
  };

  const getProductName = (productId) => {
    const product = products.find(p => p.id === productId);
    return product ? product.product_name : 'Unknown Product';
  };

  const getTotalOrderValue = (orderData) => getOrderItemsTotal(orderData);

  if (loading) {
    return <div>Loading...</div>;
  }

  // Show order form page if showOrderForm is true
  if (showOrderForm) {
    return (
      <div style={{ minHeight: '100vh', padding: '2rem 0' }}>
        <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexDirection: 'row', flexWrap: 'wrap', gap: '1rem', alignItems: 'center', marginBottom: '2rem' }} className="order-form-header">
            <h2 style={{ color: '#000', margin: 0, fontSize: '2rem', fontWeight: '700', letterSpacing: '0.5px' }}>
              {editingOrder ? 'Edit Order' : 'Create New Order'}
            </h2>
            <button onClick={handleCloseOrderForm} className="btn btn-secondary">
              Cancel
            </button>
          </div>

          {error && <div className="error" style={{ marginBottom: '1rem' }}>{error}</div>}

          <form onSubmit={handleSubmit} style={{ backgroundColor: '#fff', padding: 'clamp(1rem, 3vw, 2rem)', borderRadius: '8px', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}>
            {/* Section 1: Basic Information */}
            <div style={{ marginBottom: '2rem', paddingBottom: '2rem', borderBottom: '2px solid #e0e0e0' }}>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '600', marginBottom: '1.5rem', color: '#000' }}>
                Basic Information
              </h3>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                <div className="form-group">
                  <CustomDropdown
                    label={
                      <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.125rem' }}>
                        <Package size={20} />
                        Distributor *
                      </span>
                    }
                    value={formData.distributorId}
                    onChange={(value) => setFormData({ ...formData, distributorId: value })}
                    options={[
                      { value: '', label: 'Select a distributor' },
                      ...distributors.map(distributor => ({
                        value: distributor.id,
                        label: distributor.name
                      }))
                    ]}
                    placeholder="Select a distributor"
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="orderDate" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.125rem', fontWeight: '600' }}>
                    <Calendar size={20} />
                    Order Date
                  </label>
                  <input
                    type="date"
                    id="orderDate"
                    className="form-control"
                    value={formData.orderDate}
                    onChange={(e) => {
                      setFormData({ ...formData, orderDate: e.target.value });
                      if (!editingOrder) {
                        checkOrderDateGap(e.target.value);
                      }
                    }}
                    min={editingOrder ? undefined : (() => {
                      if (!lastSalesReportDate) return new Date().toISOString().split('T')[0];
                      // Add 1 day to the last sales report date
                      const minDate = new Date(lastSalesReportDate);
                      minDate.setDate(minDate.getDate() + 1);
                      return minDate.toISOString().split('T')[0];
                    })()}
                    max={new Date().toISOString().split('T')[0]}
                    style={{
                      fontSize: '1.125rem',
                      padding: '1rem',
                      fontWeight: '600',
                      color: '#000'
                    }}
                  />
                  <small style={{ color: '#666', fontSize: '0.875rem', marginTop: '0.5rem', display: 'block' }}>
                    {lastSalesReportDate ? (() => {
                      const minDate = new Date(lastSalesReportDate);
                      minDate.setDate(minDate.getDate() + 1);
                      return `You can select dates from ${minDate.toLocaleDateString()} to today`;
                    })() : 'Select order date up to today'}
                  </small>
                  {orderDateWarning && !editingOrder && (
                    <div style={{
                      marginTop: '1rem',
                      padding: '1rem',
                      backgroundColor: '#fff3cd',
                      border: '1px solid #ffc107',
                      borderRadius: '8px',
                      color: '#856404',
                      fontSize: '0.875rem',
                      fontWeight: '600'
                    }}>
                      {orderDateWarning}
                    </div>
                  )}
                </div>

                <div className="form-group">
                  <label htmlFor="billNumber" style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    Bill Number *
                  </label>
                  <input
                    type="text"
                    id="billNumber"
                    className="form-control"
                    value={formData.billNumber}
                    onChange={(e) => setFormData({ ...formData, billNumber: e.target.value })}
                    placeholder="Enter bill number from distributor"
                    style={{ fontSize: '1.125rem', padding: '1rem' }}
                    required
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Order Items */}
            <div style={{ marginBottom: '2rem', paddingBottom: '2rem', borderBottom: '2px solid #e0e0e0' }}>
              <div style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '1rem', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }} className="order-items-header">
                <h3 style={{ fontSize: '1.5rem', fontWeight: '600', margin: 0, color: '#000' }}>
                  Order Items * {editingOrder && <span style={{ fontSize: '0.875rem', fontWeight: 'normal', color: '#666' }}>(Cannot be edited)</span>}
                </h3>
                {!editingOrder && (
                  <button
                    type="button"
                    onClick={addOrderItem}
                    className="btn btn-primary"
                    style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                  >
                    <Plus size={20} />
                    Add Item
                  </button>
                )}
              </div>

              {formData.orderData.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '3rem', backgroundColor: '#f8f9fa', borderRadius: '8px', border: '2px dashed #dee2e6' }}>
                  <p style={{ color: '#666', fontSize: '1.125rem', margin: 0 }}>No items added yet. Click "Add Item" to start.</p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {formData.orderData.map((item, index) => (
                    <div key={index} style={{ backgroundColor: editingOrder ? '#f5f5f5' : '#f8f9fa', padding: '1.5rem', borderRadius: '8px', position: 'relative', opacity: editingOrder ? 0.7 : 1 }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                        <h4 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '600' }}>Item {index + 1}</h4>
                        {!editingOrder && (
                          <button
                            type="button"
                            onClick={() => removeOrderItem(index)}
                            className="btn btn-danger"
                            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 1rem', marginTop: '0.5rem' }}
                          >
                            <Trash2 size={16} />
                            Remove
                          </button>
                        )}
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2rem' }}>
                        <div className="form-group">
                          <CustomDropdown
                            label="Product *"
                            value={item.product_id}
                            onChange={(value) => updateOrderItem(index, 'product_id', value)}
                            options={[
                              { value: '', label: 'Select Product' },
                              ...products.map(product => ({
                                value: product.id,
                                label: `${product.product_name}`
                              }))
                            ]}
                            placeholder="Select Product"
                          />
                        </div>

                        <div className="form-group">
                          <label style={{ fontWeight: '600' }}>Quantity *</label>
                          <input
                            type="number"
                            className="form-control"
                            value={item.qty}
                            onChange={(e) => updateOrderItem(index, 'qty', e.target.value)}
                            step="1"
                            min="0"
                            placeholder="0"
                            style={{
                              fontSize: '1rem',
                              padding: '0.875rem'
                            }}
                            required
                          />
                        </div>

                        <div className="form-group">
                          <label style={{ fontWeight: '600' }}>Buy Price (₹) *</label>
                          <input
                            type="number"
                            className="form-control"
                            value={item.buy_price}
                            onChange={(e) => updateOrderItem(index, 'buy_price', e.target.value)}
                            step="0.01"
                            min="0"
                            placeholder="0.00"
                            style={{
                              fontSize: '1rem',
                              padding: '0.875rem'
                            }}
                            required
                          />
                        </div>
                      </div>

                      {item.qty && item.buy_price && (
                        <div style={{ marginTop: '1rem', padding: '1rem', backgroundColor: '#e3f2fd', borderRadius: '8px' }}>
                          <strong style={{ color: '#1565c0' }}>Item Total: ₹{(parseFloat(item.qty || 0) * parseFloat(item.buy_price || 0)).toFixed(2)}</strong>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section 3: Payment & Tax */}
            <div style={{ marginBottom: '2rem' }}>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '600', marginBottom: '1.5rem', color: '#000' }}>
                Payment & Additional Charges
              </h3>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '1.25rem', marginBottom: '1.5rem', alignItems: 'start' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="tax" style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    Tax (₹)
                  </label>
                  <input
                    type="number"
                    id="tax"
                    className="form-control"
                    value={formData.tax}
                    onChange={(e) => setFormData({ ...formData, tax: e.target.value })}
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    style={{ fontSize: '1.125rem', padding: '1rem' }}
                  />
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="misc" style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    Miscellaneous (₹)
                  </label>
                  <input
                    type="number"
                    id="misc"
                    className="form-control"
                    value={formData.misc}
                    onChange={(e) => setFormData({ ...formData, misc: e.target.value })}
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    style={{ fontSize: '1.125rem', padding: '1rem' }}
                  />
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="scheme" style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    Scheme (₹)
                  </label>
                  <input
                    type="number"
                    id="scheme"
                    className="form-control"
                    value={formData.scheme}
                    onChange={(e) => setFormData({ ...formData, scheme: e.target.value })}
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    style={{ fontSize: '1.125rem', padding: '1rem' }}
                  />
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="discountPercent" style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    Discount (%)
                  </label>
                  <input
                    type="number"
                    id="discountPercent"
                    className="form-control"
                    value={formData.discountPercent}
                    onChange={(e) => handleDiscountPercentChange(e.target.value)}
                    step="0.01"
                    min="0"
                    max="100"
                    placeholder="0.00"
                    style={{ fontSize: '1.125rem', padding: '1rem' }}
                  />
                  <small style={{
                    color: parseFloat(formData.discountPercent || 0) > 100 || parseFloat(formData.discountPercent || 0) < 0 ? '#c62828' : '#666',
                    fontWeight: parseFloat(formData.discountPercent || 0) > 100 || parseFloat(formData.discountPercent || 0) < 0 ? '600' : '400',
                    display: 'block',
                    marginTop: '0.25rem'
                  }}>
                    {parseFloat(formData.discountPercent || 0) > 100 || parseFloat(formData.discountPercent || 0) < 0
                      ? 'Discount % must be between 0 and 100'
                      : `Auto-calculates on Items Total (₹${getTotalOrderValue(formData.orderData).toFixed(2)})`}
                  </small>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="discount" style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    Discount (₹)
                  </label>
                  <input
                    type="number"
                    id="discount"
                    className="form-control"
                    value={formData.discount}
                    onChange={(e) => handleDiscountAmountChange(e.target.value)}
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    style={{ fontSize: '1.125rem', padding: '1rem' }}
                  />
                  <small style={{ color: '#666', display: 'block', marginTop: '0.25rem' }}>
                    {parseFloat(formData.discountPercent || 0) > 0
                      ? `${formatPercentNumber(formData.discountPercent)}% applied (editable override)`
                      : 'Or enter flat ₹ to sync %'}
                  </small>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="tcs" style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    TCS (₹)
                  </label>
                  <input
                    type="number"
                    id="tcs"
                    className="form-control"
                    value={formData.tcs}
                    onChange={(e) => setFormData({ ...formData, tcs: e.target.value })}
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    style={{ fontSize: '1.125rem', padding: '1rem' }}
                  />
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="tds" style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    TDS (₹)
                  </label>
                  <input
                    type="number"
                    id="tds"
                    className="form-control"
                    value={formData.tds}
                    onChange={(e) => setFormData({ ...formData, tds: e.target.value })}
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    style={{ fontSize: '1.125rem', padding: '1rem' }}
                  />
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="paymentOutstandingDate" style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                  Payment Outstanding Date
                </label>
                <input
                  type="date"
                  id="paymentOutstandingDate"
                  className="form-control"
                  value={formData.paymentOutstandingDate}
                  onChange={(e) => setFormData({ ...formData, paymentOutstandingDate: e.target.value })}
                  style={{ fontSize: '1.125rem', padding: '1rem' }}
                />
              </div>

              <div className="form-group">
                <label htmlFor="remarks" style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                  Remarks
                </label>
                <textarea
                  id="remarks"
                  className="form-control"
                  value={formData.remarks}
                  onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                  placeholder="Add any additional notes about this order"
                  rows="3"
                  style={{ fontSize: '1.125rem', padding: '1rem' }}
                />
              </div>

              {/* Order Summary */}
              <div style={{ marginTop: '2rem', padding: '1.5rem', backgroundColor: '#f8f9fa', borderRadius: '8px', border: '2px solid #dee2e6' }}>
                <h4 style={{ fontSize: '1.25rem', fontWeight: '700', marginBottom: '1rem' }}>Order Summary</h4>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex',justifyContent:'space-between', flexDirection: 'column',alignItems:'center', gap: '0.5rem' }}>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: '#666' }}>Items Total</p>
                    <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.25rem', fontWeight: '700' }}>
                      ₹{getTotalOrderValue(formData.orderData).toFixed(2)}
                    </p>
                  </div>
                  <div style={{ display: 'flex',justifyContent:'space-between', flexDirection: 'column',alignItems:'center', gap: '0.5rem' }}>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: '#666' }}>Tax</p>
                    <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.25rem', fontWeight: '700' }}>
                      +₹{parseFloat(formData.tax || 0).toFixed(2)}
                    </p>
                  </div>
                  <div style={{ display: 'flex',justifyContent:'space-between', flexDirection: 'column',alignItems:'center', gap: '0.5rem' }}>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: '#666' }}>Miscellaneous</p>
                    <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.25rem', fontWeight: '700' }}>
                      +₹{parseFloat(formData.misc || 0).toFixed(2)}
                    </p>
                  </div>
                  <div style={{ display: 'flex',justifyContent:'space-between', flexDirection: 'column',alignItems:'center', gap: '0.5rem' }}>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: '#666' }}>Scheme</p>
                    <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.25rem', fontWeight: '700', color: '#f57c00' }}>
                      -₹{parseFloat(formData.scheme || 0).toFixed(2)}
                    </p>
                  </div>
                  <div style={{ display: 'flex',justifyContent:'space-between', flexDirection: 'column',alignItems:'center', gap: '0.5rem' }}>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: '#666' }}>
                      {formatDiscountHeading(formData.discount, formData.discountPercent)}
                    </p>
                    <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.25rem', fontWeight: '700', color: '#f57c00' }}>
                      -₹{parseFloat(formData.discount || 0).toFixed(2)}
                    </p>
                  </div>
                  <div style={{ display: 'flex',justifyContent:'space-between', flexDirection: 'column',alignItems:'center', gap: '0.5rem' }}>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: '#666' }}>TCS</p>
                    <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.25rem', fontWeight: '700' }}>
                      +₹{parseFloat(formData.tcs || 0).toFixed(2)}
                    </p>
                  </div>
                  <div style={{ display: 'flex',justifyContent:'space-between', flexDirection: 'column',alignItems:'center', gap: '0.5rem' }}>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: '#666' }}>TDS</p>
                    <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.25rem', fontWeight: '700' }}>
                      +₹{parseFloat(formData.tds || 0).toFixed(2)}
                    </p>
                  </div>
                  <div style={{ display: 'flex',justifyContent:'space-between', flexDirection: 'column',alignItems:'center', gap: '0.5rem' }}>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: '#666' }}>Grand Total</p>
                    <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.5rem', fontWeight: '700', color: '#2e7d32' }}>
                      ₹{(getTotalOrderValue(formData.orderData) + parseFloat(formData.tax || 0) + parseFloat(formData.misc || 0) + parseFloat(formData.tcs || 0) + parseFloat(formData.tds || 0) - parseFloat(formData.scheme || 0) - parseFloat(formData.discount || 0)).toFixed(2)}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Submit Buttons */}
            <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end', paddingTop: '2rem', borderTop: '2px solid #e0e0e0' }}>
              <button
                type="button"
                onClick={handleCloseOrderForm}
                className="btn btn-secondary"
                style={{ padding: '1rem 2rem', fontSize: '1.125rem' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-success"
                style={{ padding: '1rem 2rem', fontSize: '1.125rem', fontWeight: '600' }}
              >
                {editingOrder ? 'Update Order' : 'Create Order'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const calculateGrandTotal = (order) => calculateOrderGrandTotal(order);

  const columns = [
    {
      key: 'order_date',
      label: 'Order Date',
      render: (order) => new Date(order.order_date).toLocaleDateString()
    },
    {
      key: 'distributor_id',
      label: 'Distributor',
      render: (order) => getDistributorName(order.distributor_id)
    },
    {
      key: 'bill_number',
      label: 'Bill Number',
      render: (order) => order.bill_number || '-'
    },
    {
      key: 'items',
      label: 'Items',
      sortable: false,
      render: (order) => (
        <span style={{ fontWeight: '600' }}>
          {order.order_data && Array.isArray(order.order_data) ? order.order_data.length : 0} items
        </span>
      )
    },
    {
      key: 'items_total',
      label: 'Items Total',
      sortable: false,
      render: (order) => `₹${getTotalOrderValue(order.order_data).toFixed(2)}`
    },
    {
      key: 'tax',
      label: 'Tax',
      render: (order) => `₹${parseFloat(order.tax || 0).toFixed(2)}`
    },
    {
      key: 'misc',
      label: 'Misc',
      render: (order) => `₹${parseFloat(order.misc || 0).toFixed(2)}`
    },
    {
      key: 'scheme',
      label: 'Scheme',
      render: (order) => (
        <span style={{ color: '#f57c00' }}>₹{parseFloat(order.scheme || 0).toFixed(2)}</span>
      )
    },
    {
      key: 'discount',
      label: 'Discount',
      render: (order) => {
        const discountAmt = parseFloat(order.discount || 0);
        const discountPct = getEffectiveOrderDiscountPercent(order);
        return (
          <span style={{ color: '#f57c00', fontWeight: discountAmt > 0 ? '600' : '400' }}>
            -₹{discountAmt.toFixed(2)}
            {discountPct > 0 && (
              <span style={{ display: 'block', fontSize: '0.75rem', color: '#666' }}>
                ({formatPercentNumber(discountPct)}%)
              </span>
            )}
          </span>
        );
      }
    },
    {
      key: 'tcs',
      label: 'TCS',
      render: (order) => `₹${parseFloat(order.tcs || 0).toFixed(2)}`
    },
    {
      key: 'tds',
      label: 'TDS',
      render: (order) => `₹${parseFloat(order.tds || 0).toFixed(2)}`
    },
    {
      key: 'grand_total',
      label: 'Grand Total',
      sortable: false,
      render: (order) => (
        <span style={{ fontWeight: '700', color: '#2e7d32', fontSize: '1.125rem' }}>
          ₹{calculateGrandTotal(order).toFixed(2)}
        </span>
      )
    },
    {
      key: 'payment_outstanding_date',
      label: 'Payment Date',
      render: (order) => order.payment_outstanding_date ? new Date(order.payment_outstanding_date).toLocaleDateString() : '-'
    },
    {
      key: 'remarks',
      label: 'Remarks',
      sortable: false,
      render: (order) => order.remarks ? (
        <span style={{
          backgroundColor: '#fff3cd',
          color: '#856404',
          padding: '0.25rem 0.5rem',
          borderRadius: '4px',
          fontSize: '0.875rem',
          fontWeight: '600'
        }}>
          ✓ Has remarks
        </span>
      ) : '-'
    },
    {
      key: 'actions',
      label: 'Actions',
      sortable: false,
      render: (order) => (
        <div className="action-buttons">
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleShowOrderDetails(order);
            }}
            className="btn btn-primary"
          >
            Details
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleOpenOrderForm(order);
            }}
            className="btn btn-secondary"
          >
            Edit
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteOrder(order);
            }}
            className="btn btn-danger"
          >
            Delete
          </button>
        </div>
      )
    }
  ];

  // Show orders list if not in form mode
  return (
    <>
      {error && <div className="error" style={{ marginBottom: '1rem' }}>{error}</div>}
      {success && <div className="alert alert-success" style={{ marginBottom: '1rem' }}>{success}</div>}

      <div className="mobile-stack" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <h2 style={{ color: '#000', margin: 0, fontSize: 'clamp(1.5rem, 5vw, 2rem)', fontWeight: '700', letterSpacing: '0.5px' }}>
          Orders
        </h2>
        <button onClick={() => handleOpenOrderForm()} className="btn btn-success">
          <Plus size={16} style={{ marginRight: '0.5rem' }} />
          Add New Order
        </button>
      </div>

      <MobileTable
        columns={columns}
        data={orders}
        onRowClick={handleShowOrderDetails}
        enableSearch={true}
        enableSort={true}
        defaultSortKey="order_date"
        defaultSortOrder="desc"
      />

      {showOrderDetails && selectedOrder && (
        <div className="modal-overlay" onClick={handleCloseOrderDetails}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '900px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '0.75rem' }}>
              <h2 style={{ margin: 0 }}>Order Details & Bill</h2>
              <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => exportOrderBillToPDF(
                    selectedOrder,
                    getDistributorName(selectedOrder.distributor_id),
                    products
                  )}
                  className="btn btn-primary"
                  style={{ padding: '0.5rem 1rem', display: 'inline-flex', alignItems: 'center', gap: '0.5rem', width: 'auto' }}
                >
                  <Download size={16} />
                  Download Bill PDF
                </button>
                <button
                  type="button"
                  onClick={handleCloseOrderDetails}
                  className="btn btn-secondary"
                  style={{ padding: '0.5rem 1rem', width: 'auto' }}
                >
                  Close
                </button>
              </div>
            </div>

            {/* Order Info */}
            <div style={{
              padding: '1.5rem',
              backgroundColor: '#f8f9fa',
              borderRadius: '8px',
              marginBottom: '1.5rem',
              border: '1px solid #dee2e6'
            }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '1.5rem' }}>
                <div>
                  <p style={{ margin: 0, fontSize: '0.875rem', color: '#666' }}>Order Date</p>
                  <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.125rem', fontWeight: '600' }}>
                    {new Date(selectedOrder.order_date).toLocaleDateString()}
                  </p>
                </div>
                <div>
                  <p style={{ margin: 0, fontSize: '0.875rem', color: '#666' }}>Distributor</p>
                  <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.125rem', fontWeight: '600' }}>
                    {getDistributorName(selectedOrder.distributor_id)}
                  </p>
                </div>
                <div>
                  <p style={{ margin: 0, fontSize: '0.875rem', color: '#666' }}>Bill Number</p>
                  <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.125rem', fontWeight: '600' }}>
                    {selectedOrder.bill_number || '-'}
                  </p>
                </div>
                <div>
                  <p style={{ margin: 0, fontSize: '0.875rem', color: '#666' }}>Payment Date</p>
                  <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.125rem', fontWeight: '600' }}>
                    {selectedOrder.payment_outstanding_date
                      ? new Date(selectedOrder.payment_outstanding_date).toLocaleDateString()
                      : 'Not Set'}
                  </p>
                </div>
              </div>
            </div>

            {/* Order Items */}
            <h3 style={{ fontSize: '1.25rem', fontWeight: '600', marginBottom: '1rem' }}>
              Order Items ({selectedOrder.order_data?.length || 0})
            </h3>

            {(!selectedOrder.order_data || selectedOrder.order_data.length === 0) ? (
              <div style={{ textAlign: 'center', padding: '2rem', color: '#666', backgroundColor: '#f8f9fa', borderRadius: '8px' }}>
                No items in this order
              </div>
            ) : (
              <div className="table-container" style={{ marginBottom: '1.5rem' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Quantity</th>
                      <th>Buy Price</th>
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedOrder.order_data.map((item, index) => (
                      <tr key={index}>
                        <td style={{ fontWeight: '600' }}>{getProductName(item.product_id)}</td>
                        <td>{parseFloat(item.qty || 0).toFixed(2)}</td>
                        <td>₹{parseFloat(item.buy_price || 0).toFixed(2)}</td>
                        <td style={{ fontWeight: '700', color: '#2196F3' }}>
                          ₹{(parseFloat(item.qty || 0) * parseFloat(item.buy_price || 0)).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Order Summary */}
            <div style={{
              padding: '1.5rem',
              backgroundColor: '#f8f9fa',
              borderRadius: '8px',
              border: '2px solid #dee2e6'
            }}>
              <h4 style={{ fontSize: '1.125rem', fontWeight: '700', marginBottom: '1rem' }}>Order Summary</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <span style={{ fontSize: '1rem', color: '#666' }}>Items Subtotal:</span>
                  <span style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    ₹{getTotalOrderValue(selectedOrder.order_data).toFixed(2)}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '1rem', color: '#666' }}>Tax:</span>
                  <span style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    +₹{parseFloat(selectedOrder.tax || 0).toFixed(2)}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '1rem', color: '#666' }}>Miscellaneous:</span>
                  <span style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    +₹{parseFloat(selectedOrder.misc || 0).toFixed(2)}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '1rem', color: '#666' }}>Scheme:</span>
                  <span style={{ fontSize: '1.125rem', fontWeight: '600', color: '#f57c00' }}>
                    -₹{parseFloat(selectedOrder.scheme || 0).toFixed(2)}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '1rem', color: '#666' }}>
                    {formatDiscountHeading(selectedOrder.discount, getEffectiveOrderDiscountPercent(selectedOrder))}:
                  </span>
                  <span style={{ fontSize: '1.125rem', fontWeight: '600', color: '#f57c00' }}>
                    -₹{parseFloat(selectedOrder.discount || 0).toFixed(2)}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '1rem', color: '#666' }}>TCS:</span>
                  <span style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    +₹{parseFloat(selectedOrder.tcs || 0).toFixed(2)}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '1rem', color: '#666' }}>TDS:</span>
                  <span style={{ fontSize: '1.125rem', fontWeight: '600' }}>
                    +₹{parseFloat(selectedOrder.tds || 0).toFixed(2)}
                  </span>
                </div>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  paddingTop: '0.75rem',
                  marginTop: '0.75rem',
                  borderTop: '2px solid #dee2e6'
                }}>
                  <span style={{ fontSize: '1.25rem', fontWeight: '700' }}>Grand Total:</span>
                  <span style={{ fontSize: '1.5rem', fontWeight: '700', color: '#2e7d32' }}>
                    ₹{calculateGrandTotal(selectedOrder).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>

            {/* Remarks */}
            {selectedOrder.remarks && (
              <div style={{
                marginTop: '1.5rem',
                padding: '1.5rem',
                backgroundColor: '#fff3cd',
                borderRadius: '8px',
                border: '1px solid #ffc107'
              }}>
                <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '1rem', fontWeight: '600', color: '#856404' }}>
                  Remarks
                </h4>
                <p style={{ margin: 0, fontSize: '1rem', color: '#856404', whiteSpace: 'pre-wrap' }}>
                  {selectedOrder.remarks}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={showDeleteConfirm && deleteTarget !== null}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={confirmDeleteOrder}
        isDeleting={isDeleting}
        title="Delete Order"
        message="Are you sure you want to delete this order? This action cannot be undone and will affect your inventory and distributor outstanding balance."
        details={deleteTarget ? [
          { label: 'Bill Number', value: deleteTarget.bill_number || 'N/A' },
          { label: 'Distributor', value: getDistributorName(deleteTarget.distributor_id) },
          { label: 'Order Date', value: new Date(deleteTarget.order_date).toLocaleDateString() },
          { label: 'Grand Total', value: `₹${calculateGrandTotal(deleteTarget).toFixed(2)}`, highlight: true },
          { label: 'Items', value: `${deleteTarget.order_data?.length || 0} products` }
        ] : []}
        warningMessage="Deleting this order will revert inventory changes and update the distributor's outstanding amount."
        confirmButtonText="Delete Order"
        type="danger"
      />
    </>
  );
};

export default OrdersTab;
